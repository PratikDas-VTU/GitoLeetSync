import { GITHUB_API_BASE_URL, RATE_LIMITS } from '../../shared/constants';
import { sleep } from '../leetcode/client';

export class GitHubRateLimitError extends Error {
  retryAfterMs: number;
  constructor(message: string, retryAfterMs: number) {
    super(message);
    this.name = 'GitHubRateLimitError';
    this.retryAfterMs = retryAfterMs;
  }
}

export interface FileUploadSpec {
  path: string;
  content: string;
}

export interface CommitBatchResult {
  commitSha: string;
  commitUrl: string;
  filesCommitted: number;
}

export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export class GitHubClient {
  private token: string;
  private fetchFn: typeof fetch;
  private lastMutationAt = 0;

  constructor(token: string, fetchFn: typeof fetch = fetch.bind(globalThis)) {
    this.token = token;
    this.fetchFn = fetchFn;
  }

  private async throttleMutation(delayMs: number = RATE_LIMITS.GITHUB_BLOB_DELAY_MS): Promise<void> {
    const elapsed = Date.now() - this.lastMutationAt;
    if (elapsed < delayMs) {
      await sleep(delayMs - elapsed);
    }
    this.lastMutationAt = Date.now();
  }

  private async request<T>(
    pathOrUrl: string,
    init: RequestInit = {},
    isMutation = false,
    mutationDelayMs: number = RATE_LIMITS.GITHUB_BLOB_DELAY_MS
  ): Promise<T> {
    const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${GITHUB_API_BASE_URL}${pathOrUrl}`;
    let attempt = 0;

    while (attempt <= RATE_LIMITS.MAX_RETRIES) {
      if (isMutation) {
        await this.throttleMutation(mutationDelayMs);
      }

      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${this.token}`);
      if (!headers.has('Accept')) {
        headers.set('Accept', 'application/vnd.github+json');
      }
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }

      const res = await this.fetchFn(url, { cache: 'no-store', ...init, headers });

      if (res.status === 429 || (res.status === 403 && this.isRateLimitResponse(res))) {
        const retryAfterMs = this.computeRetryAfterMs(res, attempt);
        if (attempt === RATE_LIMITS.MAX_RETRIES) {
          throw new GitHubRateLimitError(
            'GitHub rate limit reached. Pausing before retrying.',
            retryAfterMs
          );
        }
        attempt += 1;
        await sleep(retryAfterMs);
        continue;
      }

      if (res.status >= 500 && attempt < RATE_LIMITS.MAX_RETRIES) {
        attempt += 1;
        await sleep(RATE_LIMITS.BASE_BACKOFF_MS * Math.pow(2, attempt));
        continue;
      }

      if (!res.ok) {
        const errBody = await res.text();
        throw new Error(`GitHub API ${res.status} (${pathOrUrl}): ${errBody.slice(0, 220)}`);
      }

      if (res.status === 204) {
        return undefined as T;
      }

      const contentType = res.headers.get('content-type') ?? '';
      if (contentType.includes('application/json')) {
        return (await res.json()) as T;
      }
      return (await res.text()) as unknown as T;
    }

    throw new Error(`GitHub API request exhausted retries: ${pathOrUrl}`);
  }

  private isRateLimitResponse(res: Response): boolean {
    if (res.headers.get('retry-after')) return true;
    const remaining = res.headers.get('x-ratelimit-remaining');
    return remaining === '0';
  }

  private computeRetryAfterMs(res: Response, attempt: number): number {
    const retryAfter = res.headers.get('retry-after');
    if (retryAfter) {
      const sec = Number.parseInt(retryAfter, 10);
      if (Number.isFinite(sec)) {
        return Math.max(sec * 1000, 2000);
      }
    }
    const reset = res.headers.get('x-ratelimit-reset');
    if (reset && res.headers.get('x-ratelimit-remaining') === '0') {
      const resetMs = Number.parseInt(reset, 10) * 1000 - Date.now();
      if (Number.isFinite(resetMs) && resetMs > 0) {
        return Math.min(resetMs + 1000, 120_000);
      }
    }
    return RATE_LIMITS.BASE_BACKOFF_MS * Math.pow(2, attempt + 1);
  }

  async getBranchHead(
    owner: string,
    repo: string,
    branch: string
  ): Promise<{ commitSha: string; treeSha: string } | null> {
    try {
      const refData = await this.request<{ object: { sha: string } }>(
        `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`
      );
      const commitData = await this.request<{ sha: string; tree: { sha: string } }>(
        `/repos/${owner}/${repo}/git/commits/${refData.object.sha}`
      );
      return {
        commitSha: commitData.sha,
        treeSha: commitData.tree.sha,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('404') || msg.includes('409') || msg.includes('empty')) {
        return null;
      }
      throw err;
    }
  }

  async ensureInitializedRepo(
    owner: string,
    repo: string,
    branch: string
  ): Promise<{ commitSha: string; treeSha: string }> {
    const existing = await this.getBranchHead(owner, repo, branch);
    if (existing) {
      return existing;
    }

    const bootstrapContent = '# LeetCode Solutions\n\nInitialized by GitoLeetSync.\n';
    await this.request(
      `/repos/${owner}/${repo}/contents/README.md`,
      {
        method: 'PUT',
        body: JSON.stringify({
          message: 'chore: initialize repository - GitoLeetSync',
          content: utf8ToBase64(bootstrapContent),
          branch,
        }),
      },
      true,
      RATE_LIMITS.GITHUB_COMMIT_DELAY_MS
    );

    const head = await this.getBranchHead(owner, repo, branch);
    if (!head) {
      throw new Error(`Could not resolve HEAD for ${owner}/${repo}@${branch}`);
    }
    return head;
  }

  async fetchRepoFilePaths(owner: string, repo: string, branch: string): Promise<Set<string>> {
    const head = await this.getBranchHead(owner, repo, branch);
    if (!head) {
      return new Set();
    }

    const treeData = await this.request<{
      tree: Array<{ path: string; type: string }>;
      truncated?: boolean;
    }>(`/repos/${owner}/${repo}/git/trees/${head.treeSha}?recursive=1`);

    const paths = new Set<string>();
    for (const item of treeData.tree) {
      if (item.type === 'blob') {
        paths.add(item.path);
      }
    }
    return paths;
  }

  async fetchTextFile(
    owner: string,
    repo: string,
    branch: string,
    filePath: string
  ): Promise<string | null> {
    try {
      const text = await this.request<string>(
        `/repos/${owner}/${repo}/contents/${filePath.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`,
        {
          headers: {
            Accept: 'application/vnd.github.raw+json',
          },
        }
      );
      return typeof text === 'string' ? text : null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('404')) {
        return null;
      }
      throw err;
    }
  }

  async commitFilesBatch(params: {
    owner: string;
    repo: string;
    branch: string;
    files: FileUploadSpec[];
    message: string;
    authorDateIso?: string;
    onBlobProgress?: (done: number, total: number) => void | Promise<void>;
  }): Promise<CommitBatchResult> {
    const dedupedMap = new Map<string, string>();
    for (const file of params.files) {
      dedupedMap.set(file.path, file.content);
    }
    const filesToUpload: FileUploadSpec[] = [...dedupedMap.entries()].map(([path, content]) => ({
      path,
      content,
    }));

    if (filesToUpload.length === 0) {
      throw new Error('No files to commit.');
    }

    let head = await this.ensureInitializedRepo(params.owner, params.repo, params.branch);

    const treeEntries: Array<{
      path: string;
      mode: '100644';
      type: 'blob';
      sha: string;
    }> = [];

    for (let i = 0; i < filesToUpload.length; i += 1) {
      const file = filesToUpload[i]!;
      const blob = await this.request<{ sha: string }>(
        `/repos/${params.owner}/${params.repo}/git/blobs`,
        {
          method: 'POST',
          body: JSON.stringify({
            content: file.content,
            encoding: 'utf-8',
          }),
        },
        true,
        RATE_LIMITS.GITHUB_BLOB_DELAY_MS
      );

      treeEntries.push({
        path: file.path,
        mode: '100644',
        type: 'blob',
        sha: blob.sha,
      });
      await params.onBlobProgress?.(i + 1, filesToUpload.length);
    }

    for (let refAttempt = 0; refAttempt < 3; refAttempt += 1) {
      if (refAttempt > 0) {
        await sleep(400 * refAttempt);
        head = await this.ensureInitializedRepo(params.owner, params.repo, params.branch);
      }

      const newTree = await this.request<{ sha: string }>(
        `/repos/${params.owner}/${params.repo}/git/trees`,
        {
          method: 'POST',
          body: JSON.stringify({
            base_tree: head.treeSha,
            tree: treeEntries,
          }),
        },
        true,
        RATE_LIMITS.GITHUB_BLOB_DELAY_MS
      );

      const commitPayload: Record<string, unknown> = {
        message: params.message,
        tree: newTree.sha,
        parents: [head.commitSha],
      };

      if (params.authorDateIso) {
        commitPayload.author = {
          name: params.owner,
          email: `${params.owner}@users.noreply.github.com`,
          date: params.authorDateIso,
        };
        commitPayload.committer = {
          name: params.owner,
          email: `${params.owner}@users.noreply.github.com`,
          date: params.authorDateIso,
        };
      }

      const createdCommit = await this.request<{ sha: string; html_url?: string }>(
        `/repos/${params.owner}/${params.repo}/git/commits`,
        {
          method: 'POST',
          body: JSON.stringify(commitPayload),
        },
        true,
        RATE_LIMITS.GITHUB_COMMIT_DELAY_MS
      );

      try {
        await this.request(
          `/repos/${params.owner}/${params.repo}/git/refs/heads/${encodeURIComponent(params.branch)}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              sha: createdCommit.sha,
              force: false,
            }),
          },
          true,
          RATE_LIMITS.GITHUB_BLOB_DELAY_MS
        );

        return {
          commitSha: createdCommit.sha,
          commitUrl: `https://github.com/${params.owner}/${params.repo}/commit/${createdCommit.sha}`,
          filesCommitted: filesToUpload.length,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (refAttempt < 2 && msg.includes('422') && msg.toLowerCase().includes('fast forward')) {
          continue;
        }
        throw err;
      }
    }

    throw new Error('Failed to advance GitHub branch ref after fast-forward retries.');
  }
}
