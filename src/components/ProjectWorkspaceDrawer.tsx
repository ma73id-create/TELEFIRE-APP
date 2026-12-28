import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  X,
  Upload,
  Download,
  Trash2,
  FileText,
  Image as ImageIcon,
  Layers,
  ArrowUpRight,
  AlertCircle,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import {
  BRAND_IDENTITIES,
  type ProjectAttachment,
  type ProjectRecord,
} from '../shared/types.ts';
import {
  ALLOWED_ATTACHMENT_ACCEPT,
  MAX_ATTACHMENT_BYTES,
  formatFileSize,
  inferProjectBrand,
  isAllowedAttachmentFilename,
} from '../shared/sync.ts';
import { BrandMark } from './BrandMark.tsx';

interface ProjectWorkspaceDrawerProps {
  project: ProjectRecord | null;
  onClose: () => void;
  onLoadToCalculator: (project: ProjectRecord) => void;
  onAttachmentsChanged: () => void;
}

function fmtNum(val: number | undefined | null, digits = 0): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '--';
  return val.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function FileTypeIcon({ fileType }: { fileType: ProjectAttachment['file_type'] }) {
  if (fileType === 'Image') return <ImageIcon className="w-4 h-4 brand-text shrink-0" />;
  if (fileType === 'CAD Drawing') return <Layers className="w-4 h-4 brand-accent-text shrink-0" />;
  return <FileText className="w-4 h-4 brand-text shrink-0" />;
}

