import { useEffect, useMemo, useState } from 'react';
import { FolderGit2, Loader2, Lock, Plus, Search, Unlock } from 'lucide-react';
import type { RepoInfo } from '../../shared/types';
import { sendExtensionMessage } from '../lib/messaging';

interface RepoSelectorProps {
  currentRepo: RepoInfo | null;
  onSelected: (repo: RepoInfo) => void;
}

export function RepoSelector({ currentRepo, onSelected }: RepoSelectorProps) {
  const [repos, setRepos] = useState<RepoInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('leetcode-solutions');
  const [isPrivate, setIsPrivate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    sendExtensionMessage<RepoInfo[]>({ type: 'LIST_REPOS' })
      .then((list) => {
        if (active) {
          setRepos(list);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load repositories');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return repos.slice(0, 30);
    return repos.filter((r) => r.fullName.toLowerCase().includes(q)).slice(0, 30);
  }, [repos, query]);

  async function handleSelect(repo: RepoInfo) {
    setSubmitting(true);
    setError(null);
    try {
      const selected = await sendExtensionMessage<RepoInfo>({ type: 'SELECT_REPO', repo });
      onSelected(selected);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not select repo.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await sendExtensionMessage<RepoInfo>({
        type: 'CREATE_REPO',
        name: newName.trim(),
        isPrivate,
      });
      onSelected(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create repo.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="rounded-xl border p-4"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold">2. Target Repository</h2>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Choose an existing repo or create a fresh one.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--accent-blue)' }}
        >
          <Plus className="h-3.5 w-3.5" />
          {creating ? 'Pick Existing' : 'New Repo'}
        </button>
      </div>

      {creating ? (
        <form onSubmit={handleCreate} className="space-y-2.5">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="leetcode-solutions"
            className="font-mono-code w-full rounded-lg border px-3 py-2 text-xs outline-none"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
          <div className="flex items-center justify-between text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>Visibility</span>
            <button
              type="button"
              onClick={() => setIsPrivate((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-medium"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              {isPrivate ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              {isPrivate ? 'Private' : 'Public'}
            </button>
          </div>
          <button
            type="submit"
            disabled={submitting || !newName.trim()}
            className="flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent-green)' }}
          >
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            Create & Link Repository
          </button>
        </form>
      ) : (
        <div className="space-y-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter your repositories..."
              className="w-full rounded-lg border py-2 pr-3 pl-8 text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-6 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading repositories...
            </div>
          ) : (
            <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
              {filtered.map((repo) => {
                const isSelected = currentRepo?.fullName === repo.fullName;
                return (
                  <button
                    key={repo.fullName}
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleSelect(repo)}
                    className="flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs transition"
                    style={{
                      backgroundColor: isSelected ? 'var(--bg-elevated)' : 'var(--bg-canvas)',
                      borderColor: isSelected ? 'var(--accent-emerald)' : 'var(--border-subtle)',
                    }}
                  >
                    <span className="flex items-center gap-2 truncate font-medium">
                      <FolderGit2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-emerald)' }} />
                      <span className="truncate">{repo.fullName}</span>
                    </span>
                    <span className="ml-2 shrink-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {repo.private ? 'Private' : 'Public'}
                    </span>
                  </button>
                );
              })}
              {filtered.length === 0 ? (
                <p className="py-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                  No matching repositories found.
                </p>
              ) : null}
            </div>
          )}
        </div>
      )}

      {error ? (
        <p className="mt-2.5 rounded-md px-2.5 py-1.5 text-xs" style={{ backgroundColor: 'rgba(239,71,67,0.12)', color: 'var(--accent-rose)' }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
