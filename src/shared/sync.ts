import type {
  AutoSyncOverrides,
  BoqItem,
  BoqSyncKey,
  FoamInputs,
  FoamResult,
  HydraulicInputs,
  HydraulicResult,
  ProjectRecord,
  PumpInputs,
} from './types.ts';

export const ALLOWED_ATTACHMENT_EXTENSIONS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.dwf',
  '.dwfx',
  '.pdf',
] as const;

export const ALLOWED_ATTACHMENT_ACCEPT = ALLOWED_ATTACHMENT_EXTENSIONS.join(',');
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024; // 25 MB

export function getFileExtension(filename: string): string {
  const clean = (filename || '').trim();
  const idx = clean.lastIndexOf('.');
  if (idx <= 0 || idx === clean.length - 1) return '';
  return clean.slice(idx).toLowerCase();
}

export function isAllowedAttachmentFilename(filename: string): boolean {
  const ext = getFileExtension(filename);
  return (ALLOWED_ATTACHMENT_EXTENSIONS as readonly string[]).includes(ext);
}

export function getAttachmentCategory(ext: string): 'Image' | 'CAD Drawing' | 'PDF Document' {
  const lower = (ext || '').toLowerCase();
  if (lower === '.pdf') return 'PDF Document';
  if (lower === '.dwf' || lower === '.dwfx') return 'CAD Drawing';
  return 'Image';
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function sanitizeDisplayFilename(raw: string): string {
  const base = (raw || 'document')
    .replace(/[/\\]/g, '_')
    .replace(/[\x00-\x1F\x7F"<>|:*?]/g, '')
    .trim();
  return base.slice(0, 180) || 'document';
}

export function inferProjectBrand(project: Pick<ProjectRecord, 'project_code' | 'data'>): 'GP' | 'TEL' {
  if (project.data?.brand === 'TEL') return 'TEL';
  return project.project_code.toUpperCase().startsWith('TEL-') ? 'TEL' : 'GP';
}

export function filterProjectsByBrandAndQuery(
  projects: ProjectRecord[],
  brandFilter: 'ALL' | 'GP' | 'TEL',
  query: string
): ProjectRecord[] {
  const q = (query || '').trim().toLowerCase();
  return projects.filter((p) => {
    const codeUpper = (p.project_code || '').toUpperCase();
    if (brandFilter !== 'ALL' && !codeUpper.startsWith(`${brandFilter}-`)) {
      return false;
    }
    if (!q) return true;
    return (
      codeUpper.toLowerCase().includes(q) ||
      (p.name || '').toLowerCase().includes(q) ||
      (p.client || '').toLowerCase().includes(q) ||
      (p.location || '').toLowerCase().includes(q)
    );
  });
}

export function detectBoqSyncKey(item: BoqItem): BoqSyncKey | undefined {
  if (item.sync_key) return item.sync_key;
  const desc = (item.description || '').toLowerCase();
  const unit = (item.unit || '').trim().toLowerCase();
  if ((desc.includes('pipe') || desc.includes('piping')) && (unit === 'm' || unit === 'lm' || unit === 'mtr')) {
    return 'pipe_length';
  }
  if (desc.includes('foam concentrate') && (unit === 'l' || unit === 'ltr' || unit === 'liters' || unit === 'litres')) {
    return 'foam_concentrate';
  }
  if (desc.includes('fire pump') && (unit === 'set' || unit === 'no.' || unit === 'nos')) {
    return 'pump_set';
  }
  return undefined;
}

export function syncBoqWithEngineering(
  items: BoqItem[],
  params: {
    autoSync: boolean;
    foamResult: FoamResult | null;
    hydInputs: HydraulicInputs;
    hydResult: HydraulicResult | null;
    pumpInputs: PumpInputs;
  }
): BoqItem[] {
  if (!params.autoSync) return items;
  let changed = false;

  const next = items.map((item) => {
    const key = detectBoqSyncKey(item);
    if (!key || item.manual_override) return item;

    if (key === 'pipe_length') {
      const targetQty = Math.max(0, Math.round(params.hydInputs.pipe_length_m * 100) / 100);
      if (item.qty !== targetQty || item.sync_key !== 'pipe_length') {
        changed = true;
        return { ...item, sync_key: 'pipe_length' as const, qty: targetQty };
      }
      return item;
    }

    if (key === 'foam_concentrate' && params.foamResult) {
      const targetQty = Math.max(
        0,
        Math.round(params.foamResult.total_concentrate_with_reserve_l * 10) / 10
      );
      if (item.qty !== targetQty || item.sync_key !== 'foam_concentrate') {
        changed = true;
        return { ...item, sync_key: 'foam_concentrate' as const, qty: targetQty };
      }
      return item;
    }

    if (key === 'pump_set') {
      const updatedDesc = item.description.replace(
        /\(\s*[\d,.]+\s*L\/min\s*@\s*[\d,.]+\s*m\s*\)/i,
        `(${Math.round(params.pumpInputs.flow_lpm).toLocaleString('en-US')} L/min @ ${Math.round(params.pumpInputs.head_m)} m)`
      );
      if (updatedDesc !== item.description || item.sync_key !== 'pump_set') {
        changed = true;
        return { ...item, sync_key: 'pump_set' as const, description: updatedDesc };
      }
      return item;
    }

    return item;
  });

  return changed ? next : items;
}

export function applyAutoSyncInputs(params: {
  autoSync: boolean;
  overrides: AutoSyncOverrides;
  foamInputs: FoamInputs;
  hydInputs: HydraulicInputs;
  hydResult: HydraulicResult | null;
  pumpInputs: PumpInputs;
}): { hydInputs: HydraulicInputs; pumpInputs: PumpInputs } {
  if (!params.autoSync) {
    return { hydInputs: params.hydInputs, pumpInputs: params.pumpInputs };
  }

  const hydFlow = params.overrides.hyd_flow
    ? params.hydInputs.flow_lpm
    : params.foamInputs.solution_flow_lpm;

  const nextHyd: HydraulicInputs =
    hydFlow !== params.hydInputs.flow_lpm
      ? { ...params.hydInputs, flow_lpm: hydFlow }
      : params.hydInputs;

  const pumpFlow = params.overrides.pump_flow
    ? params.pumpInputs.flow_lpm
    : nextHyd.flow_lpm;

  const pumpHead =
    params.overrides.pump_head || !params.hydResult
      ? params.pumpInputs.head_m
      : Math.max(0, Math.round(params.hydResult.total_head_m * 100) / 100);

  const nextPump: PumpInputs =
    pumpFlow !== params.pumpInputs.flow_lpm || pumpHead !== params.pumpInputs.head_m
      ? { ...params.pumpInputs, flow_lpm: pumpFlow, head_m: pumpHead }
      : params.pumpInputs;

  return { hydInputs: nextHyd, pumpInputs: nextPump };
}
