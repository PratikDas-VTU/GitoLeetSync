import { ALARM_NAMES } from '../shared/constants';
import {
  getBackfillJob,
  getSettings,
  getStateSnapshot,
  resetLocalSyncCache,
  setAuthState,
  setRepoInfo,
  updateSettings,
} from '../shared/storage';
import type { ExtensionMessage, ShowSyncToastMessage } from '../shared/types';
import {
  createGitHubRepository,
  listUserRepositories,
  pollDeviceFlowOnce,
  requestDeviceCode,
  verifyPersonalAccessToken,
} from '../lib/github/auth';
import { SyncEngine } from './sync-engine';

const engine = new SyncEngine();
const openPorts = new Set<chrome.runtime.Port>();

engine.subscribe((event) => {
  for (const port of openPorts) {
    try {
      port.postMessage(event);
    } catch {
      openPorts.delete(port);
    }
  }
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'gls-ui') {
    openPorts.add(port);
    port.onDisconnect.addListener(() => {
      openPorts.delete(port);
    });
  }
});

async function configureCatchUpAlarm(): Promise<void> {
  const settings = await getSettings();
  await chrome.alarms.clear(ALARM_NAMES.CATCH_UP);
  if (settings.catchUpIntervalMinutes > 0) {
    chrome.alarms.create(ALARM_NAMES.CATCH_UP, {
      delayInMinutes: Math.max(1, settings.catchUpIntervalMinutes),
      periodInMinutes: Math.max(1, settings.catchUpIntervalMinutes),
    });
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void configureCatchUpAlarm();
});

chrome.runtime.onStartup.addListener(() => {
  void configureCatchUpAlarm();
  void engine.runCatchUpCheck();
});

const pendingWebCheckTimers = new Map<number, ReturnType<typeof setTimeout>>();
const pendingSubmitFallbackTimers = new Map<number, ReturnType<typeof setTimeout>>();

async function notifyTabToast(tabId: number, toast: Omit<ShowSyncToastMessage, 'type'>): Promise<void> {
  if (tabId < 0) return;
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: 'SHOW_SYNC_TOAST',
      ...toast,
    } satisfies ShowSyncToastMessage);
  } catch {
    // Tab may have closed or navigated away
  }
}

function scheduleCheckSync(submissionId: number, tabId: number, titleSlug?: string) {
  const existing = pendingWebCheckTimers.get(submissionId);
  if (existing) clearTimeout(existing);
  const submitFallback = pendingSubmitFallbackTimers.get(tabId);
  if (submitFallback) {
    clearTimeout(submitFallback);
    pendingSubmitFallbackTimers.delete(tabId);
  }

  const timer = setTimeout(() => {
    pendingWebCheckTimers.delete(submissionId);
    void engine.checkAndSyncSubmissionIfAccepted(submissionId, titleSlug).then((res) => {
      if (res.skipped || res.alreadySynced) return;
      if (res.ok) {
        void notifyTabToast(tabId, {
          variant: 'success',
          title: 'Synced to GitHub',
          subtitle: res.codePath ?? titleSlug ?? `Submission #${submissionId}`,
          linkUrl: res.fileUrl ?? res.commitUrl,
          linkLabel: 'Open in GitHub ↗',
        });
      } else if (res.error) {
        void notifyTabToast(tabId, {
          variant: 'error',
          title: 'GitHub Sync Failed',
          subtitle: res.error,
        });
      }
    });
  }, 1600);

  pendingWebCheckTimers.set(submissionId, timer);
}

// Browser-level network observer (works regardless of fetch/XHR/DOM layout changes)
if (chrome.webRequest?.onCompleted) {
  chrome.webRequest.onCompleted.addListener(
    (details) => {
      if (details.statusCode !== 200) return;

      const checkMatch = details.url.match(/\/submissions\/detail\/(\d+)\/check\//i);
      if (checkMatch?.[1]) {
        const submissionId = Number(checkMatch[1]);
        if (Number.isFinite(submissionId) && submissionId > 0) {
          scheduleCheckSync(submissionId, details.tabId);
        }
        return;
      }

      const submitMatch = details.url.match(/\/problems\/([a-z0-9-]+)\/submit\//i);
      if (submitMatch?.[1] && details.tabId >= 0) {
        const existingFallback = pendingSubmitFallbackTimers.get(details.tabId);
        if (existingFallback) clearTimeout(existingFallback);

        const fallbackTimer = setTimeout(() => {
          pendingSubmitFallbackTimers.delete(details.tabId);
          void engine.runCatchUpCheck().then((res) => {
            if (res.synced > 0) {
              void notifyTabToast(details.tabId, {
                variant: 'success',
                title: 'Synced to GitHub',
                subtitle: `Synced ${res.synced} new accepted submission(s).`,
              });
            }
          });
        }, 7000);

        pendingSubmitFallbackTimers.set(details.tabId, fallbackTimer);
      }
    },
    {
      urls: [
        'https://leetcode.com/submissions/detail/*/check/*',
        'https://leetcode.com/problems/*/submit/*',
      ],
    }
  );
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAMES.CATCH_UP) {
    void engine.runCatchUpCheck();
  } else if (alarm.name === ALARM_NAMES.BACKFILL_RESUME) {
    void getBackfillJob().then((job) => {
      if (job.status === 'cooldown' || job.status === 'running') {
        void engine.startBackfill(false);
      }
    });
  }
});

