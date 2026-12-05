import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../src/shared/constants';
import { getActivityLog, getBackfillJob, getSyncIndex, setAuthState, setBackfillJob, setRepoInfo } from '../src/shared/storage';

function createChromeMock() {
  const store = new Map<string, unknown>();
  return {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: store.get(key) })),
        set: vi.fn(async (items: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(items)) {
            store.set(k, v);
          }
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          const list = Array.isArray(keys) ? keys : [keys];
          for (const k of list) store.delete(k);
        }),
      },
    },
    cookies: {
      get: vi.fn(async () => ({ value: 'csrf-test' })),
    },
    alarms: {
      create: vi.fn(),
      clear: vi.fn(async () => true),
    },
  };
}

describe('SyncEngine end-to-end orchestration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    (globalThis as unknown as { chrome: ReturnType<typeof createChromeMock> }).chrome =
      createChromeMock();
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((cb: () => void) => {
      cb();
      return 0 as unknown as ReturnType<typeof setTimeout>;
    }) as typeof setTimeout);
  });

  it('scans backlog skipping existing repo files and runs batched backfill', async () => {
    const committedBatches: Array<{ message: string; files: string[] }> = [];
    const uploadedPaths: string[] = [];

    const mockFetch = vi.fn(async (urlInput: RequestInfo | URL, init?: RequestInit) => {
      const url = String(urlInput);
      const method = init?.method ?? 'GET';

      // LeetCode GraphQL endpoints
      if (url.includes('leetcode.com/graphql')) {
        const body = JSON.parse(String(init?.body)) as {
          operationName: string;
          variables?: Record<string, unknown>;
        };
        if (body.operationName === 'globalData') {
          return new Response(
            JSON.stringify({
              data: { userStatus: { isSignedIn: true, username: 'coder', avatar: null } },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (body.operationName === 'userProfileUserQuestionProgressV2') {
          return new Response(
            JSON.stringify({
              data: {
                userProfileUserQuestionProgressV2: {
                  numAcceptedQuestions: [{ count: 2, difficulty: 'Easy' }],
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (body.operationName === 'problemsetQuestionList') {
          return new Response(
            JSON.stringify({
              data: {
                problemsetQuestionList: {
                  total: 2,
                  questions: [
                    {
                      frontendQuestionId: '1',
                      title: 'Two Sum',
                      titleSlug: 'two-sum',
                      difficulty: 'Easy',
                      paidOnly: false,
                    },
                    {
                      frontendQuestionId: '217',
                      title: 'Contains Duplicate',
                      titleSlug: 'contains-duplicate',
                      difficulty: 'Easy',
                      paidOnly: false,
                    },
                  ],
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (body.operationName === 'submissionList') {
          return new Response(
            JSON.stringify({
              data: {
                submissionList: {
                  lastKey: null,
                  hasNext: false,
                  submissions: [
                    {
                      id: 9001,
                      title: 'Contains Duplicate',
                      titleSlug: 'contains-duplicate',
                      statusDisplay: 'Accepted',
                      lang: 'python3',
                      runtime: '40 ms',
                      memory: '28 MB',
                      timestamp: 1700000000,
                    },
                  ],
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (body.operationName === 'submissionDetails') {
          return new Response(
            JSON.stringify({
              data: {
                submissionDetails: {
                  code: 'class Solution:\n    def containsDuplicate(self, nums):\n        return len(set(nums)) < len(nums)\n',
                  timestamp: 1700000000,
                  statusCode: 10,
                  runtimeDisplay: '40 ms',
                  runtimePercentile: 95.5,
                  memoryDisplay: '28 MB',
                  memoryPercentile: 80.1,
                  lang: { name: 'python3', verboseName: 'Python3' },
                  question: {
                    questionId: '217',
                    questionFrontendId: '217',
                    title: 'Contains Duplicate',
                    titleSlug: 'contains-duplicate',
                    difficulty: 'Easy',
                  },
                  notes: '',
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (body.operationName === 'questionData') {
          return new Response(
            JSON.stringify({
              data: {
                question: {
                  questionId: '217',
                  questionFrontendId: '217',
                  title: 'Contains Duplicate',
                  titleSlug: 'contains-duplicate',
                  content: '<p>Check duplicates.</p>',
                  difficulty: 'Easy',
                  isPaidOnly: false,
                  topicTags: [{ name: 'Array', slug: 'array' }],
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
      }

      // GitHub API endpoints
      if (url.includes('/git/refs/heads/main') && method === 'PATCH') {
        return new Response(JSON.stringify({ object: { sha: 'commit-1' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/git/ref/heads/main')) {
        return new Response(JSON.stringify({ object: { sha: 'base-commit' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/git/commits/base-commit')) {
        return new Response(
          JSON.stringify({ sha: 'base-commit', tree: { sha: 'base-tree' } }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.includes('/git/trees/base-tree')) {
        return new Response(
          JSON.stringify({
            tree: [{ path: '0001-two-sum/0001-two-sum.py', type: 'blob' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.includes('/contents/README.md')) {
        return new Response('Not Found', { status: 404 });
      }
      if (url.endsWith('/git/blobs')) {
        return new Response(JSON.stringify({ sha: 'blob-sha' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/git/trees')) {
        const body = JSON.parse(String(init?.body)) as { tree: Array<{ path: string }> };
        uploadedPaths.push(...body.tree.map((t) => t.path));
        return new Response(JSON.stringify({ sha: 'new-tree' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/git/commits')) {
        const body = JSON.parse(String(init?.body)) as { message: string };
        committedBatches.push({ message: body.message, files: [...uploadedPaths] });
        return new Response(JSON.stringify({ sha: 'commit-1' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }

      return new Response('Not Found', { status: 404 });
    });

    vi.stubGlobal('fetch', mockFetch);

    await setAuthState({
      token: 'ghp_test',
      method: 'pat',
      user: { login: 'coder', avatarUrl: '', htmlUrl: '' },
    });
    await setRepoInfo({
      owner: 'coder',
      name: 'lc',
      fullName: 'coder/lc',
      defaultBranch: 'main',
      private: false,
      htmlUrl: 'https://github.com/coder/lc',
    });

    const { SyncEngine } = await import('../src/background/sync-engine');
    const { LeetCodeClient } = await import('../src/lib/leetcode/client');
    const engine = new SyncEngine(new LeetCodeClient({ fetchFn: mockFetch as unknown as typeof fetch }));

    const scanResult = await engine.scanBacklog();
    expect(scanResult.status).toBe('ready');
    expect(scanResult.scanSummary?.alreadyInRepo).toBe(1);
    expect(scanResult.scanSummary?.toUploadCount).toBe(1);
    expect(scanResult.items[0]?.codePath).toBe('0217-contains-duplicate/0217-contains-duplicate.py');

    await engine.startBackfill();
    const completedJob = await getBackfillJob();
    expect(completedJob.status).toBe('completed');
    expect(completedJob.syncedCount).toBe(1);
    expect(completedJob.failedCount).toBe(0);

    expect(committedBatches).toHaveLength(1);
    expect(committedBatches[0]?.message).toContain(
      '[Easy] 0217. Contains Duplicate (Python3) - 40 ms (95.50%), 28 MB (80.10%)'
    );
    expect(uploadedPaths).toEqual([
      '0217-contains-duplicate/0217-contains-duplicate.py',
      '0217-contains-duplicate/README.md',
      'README.md',
    ]);

    const index = await getSyncIndex();
    expect(index['contains-duplicate::python3']?.submissionId).toBe(9001);
    expect(STORAGE_KEYS.SYNC_INDEX).toBe('gls_sync_index');
  });

  it('syncs a single live submission atomically and records activity', async () => {
    const committedTrees: string[][] = [];
    const blobContents: string[] = [];
    let commitMessageCaptured = '';
    let commitCount = 0;

    const mockFetch = vi.fn(async (urlInput: RequestInfo | URL, init?: RequestInit) => {
      const url = String(urlInput);
      const method = init?.method ?? 'GET';

      if (url.includes('leetcode.com/graphql')) {
        const body = JSON.parse(String(init?.body)) as { operationName: string };
        if (body.operationName === 'submissionDetails') {
          return new Response(
            JSON.stringify({
              data: {
                submissionDetails: {
                  code: 'function twoSum() { return [0, 1]; }',
                  timestamp: 1700001234,
                  statusCode: 10,
                  runtimeDisplay: '52 ms',
                  runtimePercentile: 88.2,
                  memoryDisplay: '42 MB',
                  memoryPercentile: 75.4,
                  totalCorrect: 63,
                  totalTestcases: 63,
                  lang: { name: 'typescript', verboseName: 'TypeScript' },
                  question: {
                    questionId: '1',
                    questionFrontendId: '1',
                    title: 'Two Sum',
                    titleSlug: 'two-sum',
                    difficulty: 'Easy',
                  },
                  notes: 'Use a hash map for O(n) lookup.',
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (body.operationName === 'questionData') {
          return new Response(
            JSON.stringify({
              data: {
                question: {
                  questionId: '1',
                  questionFrontendId: '1',
                  title: 'Two Sum',
                  titleSlug: 'two-sum',
                  content: '<p>Return indices.</p>',
                  difficulty: 'Easy',
                  isPaidOnly: false,
                  stats: JSON.stringify({ acRate: '54.2%' }),
                  hints: ['Use a hash map.'],
                  similarQuestions: JSON.stringify([
                    { title: '3Sum', titleSlug: '3sum', difficulty: 'Medium' },
                  ]),
                  topicTags: [{ name: 'Hash Table', slug: 'hash-table' }],
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
      }

      if (url.includes('/contents/README.md')) {
        return new Response('Not Found', { status: 404 });
      }
      if (url.includes('/git/refs/heads/main') && method === 'PATCH') {
        return new Response(JSON.stringify({ object: { sha: 'live-commit-1' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/git/ref/heads/main')) {
        return new Response(JSON.stringify({ object: { sha: 'base-commit' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/git/commits/base-commit')) {
        return new Response(
          JSON.stringify({ sha: 'base-commit', tree: { sha: 'base-tree' } }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.endsWith('/git/blobs')) {
        const body = JSON.parse(String(init?.body)) as { content: string };
        blobContents.push(body.content);
        return new Response(JSON.stringify({ sha: 'blob-sha' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/git/trees')) {
        const body = JSON.parse(String(init?.body)) as { tree: Array<{ path: string }> };
        committedTrees.push(body.tree.map((t) => t.path));
        return new Response(JSON.stringify({ sha: 'live-tree' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/git/commits')) {
        const body = JSON.parse(String(init?.body)) as { message: string };
        commitMessageCaptured = body.message;
        commitCount += 1;
        return new Response(JSON.stringify({ sha: 'live-commit-1' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }

      return new Response('Not Found', { status: 404 });
    });

    vi.stubGlobal('fetch', mockFetch);

    await setAuthState({
      token: 'ghp_test',
      method: 'pat',
      user: { login: 'coder', avatarUrl: '', htmlUrl: '' },
    });
    await setRepoInfo({
      owner: 'coder',
      name: 'lc',
      fullName: 'coder/lc',
      defaultBranch: 'main',
      private: false,
      htmlUrl: 'https://github.com/coder/lc',
    });

    const { SyncEngine } = await import('../src/background/sync-engine');
    const { LeetCodeClient } = await import('../src/lib/leetcode/client');
    const engine = new SyncEngine(new LeetCodeClient({ fetchFn: mockFetch as unknown as typeof fetch }));

    const result = await engine.syncSingleSubmission({
      submissionId: 55501,
      titleSlug: 'two-sum',
      source: 'live',
    });

    expect(result.ok).toBe(true);
    expect(result.codePath).toBe('0001-two-sum/0001-two-sum.ts');
    expect(commitCount).toBe(1);
    expect(committedTrees[0]).toEqual([
      '0001-two-sum/0001-two-sum.ts',
      '0001-two-sum/README.md',
      '0001-two-sum/NOTES.md',
      'README.md',
    ]);
    expect(commitMessageCaptured).toContain(
      '[Easy] 0001. Two Sum (TypeScript) - 52 ms (88.20%), 42 MB (75.40%)'
    );
    expect(commitMessageCaptured).toContain('Testcases: 63/63 passed');
    expect(commitMessageCaptured).toContain('Acceptance Rate: 54.2%');
    expect(blobContents.some((c) => c.includes('### Solution Performance'))).toBe(true);

    const activity = await getActivityLog();
    expect(activity[0]?.status).toBe('synced');
    expect(activity[0]?.source).toBe('live');
  });

  it('recovers items left in committing state after an error and completes them on retry', async () => {
    const mockFetch = vi.fn(async (urlInput: RequestInfo | URL, init?: RequestInit) => {
      const url = String(urlInput);
      const method = init?.method ?? 'GET';

      if (url.includes('leetcode.com/graphql')) {
        const body = JSON.parse(String(init?.body)) as { operationName: string };
        if (body.operationName === 'submissionDetails') {
          return new Response(
            JSON.stringify({
              data: {
                submissionDetails: {
                  code: 'class Solution {}',
                  timestamp: 1700000000,
                  statusCode: 10,
                  runtimeDisplay: '1 ms',
                  runtimePercentile: 90,
                  memoryDisplay: '40 MB',
                  memoryPercentile: 80,
                  lang: { name: 'java', verboseName: 'Java' },
                  question: {
                    questionId: '258',
                    questionFrontendId: '258',
                    title: 'Add Digits',
                    titleSlug: 'add-digits',
                    difficulty: 'Easy',
                  },
                  notes: '',
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (body.operationName === 'questionData') {
          return new Response(
            JSON.stringify({
              data: {
                question: {
                  questionId: '258',
                  questionFrontendId: '258',
                  title: 'Add Digits',
                  titleSlug: 'add-digits',
                  content: '<p>Add digits.</p>',
                  difficulty: 'Easy',
                  isPaidOnly: false,
                  topicTags: [],
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
      }

      if (url.includes('/contents/README.md')) {
        return new Response('Not Found', { status: 404 });
      }
      if (url.includes('/git/refs/heads/main') && method === 'PATCH') {
        return new Response(JSON.stringify({ object: { sha: 'commit-recovered' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/git/ref/heads/main')) {
        return new Response(JSON.stringify({ object: { sha: 'base-commit' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/git/commits/base-commit')) {
        return new Response(
          JSON.stringify({ sha: 'base-commit', tree: { sha: 'base-tree' } }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.endsWith('/git/blobs')) {
        return new Response(JSON.stringify({ sha: 'blob-sha' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/git/trees')) {
        return new Response(JSON.stringify({ sha: 'new-tree' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/git/commits')) {
        return new Response(JSON.stringify({ sha: 'commit-recovered' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }

      return new Response('Not Found', { status: 404 });
    });

    vi.stubGlobal('fetch', mockFetch);

    await setAuthState({
      token: 'ghp_test',
      method: 'pat',
      user: { login: 'coder', avatarUrl: '', htmlUrl: '' },
    });
    await setRepoInfo({
      owner: 'coder',
      name: 'lc',
      fullName: 'coder/lc',
      defaultBranch: 'main',
      private: false,
      htmlUrl: 'https://github.com/coder/lc',
    });

    await setBackfillJob({
      status: 'error',
      scanSummary: null,
      items: [
        {
          submissionId: 1001,
          questionFrontendId: '258',
          title: 'Add Digits',
          titleSlug: 'add-digits',
          difficulty: 'Easy',
          lang: 'java',
          runtime: '1 ms',
          memory: '40 MB',
          timestamp: 1700000000,
          codePath: '0258-add-digits/0258-add-digits.java',
          status: 'committing',
        },
      ],
      processedCount: 0,
      syncedCount: 0,
      failedCount: 0,
      skippedCount: 0,
      cooldownUntil: null,
      statusMessage: 'Errored earlier',
      lastError: '422',
      startedAt: Date.now(),
      updatedAt: Date.now(),
    });

    const { SyncEngine } = await import('../src/background/sync-engine');
    const { LeetCodeClient } = await import('../src/lib/leetcode/client');
    const engine = new SyncEngine(new LeetCodeClient({ fetchFn: mockFetch as unknown as typeof fetch }));

    await engine.startBackfill();
    const job = await getBackfillJob();
    expect(job.status).toBe('completed');
    expect(job.syncedCount).toBe(1);
    expect(job.items[0]?.status).toBe('synced');
  });

  it('deduplicates concurrent live triggers and skips non-accepted check results', async () => {
    let commitCount = 0;

    const mockFetch = vi.fn(async (urlInput: RequestInfo | URL, init?: RequestInit) => {
      const url = String(urlInput);
      const method = init?.method ?? 'GET';

      if (url.includes('leetcode.com/graphql')) {
        const body = JSON.parse(String(init?.body)) as {
          operationName: string;
          variables?: { submissionId?: number };
        };
        if (body.operationName === 'submissionDetails') {
          const subId = body.variables?.submissionId;
          if (subId === 77701) {
            return new Response(
              JSON.stringify({
                data: {
                  submissionDetails: {
                    code: 'wrong()',
                    timestamp: 1700000000,
                    statusCode: 11, // Wrong Answer
                    runtimeDisplay: 'N/A',
                    runtimePercentile: null,
                    memoryDisplay: 'N/A',
                    memoryPercentile: null,
                    lang: { name: 'python3', verboseName: 'Python3' },
                    question: {
                      questionId: '1',
                      questionFrontendId: '1',
                      title: 'Two Sum',
                      titleSlug: 'two-sum',
                      difficulty: 'Easy',
                    },
                    notes: '',
                  },
                },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } }
            );
          }
          return new Response(
            JSON.stringify({
              data: {
                submissionDetails: {
                  code: 'class Solution:\n    pass',
                  timestamp: 1700002000,
                  statusCode: 10,
                  runtimeDisplay: '35 ms',
                  runtimePercentile: 92,
                  memoryDisplay: '17 MB',
                  memoryPercentile: 70,
                  totalCorrect: 63,
                  totalTestcases: 63,
                  lang: { name: 'python3', verboseName: 'Python3' },
                  question: {
                    questionId: '1',
                    questionFrontendId: '1',
                    title: 'Two Sum',
                    titleSlug: 'two-sum',
                    difficulty: 'Easy',
                  },
                  notes: '',
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (body.operationName === 'questionData') {
          return new Response(
            JSON.stringify({
              data: {
                question: {
                  questionId: '1',
                  questionFrontendId: '1',
                  title: 'Two Sum',
                  titleSlug: 'two-sum',
                  content: '<p>Two sum</p>',
                  difficulty: 'Easy',
                  isPaidOnly: false,
                  stats: JSON.stringify({ acRate: '54%' }),
                  hints: [],
                  similarQuestions: '[]',
                  topicTags: [],
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
      }

      if (url.includes('/contents/README.md')) {
        return new Response('Not Found', { status: 404 });
      }
      if (url.includes('/git/refs/heads/main') && method === 'PATCH') {
        return new Response(JSON.stringify({ object: { sha: 'c-dedupe' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/git/ref/heads/main')) {
        return new Response(JSON.stringify({ object: { sha: 'base-c' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/git/commits/base-c')) {
        return new Response(
          JSON.stringify({ sha: 'base-c', tree: { sha: 'base-t' } }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.endsWith('/git/blobs')) {
        return new Response(JSON.stringify({ sha: 'b' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/git/trees')) {
        return new Response(JSON.stringify({ sha: 't' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/git/commits')) {
        commitCount += 1;
        return new Response(JSON.stringify({ sha: 'c-dedupe' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('Not Found', { status: 404 });
    });

    vi.stubGlobal('fetch', mockFetch);

    await setAuthState({
      token: 'ghp_test',
      method: 'pat',
      user: { login: 'coder', avatarUrl: '', htmlUrl: '' },
    });
    await setRepoInfo({
      owner: 'coder',
      name: 'lc',
      fullName: 'coder/lc',
      defaultBranch: 'main',
      private: false,
      htmlUrl: 'https://github.com/coder/lc',
    });

    const { SyncEngine } = await import('../src/background/sync-engine');
    const { LeetCodeClient } = await import('../src/lib/leetcode/client');
    const engine = new SyncEngine(new LeetCodeClient({ fetchFn: mockFetch as unknown as typeof fetch }));

    const wrongRes = await engine.checkAndSyncSubmissionIfAccepted(77701, 'two-sum');
    expect(wrongRes.skipped).toBe(true);
    expect(commitCount).toBe(0);

    const [r1, r2] = await Promise.all([
      engine.syncSingleSubmission({ submissionId: 77702, titleSlug: 'two-sum', source: 'live' }),
      engine.checkAndSyncSubmissionIfAccepted(77702, 'two-sum'),
    ]);

    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(commitCount).toBe(1);
  });
});
