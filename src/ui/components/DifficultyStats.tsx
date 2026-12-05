import type { LeetCodeUserStatus, SyncIndexEntry } from '../../shared/types';

interface DifficultyStatsProps {
  syncIndex: Record<string, SyncIndexEntry>;
  leetcodeUser: LeetCodeUserStatus | null;
}

export function DifficultyStats({ syncIndex, leetcodeUser }: DifficultyStatsProps) {
  const uniqueProblems = new Map<string, SyncIndexEntry>();
  for (const entry of Object.values(syncIndex)) {
    if (!uniqueProblems.has(entry.titleSlug)) {
      uniqueProblems.set(entry.titleSlug, entry);
    }
  }

  let easy = 0;
  let medium = 0;
  let hard = 0;
  for (const item of uniqueProblems.values()) {
    if (item.difficulty === 'Easy') easy += 1;
    else if (item.difficulty === 'Medium') medium += 1;
    else hard += 1;
  }

  const totalSynced = uniqueProblems.size;
  const rawLcTotal = leetcodeUser?.solvedCounts.all ?? 0;
  const displayLcTotal = rawLcTotal > 0 ? Math.max(rawLcTotal, totalSynced) : 0;
  const syncCoveragePct =
    displayLcTotal > 0 ? Math.min(100, Math.round((totalSynced / displayLcTotal) * 100)) : null;

  const pct = (count: number) => (totalSynced > 0 ? `${(count / totalSynced) * 100}%` : '0%');

  const cards = [
    {
      label: 'Easy',
      synced: easy,
      lcCount:
        (leetcodeUser?.solvedCounts.easy ?? 0) > 0
          ? Math.max(leetcodeUser?.solvedCounts.easy ?? 0, easy)
          : 0,
      color: 'var(--accent-emerald)',
      tint: 'var(--badge-easy-bg)',
    },
    {
      label: 'Medium',
      synced: medium,
      lcCount:
        (leetcodeUser?.solvedCounts.medium ?? 0) > 0
          ? Math.max(leetcodeUser?.solvedCounts.medium ?? 0, medium)
          : 0,
      color: 'var(--accent-amber)',
      tint: 'var(--badge-med-bg)',
    },
    {
      label: 'Hard',
      synced: hard,
      lcCount:
        (leetcodeUser?.solvedCounts.hard ?? 0) > 0
          ? Math.max(leetcodeUser?.solvedCounts.hard ?? 0, hard)
          : 0,
      color: 'var(--accent-rose)',
      tint: 'var(--badge-hard-bg)',
    },
  ];

  return (
    <div className="gls-card rounded-xl border p-3.5">
      <div className="mb-2.5 flex items-start justify-between gap-2">
        <div>
          <span className="text-[11px] font-medium uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
            Synced to GitHub
          </span>
          <div className="mt-0.5 flex items-baseline gap-1.5">
            <span className="font-mono-code text-2xl font-bold leading-none">{totalSynced}</span>
            {displayLcTotal > 0 ? (
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                / {displayLcTotal} solved
              </span>
            ) : (
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                problems
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-col items-end gap-1">
          <span
            className="font-mono-code rounded-full px-2 py-0.5 text-[10px] font-semibold"
            style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
          >
            {Object.keys(syncIndex).length} files
          </span>
          {syncCoveragePct !== null ? (
            <span
              className="font-mono-code text-[10px] font-semibold"
              style={{ color: syncCoveragePct === 100 ? 'var(--accent-emerald)' : 'var(--text-muted)' }}
            >
              {syncCoveragePct}% synced
            </span>
          ) : null}
        </div>
      </div>

      {/* Stacked difficulty distribution bar */}
      <div
        className="mb-3 flex h-2 w-full overflow-hidden rounded-full"
        style={{ backgroundColor: 'var(--bg-elevated)' }}
      >
        <div style={{ width: pct(easy), backgroundColor: 'var(--accent-emerald)' }} />
        <div style={{ width: pct(medium), backgroundColor: 'var(--accent-amber)' }} />
        <div style={{ width: pct(hard), backgroundColor: 'var(--accent-rose)' }} />
      </div>

      <div className="grid grid-cols-3 gap-2">
        {cards.map((c) => (
          <div
            key={c.label}
            className="rounded-lg border px-2.5 py-2"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: c.color }}>
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: c.color, boxShadow: `0 0 0 2px ${c.tint}` }}
              />
              {c.label}
            </div>
            <div className="font-mono-code mt-1 text-sm font-bold">
              {c.synced}
              {c.lcCount > 0 ? (
                <span className="text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                  /{c.lcCount}
                </span>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