async function handleMessage(message: ExtensionMessage): Promise<unknown> {
  switch (message.type) {
    case 'GET_STATE_SNAPSHOT': {
      return getStateSnapshot();
    }
    case 'LIVE_SUBMISSION_ACCEPTED': {
      return engine.syncSingleSubmission(message.payload);
    }
    case 'CHECK_SUBMISSION_IF_ACCEPTED': {
      return engine.checkAndSyncSubmissionIfAccepted(message.submissionId, message.titleSlug);
    }
    case 'START_DEVICE_FLOW': {
      await updateSettings({ oauthClientId: message.clientId.trim() });
      return requestDeviceCode(message.clientId);
    }
    case 'POLL_DEVICE_FLOW': {
      const result = await pollDeviceFlowOnce(
        message.clientId,
        message.deviceCode,
        message.intervalSeconds
      );
      if (result.status === 'authorized') {
        await setAuthState(result.auth);
        await engine.refreshLeetCodeUser().catch(() => null);
      }
      return result;
    }
    case 'VERIFY_PAT': {
      const auth = await verifyPersonalAccessToken(message.token);
      await setAuthState(auth);
      await engine.refreshLeetCodeUser().catch(() => null);
      return auth;
    }
    case 'LOGOUT_GITHUB': {
      await setAuthState(null);
      await setRepoInfo(null);
      return { ok: true };
    }
    case 'LIST_REPOS': {
      const snapshot = await getStateSnapshot();
      if (!snapshot.auth) {
        throw new Error('GitHub not connected.');
      }
      return listUserRepositories(snapshot.auth.token);
    }
    case 'CREATE_REPO': {
      const snapshot = await getStateSnapshot();
      if (!snapshot.auth) {
        throw new Error('GitHub not connected.');
      }
      const created = await createGitHubRepository(snapshot.auth.token, {
        name: message.name,
        isPrivate: message.isPrivate,
        description: message.description,
      });
      await setRepoInfo(created);
      return created;
    }
    case 'SELECT_REPO': {
      await setRepoInfo(message.repo);
      return message.repo;
    }
    case 'CHECK_LEETCODE_STATUS': {
      return engine.refreshLeetCodeUser();
    }
    case 'RUN_CATCHUP_NOW': {
      return engine.runCatchUpCheck();
    }
    case 'SCAN_BACKLOG': {
      return engine.scanBacklog();
    }
    case 'START_BACKFILL': {
      void engine.startBackfill(Boolean(message.retryFailedOnly));
      return { started: true };
    }
    case 'PAUSE_BACKFILL': {
      engine.pauseBackfill();
      return { paused: true };
    }
    case 'RESUME_BACKFILL': {
      void engine.startBackfill(false);
      return { resumed: true };
    }
    case 'CANCEL_BACKFILL': {
      engine.cancelBackfill();
      return { cancelled: true };
    }
    case 'REINDEX_REPO': {
      return engine.reindexRepo();
    }
    case 'RESET_LOCAL_CACHE': {
      await resetLocalSyncCache();
      return { ok: true };
    }
    case 'UPDATE_SETTINGS': {
      const next = await updateSettings(message.settings);
      if (message.settings.catchUpIntervalMinutes !== undefined) {
        await configureCatchUpAlarm();
      }
      return next;
    }
    default: {
      throw new Error('Unsupported message type');
    }
  }
}

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  handleMessage(message)
    .then((data) => sendResponse({ ok: true, data }))
    .catch((err) =>
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : 'Unexpected background error',
      })
    );
  return true;
});
