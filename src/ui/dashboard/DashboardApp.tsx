import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Database,
  FolderGit2,
  History,
  Loader2,
  LogOut,
  Moon,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Square,
  Sun,
  Trash2,
} from 'lucide-react';
import { DEFAULT_SETTINGS } from '../../shared/constants';
import { formatCommitMessage } from '../../shared/formatters';
import type {
  BackfillCandidate,
  CommitMode,
  DedupeRule,
  Difficulty,
  FolderLayout,
  SyncSettings,
} from '../../shared/types';
import { sendExtensionMessage, useExtensionState } from '../lib/messaging';
import { AuthCard } from '../components/AuthCard';
import { BrandLogo } from '../components/BrandLogo';
import { DifficultyStats } from '../components/DifficultyStats';
import { FolderPreview } from '../components/FolderPreview';
import { RepoSelector } from '../components/RepoSelector';

type TabKey = 'backfill' | 'settings' | 'library';

function parseTabFromHash(): TabKey {
  const hash = window.location.hash.replace('#', '').toLowerCase();
  if (hash === 'settings' || hash === 'library' || hash === 'backfill') {
    return hash;
  }
  return 'backfill';
}

export function DashboardApp() {
  const { snapshot, loading, error, refresh } = useExtensionState();
  const [activeTab, setActiveTab] = useState<TabKey>(parseTabFromHash);
  const [queueFilter, setQueueFilter] = useState<'all' | BackfillCandidate['status']>('all');
  const [libraryQuery, setLibraryQuery] = useState('');
  const [libraryDiff, setLibraryDiff] = useState<'All' | Difficulty>('All');
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [bannerNote, setBannerNote] = useState<string | null>(null);
  const [templateDraft, setTemplateDraft] = useState('');
  const [templateSaved, setTemplateSaved] = useState(false);
  const [showRepoSwitcher, setShowRepoSwitcher] = useState(false);

  useEffect(() => {
    const onHash = () => setActiveTab(parseTabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (snapshot?.settings.commitMessageTemplate !== undefined) {
      setTemplateDraft(snapshot.settings.commitMessageTemplate);
    }
  }, [snapshot?.settings.commitMessageTemplate]);

  function selectTab(tab: TabKey) {
    setActiveTab(tab);
    window.location.hash = tab;
  }

  const syncEntries = useMemo(() => {
    if (!snapshot) return [];
    const q = libraryQuery.trim().toLowerCase();
    return Object.values(snapshot.syncIndex)
      .filter((item) => {
        if (libraryDiff !== 'All' && item.difficulty !== libraryDiff) return false;
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.questionFrontendId.includes(q) ||
          item.lang.toLowerCase().includes(q) ||
          item.codePath.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const na = Number.parseInt(a.questionFrontendId, 10);
        const nb = Number.parseInt(b.questionFrontendId, 10);
        if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
        return b.syncedAt - a.syncedAt;
      });
  }, [snapshot, libraryQuery, libraryDiff]);

  const filteredQueue = useMemo(() => {
    if (!snapshot) return [];
    const items = snapshot.backfillJob.items;
    if (queueFilter === 'all') return items;
    return items.filter((item) => item.status === queueFilter);
  }, [snapshot, queueFilter]);

  if (loading || !snapshot) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin" style={{ color: 'var(--accent-emerald)' }} />
      </div>
    );
  }

  const { auth, repo, settings, leetcodeUser, syncIndex, backfillJob } = snapshot;

  async function patchSettings(patch: Partial<SyncSettings>) {
    await sendExtensionMessage({ type: 'UPDATE_SETTINGS', settings: patch });
    await refresh();
  }

  async function runAction(label: string, fn: () => Promise<void>) {
    setActionBusy(label);
    setBannerNote(null);
    try {
      await fn();
      await refresh();
    } catch (err) {
      setBannerNote(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setActionBusy(null);
    }
  }

  const jobBusy =
    backfillJob.status === 'scanning' ||
    backfillJob.status === 'running' ||
    backfillJob.status === 'cooldown';

  const progressPct =
    backfillJob.items.length > 0
      ? Math.round((backfillJob.processedCount / backfillJob.items.length) * 100)
      : 0;

  const remainingPendingCount = backfillJob.items.filter(
    (i) => i.status === 'pending' || i.status === 'fetching' || i.status === 'committing'
  ).length;

  return (
    <div className="min-h-screen">
      {/* Top Navbar */}
      <header
        className="sticky top-0 z-30 border-b"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-3">
          <div className="flex items-center gap-3">
            <BrandLogo size={28} />
            <div>
              <h1 className="text-base font-bold tracking-tight">GitoLeetSync Studio</h1>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Historical backfill, live sync rules, and repository index
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 text-xs">
            <button
              type="button"
              onClick={() =>
                void runAction('lc-refresh', async () => {
                  await sendExtensionMessage({ type: 'CHECK_LEETCODE_STATUS' });
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5"
              style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor: leetcodeUser?.isSignedIn ? 'var(--accent-emerald)' : 'var(--accent-amber)',
                }}
              />
              <span>
                {leetcodeUser?.isSignedIn && leetcodeUser.username
                  ? `LeetCode: @${leetcodeUser.username}`
                  : 'LeetCode: Check Session'}
              </span>
              <RefreshCw className={`h-3 w-3 ${actionBusy === 'lc-refresh' ? 'animate-spin' : ''}`} />
            </button>

            {repo ? (
              <a
                href={repo.htmlUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium hover:opacity-85"
                style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}
              >
                <FolderGit2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-emerald)' }} />
                {repo.fullName}
                <ArrowUpRight className="h-3 w-3" />
              </a>
            ) : null}

            <button
              type="button"
              onClick={() => void patchSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
              className="rounded-lg border p-2"
              style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}
              title="Toggle Theme"
            >
              {settings.theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto flex max-w-6xl gap-1 px-6">
          {(
            [
              { key: 'backfill', label: 'Historical Backfill', icon: History },
              { key: 'settings', label: 'Sync & Repo Settings', icon: Settings },
              { key: 'library', label: `Synced Library (${Object.keys(syncIndex).length})`, icon: Database },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => selectTab(t.key)}
                className="inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-semibold transition"
                style={{
                  borderColor: active ? 'var(--accent-emerald)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-6 py-6">
        {error || bannerNote ? (
          <div
            className="flex items-center gap-2 rounded-xl border px-4 py-3 text-xs"
            style={{
              backgroundColor: 'rgba(239,71,67,0.12)',
              borderColor: 'var(--accent-rose)',
              color: 'var(--accent-rose)',
            }}
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error ?? bannerNote}</span>
          </div>
        ) : null}

        {!auth || !repo ? (
          <div className="mx-auto max-w-lg space-y-4">
            {!auth ? (
              <AuthCard defaultClientId={settings.oauthClientId} onAuthenticated={() => void refresh()} />
            ) : (
              <RepoSelector currentRepo={repo} onSelected={() => void refresh()} />
            )}
          </div>
        ) : null}

        {/* TAB 1: BACKFILL WIZARD */}
        {auth && repo && activeTab === 'backfill' ? (
          <div className="space-y-5">
            <div className="grid gap-5 lg:grid-cols-3">
              <div className="lg:col-span-1">
                <DifficultyStats syncIndex={syncIndex} leetcodeUser={leetcodeUser} />
              </div>

              {/* Backfill Controls & Dry Run Summary */}
              <div
                className="space-y-4 rounded-xl border p-4 lg:col-span-2"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold">Backfill Old Accepted Submissions</h2>
                    <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Scans your solved LeetCode problems, compares with <code className="font-mono-code">{repo.fullName}</code>, and pushes missing solutions safely.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={jobBusy || actionBusy === 'scan'}
                      onClick={() =>
                        void runAction('scan', async () => {
                          await sendExtensionMessage({ type: 'SCAN_BACKLOG' });
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                      style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}
                    >
                      {backfillJob.status === 'scanning' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Search className="h-3.5 w-3.5" />
                      )}
                      Scan Backlog
                    </button>

                    {(backfillJob.status === 'ready' || backfillJob.status === 'completed' || backfillJob.status === 'error') &&
                    remainingPendingCount > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          void runAction('start', async () => {
                            await sendExtensionMessage({ type: 'START_BACKFILL' });
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white"
                        style={{ backgroundColor: 'var(--accent-green)' }}
                      >
                        <Play className="h-3.5 w-3.5" />
                        Start Import ({remainingPendingCount})
                      </button>
                    ) : null}

                    {backfillJob.status === 'running' ? (
                      <button
                        type="button"
                        onClick={() =>
                          void runAction('pause', async () => {
                            await sendExtensionMessage({ type: 'PAUSE_BACKFILL' });
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
                        style={{ borderColor: 'var(--accent-amber)', color: 'var(--accent-amber)' }}
                      >
                        <Pause className="h-3.5 w-3.5" />
                        Pause
                      </button>
                    ) : null}

                    {backfillJob.status === 'paused' || backfillJob.status === 'cooldown' ? (
                      <button
                        type="button"
                        onClick={() =>
                          void runAction('resume', async () => {
                            await sendExtensionMessage({ type: 'RESUME_BACKFILL' });
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
                        style={{ backgroundColor: 'var(--accent-green)' }}
                      >
                        <Play className="h-3.5 w-3.5" />
                        Resume Now
                      </button>
                    ) : null}

                    {jobBusy || backfillJob.status === 'paused' ? (
                      <button
                        type="button"
                        onClick={() =>
                          void runAction('cancel', async () => {
                            await sendExtensionMessage({ type: 'CANCEL_BACKFILL' });
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
                        style={{ borderColor: 'var(--accent-rose)', color: 'var(--accent-rose)' }}
                      >
                        <Square className="h-3.5 w-3.5" />
                        Cancel
                      </button>
                    ) : null}

                    {!jobBusy && backfillJob.failedCount > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          void runAction('retry-failed', async () => {
                            await sendExtensionMessage({ type: 'START_BACKFILL', retryFailedOnly: true });
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
                        style={{ borderColor: 'var(--accent-blue)', color: 'var(--accent-blue)' }}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Retry Failed ({backfillJob.failedCount})
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Quick Import Config */}
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Deduplication
                    </label>
                    <select
                      disabled={jobBusy}
                      value={settings.dedupeRule}
                      onChange={(e) => void patchSettings({ dedupeRule: e.target.value as DedupeRule })}
                      className="w-full rounded-lg border px-2.5 py-1.5 text-xs"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <option value="latest_per_problem_lang">Latest per Problem + Lang</option>
                      <option value="fastest_per_problem">Fastest Accepted per Problem</option>
                      <option value="all_accepted">All Accepted Submissions</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Commit Mode
                    </label>
                    <select
                      disabled={jobBusy}
                      value={settings.commitMode}
                      onChange={(e) => void patchSettings({ commitMode: e.target.value as CommitMode })}
                      className="w-full rounded-lg border px-2.5 py-1.5 text-xs"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <option value="batched">Batched Commits (Recommended)</option>
                      <option value="individual">Individual Commits (Current Date)</option>
                      <option value="backdated">Backdated Individual Commits</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Batch Size
                    </label>
                    <select
                      disabled={jobBusy || settings.commitMode !== 'batched'}
                      value={settings.batchSize}
                      onChange={(e) => void patchSettings({ batchSize: Number(e.target.value) })}
                      className="w-full rounded-lg border px-2.5 py-1.5 text-xs disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <option value={10}>10 problems / commit</option>
                      <option value={25}>25 problems / commit</option>
                      <option value={50}>50 problems / commit</option>
                    </select>
                  </div>
                </div>

                {/* Status & Progress Bar */}
                <div
                  className="rounded-lg border p-3"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">{backfillJob.statusMessage}</span>
                    {backfillJob.items.length > 0 ? (
                      <span className="font-mono-code text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {backfillJob.processedCount}/{backfillJob.items.length} ({progressPct}%)
                      </span>
                    ) : null}
                  </div>
                  {backfillJob.items.length > 0 ? (
                    <div
                      className="mt-2 h-2 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: 'var(--bg-elevated)' }}
                    >
                      <div
                        className="h-full transition-all duration-300"
                        style={{ width: `${progressPct}%`, backgroundColor: 'var(--accent-emerald)' }}
                      />
                    </div>
                  ) : null}
                  {backfillJob.lastError ? (
                    <p className="mt-2 text-xs" style={{ color: 'var(--accent-rose)' }}>
                      {backfillJob.lastError}
                    </p>
                  ) : null}
                </div>

                {/* Dry Run Summary Metrics */}
                {backfillJob.scanSummary ? (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {[
                      { label: 'Solved on LC', value: backfillJob.scanSummary.totalSolvedProblems },
                      { label: 'After Dedupe', value: backfillJob.scanSummary.afterDeduplication },
                      { label: 'Already in Repo', value: backfillJob.scanSummary.alreadyInRepo },
                      {
                        label: 'To Upload',
                        value: backfillJob.scanSummary.toUploadCount,
                        accent: 'var(--accent-emerald)',
                      },
                    ].map((tile) => (
                      <div
                        key={tile.label}
                        className="rounded-lg border px-3 py-2"
                        style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                      >
                        <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {tile.label}
                        </div>
                        <div
                          className="font-mono-code text-lg font-bold"
                          style={{ color: tile.accent ?? 'var(--text-primary)' }}
                        >
                          {tile.value}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>

            {/* Queue Table */}
            {backfillJob.items.length > 0 ? (
              <div
                className="overflow-hidden rounded-xl border"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div
                  className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <span className="text-xs font-semibold">Backfill Queue ({filteredQueue.length})</span>
                  <div className="flex gap-1.5 text-[11px]">
                    {(['all', 'pending', 'synced', 'failed'] as const).map((status) => (
                      <button
                        key={status}
                        type="button"
                        onClick={() => setQueueFilter(status)}
                        className="rounded-md border px-2.5 py-1 font-medium capitalize"
                        style={{
                          borderColor:
                            queueFilter === status ? 'var(--accent-emerald)' : 'var(--border-subtle)',
                          backgroundColor:
                            queueFilter === status ? 'var(--bg-elevated)' : 'var(--bg-canvas)',
                        }}
                      >
                        {status}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="max-h-96 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead
                      className="sticky top-0 border-b text-[11px]"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <tr>
                        <th className="px-4 py-2">Problem</th>
                        <th className="px-3 py-2">Difficulty</th>
                        <th className="px-3 py-2">Lang</th>
                        <th className="px-3 py-2">Target Path</th>
                        <th className="px-4 py-2 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                      {filteredQueue.slice(0, 200).map((item) => {
                        const diffColor =
                          item.difficulty === 'Easy'
                            ? 'var(--accent-emerald)'
                            : item.difficulty === 'Medium'
                              ? 'var(--accent-amber)'
                              : 'var(--accent-rose)';
                        const diffBg =
                          item.difficulty === 'Easy'
                            ? 'var(--badge-easy-bg)'
                            : item.difficulty === 'Medium'
                              ? 'var(--badge-med-bg)'
                              : 'var(--badge-hard-bg)';
                        return (
                          <tr
                            key={item.submissionId}
                            className="gls-row-hover"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          >
                            <td className="px-4 py-2.5 font-medium">
                              {item.questionFrontendId}. {item.title}
                            </td>
                            <td className="px-3 py-2.5">
                              <span
                                className="rounded px-1.5 py-0.5 text-[11px] font-semibold"
                                style={{ backgroundColor: diffBg, color: diffColor }}
                              >
                                {item.difficulty}
                              </span>
                            </td>
                            <td className="font-mono-code px-3 py-2.5">
                              <span
                                className="rounded px-1.5 py-0.5 text-[11px]"
                                style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                              >
                                {item.lang}
                              </span>
                            </td>
                            <td className="font-mono-code px-3 py-2.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                              {item.codePath}
                            </td>
                            <td className="px-4 py-2 text-right">
                              {item.status === 'synced' && item.commitUrl ? (
                                <a
                                  href={item.commitUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-semibold"
                                  style={{ color: 'var(--accent-emerald)' }}
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" /> Synced ↗
                                </a>
                              ) : item.status === 'failed' ? (
                                <span
                                  className="text-[11px]"
                                  style={{ color: 'var(--accent-rose)' }}
                                  title={item.error}
                                >
                                  Failed: {item.error?.slice(0, 32)}
                                </span>
                              ) : (
                                <span className="capitalize" style={{ color: 'var(--text-secondary)' }}>
                                  {item.status}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* TAB 2: SETTINGS */}
        {auth && repo && activeTab === 'settings' ? (
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Folder Organization & Preview */}
            <div className="gls-card space-y-5 rounded-xl border p-6">
              <div>
                <h2 className="text-base font-bold">Repository Folder Organization</h2>
                <p className="mt-1 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  Choose how problem directories and files are organized in GitHub.
                </p>
              </div>

              <div className="space-y-2.5">
                {(
                  [
                    {
                      id: 'numbered',
                      title: 'Numbered Slug Folders (Default)',
                      desc: '0001-two-sum/0001-two-sum.py + README.md',
                    },
                    {
                      id: 'difficulty',
                      title: 'Difficulty-Grouped Folders',
                      desc: 'Easy/0001-two-sum/0001-two-sum.py + README.md',
                    },
                    {
                      id: 'flat',
                      title: 'Flat Difficulty Files',
                      desc: 'Easy/0001-two-sum.py (code files only)',
                    },
                  ] as const
                ).map((opt) => {
                  const selected = settings.folderLayout === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => void patchSettings({ folderLayout: opt.id as FolderLayout })}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition"
                      style={{
                        backgroundColor: selected ? 'var(--bg-elevated)' : 'var(--bg-canvas)',
                        borderColor: selected ? 'var(--accent-emerald)' : 'var(--border-subtle)',
                      }}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {opt.title}
                        </div>
                        <div className="font-mono-code mt-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                          {opt.desc}
                        </div>
                      </div>
                      <span
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border"
                        style={{
                          borderColor: selected ? 'var(--accent-emerald)' : 'var(--border-subtle)',
                          backgroundColor: selected ? 'var(--accent-emerald)' : 'transparent',
                        }}
                      >
                        {selected ? <span className="h-2 w-2 rounded-full bg-white" /> : null}
                      </span>
                    </button>
                  );
                })}
              </div>

              <FolderPreview settings={settings} />

              <div className="space-y-2.5 pt-1">
                {[
                  {
                    key: 'includeProblemReadme',
                    label: 'Generate per-problem README.md',
                    hint: 'Includes performance table, statement, hints, and similar problems',
                    checked: settings.includeProblemReadme,
                  },
                  {
                    key: 'updateRootReadme',
                    label: 'Maintain root README.md progress table',
                    hint: 'Updates Easy/Medium/Hard totals and clickable problem index',
                    checked: settings.updateRootReadme,
                  },
                  {
                    key: 'includeSubmissionHeaderComment',
                    label: 'Prepend header comment inside code files',
                    hint: 'Adds problem link, runtime, and memory summary at top of file',
                    checked: settings.includeSubmissionHeaderComment,
                  },
                ].map((toggle) => (
                  <button
                    key={toggle.key}
                    type="button"
                    role="switch"
                    aria-checked={toggle.checked}
                    onClick={() =>
                      void patchSettings({ [toggle.key]: !toggle.checked } as Partial<SyncSettings>)
                    }
                    className="flex w-full items-center justify-between gap-4 rounded-xl border p-3.5 text-left transition"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div>
                      <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {toggle.label}
                      </div>
                      <div className="mt-0.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {toggle.hint}
                      </div>
                    </div>
                    <span
                      className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors"
                      style={{
                        backgroundColor: toggle.checked ? 'var(--accent-emerald)' : 'var(--border-subtle)',
                      }}
                    >
                      <span
                        className="inline-block h-4 w-4 rounded-full bg-white shadow transition-transform"
                        style={{
                          transform: toggle.checked ? 'translateX(22px)' : 'translateX(4px)',
                        }}
                      />
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Commit Template, Catch-Up Schedule, GitHub & Signature */}
            <div className="space-y-6">
              <div className="gls-card space-y-5 rounded-xl border p-6">
                <div>
                  <h2 className="text-base font-bold">Commit Message & Catch-Up Schedule</h2>
                  <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
                    Customize live commit subjects and background sync timing.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      Commit Subject Template
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setTemplateDraft(DEFAULT_SETTINGS.commitMessageTemplate);
                        void patchSettings({ commitMessageTemplate: DEFAULT_SETTINGS.commitMessageTemplate }).then(() => {
                          setTemplateSaved(true);
                          setTimeout(() => setTemplateSaved(false), 1800);
                        });
                      }}
                      className="text-xs font-semibold hover:underline"
                      style={{ color: 'var(--accent-blue)' }}
                    >
                      Reset Default
                    </button>
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={templateDraft}
                      onChange={(e) => setTemplateDraft(e.target.value)}
                      className="font-mono-code flex-1 rounded-lg border px-3 py-2 text-[13px] outline-none"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void patchSettings({ commitMessageTemplate: templateDraft }).then(() => {
                          setTemplateSaved(true);
                          setTimeout(() => setTemplateSaved(false), 1800);
                        })
                      }
                      className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90"
                      style={{ backgroundColor: 'var(--accent-green)' }}
                    >
                      {templateSaved ? 'Saved ✓' : 'Save'}
                    </button>
                  </div>

                  <div
                    className="rounded-lg border px-3 py-2 text-xs"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      Preview:{' '}
                    </span>
                    <span className="font-mono-code" style={{ color: 'var(--text-primary)' }}>
                      {formatCommitMessage(templateDraft, {
                        id: '0001',
                        title: 'Two Sum',
                        slug: 'two-sum',
                        difficulty: 'Easy',
                        runtime: '2 ms',
                        runtimePct: 98.5,
                        memory: '44.1 MB',
                        memoryPct: 72.1,
                        lang: 'java',
                        langVerbose: 'Java',
                      })}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {['{id}', '{title}', '{difficulty}', '{runtime}', '{runtimePct}', '{memory}', '{memoryPct}', '{lang}'].map(
                      (token) => (
                        <button
                          key={token}
                          type="button"
                          onClick={() => setTemplateDraft((prev) => `${prev} ${token}`.trim())}
                          className="font-mono-code rounded-md border px-2 py-1 text-xs font-medium transition hover:opacity-80"
                          style={{
                            backgroundColor: 'var(--bg-canvas)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {token}
                        </button>
                      )
                    )}
                  </div>
                </div>

                <div className="space-y-2 border-t pt-4" style={{ borderColor: 'var(--border-subtle)' }}>
                  <label className="block text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Automatic Background Catch-Up Check
                  </label>
                  <div className="flex items-center gap-2.5">
                    <select
                      value={settings.catchUpIntervalMinutes}
                      onChange={(e) => void patchSettings({ catchUpIntervalMinutes: Number(e.target.value) })}
                      className="flex-1 rounded-lg border px-3 py-2 text-sm"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <option value={0}>Off (Live browser sync only)</option>
                      <option value={15}>Every 15 minutes</option>
                      <option value={30}>Every 30 minutes (Recommended)</option>
                      <option value={60}>Every 60 minutes</option>
                    </select>
                    <button
                      type="button"
                      disabled={actionBusy === 'catchup'}
                      onClick={() =>
                        void runAction('catchup', async () => {
                          await sendExtensionMessage({ type: 'RUN_CATCHUP_NOW' });
                        })
                      }
                      className="rounded-lg border px-3.5 py-2 text-sm font-semibold transition hover:opacity-85 disabled:opacity-50"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        backgroundColor: 'var(--bg-canvas)',
                      }}
                    >
                      {actionBusy === 'catchup' ? 'Checking...' : 'Run Now'}
                    </button>
                  </div>
                </div>
              </div>

              <div className="gls-card space-y-4 rounded-xl border p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold">GitHub Connection</h2>
                    <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
                      Signed in as <strong>@{auth.user.login}</strong> · Linked to{' '}
                      <code className="font-mono-code font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {repo.fullName}
                      </code>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void runAction('logout', async () => {
                        await sendExtensionMessage({ type: 'LOGOUT_GITHUB' });
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition hover:opacity-85"
                    style={{ borderColor: 'var(--accent-rose)', color: 'var(--accent-rose)' }}
                  >
                    <LogOut className="h-3.5 w-3.5" /> Disconnect
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowRepoSwitcher((v) => !v)}
                  className="rounded-lg border px-3.5 py-2 text-sm font-semibold transition hover:opacity-85"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-canvas)',
                    color: 'var(--accent-blue)',
                  }}
                >
                  {showRepoSwitcher ? 'Hide Repository Switcher' : 'Switch Target Repository'}
                </button>

                {showRepoSwitcher ? (
                  <RepoSelector
                    currentRepo={repo}
                    onSelected={() => {
                      setShowRepoSwitcher(false);
                      void refresh();
                    }}
                  />
                ) : null}
              </div>

              {/* Creator Signature Card */}
              <div className="gls-card flex flex-wrap items-center justify-between gap-3 rounded-xl border px-5 py-4">
                <div className="flex items-center gap-3">
                  <BrandLogo size={28} />
                  <div>
                    <div className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                      GitoLeetSync v1.0.0
                    </div>
                    <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Built by <strong>Pratik Das</strong> · MIT Open Source
                    </div>
                  </div>
                </div>
                <a
                  href="https://github.com/PratikDas-VTU/GitoLeetSync"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition hover:opacity-85"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-canvas)',
                    color: 'var(--accent-blue)',
                  }}
                >
                  Open Source Repo <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          </div>
        ) : null}

        {/* TAB 3: SYNCED LIBRARY */}
        {auth && repo && activeTab === 'library' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-1 items-center gap-2">
                <div className="relative max-w-xs flex-1">
                  <Search
                    className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5"
                    style={{ color: 'var(--text-muted)' }}
                  />
                  <input
                    type="text"
                    value={libraryQuery}
                    onChange={(e) => setLibraryQuery(e.target.value)}
                    placeholder="Search problem, #id, language..."
                    className="w-full rounded-lg border py-1.5 pr-3 pl-8 text-xs outline-none"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
                {(['All', 'Easy', 'Medium', 'Hard'] as const).map((diff) => (
                  <button
                    key={diff}
                    type="button"
                    onClick={() => setLibraryDiff(diff)}
                    className="rounded-lg border px-2.5 py-1.5 text-xs font-medium"
                    style={{
                      borderColor: libraryDiff === diff ? 'var(--accent-emerald)' : 'var(--border-subtle)',
                      backgroundColor: libraryDiff === diff ? 'var(--bg-elevated)' : 'var(--bg-surface)',
                    }}
                  >
                    {diff}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={actionBusy === 'reindex'}
                  onClick={() =>
                    void runAction('reindex', async () => {
                      await sendExtensionMessage({ type: 'REINDEX_REPO' });
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium"
                  style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface)' }}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${actionBusy === 'reindex' ? 'animate-spin' : ''}`} />
                  Re-index GitHub Repo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm('Reset local sync cache? Your GitHub repository files will NOT be deleted.')) {
                      void runAction('reset', async () => {
                        await sendExtensionMessage({ type: 'RESET_LOCAL_CACHE' });
                      });
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium"
                  style={{ borderColor: 'var(--accent-rose)', color: 'var(--accent-rose)' }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Reset Cache
                </button>
              </div>
            </div>

            <div
              className="overflow-hidden rounded-xl border"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <table className="w-full text-left text-xs">
                <thead
                  className="border-b text-[11px]"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <tr>
                    <th className="px-4 py-2.5">Problem</th>
                    <th className="px-3 py-2.5">Difficulty</th>
                    <th className="px-3 py-2.5">Lang</th>
                    <th className="px-3 py-2.5">Runtime</th>
                    <th className="px-3 py-2.5">Memory</th>
                    <th className="px-3 py-2.5">Solved</th>
                    <th className="px-4 py-2.5">Repository File</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {syncEntries.map((entry) => {
                    const diffColor =
                      entry.difficulty === 'Easy'
                        ? 'var(--accent-emerald)'
                        : entry.difficulty === 'Medium'
                          ? 'var(--accent-amber)'
                          : 'var(--accent-rose)';
                    const diffBg =
                      entry.difficulty === 'Easy'
                        ? 'var(--badge-easy-bg)'
                        : entry.difficulty === 'Medium'
                          ? 'var(--badge-med-bg)'
                          : 'var(--badge-hard-bg)';
                    const fileHref = `https://github.com/${repo.owner}/${repo.name}/blob/${encodeURIComponent(repo.defaultBranch)}/${entry.codePath}`;
                    const solvedDate =
                      entry.timestamp > 0
                        ? new Date(entry.timestamp * 1000).toLocaleDateString()
                        : 'Indexed';
                    return (
                      <tr
                        key={entry.key}
                        className="gls-row-hover"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <td className="px-4 py-2.5 font-medium">
                          {entry.questionFrontendId}. {entry.title}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className="rounded px-1.5 py-0.5 text-[11px] font-semibold"
                            style={{ backgroundColor: diffBg, color: diffColor }}
                          >
                            {entry.difficulty}
                          </span>
                        </td>
                        <td className="font-mono-code px-3 py-2.5">
                          <span
                            className="rounded px-1.5 py-0.5 text-[11px]"
                            style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                          >
                            {entry.lang}
                          </span>
                        </td>
                        <td className="font-mono-code px-3 py-2.5" style={{ color: 'var(--text-secondary)' }}>
                          {entry.runtime}
                        </td>
                        <td className="font-mono-code px-3 py-2.5" style={{ color: 'var(--text-secondary)' }}>
                          {entry.memory || 'N/A'}
                        </td>
                        <td className="px-3 py-2.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {solvedDate}
                        </td>
                        <td className="font-mono-code px-4 py-2.5 text-[11px]">
                          <a
                            href={fileHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:underline"
                            style={{ color: 'var(--accent-blue)' }}
                          >
                            {entry.codePath} ↗
                          </a>
                        </td>
                      </tr>
                    );
                  })}
                  {syncEntries.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                        No synced entries found. Run a Historical Backfill or click "Re-index GitHub Repo".
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </main>

      <footer
        className="mt-8 border-t py-4 text-center text-xs"
        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
      >
        GitoLeetSync · Crafted by{' '}
        <a
          href="https://github.com/PratikDas-VTU"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold hover:underline"
          style={{ color: 'var(--text-secondary)' }}
        >
          Pratik Das (@PratikDas-VTU)
        </a>
      </footer>
    </div>
  );
}
