import type { BackfillJobState, SyncSettings } from './types';

export const APP_NAME = 'GitoLeetSync';
export const LEETCODE_BASE_URL = 'https://leetcode.com';
export const LEETCODE_GRAPHQL_URL = 'https://leetcode.com/graphql';
export const GITHUB_API_BASE_URL = 'https://api.github.com';

export const STORAGE_KEYS = {
  AUTH: 'gls_auth',
  REPO: 'gls_repo',
  SETTINGS: 'gls_settings',
  LEETCODE_USER: 'gls_leetcode_user',
  SYNC_INDEX: 'gls_sync_index',
  QUESTION_CACHE: 'gls_question_cache',
  BACKFILL_JOB: 'gls_backfill_job',
  ACTIVITY: 'gls_activity',
  LAST_CATCHUP_AT: 'gls_last_catchup_at',
  LAST_SEEN_SUBMISSION_ID: 'gls_last_seen_submission_id',
} as const;

export const ALARM_NAMES = {
  CATCH_UP: 'gls_catchup_sync',
  BACKFILL_RESUME: 'gls_backfill_resume',
} as const;

export const LEGACY_DEFAULT_COMMIT_TEMPLATE =
  'Time: {runtime} ({runtimePct}), Space: {memory} ({memoryPct}) - GitoLeetSync';

export const DEFAULT_SETTINGS: SyncSettings = {
  folderLayout: 'numbered',
  dedupeRule: 'latest_per_problem_lang',
  commitMode: 'batched',
  batchSize: 25,
  includeProblemReadme: true,
  includeSubmissionHeaderComment: false,
  updateRootReadme: true,
  commitMessageTemplate:
    '[{difficulty}] {id}. {title} ({lang}) - {runtime} ({runtimePct}), {memory} ({memoryPct})',
  catchUpIntervalMinutes: 30,
  theme: 'dark',
  oauthClientId: '',
};

export const INITIAL_BACKFILL_JOB: BackfillJobState = {
  status: 'idle',
  scanSummary: null,
  items: [],
  processedCount: 0,
  syncedCount: 0,
  failedCount: 0,
  skippedCount: 0,
  cooldownUntil: null,
  statusMessage: 'Ready to scan your LeetCode submission history.',
  lastError: null,
  startedAt: null,
  updatedAt: null,
};

export const RATE_LIMITS = {
  LEETCODE_REQUEST_DELAY_MS: 1100,
  GITHUB_BLOB_DELAY_MS: 220,
  GITHUB_COMMIT_DELAY_MS: 900,
  MAX_RETRIES: 4,
  BASE_BACKOFF_MS: 2000,
  MAX_SINGLE_EVENT_MS: 220_000, // Yield before Chrome's 5-min MV3 SW limit
} as const;

export const LANGUAGE_EXTENSIONS: Record<string, string> = {
  python: 'py',
  python3: 'py',
  pythondata: 'py',
  pandas: 'py',
  cpp: 'cpp',
  'c++': 'cpp',
  c: 'c',
  java: 'java',
  javascript: 'js',
  typescript: 'ts',
  golang: 'go',
  go: 'go',
  rust: 'rs',
  csharp: 'cs',
  'c#': 'cs',
  kotlin: 'kt',
  swift: 'swift',
  ruby: 'rb',
  scala: 'scala',
  php: 'php',
  dart: 'dart',
  elixir: 'ex',
  erlang: 'erl',
  racket: 'rkt',
  mysql: 'sql',
  mssql: 'sql',
  oraclesql: 'sql',
  postgresql: 'sql',
  bash: 'sh',
};

export const COMMENT_PREFIXES: Record<string, string> = {
  py: '# ',
  rb: '# ',
  sh: '# ',
  sql: '-- ',
  rkt: '; ',
  ex: '# ',
  erl: '% ',
};
