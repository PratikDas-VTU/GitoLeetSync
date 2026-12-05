import { AlertCircle, CheckCircle2, ExternalLink } from 'lucide-react';
import type { SyncActivityItem } from '../../shared/types';

export function ActivityList({
  items,
  maxItems = 4,
}: {
  items: SyncActivityItem[];
  maxItems?: number;
}) {
  if (items.length === 0) {
    return (
      <div
        className="gls-card rounded-xl border p-4 text-center text-xs"
        style={{ color: 'var(--text-muted)' }}
      >
        No sync activity yet. Solve a problem on LeetCode or open Sync Studio!
      </div>
    );
  }

  return (
    <div className="gls-card divide-y overflow-hidden rounded-xl border">
      {items.slice(0, maxItems).map((item) => {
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
          <div
            key={item.id}
            className="gls-row-hover flex items-center justify-between gap-2 px-3 py-2 text-xs"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                {item.status === 'failed' ? (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-rose)' }} />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-emerald)' }} />
                )}
                <span className="truncate font-semibold">
                  {item.questionFrontendId}. {item.title}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-5 text-[10px]">
                <span
                  className="rounded px-1.5 py-0.5 font-semibold"
                  style={{ backgroundColor: diffBg, color: diffColor }}
                >
                  {item.difficulty}
                </span>
                <span
                  className="font-mono-code rounded px-1.5 py-0.5"
                  style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                >
                  {item.lang}
                </span>
                <span
                  className="rounded px-1.5 py-0.5 font-semibold uppercase"
                  style={{
                    backgroundColor:
                      item.source === 'live' ? 'var(--badge-blue-bg)' : 'var(--bg-elevated)',
                    color: item.source === 'live' ? 'var(--accent-blue)' : 'var(--text-muted)',
                  }}
                >
                  {item.source}
                </span>
                {item.runtime && item.runtime !== 'N/A' ? (
                  <span className="font-mono-code" style={{ color: 'var(--text-muted)' }}>
                    {item.runtime}
                  </span>
                ) : null}
              </div>
              {item.error ? (
                <p className="mt-0.5 truncate pl-5 text-[11px]" style={{ color: 'var(--accent-rose)' }}>
                  {item.error}
                </p>
              ) : null}
            </div>

            {item.fileUrl || item.commitUrl ? (
              <a
                href={item.fileUrl ?? item.commitUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 rounded-lg border p-1.5 transition hover:opacity-80"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--bg-canvas)',
                  color: 'var(--accent-blue)',
                }}
                title="View on GitHub"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
