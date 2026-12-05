export type FolderLayout = 'numbered' | 'difficulty' | 'flat';

export type DedupeRule = 'latest_per_problem_lang' | 'fastest_per_problem' | 'all_accepted';

export type CommitMode = 'batched' | 'individual' | 'backdated';

export type Difficulty = 'Easy' | 'Medium' | 'Hard';

export type ThemeMode = 'dark' | 'light';

export type AuthMethod = 'device_flow' | 'pat';

export interface SyncSettings {
  folderLayout: FolderLayout;
  dedupeRule: DedupeRule;
  commitMode: CommitMode;
  batchSize: number;
  includeProblemReadme: boolean;
  includeSubmissionHeaderComment: boolean;
  updateRootReadme: boolean;
  commitMessageTemplate: string;
  catchUpIntervalMinutes: number;
  theme: ThemeMode;
  oauthClientId: string;
}

export interface RepoInfo {
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  private: boolean;
  htmlUrl: string;
}

export interface GitHubUser {
  login: string;
  avatarUrl: string;
  htmlUrl: string;
}

export interface GitHubAuthState {
  token: string;
  method: AuthMethod;
  user: GitHubUser;
}

export interface LeetCodeUserStatus {
  isSignedIn: boolean;
  username: string | null;
  avatarUrl: string | null;
  solvedCounts: {
    all: number;
    easy: number;
    medium: number;
    hard: number;
  };
}

export interface SubmissionSummary {
  id: number;
  title: string;
  titleSlug: string;
  statusDisplay: string;
  lang: string;
  langName?: string;
  runtime: string;
  memory: string;
  timestamp: number; // unix seconds
  url?: string;
}

export interface SubmissionDetail {
  id: number;
  code: string;
  timestamp: number; // unix seconds
  statusCode: number;
  runtimeDisplay: string;
  runtimePercentile: number | null;
  memoryDisplay: string;
  memoryPercentile: number | null;
  totalCorrect?: number | null;
  totalTestcases?: number | null;
  lang: string;
  langVerbose: string;
  notes: string;
  question: {
    questionId: string;
    questionFrontendId?: string;
    title: string;
    titleSlug: string;
    difficulty: Difficulty;
  };
}

export interface TopicTag {
  name: string;
  slug: string;
}

export interface SimilarQuestionRef {
  title: string;
  titleSlug: string;
  difficulty: Difficulty;
}

export interface QuestionMetadata {
  questionId: string;
  questionFrontendId: string;
  title: string;
  titleSlug: string;
  difficulty: Difficulty;
  contentHtml: string;
  topicTags: TopicTag[];
  isPaidOnly: boolean;
  acRate?: string;
  hints?: string[];
  similarQuestions?: SimilarQuestionRef[];
}

export interface SyncIndexEntry {
  key: string; // e.g. `${titleSlug}::${lang}` or `${titleSlug}::${id}`
  submissionId: number;
  questionFrontendId: string;
  title: string;
  titleSlug: string;
  difficulty: Difficulty;
  lang: string;
  codePath: string;
  readmePath?: string;
  runtime: string;
  memory: string;
  timestamp: number;
  commitSha?: string;
  syncedAt: number;
}

export interface BackfillCandidate {
  submissionId: number;
  questionFrontendId: string;
  title: string;
  titleSlug: string;
  difficulty: Difficulty;
  lang: string;
  runtime: string;
  memory: string;
  timestamp: number;
  codePath: string;
  status: 'pending' | 'fetching' | 'committing' | 'synced' | 'skipped' | 'failed';
  error?: string;
  commitUrl?: string;
}

export interface BackfillScanSummary {
  scannedAt: number;
  totalSolvedProblems: number;
  totalAcceptedSubmissions: number;
  afterDeduplication: number;
  alreadyInRepo: number;
  toUploadCount: number;
}

export type BackfillJobStatus =
  | 'idle'
  | 'scanning'
  | 'ready'
  | 'running'
  | 'paused'
  | 'cooldown'
  | 'completed'
  | 'error';

export interface BackfillJobState {
  status: BackfillJobStatus;
  scanSummary: BackfillScanSummary | null;
  items: BackfillCandidate[];
  processedCount: number;
  syncedCount: number;
  failedCount: number;
  skippedCount: number;
  cooldownUntil: number | null;
  statusMessage: string;
  lastError: string | null;
  startedAt: number | null;
  updatedAt: number | null;
}

export interface SyncActivityItem {
  id: string;
  submissionId: number;
  questionFrontendId: string;
  title: string;
  titleSlug: string;
  difficulty: Difficulty;
  lang: string;
  runtime: string;
  memory: string;
  status: 'synced' | 'skipped' | 'failed';
  source: 'live' | 'manual' | 'backfill' | 'catchup';
  commitUrl?: string;
  fileUrl?: string;
  error?: string;
  timestamp: number;
}

export interface LiveSyncPayload {
  submissionId: number;
  titleSlug: string;
  code?: string;
  lang?: string;
  source: 'live' | 'manual' | 'catchup';
}

export interface DeviceFlowPrompt {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresAt: number;
  intervalSeconds: number;
}

export type ExtensionMessage =
  | { type: 'LIVE_SUBMISSION_ACCEPTED'; payload: LiveSyncPayload }
  | { type: 'CHECK_SUBMISSION_IF_ACCEPTED'; submissionId: number; titleSlug?: string }
  | { type: 'START_DEVICE_FLOW'; clientId: string }
  | { type: 'POLL_DEVICE_FLOW'; clientId: string; deviceCode: string; intervalSeconds: number; expiresAt: number }
  | { type: 'VERIFY_PAT'; token: string }
  | { type: 'LOGOUT_GITHUB' }
  | { type: 'LIST_REPOS' }
  | { type: 'CREATE_REPO'; name: string; isPrivate: boolean; description?: string }
  | { type: 'SELECT_REPO'; repo: RepoInfo }
  | { type: 'CHECK_LEETCODE_STATUS' }
  | { type: 'RUN_CATCHUP_NOW' }
  | { type: 'SCAN_BACKLOG' }
  | { type: 'START_BACKFILL'; retryFailedOnly?: boolean }
  | { type: 'PAUSE_BACKFILL' }
  | { type: 'RESUME_BACKFILL' }
  | { type: 'CANCEL_BACKFILL' }
  | { type: 'REINDEX_REPO' }
  | { type: 'RESET_LOCAL_CACHE' }
  | { type: 'UPDATE_SETTINGS'; settings: Partial<SyncSettings> }
  | { type: 'GET_STATE_SNAPSHOT' };

export interface StateSnapshot {
  auth: GitHubAuthState | null;
  repo: RepoInfo | null;
  settings: SyncSettings;
  leetcodeUser: LeetCodeUserStatus | null;
  syncIndex: Record<string, SyncIndexEntry>;
  backfillJob: BackfillJobState;
  activity: SyncActivityItem[];
  lastCatchUpAt: number | null;
}

export interface PageProxyFetchRequest {
  type: 'PROXY_LEETCODE_FETCH';
  url: string;
  method: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
}

export interface ShowSyncToastMessage {
  type: 'SHOW_SYNC_TOAST';
  variant: 'loading' | 'success' | 'error';
  title: string;
  subtitle?: string;
  linkUrl?: string;
  linkLabel?: string;
}
