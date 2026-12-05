import {
  LEETCODE_BASE_URL,
  LEETCODE_GRAPHQL_URL,
  RATE_LIMITS,
} from '../../shared/constants';
import { normalizeLangKey } from '../../shared/formatters';
import type {
  DedupeRule,
  Difficulty,
  LeetCodeUserStatus,
  PageProxyFetchRequest,
  QuestionMetadata,
  SubmissionDetail,
  SubmissionSummary,
} from '../../shared/types';
import {
  QUERY_QUESTION_DATA,
  QUERY_SOLVED_PROBLEMS,
  QUERY_SUBMISSION_DETAILS,
  QUERY_SUBMISSION_LIST,
  QUERY_USER_PROGRESS,
  QUERY_USER_STATUS,
} from './queries';

export class RateLimitError extends Error {
  retryAfterMs: number;
  constructor(message: string, retryAfterMs: number) {
    super(message);
    this.name = 'RateLimitError';
    this.retryAfterMs = retryAfterMs;
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function parseRuntimeMs(runtime: string): number {
  const match = runtime.match(/(\d+(?:\.\d+)?)/);
  if (!match) return Number.POSITIVE_INFINITY;
  const value = Number.parseFloat(match[1] ?? '');
  return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
}

export function deduplicateSubmissions(
  submissions: SubmissionSummary[],
  rule: DedupeRule
): SubmissionSummary[] {
  const accepted = submissions.filter(
    (s) => s.statusDisplay.trim().toLowerCase() === 'accepted'
  );

  if (rule === 'all_accepted') {
    return [...accepted].sort((a, b) => a.timestamp - b.timestamp);
  }

  const chosen = new Map<string, SubmissionSummary>();

  for (const sub of accepted) {
    const key =
      rule === 'fastest_per_problem'
        ? sub.titleSlug
        : `${sub.titleSlug}::${normalizeLangKey(sub.lang)}`;

    const existing = chosen.get(key);
    if (!existing) {
      chosen.set(key, sub);
      continue;
    }

    if (rule === 'fastest_per_problem') {
      const subMs = parseRuntimeMs(sub.runtime);
      const existingMs = parseRuntimeMs(existing.runtime);
      if (subMs < existingMs || (subMs === existingMs && sub.timestamp > existing.timestamp)) {
        chosen.set(key, sub);
      }
    } else if (sub.timestamp > existing.timestamp) {
      chosen.set(key, sub);
    }
  }

  return [...chosen.values()].sort((a, b) => a.timestamp - b.timestamp);
}

async function getCsrfToken(): Promise<string> {
  if (typeof chrome === 'undefined' || !chrome.cookies?.get) {
    return '';
  }
  try {
    const cookie = await chrome.cookies.get({
      url: LEETCODE_BASE_URL,
      name: 'csrftoken',
    });
    return cookie?.value ?? '';
  } catch {
    return '';
  }
}

async function tryProxyFetchViaTab(
  url: string,
  method: 'GET' | 'POST',
  headers: Record<string, string>,
  body?: string
): Promise<{ status: number; text: string; retryAfter?: string | null } | null> {
  if (typeof chrome === 'undefined' || !chrome.tabs?.query || !chrome.tabs?.sendMessage) {
    return null;
  }
  try {
    const tabs = await chrome.tabs.query({ url: 'https://leetcode.com/*' });
    const sorted = [...tabs].sort((a, b) => Number(b.active) - Number(a.active));
    const safeHeaders = { ...headers };
    delete safeHeaders.Referer;

    const req: PageProxyFetchRequest = {
      type: 'PROXY_LEETCODE_FETCH',
      url,
      method,
      headers: safeHeaders,
      body,
    };

    for (const tab of sorted) {
      if (tab.id === undefined) continue;
      try {
        const response = (await chrome.tabs.sendMessage(tab.id, req)) as
          | { ok: true; status: number; text: string; retryAfter?: string | null }
          | { ok: false; error: string }
          | undefined;

        if (response && response.ok) {
          return {
            status: response.status,
            text: response.text,
            retryAfter: response.retryAfter ?? null,
          };
        }
      } catch {
        // Tab may not have content script loaded yet; try next tab
      }
    }
    return null;
  } catch {
    return null;
  }
}

export interface LeetCodeFetchOptions {
  fetchFn?: typeof fetch;
  delayMs?: number;
}

export class LeetCodeClient {
  private fetchFn: typeof fetch;
  private useCustomFetch: boolean;
  private lastRequestAt = 0;

  constructor(options: LeetCodeFetchOptions = {}) {
    this.useCustomFetch = Boolean(options.fetchFn);
    this.fetchFn = options.fetchFn ?? fetch.bind(globalThis);
  }

  private async throttle(delayMs: number = RATE_LIMITS.LEETCODE_REQUEST_DELAY_MS): Promise<void> {
    const elapsed = Date.now() - this.lastRequestAt;
    if (elapsed < delayMs) {
      await sleep(delayMs - elapsed);
    }
    this.lastRequestAt = Date.now();
  }

  async requestJson<T>(
    url: string,
    init: { method: 'GET' | 'POST'; body?: string },
    throttleMs: number = RATE_LIMITS.LEETCODE_REQUEST_DELAY_MS
  ): Promise<T> {
    let attempt = 0;

    while (attempt <= RATE_LIMITS.MAX_RETRIES) {
      await this.throttle(throttleMs);
      const csrfToken = await getCsrfToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Referer: LEETCODE_BASE_URL,
      };
      if (csrfToken) {
        headers['x-csrftoken'] = csrfToken;
      }

      let status = 0;
      let text = '';
      let retryAfterHeader: string | null = null;

      // Prefer executing via an open leetcode.com tab so Origin/Referer & CSRF cookies match naturally
      const proxiedFirst = !this.useCustomFetch
        ? await tryProxyFetchViaTab(url, init.method, headers, init.body)
        : null;

      if (proxiedFirst) {
        status = proxiedFirst.status;
        text = proxiedFirst.text;
        retryAfterHeader = proxiedFirst.retryAfter ?? null;
      } else {
        try {
          const res = await this.fetchFn(url, {
            method: init.method,
            headers,
            body: init.body,
            credentials: 'include',
            cache: 'no-store',
          });
          status = res.status;
          retryAfterHeader = res.headers.get('retry-after');
          text = await res.text();
        } catch {
          const proxied = await tryProxyFetchViaTab(url, init.method, headers, init.body);
          if (!proxied) {
            throw new Error('Network error reaching LeetCode. Open leetcode.com and ensure you are signed in.');
          }
          status = proxied.status;
          text = proxied.text;
          retryAfterHeader = proxied.retryAfter ?? null;
        }

        // If Django CSRF or Cloudflare blocks service-worker fetch with 403, retry through active tab
        if (status === 403) {
          const proxied = await tryProxyFetchViaTab(url, init.method, headers, init.body);
          if (proxied && proxied.status >= 200 && proxied.status < 300) {
            status = proxied.status;
            text = proxied.text;
            retryAfterHeader = proxied.retryAfter ?? null;
          }
        }
      }

      if (status === 429 || status === 403 || status >= 500) {
        const retryAfterSec = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : NaN;
        const backoffMs = Number.isFinite(retryAfterSec)
          ? Math.max(retryAfterSec * 1000, 5000)
          : RATE_LIMITS.BASE_BACKOFF_MS * Math.pow(2, attempt);

        if (attempt === RATE_LIMITS.MAX_RETRIES) {
          throw new RateLimitError(
            `LeetCode returned HTTP ${status}. Please wait a moment and resume.`,
            backoffMs
          );
        }
        attempt += 1;
        await sleep(backoffMs);
        continue;
      }

      if (status < 200 || status >= 300) {
        throw new Error(`LeetCode HTTP ${status}: ${text.slice(0, 180)}`);
      }

      return JSON.parse(text) as T;
    }

    throw new Error('Exceeded maximum retries contacting LeetCode.');
  }

  async graphql<T>(
    operationName: string,
    query: string,
    variables: Record<string, unknown>,
    throttleMs: number = RATE_LIMITS.LEETCODE_REQUEST_DELAY_MS
  ): Promise<T> {
    const payload = await this.requestJson<{ data?: T; errors?: Array<{ message: string }> }>(
      LEETCODE_GRAPHQL_URL,
      {
        method: 'POST',
        body: JSON.stringify({ operationName, query, variables }),
      },
      throttleMs
    );

    if (payload.errors?.length && !payload.data) {
      throw new Error(payload.errors.map((e) => e.message).join('; '));
    }
    if (!payload.data) {
      throw new Error(`Empty GraphQL response for ${operationName}`);
    }
    return payload.data;
  }

  async getUserStatus(): Promise<LeetCodeUserStatus> {
    const statusData = await this.graphql<{
      userStatus: {
        isSignedIn: boolean;
        username: string | null;
        userSlug?: string | null;
        avatar: string | null;
      };
    }>('globalData', QUERY_USER_STATUS, {}, 0);

    const { isSignedIn, username, userSlug, avatar } = statusData.userStatus;
    const solvedCounts = { all: 0, easy: 0, medium: 0, hard: 0 };
    const slugForStats = userSlug || username;

    if (isSignedIn && slugForStats) {
      try {
        const progressData = await this.graphql<{
          userProfileUserQuestionProgressV2?: {
            numAcceptedQuestions: Array<{ count: number; difficulty: string }>;
          };
        }>('userProfileUserQuestionProgressV2', QUERY_USER_PROGRESS, { userSlug: slugForStats }, 300);

        for (const row of progressData.userProfileUserQuestionProgressV2?.numAcceptedQuestions ?? []) {
          const diff = row.difficulty.toLowerCase();
          if (diff === 'easy') solvedCounts.easy = row.count;
          else if (diff === 'medium') solvedCounts.medium = row.count;
          else if (diff === 'hard') solvedCounts.hard = row.count;
        }
        solvedCounts.all = solvedCounts.easy + solvedCounts.medium + solvedCounts.hard;
      } catch {
        // Non-fatal: basic signed-in status is still valid
      }
    }

    return {
      isSignedIn,
      username,
      avatarUrl: avatar,
      solvedCounts,
    };
  }

  async fetchRecentGlobalSubmissions(
    maxPages = 5,
    stopAtSubmissionId?: number | null
  ): Promise<SubmissionSummary[]> {
    const results: SubmissionSummary[] = [];
    let offset = 0;
    const limit = 20;
    let lastKey = '';

    for (let page = 0; page < maxPages; page += 1) {
      const url = `${LEETCODE_BASE_URL}/api/submissions/?offset=${offset}&limit=${limit}&lastkey=${encodeURIComponent(lastKey)}`;
      const res = await this.requestJson<{
        submissions_dump?: Array<{
          id: number;
          title: string;
          title_slug: string;
          status_display: string;
          lang: string;
          lang_name?: string;
          runtime: string;
          memory: string;
          timestamp: number;
          url?: string;
        }>;
        has_next?: boolean;
        last_key?: string;
      }>(url, { method: 'GET' }, page === 0 ? 0 : RATE_LIMITS.LEETCODE_REQUEST_DELAY_MS);

      const dump = res.submissions_dump ?? [];
      if (dump.length === 0) break;

      let reachedKnown = false;
      for (const item of dump) {
        if (stopAtSubmissionId && item.id <= stopAtSubmissionId) {
          reachedKnown = true;
          break;
        }
        results.push({
          id: item.id,
          title: item.title,
          titleSlug: item.title_slug,
          statusDisplay: item.status_display,
          lang: item.lang,
          langName: item.lang_name,
          runtime: item.runtime,
          memory: item.memory,
          timestamp: item.timestamp,
          url: item.url,
        });
      }

      if (reachedKnown || !res.has_next) break;
      offset += limit;
      lastKey = res.last_key ?? '';
    }

    return results;
  }

  async fetchAllSolvedQuestions(
    onProgress?: (fetched: number, total: number) => void
  ): Promise<
    Array<{
      frontendQuestionId: string;
      title: string;
      titleSlug: string;
      difficulty: Difficulty;
      paidOnly: boolean;
    }>
  > {
    const allSolved: Array<{
      frontendQuestionId: string;
      title: string;
      titleSlug: string;
      difficulty: Difficulty;
      paidOnly: boolean;
    }> = [];
    const limit = 100;
    let skip = 0;
    let total = 0;

    while (true) {
      const data = await this.graphql<{
        problemsetQuestionList: {
          total: number;
          questions: Array<{
            frontendQuestionId: string;
            title: string;
            titleSlug: string;
            difficulty: Difficulty;
            paidOnly: boolean;
          }>;
        };
      }>('problemsetQuestionList', QUERY_SOLVED_PROBLEMS, {
        categorySlug: '',
        limit,
        skip,
        filters: { status: 'AC' },
      });

      const batch = data.problemsetQuestionList.questions ?? [];
      total = data.problemsetQuestionList.total;
      allSolved.push(...batch);
      onProgress?.(allSolved.length, total);

      if (batch.length < limit || allSolved.length >= total) {
        break;
      }
      skip += limit;
    }

    return allSolved;
  }

  async fetchQuestionSubmissions(questionSlug: string): Promise<SubmissionSummary[]> {
    const submissions: SubmissionSummary[] = [];
    let offset = 0;
    const limit = 20;
    let lastKey: string | null = null;

    interface SubmissionListPage {
      submissionList: {
        lastKey: string | null;
        hasNext: boolean;
        submissions: Array<{
          id: string | number;
          title?: string;
          titleSlug?: string;
          statusDisplay: string;
          lang: string;
          langName?: string;
          runtime: string;
          timestamp: string | number;
          url?: string;
          memory: string;
        }>;
      };
    }

    while (true) {
      const data: SubmissionListPage = await this.graphql<SubmissionListPage>(
        'submissionList',
        QUERY_SUBMISSION_LIST,
        {
          offset,
          limit,
          lastKey,
          questionSlug,
        }
      );

      const list = data.submissionList;
      for (const item of list.submissions) {
        submissions.push({
          id: Number(item.id),
          title: item.title ?? questionSlug,
          titleSlug: item.titleSlug ?? questionSlug,
          statusDisplay: item.statusDisplay,
          lang: item.lang,
          langName: item.langName,
          runtime: item.runtime,
          memory: item.memory,
          timestamp: Number(item.timestamp),
          url: item.url,
        });
      }

      if (!list.hasNext || list.submissions.length === 0) {
        break;
      }
      offset += limit;
      lastKey = list.lastKey;
    }

    return submissions;
  }

  async fetchSubmissionDetails(submissionId: number): Promise<SubmissionDetail> {
    const data = await this.graphql<{
      submissionDetails: {
        code: string;
        timestamp: number;
        statusCode: number;
        runtimeDisplay: string;
        runtimePercentile: number | null;
        memoryDisplay: string;
        memoryPercentile: number | null;
        totalCorrect?: number | null;
        totalTestcases?: number | null;
        lang: { name: string; verboseName: string };
        question: {
          questionId: string;
          questionFrontendId?: string;
          title: string;
          titleSlug: string;
          difficulty: Difficulty;
        };
        notes: string | null;
      } | null;
    }>('submissionDetails', QUERY_SUBMISSION_DETAILS, { submissionId });

    const detail = data.submissionDetails;
    if (!detail) {
      throw new Error(`Submission ${submissionId} returned empty details.`);
    }

    return {
      id: submissionId,
      code: detail.code,
      timestamp: Number(detail.timestamp),
      statusCode: detail.statusCode,
      runtimeDisplay: detail.runtimeDisplay,
      runtimePercentile: detail.runtimePercentile,
      memoryDisplay: detail.memoryDisplay,
      memoryPercentile: detail.memoryPercentile,
      totalCorrect: detail.totalCorrect ?? null,
      totalTestcases: detail.totalTestcases ?? null,
      lang: detail.lang.name,
      langVerbose: detail.lang.verboseName,
      notes: detail.notes ?? '',
      question: detail.question,
    };
  }

  async fetchQuestionMetadata(titleSlug: string): Promise<QuestionMetadata> {
    const data = await this.graphql<{
      question: {
        questionId: string;
        questionFrontendId: string;
        title: string;
        titleSlug: string;
        content: string | null;
        difficulty: Difficulty;
        isPaidOnly: boolean;
        stats?: string | null;
        hints?: string[] | null;
        similarQuestions?: string | null;
        topicTags: Array<{ name: string; slug: string }>;
      } | null;
    }>('questionData', QUERY_QUESTION_DATA, { titleSlug });

    const q = data.question;
    if (!q) {
      throw new Error(`Question metadata not found for ${titleSlug}`);
    }

    let acRate: string | undefined;
    if (q.stats) {
      try {
        const parsed = JSON.parse(q.stats) as { acRate?: string };
        if (parsed.acRate) acRate = parsed.acRate;
      } catch {
        // Ignore non-JSON stats
      }
    }

    let similarQuestions: QuestionMetadata['similarQuestions'];
    if (q.similarQuestions) {
      try {
        const parsed = JSON.parse(q.similarQuestions) as Array<{
          title?: string;
          titleSlug?: string;
          difficulty?: Difficulty;
        }>;
        similarQuestions = parsed
          .filter((item) => item.title && item.titleSlug)
          .slice(0, 5)
          .map((item) => ({
            title: item.title!,
            titleSlug: item.titleSlug!,
            difficulty: item.difficulty ?? 'Medium',
          }));
      } catch {
        // Ignore malformed similarQuestions
      }
    }

    return {
      questionId: q.questionId,
      questionFrontendId: q.questionFrontendId,
      title: q.title,
      titleSlug: q.titleSlug,
      difficulty: q.difficulty,
      contentHtml: q.content ?? '',
      topicTags: q.topicTags ?? [],
      isPaidOnly: q.isPaidOnly,
      acRate,
      hints: q.hints ?? [],
      similarQuestions,
    };
  }
}
