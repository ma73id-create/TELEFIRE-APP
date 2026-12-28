import { FolderOpen, ArrowUpRight, Paperclip } from 'lucide-react';
import type { ProjectRecord } from '../shared/types.ts';
import { inferProjectBrand } from '../shared/sync.ts';

interface SavedProjectsTableProps {
  projects: ProjectRecord[];
  activeProjectCode: string;
  onOpenWorkspace: (project: ProjectRecord) => void;
  onLoadProject: (project: ProjectRecord) => void;
}

export function SavedProjectsTable({
  projects,
  activeProjectCode,
  onOpenWorkspace,
  onLoadProject,
}: SavedProjectsTableProps) {
  return (
    <section
      aria-label="Saved Projects Directory"
      className="no-print app-surface border app-border rounded-lg overflow-hidden"
    >
      <div className="px-4 py-3 border-b app-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-3 app-surface-subtle">
        <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-2.5 min-w-0">
          <h2 className="text-xs font-semibold app-text uppercase tracking-wider whitespace-nowrap shrink-0">
            Saved Projects ({projects.length})
          </h2>
          <span className="text-xs app-text-muted">
            Click a project title or Documents to manage scoped drawings &amp; files
          </span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b app-border app-text-muted font-semibold">
              <th className="py-2 px-4 text-left whitespace-nowrap">Code</th>
              <th className="py-2 px-3 text-left">Project Title</th>
              <th className="py-2 px-3 text-left">Client / Location</th>
              <th className="py-2 px-3 text-left whitespace-nowrap">Rev / Updated</th>
              <th className="py-2 px-3 text-right whitespace-nowrap">Docs</th>
              <th className="py-2 px-4 text-right whitespace-nowrap">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {projects.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 px-4 text-center app-text-muted">
                  No saved projects match your current search or brand filter.
                </td>
              </tr>
            ) : (
              projects.map((p) => {
                const isTel = inferProjectBrand(p) === 'TEL';
                const isLoaded = activeProjectCode.toUpperCase() === p.project_code.toUpperCase();
                return (
                  <tr
                    key={p.id}
                    className={`app-row-hover align-middle ${isLoaded ? 'brand-tint-bg' : ''}`}
                  >
                    <td className="py-2.5 px-4 font-mono-num font-semibold whitespace-nowrap">
                      <span
                        className={
                          isTel
                            ? 'text-[#7f1d1d] dark:text-[#e4b95b]'
                            : 'text-[#14532d] dark:text-[#4ade80]'
                        }
                      >
                        {p.project_code}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 max-w-[300px]">
                      <button
                        type="button"
                        onClick={() => onOpenWorkspace(p)}
                        className="text-left font-semibold app-text hover:underline cursor-pointer truncate block max-w-full"
                        title={`Open ${p.project_code} workspace`}
                      >
                        {p.name}
                      </button>
                    </td>
                    <td className="py-2.5 px-3 app-text-secondary max-w-[260px]">
                      <div className="truncate">{p.client || '-'}</div>
                      <div className="app-text-muted truncate">{p.location || '-'}</div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap app-text-muted font-mono-num">
                      <div className="app-text-secondary font-medium">{p.revision || 'Rev 00'}</div>
                      <div>{p.updated_at.slice(0, 10)}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap app-text-secondary">
                      <span className="inline-flex items-center gap-1 justify-end">
                        <Paperclip className="w-3 h-3 app-text-muted" />
                        {p.attachment_count ?? 0}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onLoadProject(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border app-border-strong app-surface app-text font-medium app-row-hover transition-colors cursor-pointer"
                          aria-label={`Load ${p.project_code} to calculator`}
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" /> Load
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenWorkspace(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded brand-bg brand-bg-hover font-semibold transition-colors cursor-pointer"
                          aria-label={`Documents for ${p.project_code}`}
                        >
                          <FolderOpen className="w-3.5 h-3.5" /> Documents
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
