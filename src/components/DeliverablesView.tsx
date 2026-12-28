import { useEffect, useState } from 'react';
import { Copy, Check, Download, FileCode2 } from 'lucide-react';
import type { DeliverableFile } from '../shared/types.ts';

export function DeliverablesView() {
  const [files, setFiles] = useState<DeliverableFile[]>([]);
  const [selectedId, setSelectedId] = useState<string>('main');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/deliverables')
      .then((res) => {
        if (!res.ok) throw new Error('Unable to load packaging files.');
        return res.json();
      })
      .then((data) => {
        if (!active) return;
        const list: DeliverableFile[] = data.files || [];
        setFiles(list);
        if (list.length > 0 && !list.some((f) => f.id === selectedId)) {
          setSelectedId(list[0].id);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Load error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const currentFile = files.find((f) => f.id === selectedId) || files[0];

  const handleCopy = async (file: DeliverableFile) => {
    try {
      await navigator.clipboard.writeText(file.content);
      setCopiedId(file.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setCopiedId(null);
    }
  };

  const handleDownload = (file: DeliverableFile) => {
    const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.label.includes('/') ? file.label.split('/').pop() || file.label : file.label;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="app-surface border app-border rounded-lg p-5">
      <div className="pb-4 border-b app-border">
        <h2 className="text-base font-semibold app-text">
          Desktop Packaging &amp; Python FastAPI Deliverables
        </h2>
        <p className="text-xs app-text-muted mt-0.5">
          Local FastAPI + SQLite + PyInstaller + Inno Setup 6 installer contract. Strictly preserves{' '}
          <span className="font-mono-num">green_pen_projects.db</span> and the{' '}
          <span className="font-mono-num">uploads/</span> directory across upgrades and uninstalls.
        </p>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm app-text-muted">Loading deliverables...</div>
      ) : error ? (
        <div className="py-12 text-center text-sm text-red-700 dark:text-red-400">{error}</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-4">
          <div className="lg:col-span-4 space-y-2">
            {files.map((file) => {
              const active = currentFile?.id === file.id;
              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => setSelectedId(file.id)}
                  className={`w-full text-left p-3 rounded-md border transition-colors cursor-pointer ${
                    active
                      ? 'brand-tint-bg brand-soft-border'
                      : 'app-border app-surface app-row-hover'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <FileCode2
                      className={`w-4 h-4 shrink-0 ${active ? 'brand-text' : 'app-text-muted'}`}
                    />
                    <span className="font-mono-num text-xs font-semibold app-text truncate">
                      {file.path}
                    </span>
                  </div>
                  <p className="text-xs app-text-secondary mt-1.5 leading-relaxed">
                    {file.description}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-8 flex flex-col border app-border rounded-md overflow-hidden bg-slate-950">
            {currentFile && (
              <>
                <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-slate-900 border-b border-slate-800">
                  <div className="min-w-0">
                    <span className="font-mono-num text-xs font-semibold text-slate-100 block truncate">
                      {currentFile.path}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {currentFile.content.split('\n').length} lines · {currentFile.language}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopy(currentFile)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded bg-slate-800 text-slate-100 hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {copiedId === currentFile.id ? (
                        <>
                          <Check className="w-3.5 h-3.5" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" /> Copy
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownload(currentFile)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded brand-bg brand-bg-hover transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" /> Download
                    </button>
                  </div>
                </div>
                <pre className="p-4 text-xs font-mono-num text-slate-100 overflow-auto max-h-[540px] leading-relaxed">
                  <code>{currentFile.content}</code>
                </pre>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
