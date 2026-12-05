import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  FolderGit2,
  History,
  Loader2,
  Moon,
  RefreshCw,
  Settings,
  Sun,
} from 'lucide-react';
import { sendExtensionMessage, useExtensionState } from '../lib/messaging';
import { ActivityList } from '../components/ActivityList';
import { AuthCard } from '../components/AuthCard';
import { BrandLogo } from '../components/BrandLogo';
import { DifficultyStats } from '../components/DifficultyStats';
import { RepoSelector } from '../components/RepoSelector';

function openDashboard(hash = '') {
  const url = chrome.runtime.getURL(`dashboard.html${hash}`);
  chrome.tabs.create({ url });
}

export function PopupApp() {
  const { snapshot, loading, error, refresh } = useExtensionState();
  const [checkingCatchUp, setCheckingCatchUp] = useState(false);
  const [catchUpNote, setCatchUpNote] = useState<string | null>(null);
  const [refreshingLc, setRefreshingLc] = useState(false);
  const [lcError, setLcError] = useState<string | null>(null);
  const didAutoCheckLc = useRef(false);

  useEffect(() => {
    if (!snapshot || didAutoCheckLc.current) return;
    if (!snapshot.leetcodeUser?.isSignedIn) {
      didAutoCheckLc.current = true;
      setRefreshingLc(true);
      void sendExtensionMessage({ type: 'CHECK_LEETCODE_STATUS' })
        .then(() => refresh())
        .catch(() => {})
        .finally(() => setRefreshingLc(false));
    }
  }, [snapshot, refresh]);

  if (loading || !snapshot) {
    return (
      <div className="flex h-[500px] w-[380px] items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin" style={{ color: 'var(--accent-emerald)' }} />
      </div>
    );
  }

  const { auth, repo, settings, leetcodeUser, syncIndex, backfillJob, activity } = snapshot;

  async function toggleTheme() {
    const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
    await sendExtensionMessage({ type: 'UPDATE_SETTINGS', settings: { theme: nextTheme } });
    await refresh();
  }

  async function handleRefreshLeetCode() {
    setRefreshingLc(true);
    setLcError(null);
    try {
      const status = await sendExtensionMessage<{ isSignedIn: boolean }>({
        type: 'CHECK_LEETCODE_STATUS',
      });
      if (!status.isSignedIn) {
        setLcError('Not signed in on leetcode.com in this browser profile.');
      }
      await refresh();
    } catch (err) {
      setLcError(err instanceof Error ? err.message : 'Could not verify LeetCode session.');
    } finally {
      setRefreshingLc(false);
    }
  }

  async function handleCatchUpNow() {
    setCheckingCatchUp(true);
    setCatchUpNote(null);
    try {
      const res = await sendExtensionMessage<{ synced: number; checked: number; error?: string }>({
        type: 'RUN_CATCHUP_NOW',
      });
      if (res.error) {
        setCatchUpNote(res.error);
      } else if (res.synced > 0) {
        setCatchUpNote(`Synced ${res.synced} missed submission(s).`);
      } else {
        setCatchUpNote('Up to date.');
      }
      await refresh();
    } catch (err) {
      setCatchUpNote(err instanceof Error ? err.message : 'Catch-up check failed');
    } finally {
      setCheckingCatchUp(false);
    }
  }

  const isBackfillActive =
    backfillJob.status === 'running' ||
    backfillJob.status === 'scanning' ||
    backfillJob.status === 'cooldown';

  const progressPct =
    backfillJob.items.length > 0
      ? Math.round((backfillJob.processedCount / backfillJob.items.length) * 100)
      : 0;

  return (
    <div className="flex h-[560px] w-[390px] flex-col overflow-hidden">
      {/* Header */}
      <header
        className="flex shrink-0 items-center justify-between border-b px-3.5 py-2.5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2">
          <BrandLogo size={24} />
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="text-sm font-bold leading-tight tracking-tight">GitoLeetSync</h1>
              <span
                className="rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
              >
                by Pratik Das
              </span>
            </div>
            <div className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor: leetcodeUser?.isSignedIn ? 'var(--accent-emerald)' : 'var(--accent-amber)',
                }}
              />
              <span>
                {leetcodeUser?.isSignedIn && leetcodeUser.username
                  ? `LC: @${leetcodeUser.username}`
                  : 'Check LC session'}
              </span>
              <button
                type="button"
                onClick={() => void handleRefreshLeetCode()}
                title="Refresh LeetCode login status"
                className="ml-0.5 hover:opacity-80"
              >
                <RefreshCw className={`h-2.5 w-2.5 ${refreshingLc ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void toggleTheme()}
            className="rounded-lg border p-1.5 hover:opacity-80"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            title="Toggle Dark / Light Theme"
          >
            {settings.theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => openDashboard('#settings')}
            className="rounded-lg border p-1.5 hover:opacity-80"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            title="Settings"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Scrollable Main Content */}
      <main className="flex-1 space-y-2.5 overflow-y-auto p-3.5">
        {error || lcError ? (
          <div
            className="rounded-lg border p-2.5 text-xs"
            style={{
              backgroundColor: 'rgba(239,71,67,0.12)',
              borderColor: 'var(--accent-rose)',
              color: 'var(--accent-rose)',
            }}
          >
            {error ?? lcError}
          </div>
        ) : null}

        {!auth ? (
          <AuthCard defaultClientId={settings.oauthClientId} onAuthenticated={() => void refresh()} />
        ) : !repo ? (
          <div className="space-y-3">
            <div
              className="gls-card flex items-center justify-between rounded-xl border px-3 py-2 text-xs"
            >
              <span>
                Connected as <strong>@{auth.user.login}</strong>
              </span>
              <button
                type="button"
                onClick={() =>
                  void sendExtensionMessage({ type: 'LOGOUT_GITHUB' }).then(() => refresh())
                }
                className="text-[11px] hover:underline"
                style={{ color: 'var(--accent-rose)' }}
              >
                Disconnect
              </button>
            </div>
            <RepoSelector currentRepo={repo} onSelected={() => void refresh()} />
          </div>
        ) : (
          <>
            {/* Active Repo Pill */}
            <div
              className="gls-card flex items-center justify-between rounded-xl border px-3 py-2 text-xs"
            >
              <a
                href={repo.htmlUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-w-0 items-center gap-1.5 font-medium hover:underline"
              >
                <FolderGit2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-emerald)' }} />
                <span className="truncate">{repo.fullName}</span>
                <ArrowUpRight className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
              </a>
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                style={{ backgroundColor: 'var(--badge-easy-bg)', color: 'var(--accent-emerald)' }}
              >
                LIVE SYNC ON
              </span>
            </div>

            {/* Stats */}
            <DifficultyStats syncIndex={syncIndex} leetcodeUser={leetcodeUser} />

            {/* Backfill CTA / Live Progress Banner */}
            <div className="gls-card rounded-xl border p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-amber)' }} />
                  <div>
                    <div className="text-xs font-semibold">
                      {isBackfillActive ? 'Historical Backfill Running' : 'Old Submissions Backfill'}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {isBackfillActive
                        ? backfillJob.statusMessage
                        : 'Import all past accepted solutions in bulk.'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openDashboard('#backfill')}
                  className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white transition hover:opacity-90"
                  style={{ backgroundColor: 'var(--accent-green)' }}
                >
                  {isBackfillActive ? 'View' : 'Sync Studio'}
                </button>
              </div>
              {isBackfillActive && backfillJob.items.length > 0 ? (
                <div className="mt-2.5">
                  <div
                    className="h-1.5 w-full overflow-hidden rounded-full"
                    style={{ backgroundColor: 'var(--bg-elevated)' }}
                  >
                    <div
                      className="h-full transition-all"
                      style={{ width: `${progressPct}%`, backgroundColor: 'var(--accent-emerald)' }}
                    />
                  </div>
                </div>
              ) : null}
            </div>

            {/* Recent Activity */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-0.5">
                <h2 className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Recent Activity
                </h2>
                {catchUpNote ? (
                  <span className="text-[11px]" style={{ color: 'var(--accent-emerald)' }}>
                    {catchUpNote}
                  </span>
                ) : null}
              </div>
              <ActivityList items={activity} maxItems={4} />
            </div>
          </>
        )}
      </main>

      {/* Sticky Footer */}
      {auth && repo ? (
        <footer
          className="flex shrink-0 items-center justify-between border-t px-3.5 py-2.5 text-xs"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={() => openDashboard('#backfill')}
            className="inline-flex items-center gap-1 font-semibold hover:underline"
            style={{ color: 'var(--accent-blue)' }}
          >
            Sync Studio <ArrowUpRight className="h-3 w-3" />
          </button>
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={checkingCatchUp}
              onClick={() => void handleCatchUpNow()}
              className="inline-flex items-center gap-1 font-medium hover:opacity-80 disabled:opacity-50"
              style={{ color: 'var(--text-secondary)' }}
            >
              <RefreshCw className={`h-3 w-3 ${checkingCatchUp ? 'animate-spin' : ''}`} />
              Check Now
            </button>
            <button
              type="button"
              onClick={() => openDashboard('#library')}
              className="font-medium hover:opacity-80"
              style={{ color: 'var(--text-secondary)' }}
            >
              Library
            </button>
          </div>
        </footer>
      ) : null}
    </div>
  );
}