export function ProjectWorkspaceDrawer({
  project,
  onClose,
  onLoadToCalculator,
  onAttachmentsChanged,
}: ProjectWorkspaceDrawerProps) {
  const [attachments, setAttachments] = useState<ProjectAttachment[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const projectCode = project?.project_code || '';
  const projectBrand = project ? inferProjectBrand(project) : 'GP';
  const brandMeta = BRAND_IDENTITIES[projectBrand];

  const loadAttachments = useCallback(async (code: string) => {
    if (!code) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(code)}/attachments`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setFeedback({ text: err.detail || 'Could not load project documents.', isError: true });
        return;
      }
      const data = await res.json();
      setAttachments(Array.isArray(data.attachments) ? data.attachments : []);
    } catch {
      setFeedback({ text: 'Network error loading project documents.', isError: true });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!project) return;
    setFeedback(null);
    setAttachments([]);
    void loadAttachments(project.project_code);
  }, [project, loadAttachments]);

  useEffect(() => {
    if (!project) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [project, onClose]);

  const uploadSingleFile = async (file: File) => {
    if (!project) return;
    setFeedback(null);

    if (!isAllowedAttachmentFilename(file.name)) {
      setFeedback({
        text: 'Unsupported file type. Allowed: .png, .jpg, .jpeg, .webp, .dwf, .dwfx, .pdf',
        isError: true,
      });
      return;
    }
    if (file.size <= 0) {
      setFeedback({ text: 'Selected file is empty.', isError: true });
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setFeedback({
        text: `File exceeds the ${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB upload limit.`,
        isError: true,
      });
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch(
        `/api/projects/${encodeURIComponent(project.project_code)}/attachments`,
        {
          method: 'POST',
          body: formData,
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setFeedback({ text: err.detail || 'Upload failed.', isError: true });
        return;
      }
      const data = await res.json();
      setFeedback({
        text: `Uploaded ${data.attachment?.original_filename || file.name} to ${project.project_code}.`,
        isError: false,
      });
      await loadAttachments(project.project_code);
      onAttachmentsChanged();
    } catch {
      setFeedback({ text: 'Network error while uploading document.', isError: true });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void uploadSingleFile(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void uploadSingleFile(file);
  };

  const handleDelete = async (att: ProjectAttachment) => {
    setDeletingId(att.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/attachments/${encodeURIComponent(att.id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setFeedback({ text: err.detail || 'Unable to delete attachment.', isError: true });
        return;
      }
      setAttachments((prev) => prev.filter((item) => item.id !== att.id));
      setFeedback({ text: `Deleted ${att.original_filename}.`, isError: false });
      onAttachmentsChanged();
    } catch {
      setFeedback({ text: 'Network error deleting attachment.', isError: true });
    } finally {
      setDeletingId(null);
    }
  };

  if (!project) return null;

  const boqTotal = Array.isArray(project.data?.boq)
    ? project.data.boq.reduce((s, item) => s + (Number(item.qty) || 0) * (Number(item.unit_rate) || 0), 0)
    : 0;

  return (
    <div
      data-brand={projectBrand}
      className="no-print fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workspace-drawer-title"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Drawer Panel */}
      <aside className="relative z-10 w-full max-w-3xl h-full app-surface border-l app-border shadow-2xl flex flex-col overflow-hidden">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b-2 brand-border flex items-start justify-between gap-4 app-surface-subtle shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <BrandMark brand={projectBrand} size={36} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs app-text-muted">
                <span className="font-mono-num font-semibold brand-text">{project.project_code}</span>
                <span aria-hidden="true">·</span>
                <span>{brandMeta.name}</span>
              </div>
              <h2
                id="workspace-drawer-title"
                className="text-lg font-bold app-text tracking-tight mt-0.5 truncate"
              >
                {project.name}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close project workspace"
            className="p-2 rounded-md app-text-secondary app-row-hover transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Metadata Section */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b app-border">
              <div>
                <h3 className="text-sm font-semibold app-text">Project Metadata</h3>
                <p className="text-xs app-text-muted mt-0.5">
                  Revision {project.revision || 'Rev 00'} · Status: {project.review_status || 'Saved'} · Updated {project.updated_at}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onLoadToCalculator(project)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md brand-bg brand-bg-hover transition-colors cursor-pointer whitespace-nowrap"
              >
                <ArrowUpRight className="w-3.5 h-3.5" /> Load to Calculator
              </button>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 mt-4 text-xs">
              <div>
                <dt className="app-text-muted font-medium">Client</dt>
                <dd className="app-text font-semibold mt-0.5">{project.client || '-'}</dd>
              </div>
              <div>
                <dt className="app-text-muted font-medium">Consultant / Contractor</dt>
                <dd className="app-text font-semibold mt-0.5">{project.consultant || brandMeta.name}</dd>
              </div>
              <div>
                <dt className="app-text-muted font-medium">Location</dt>
                <dd className="app-text font-semibold mt-0.5">{project.location || '-'}</dd>
              </div>
              <div>
                <dt className="app-text-muted font-medium">Project Code Prefix</dt>
                <dd className="font-mono-num brand-text font-semibold mt-0.5">
                  {brandMeta.prefix} ({projectBrand === 'GP' ? 'Green Pen' : 'Tele Fire'})
                </dd>
              </div>
            </dl>

            {/* Saved Calculation Snapshot */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-4 border-t app-border">
              <div className="app-surface-subtle border app-border rounded-md p-2.5">
                <div className="text-[11px] app-text-muted">Foam Flow Qs</div>
                <div className="font-mono-num text-sm font-semibold app-text mt-0.5">
                  {fmtNum(project.data?.foam_inputs?.solution_flow_lpm)} <span className="text-[11px] font-normal app-text-muted">L/min</span>
                </div>
              </div>
              <div className="app-surface-subtle border app-border rounded-md p-2.5">
                <div className="text-[11px] app-text-muted">Main Pipe</div>
                <div className="font-mono-num text-sm font-semibold app-text mt-0.5">
                  {project.data?.hydraulic_inputs?.pipe_dn || '--'} · {fmtNum(project.data?.hydraulic_inputs?.pipe_length_m)} m
                </div>
              </div>
              <div className="app-surface-subtle border app-border rounded-md p-2.5">
                <div className="text-[11px] app-text-muted">Pump Duty</div>
                <div className="font-mono-num text-sm font-semibold app-text mt-0.5">
                  {fmtNum(project.data?.pump_inputs?.flow_lpm)} @ {fmtNum(project.data?.pump_inputs?.head_m, 1)} m
                </div>
              </div>
              <div className="brand-tint-bg border brand-soft-border rounded-md p-2.5">
                <div className="text-[11px] app-text-secondary">Saved BOQ (AED)</div>
                <div className="font-mono-num text-sm font-semibold brand-text mt-0.5">
                  {fmtNum(boqTotal, 2)}
                </div>
              </div>
            </div>
          </div>

          {/* Scoped Project Documents Section */}
          <div>
            <div className="pb-3 border-b app-border flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold app-text">
                  Project Documents ({attachments.length})
                </h3>
                <p className="text-xs app-text-muted mt-0.5">
                  Strictly scoped to <span className="font-mono-num font-semibold brand-text">{projectCode}</span> · Images (.png, .jpg, .jpeg, .webp), CAD (.dwf, .dwfx), and .pdf (max 25 MB)
                </p>
              </div>
            </div>

            {/* Scoped Upload Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              className={`mt-4 border border-dashed rounded-lg p-5 text-center transition-colors ${
                dragActive
                  ? 'brand-tint-bg brand-border'
                  : 'app-surface-subtle app-border-strong'
              }`}
            >
              <input
                ref={fileInputRef}
                id={`project-doc-upload-${projectCode}`}
                type="file"
                accept={ALLOWED_ATTACHMENT_ACCEPT}
                onChange={handleFileInput}
                className="sr-only"
                aria-label={`Upload document for ${projectCode}`}
              />
              <Upload className="w-5 h-5 brand-text mx-auto" />
              <p className="text-xs app-text-secondary mt-2">
                Drag and drop a drawing, image, or PDF for <span className="font-mono-num font-semibold">{projectCode}</span>, or browse from disk.
              </p>
              <div className="mt-3">
                <label
                  htmlFor={`project-doc-upload-${projectCode}`}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md brand-bg brand-bg-hover transition-colors cursor-pointer ${
                    uploading ? 'opacity-60 pointer-events-none' : ''
                  }`}
                >
                  {uploading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Uploading...
                    </>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5" /> Upload Document
                    </>
                  )}
                </label>
              </div>
            </div>

            {feedback && (
              <div
                role="status"
                className={`mt-3 px-3.5 py-2.5 rounded-md border text-xs flex items-center gap-2 ${
                  feedback.isError
                    ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/70 text-red-800 dark:text-red-200'
                    : 'brand-tint-bg brand-soft-border app-text'
                }`}
              >
                {feedback.isError ? (
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0 brand-text" />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            {/* Attachments Table */}
            <div className="overflow-x-auto mt-4 border app-border rounded-md">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="app-surface-subtle border-b app-border app-text-secondary font-semibold">
                    <th className="py-2.5 px-3 text-left">Filename</th>
                    <th className="py-2.5 px-2.5 text-left whitespace-nowrap">Type</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Size</th>
                    <th className="py-2.5 px-2.5 text-left whitespace-nowrap">Date</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center app-text-muted">
                        Loading documents for {projectCode}...
                      </td>
                    </tr>
                  ) : attachments.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center app-text-muted">
                        No documents attached to {projectCode} yet. Upload CAD drawings (.dwf/.dwfx), images, or PDFs above.
                      </td>
                    </tr>
                  ) : (
                    attachments.map((att) => (
                      <tr key={att.id} className="app-row-hover align-middle">
                        <td className="py-2.5 px-3 max-w-[230px]">
                          <div className="flex items-center gap-2 min-w-0">
                            <FileTypeIcon fileType={att.file_type} />
                            <span
                              className="font-medium app-text truncate"
                              title={att.original_filename}
                            >
                              {att.original_filename}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5 app-text-secondary whitespace-nowrap">
                          {att.file_type}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono-num app-text-secondary whitespace-nowrap">
                          {formatFileSize(att.size_bytes)}
                        </td>
                        <td className="py-2.5 px-2.5 font-mono-num app-text-muted whitespace-nowrap">
                          {att.uploaded_at.slice(0, 10)}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <a
                              href={`/api/attachments/${encodeURIComponent(att.id)}/download`}
                              download={att.original_filename}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border app-border-strong app-text hover:brand-tint-bg transition-colors font-medium"
                              aria-label={`Download ${att.original_filename}`}
                            >
                              <Download className="w-3.5 h-3.5" /> Download
                            </a>
                            <button
                              type="button"
                              onClick={() => void handleDelete(att)}
                              disabled={deletingId === att.id}
                              aria-label={`Delete ${att.original_filename}`}
                              className="inline-flex items-center justify-center p-1.5 rounded border border-red-200 dark:border-red-900/70 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
