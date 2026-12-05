import {
  DEFAULT_SETTINGS,
  INITIAL_BACKFILL_JOB,
  LEGACY_DEFAULT_COMMIT_TEMPLATE,
  STORAGE_KEYS,
} from './constants';
import type {
  BackfillJobState,
  GitHubAuthState,
  LeetCodeUserStatus,
  QuestionMetadata,
  RepoInfo,
  StateSnapshot,
  SyncActivityItem,
  SyncIndexEntry,
  SyncSettings,
} from './types';

function assertChromeStorage(): chrome.storage.StorageArea {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    throw new Error('chrome.storage.local is unavailable in this environment.');
  }
  return chrome.storage.local;
}

export async function getStorageItem<T>(key: string, fallback: T): Promise<T> {
  const storage = assertChromeStorage();
  const result = await storage.get(key);
  if (result[key] === undefined) {
    return fallback;
  }
  return result[key] as T;
}

export async function setStorageItem<T>(key: string, value: T): Promise<void> {
  const storage = assertChromeStorage();
  await storage.set({ [key]: value });
}

export async function removeStorageItems(keys: string[]): Promise<void> {
  const storage = assertChromeStorage();
  await storage.remove(keys);
}

export async function getAuthState(): Promise<GitHubAuthState | null> {
  return getStorageItem<GitHubAuthState | null>(STORAGE_KEYS.AUTH, null);
}

export async function setAuthState(auth: GitHubAuthState | null): Promise<void> {
  if (!auth) {
    await removeStorageItems([STORAGE_KEYS.AUTH]);
    return;
  }
  await setStorageItem(STORAGE_KEYS.AUTH, auth);
}

export async function getRepoInfo(): Promise<RepoInfo | null> {
  return getStorageItem<RepoInfo | null>(STORAGE_KEYS.REPO, null);
}

export async function setRepoInfo(repo: RepoInfo | null): Promise<void> {
  if (!repo) {
    await removeStorageItems([STORAGE_KEYS.REPO]);
    return;
  }
  await setStorageItem(STORAGE_KEYS.REPO, repo);
}

export async function getSettings(): Promise<SyncSettings> {
  const stored = await getStorageItem<Partial<SyncSettings>>(STORAGE_KEYS.SETTINGS, {});
  const merged = { ...DEFAULT_SETTINGS, ...stored };
  if (merged.commitMessageTemplate === LEGACY_DEFAULT_COMMIT_TEMPLATE) {
    merged.commitMessageTemplate = DEFAULT_SETTINGS.commitMessageTemplate;
  }
  return merged;
}

export async function updateSettings(patch: Partial<SyncSettings>): Promise<SyncSettings> {
  const current = await getSettings();
  const next = { ...current, ...patch };
  await setStorageItem(STORAGE_KEYS.SETTINGS, next);
  return next;
}

export async function getLeetCodeUser(): Promise<LeetCodeUserStatus | null> {
  return getStorageItem<LeetCodeUserStatus | null>(STORAGE_KEYS.LEETCODE_USER, null);
}

export async function setLeetCodeUser(user: LeetCodeUserStatus | null): Promise<void> {
  await setStorageItem(STORAGE_KEYS.LEETCODE_USER, user);
}

export async function getSyncIndex(): Promise<Record<string, SyncIndexEntry>> {
  return getStorageItem<Record<string, SyncIndexEntry>>(STORAGE_KEYS.SYNC_INDEX, {});
}

export async function setSyncIndex(index: Record<string, SyncIndexEntry>): Promise<void> {
  await setStorageItem(STORAGE_KEYS.SYNC_INDEX, index);
}

export async function upsertSyncIndexEntries(entries: SyncIndexEntry[]): Promise<Record<string, SyncIndexEntry>> {
  const index = await getSyncIndex();
  for (const entry of entries) {
    index[entry.key] = entry;
  }
  await setSyncIndex(index);
  return index;
}

export async function getQuestionCache(): Promise<Record<string, QuestionMetadata>> {
  return getStorageItem<Record<string, QuestionMetadata>>(STORAGE_KEYS.QUESTION_CACHE, {});
}

export async function cacheQuestionMetadata(question: QuestionMetadata): Promise<void> {
  const cache = await getQuestionCache();
  cache[question.titleSlug] = question;
  await setStorageItem(STORAGE_KEYS.QUESTION_CACHE, cache);
}

export async function getBackfillJob(): Promise<BackfillJobState> {
  const stored = await getStorageItem<Partial<BackfillJobState>>(STORAGE_KEYS.BACKFILL_JOB, {});
  return { ...INITIAL_BACKFILL_JOB, ...stored };
}

export async function setBackfillJob(job: BackfillJobState): Promise<void> {
  await setStorageItem(STORAGE_KEYS.BACKFILL_JOB, {
    ...job,
    updatedAt: Date.now(),
  });
}

export async function getActivityLog(): Promise<SyncActivityItem[]> {
  return getStorageItem<SyncActivityItem[]>(STORAGE_KEYS.ACTIVITY, []);
}

export async function appendActivityItems(items: SyncActivityItem[]): Promise<SyncActivityItem[]> {
  const existing = await getActivityLog();
  const combined = [...items, ...existing].slice(0, 60);
  await setStorageItem(STORAGE_KEYS.ACTIVITY, combined);
  return combined;
}

export async function getLastCatchUpAt(): Promise<number | null> {
  return getStorageItem<number | null>(STORAGE_KEYS.LAST_CATCHUP_AT, null);
}

export async function setLastCatchUpAt(ts: number): Promise<void> {
  await setStorageItem(STORAGE_KEYS.LAST_CATCHUP_AT, ts);
}

export async function getLastSeenSubmissionId(): Promise<number | null> {
  return getStorageItem<number | null>(STORAGE_KEYS.LAST_SEEN_SUBMISSION_ID, null);
}

export async function setLastSeenSubmissionId(id: number): Promise<void> {
  await setStorageItem(STORAGE_KEYS.LAST_SEEN_SUBMISSION_ID, id);
}

export async function resetLocalSyncCache(): Promise<void> {
  await removeStorageItems([
    STORAGE_KEYS.SYNC_INDEX,
    STORAGE_KEYS.QUESTION_CACHE,
    STORAGE_KEYS.BACKFILL_JOB,
    STORAGE_KEYS.ACTIVITY,
    STORAGE_KEYS.LAST_CATCHUP_AT,
    STORAGE_KEYS.LAST_SEEN_SUBMISSION_ID,
  ]);
}

export async function getStateSnapshot(): Promise<StateSnapshot> {
  const [auth, repo, settings, leetcodeUser, syncIndex, backfillJob, activity, lastCatchUpAt] =
    await Promise.all([
      getAuthState(),
      getRepoInfo(),
      getSettings(),
      getLeetCodeUser(),
      getSyncIndex(),
      getBackfillJob(),
      getActivityLog(),
      getLastCatchUpAt(),
    ]);

  return {
    auth,
    repo,
    settings,
    leetcodeUser,
    syncIndex,
    backfillJob,
    activity,
    lastCatchUpAt,
  };
}
