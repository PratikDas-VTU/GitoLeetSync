import { FileCode2, FileText, FolderTree } from 'lucide-react';
import { previewFolderTree } from '../../shared/formatters';
import type { SyncSettings } from '../../shared/types';

export function FolderPreview({
  settings,
}: {
  settings: Pick<SyncSettings, 'folderLayout' | 'includeProblemReadme' | 'updateRootReadme'>;
}) {
  const samplePaths = previewFolderTree(settings);

  return (
    <div
      className="rounded-xl border p-4"
      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
    >
      <div
        className="mb-2.5 flex items-center gap-2 text-sm font-semibold"
        style={{ color: 'var(--text-primary)' }}
      >
        <FolderTree className="h-4 w-4" style={{ color: 'var(--accent-emerald)' }} />
        Live Repository Structure Preview
      </div>
      <div className="font-mono-code space-y-1.5 text-[13px] leading-relaxed">
        <div style={{ color: 'var(--text-muted)' }}>repo-root/</div>
        {settings.updateRootReadme ? (
          <div className="flex items-center gap-2 pl-4">
            <FileText className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-blue)' }} />
            <span style={{ color: 'var(--text-primary)' }}>README.md</span>
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              (progress table)
            </span>
          </div>
        ) : null}
        {samplePaths.map((p) => {
          const isCode = !p.endsWith('README.md');
          return (
            <div key={p} className="flex items-center gap-2 pl-4">
              {isCode ? (
                <FileCode2 className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-emerald)' }} />
              ) : (
                <FileText className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-amber)' }} />
              )}
              <span style={{ color: 'var(--text-primary)' }}>{p}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
