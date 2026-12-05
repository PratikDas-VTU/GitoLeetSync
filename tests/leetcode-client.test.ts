import { describe, expect, it, vi } from 'vitest';
import { deduplicateSubmissions, LeetCodeClient } from '../src/lib/leetcode/client';
import type { SubmissionSummary } from '../src/shared/types';

describe('LeetCode deduplication and client', () => {
  const sample: SubmissionSummary[] = [
    {
      id: 1,
      title: 'Two Sum',
      titleSlug: 'two-sum',
      statusDisplay: 'Wrong Answer',
      lang: 'python3',
      runtime: 'N/A',
      memory: 'N/A',
      timestamp: 100,
    },
    {
      id: 2,
      title: 'Two Sum',
      titleSlug: 'two-sum',
      statusDisplay: 'Accepted',
      lang: 'python3',
      runtime: '60 ms',
      memory: '17 MB',
      timestamp: 200,
    },
    {
      id: 3,
      title: 'Two Sum',
      titleSlug: 'two-sum',
      statusDisplay: 'Accepted',
      lang: 'python3',
      runtime: '80 ms',
      memory: '17 MB',
      timestamp: 300,
    },
    {
      id: 4,
      title: 'Two Sum',
      titleSlug: 'two-sum',
      statusDisplay: 'Accepted',
      lang: 'cpp',
      runtime: '4 ms',
      memory: '12 MB',
      timestamp: 250,
    },
  ];

  it('keeps latest accepted per problem + language by default', () => {
    const res = deduplicateSubmissions(sample, 'latest_per_problem_lang');
    expect(res.map((s) => s.id)).toEqual([4, 3]);
  });

  it('keeps fastest accepted per problem when configured', () => {
    const res = deduplicateSubmissions(sample, 'fastest_per_problem');
    expect(res.map((s) => s.id)).toEqual([4]);
  });

  it('keeps all accepted submissions when configured', () => {
    const res = deduplicateSubmissions(sample, 'all_accepted');
    expect(res.map((s) => s.id)).toEqual([2, 4, 3]);
  });

  it('retries 429 rate-limit responses and completes pagination', async () => {
    let calls = 0;
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      calls += 1;
      if (calls === 1) {
        return new Response('Too Many Requests', {
          status: 429,
          headers: { 'retry-after': '0' },
        });
      }
      const body = JSON.parse(String(init?.body ?? '{}')) as { variables?: { skip?: number } };
      const skip = body.variables?.skip ?? 0;
      if (skip === 0) {
        return new Response(
          JSON.stringify({
            data: {
              problemsetQuestionList: {
                total: 1,
                questions: [
                  {
                    frontendQuestionId: '1',
                    title: 'Two Sum',
                    titleSlug: 'two-sum',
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
      return new Response(JSON.stringify({ data: { problemsetQuestionList: { total: 1, questions: [] } } }), {
        status: 200,
      });
    });

    const client = new LeetCodeClient({ fetchFn: mockFetch as unknown as typeof fetch });
    // Speed up throttle for unit test
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((cb: () => void) => {
      cb();
      return 0 as unknown as ReturnType<typeof setTimeout>;
    }) as typeof setTimeout);

    const solved = await client.fetchAllSolvedQuestions();
    expect(solved).toHaveLength(1);
    expect(solved[0]?.titleSlug).toBe('two-sum');
    expect(calls).toBe(2);

    vi.restoreAllMocks();
  });

  it('routes through an active leetcode.com tab when chrome.tabs is available and resolves userSlug', async () => {
    const sendMessage = vi.fn(async (_tabId: number, req: { body?: string }) => {
      const parsed = JSON.parse(req.body ?? '{}') as { operationName?: string; variables?: { userSlug?: string } };
      if (parsed.operationName === 'globalData') {
        return {
          ok: true,
          status: 200,
          text: JSON.stringify({
            data: {
              userStatus: {
                isSignedIn: true,
                username: 'Display Name',
                userSlug: 'real-user-slug',
                avatar: 'https://example.com/a.png',
              },
            },
          }),
        };
      }
      if (parsed.operationName === 'userProfileUserQuestionProgressV2') {
        expect(parsed.variables?.userSlug).toBe('real-user-slug');
        return {
          ok: true,
          status: 200,
          text: JSON.stringify({
            data: {
              userProfileUserQuestionProgressV2: {
                numAcceptedQuestions: [
                  { count: 10, difficulty: 'Easy' },
                  { count: 5, difficulty: 'Medium' },
                  { count: 1, difficulty: 'Hard' },
                ],
              },
            },
          }),
        };
      }
      return { ok: false, error: 'unexpected query' };
    });

    (globalThis as unknown as { chrome: unknown }).chrome = {
      tabs: {
        query: vi.fn(async () => [{ id: 42, active: true }]),
        sendMessage,
      },
      cookies: {
        get: vi.fn(async () => ({ value: 'csrf' })),
      },
    };

    const client = new LeetCodeClient();
    const status = await client.getUserStatus();
    expect(status.isSignedIn).toBe(true);
    expect(status.username).toBe('Display Name');
    expect(status.solvedCounts).toEqual({ all: 16, easy: 10, medium: 5, hard: 1 });
    expect(sendMessage).toHaveBeenCalledTimes(2);

    delete (globalThis as unknown as { chrome?: unknown }).chrome;
  });
});
