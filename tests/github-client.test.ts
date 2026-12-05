import { describe, expect, it, vi } from 'vitest';
import { GitHubClient } from '../src/lib/github/client';

describe('GitHubClient Git Data API', () => {
  it('bootstraps an empty repository and creates a batched commit with deduped paths', async () => {
    let initialized = false;
    const createdBlobs: Array<{ content: string }> = [];
    interface TreePayload {
      base_tree: string;
      tree: Array<{ path: string; sha: string }>;
    }
    interface CommitPayload {
      message: string;
      tree: string;
      parents: string[];
      author?: { date: string };
    }
    const captured: { tree?: TreePayload; commit?: CommitPayload } = {};
    let updatedRefSha = '';

    const mockFetch = vi.fn(async (urlInput: RequestInfo | URL, init?: RequestInit) => {
      const url = String(urlInput);
      const method = init?.method ?? 'GET';

      if (url.includes('/git/ref/heads/main') && method === 'GET') {
        if (!initialized) {
          return new Response(JSON.stringify({ message: 'Git Repository is empty.' }), {
            status: 409,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ object: { sha: 'head-commit-sha' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url.includes('/contents/README.md') && method === 'PUT') {
        initialized = true;
        return new Response(JSON.stringify({ content: { sha: 'init-readme' } }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url.includes('/git/commits/head-commit-sha') && method === 'GET') {
        return new Response(
          JSON.stringify({ sha: 'head-commit-sha', tree: { sha: 'head-tree-sha' } }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      if (url.endsWith('/git/blobs') && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as { content: string };
        createdBlobs.push(body);
        return new Response(JSON.stringify({ sha: `blob-${createdBlobs.length}` }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url.endsWith('/git/trees') && method === 'POST') {
        captured.tree = JSON.parse(String(init?.body)) as TreePayload;
        return new Response(JSON.stringify({ sha: 'new-tree-sha' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url.endsWith('/git/commits') && method === 'POST') {
        captured.commit = JSON.parse(String(init?.body)) as CommitPayload;
        return new Response(JSON.stringify({ sha: 'new-commit-sha' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url.includes('/git/refs/heads/main') && method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as { sha: string };
        updatedRefSha = body.sha;
        return new Response(JSON.stringify({ object: { sha: body.sha } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      return new Response('Not Found', { status: 404 });
    });

    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((cb: () => void) => {
      cb();
      return 0 as unknown as ReturnType<typeof setTimeout>;
    }) as typeof setTimeout);

    const client = new GitHubClient('ghp_test', mockFetch as unknown as typeof fetch);
    const result = await client.commitFilesBatch({
      owner: 'alice',
      repo: 'lc',
      branch: 'main',
      message: 'feat: backfill batch',
      authorDateIso: '2024-05-01T10:00:00.000Z',
      files: [
        { path: '0001-two-sum/0001-two-sum.py', content: 'old' },
        { path: '0001-two-sum/0001-two-sum.py', content: 'latest' },
        { path: '0001-two-sum/README.md', content: '# Two Sum' },
      ],
    });

    expect(result.commitSha).toBe('new-commit-sha');
    expect(result.filesCommitted).toBe(2);
    expect(createdBlobs.map((b) => b.content)).toEqual(['latest', '# Two Sum']);
    expect(captured.tree?.base_tree).toBe('head-tree-sha');
    expect(captured.commit?.author?.date).toBe('2024-05-01T10:00:00.000Z');
    expect(updatedRefSha).toBe('new-commit-sha');

    vi.restoreAllMocks();
  });

  it('recovers from 422 Update is not a fast forward by re-anchoring onto latest HEAD without re-uploading blobs', async () => {
    let headVersion = 1;
    let patchAttempts = 0;
    let blobUploads = 0;

    const mockFetch = vi.fn(async (urlInput: RequestInfo | URL, init?: RequestInit) => {
      const url = String(urlInput);
      const method = init?.method ?? 'GET';

      expect(init?.cache).toBe('no-store');

      if (url.includes('/git/ref/heads/main') && method === 'GET') {
        return new Response(JSON.stringify({ object: { sha: `head-${headVersion}` } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/git/commits/head-') && method === 'GET') {
        return new Response(
          JSON.stringify({ sha: `head-${headVersion}`, tree: { sha: `tree-${headVersion}` } }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.endsWith('/git/blobs') && method === 'POST') {
        blobUploads += 1;
        return new Response(JSON.stringify({ sha: `blob-${blobUploads}` }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/git/trees') && method === 'POST') {
        return new Response(JSON.stringify({ sha: `new-tree-${headVersion}` }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/git/commits') && method === 'POST') {
        return new Response(JSON.stringify({ sha: `commit-for-${headVersion}` }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/git/refs/heads/main') && method === 'PATCH') {
        patchAttempts += 1;
        if (patchAttempts === 1) {
          headVersion = 2;
          return new Response(JSON.stringify({ message: 'Update is not a fast forward' }), {
            status: 422,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ object: { sha: `commit-for-${headVersion}` } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      return new Response('Not Found', { status: 404 });
    });

    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((cb: () => void) => {
      cb();
      return 0 as unknown as ReturnType<typeof setTimeout>;
    }) as typeof setTimeout);

    const client = new GitHubClient('ghp_test', mockFetch as unknown as typeof fetch);
    const result = await client.commitFilesBatch({
      owner: 'alice',
      repo: 'lc',
      branch: 'main',
      message: 'feat: batch 2',
      files: [{ path: '0002-add-two-numbers/0002-add-two-numbers.py', content: 'code' }],
    });

    expect(patchAttempts).toBe(2);
    expect(blobUploads).toBe(1);
    expect(result.commitSha).toBe('commit-for-2');

    vi.restoreAllMocks();
  });
});
