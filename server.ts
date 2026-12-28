import express, { type Request, type Response } from 'express';
import crypto from 'crypto';
import ExcelJS from 'exceljs';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  calculateFoamDemand,
  calculateHydraulicLoss,
  calculatePumpDuty,
  filterReferences,
  getPipeCatalog,
} from './src/shared/engines.ts';
import {
  MAX_ATTACHMENT_BYTES,
  getAttachmentCategory,
  getFileExtension,
  isAllowedAttachmentFilename,
  sanitizeDisplayFilename,
} from './src/shared/sync.ts';
import {
  BRAND_IDENTITIES,
  type BoqItem,
  type BrandKey,
  type DeliverableFile,
  type ProjectAttachment,
  type ProjectRecord,
} from './src/shared/types.ts';

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'green_pen_projects.json');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const ATTACHMENTS_FILE = path.join(DATA_DIR, 'project_attachments.json');

interface StoreShape {
  nextId: number;
  projects: ProjectRecord[];
}

interface StoredAttachment extends ProjectAttachment {
  storage_rel_path: string;
}

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.dwf': 'model/vnd.dwf',
  '.dwfx': 'model/vnd.dwfx',
  '.pdf': 'application/pdf',
};

const SAFE_PROJECT_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{0,63}$/;

function loadAttachments(): StoredAttachment[] {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  if (!fs.existsSync(ATTACHMENTS_FILE)) {
    saveAttachments([]);
    return [];
  }
  try {
    const raw = fs.readFileSync(ATTACHMENTS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAttachments(items: StoredAttachment[]): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpFile = `${ATTACHMENTS_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(items, null, 2), 'utf-8');
  fs.renameSync(tmpFile, ATTACHMENTS_FILE);
}

function toPublicAttachment(item: StoredAttachment): ProjectAttachment {
  return {
    id: item.id,
    project_code: item.project_code,
    original_filename: item.original_filename,
    file_ext: item.file_ext,
    file_type: item.file_type,
    mime_type: item.mime_type,
    size_bytes: item.size_bytes,
    uploaded_at: item.uploaded_at,
  };
}

function resolveConfinedUploadPath(relPath: string): string | null {
  const base = path.resolve(UPLOADS_DIR);
  const target = path.resolve(base, relPath);
  if (!target.startsWith(base + path.sep)) {
    return null;
  }
  return target;
}

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_ATTACHMENT_BYTES,
    files: 1,
  },
});

function nowUtc(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function sanitizeFilename(raw: string, fallback: string): string {
  const cleaned = (raw || '').trim().replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
  return cleaned || fallback;
}

function getBrand(brandInput: unknown) {
  const key = String(brandInput || 'GP').trim().toUpperCase();
  return key.startsWith('TEL') ? BRAND_IDENTITIES.TEL : BRAND_IDENTITIES.GP;
}

function buildSeedProjects(): StoreShape {
  const stamp = nowUtc();
  return {
    nextId: 3,
    projects: [
      {
        id: 1,
        project_code: 'GP-2026-001',
        name: 'Jebel Ali Fuel Tank Farm Foam System',
        client: 'Emirates Logistics & Storage Co.',
        consultant: BRAND_IDENTITIES.GP.name,
        location: 'Jebel Ali Industrial Area, Dubai, UAE',
        revision: 'Rev 01',
        review_status: 'Civil Defence Review',
        updated_at: stamp,
        data: {
          brand: 'GP',
          foam_inputs: {
            solution_flow_lpm: 2400,
            concentration_pct: 3,
            duration_min: 55,
            reserve_pct: 100,
          },
          hydraulic_inputs: {
            flow_lpm: 2400,
            pipe_length_m: 120,
            method: 'Darcy-Weisbach',
            pipe_dn: 'DN150',
            c_factor: 120,
            minor_loss_k: 8.5,
            elevation_m: 11.5,
            is_foam_fluid: true,
          },
          pump_inputs: {
            flow_lpm: 2400,
            head_m: 92,
            efficiency: 0.74,
          },
          boq: [
            {
              id: 'gp-1',
              description: 'Balanced Pressure Foam Proportioning Skid (DN150, 3% AR-AFFF)',
              unit: 'Set',
              qty: 1,
              unit_rate: 64500,
              notes: 'UL/FM listed, stainless internals',
            },
            {
              id: 'gp-2',
              description: 'Vertical Foam Bladder Tank 4,500 L incl. AR-AFFF 3% Concentrate',
              unit: 'No.',
              qty: 2,
              unit_rate: 78000,
              notes: '100% reserve per NFPA 11',
            },
            {
              id: 'gp-3',
              description: 'Carbon Steel Pipe Sch 40 DN150 incl. grooved fittings & supports',
              unit: 'm',
              qty: 120,
              unit_rate: 425,
              notes: 'ASTM A53 Gr.B epoxy coated',
            },
            {
              id: 'gp-4',
              description: 'Electric Fire Pump Set (2,400 L/min @ 92 m) incl. controller',
              unit: 'Set',
              qty: 1,
              unit_rate: 148000,
              notes: 'NFPA 20 compliant',
            },
          ],
        },
      },
      {
        id: 2,
        project_code: 'TEL-2026-001',
        name: 'Hamriyah Chemical Warehouse Deluge & Foam',
        client: 'Gulf Specialty Chemicals L.L.C.',
        consultant: BRAND_IDENTITIES.TEL.name,
        location: 'Hamriyah Free Zone, Sharjah, UAE',
        revision: 'Rev 00',
        review_status: 'Tender Submission',
        updated_at: stamp,
        data: {
          brand: 'TEL',
          foam_inputs: {
            solution_flow_lpm: 1650,
            concentration_pct: 3,
            duration_min: 30,
            reserve_pct: 100,
          },
          hydraulic_inputs: {
            flow_lpm: 1650,
            pipe_length_m: 85,
            method: 'Hazen-Williams',
            pipe_dn: 'DN100',
            c_factor: 120,
            minor_loss_k: 6.5,
            elevation_m: 8.0,
            is_foam_fluid: true,
          },
          pump_inputs: {
            flow_lpm: 1650,
            head_m: 78,
            efficiency: 0.72,
          },
          boq: [
            {
              id: 'tel-1',
              description: 'Deluge Valve Station DN100 incl. hydraulic trim & alarm panel',
              unit: 'Set',
              qty: 1,
              unit_rate: 31500,
              notes: 'UL/FM approved',
            },
            {
              id: 'tel-2',
              description: 'Foam Concentrate Tank 1,600 L incl. first fill & reserve drums',
              unit: 'No.',
              qty: 2,
              unit_rate: 44000,
              notes: 'AFFF 3% C6 compliant',
            },
            {
              id: 'tel-3',
              description: 'Black Steel Pipe Sch 40 DN100 incl. hangers & testing',
              unit: 'm',
              qty: 85,
              unit_rate: 310,
              notes: 'Hydrotest at 1.5x working',
            },
          ],
        },
      },
    ],
  };
}

function deduplicateProjects(store: StoreShape): StoreShape {
  const byCode = new Map<string, ProjectRecord>();
  for (const p of store.projects) {
    const code = String(p.project_code || '').trim().toUpperCase();
    if (!code) continue;
    const normalized = { ...p, project_code: code, name: String(p.name || '').trim() };
    const existing = byCode.get(code);
    if (!existing || normalized.id > existing.id) {
      byCode.set(code, normalized);
    }
  }
  const deduped = Array.from(byCode.values()).sort((a, b) =>
    b.updated_at.localeCompare(a.updated_at) || b.id - a.id
  );
  const maxId = deduped.reduce((m, p) => Math.max(m, p.id), 0);
  return {
    nextId: Math.max(store.nextId || 1, maxId + 1),
    projects: deduped,
  };
}

function loadStore(): StoreShape {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    const seed = buildSeedProjects();
    saveStore(seed);
    return seed;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as StoreShape;
    if (!Array.isArray(parsed.projects)) {
      throw new Error('Malformed store');
    }
    const clean = deduplicateProjects(parsed);
    if (clean.projects.length !== parsed.projects.length) {
      saveStore(clean);
    }
    return clean;
  } catch {
    const seed = buildSeedProjects();
    saveStore(seed);
    return seed;
  }
}

function saveStore(store: StoreShape): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tmpFile, DB_FILE);
}

// Strict allowlist of packaging deliverable files
const DELIVERABLE_MANIFEST: Array<{
  id: string;
  relPath: string;
  label: string;
  language: string;
  description: string;
}> = [
  {
    id: 'engines',
    relPath: 'backend/app/engines.py',
    label: 'engines.py',
    language: 'python',
    description: 'Foam Demand, Hazen-Williams / Darcy-Weisbach Hydraulics, Pump Duty, and NFPA/UAE FLS Catalog.',
  },
  {
    id: 'main',
    relPath: 'backend/app/main.py',
    label: 'main.py',
    language: 'python',
    description: 'FastAPI server with SQLite UNIQUE index upsert, project_attachments APIs, favicon 204, OpenPyXL formula exports, and StaticFiles mounted last.',
  },
  {
    id: 'web_index',
    relPath: 'web/index.html',
    label: 'web/index.html',
    language: 'html',
    description: 'Standalone single-file responsive HTML5 / CSS3 / Vanilla JS frontend with print-friendly @media print CSS.',
  },
  {
    id: 'inno',
    relPath: 'packaging/GPFIRE_Setup.iss',
    label: 'GPFIRE_Setup.iss',
    language: 'ini',
    description: 'Inno Setup 6 installer script preserving green_pen_projects.db and uploads/ directory (onlyifdoesntexist uninsneveruninstall).',
  },
  {
    id: 'ps1',
    relPath: 'packaging/build_gpfire.ps1',
    label: 'build_gpfire.ps1',
    language: 'powershell',
    description: 'PowerShell commands to compile GPFIRE.exe via PyInstaller (--onefile) and build the Inno Setup installer.',
  },
];

function applyBrandHeader(
  ws: ExcelJS.Worksheet,
  brandKey: BrandKey,
  title: string,
  metaRows: Array<[string, string]>
): number {
  const brand = getBrand(brandKey);
  const primaryArgb = 'FF' + brand.hexPrimary.replace('#', '');
  const tintArgb = 'FF' + brand.hexTint.replace('#', '');
  const borderColor = { argb: 'FFCBD5E1' };
  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: borderColor },
    left: { style: 'thin', color: borderColor },
    bottom: { style: 'thin', color: borderColor },
    right: { style: 'thin', color: borderColor },
  };

  ws.mergeCells('A1:G1');
  const brandCell = ws.getCell('A1');
  brandCell.value = brand.name;
  brandCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  brandCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: primaryArgb } };
  brandCell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  ws.getRow(1).height = 28;

  ws.mergeCells('A2:G2');
  const titleCell = ws.getCell('A2');
  titleCell.value = `GPFIRE v3.0 — ${title}`;
  titleCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: primaryArgb } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: tintArgb } };
  titleCell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  ws.getRow(2).height = 20;

  let rowIdx = 4;
  for (const [label, value] of metaRows) {
    const lblCell = ws.getCell(rowIdx, 1);
    lblCell.value = label;
    lblCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF334155' } };
    ws.mergeCells(rowIdx, 2, rowIdx, 7);
    const valCell = ws.getCell(rowIdx, 2);
    valCell.value = value;
    valCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
    for (let c = 1; c <= 7; c++) {
      ws.getCell(rowIdx, c).border = thinBorder;
    }
    rowIdx++;
  }

  return rowIdx + 1;
}

function populateBoqSheet(
  ws: ExcelJS.Worksheet,
  payload: {
    brand: BrandKey;
    project_code: string;
    project_name: string;
    client?: string;
    consultant?: string;
    location?: string;
    revision?: string;
    items: BoqItem[];
  }
) {
  const brand = getBrand(payload.brand);
  const primaryArgb = 'FF' + brand.hexPrimary.replace('#', '');
  const tintArgb = 'FF' + brand.hexTint.replace('#', '');
  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };

  const startRow = applyBrandHeader(ws, brand.key, 'Bill of Quantities (BOQ — AED)', [
    ['Project Code', payload.project_code],
    ['Project Name', payload.project_name],
    ['Client', payload.client || '-'],
    ['Consultant / Contractor', payload.consultant || brand.name],
    ['Location / Revision', `${payload.location || '-'}  |  ${payload.revision || 'Rev 00'}`],
    ['Generated On', nowUtc()],
  ]);

  const widths = [6, 44, 10, 12, 18, 18, 28];
  widths.forEach((w, idx) => {
    ws.getColumn(idx + 1).width = w;
  });

  const headers = ['#', 'Description', 'Unit', 'Qty', 'Unit Rate (AED)', 'Total (AED)', 'Notes'];
  headers.forEach((text, i) => {
    const col = i + 1;
    const cell = ws.getCell(startRow, col);
    cell.value = text;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: primaryArgb } };
    cell.alignment = {
      horizontal: col === 1 || col === 3 ? 'center' : col >= 4 && col <= 6 ? 'right' : 'left',
      vertical: 'middle',
      wrapText: true,
    };
    cell.border = thinBorder;
  });
  ws.getRow(startRow).height = 24;

  const items = payload.items.length > 0 ? payload.items : [{ id: 'empty', description: '', unit: 'No.', qty: 0, unit_rate: 0, notes: '' }];
  const firstDataRow = startRow + 1;

  items.forEach((item, idx) => {
    const r = firstDataRow + idx;
    const qty = Number(item.qty) || 0;
    const rate = Number(item.unit_rate) || 0;

    ws.getCell(r, 1).value = idx + 1;
    ws.getCell(r, 2).value = String(item.description || '');
    ws.getCell(r, 3).value = String(item.unit || 'No.');
    ws.getCell(r, 4).value = qty;
    ws.getCell(r, 5).value = rate;
    ws.getCell(r, 6).value = { formula: `D${r}*E${r}`, result: qty * rate };
    ws.getCell(r, 7).value = String(item.notes || '');

    ws.getCell(r, 1).alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getCell(r, 2).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    ws.getCell(r, 3).alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getCell(r, 4).alignment = { horizontal: 'right', vertical: 'middle' };
    ws.getCell(r, 5).alignment = { horizontal: 'right', vertical: 'middle' };
    ws.getCell(r, 6).alignment = { horizontal: 'right', vertical: 'middle' };
    ws.getCell(r, 7).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

    ws.getCell(r, 4).numFmt = '#,##0.00';
    ws.getCell(r, 5).numFmt = '#,##0.00';
    ws.getCell(r, 6).numFmt = '#,##0.00';

    for (let c = 1; c <= 7; c++) {
      const cell = ws.getCell(r, c);
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      cell.border = thinBorder;
    }
    ws.getRow(r).height = 20;
  });

  const lastDataRow = firstDataRow + items.length - 1;
  const totalRow = lastDataRow + 1;
  const sumResult = items.reduce((s, i) => s + (Number(i.qty) || 0) * (Number(i.unit_rate) || 0), 0);

  ws.mergeCells(totalRow, 1, totalRow, 5);
  const grandLbl = ws.getCell(totalRow, 1);
  grandLbl.value = 'GRAND TOTAL (AED)';
  grandLbl.font = { name: 'Calibri', size: 11, bold: true, color: { argb: primaryArgb } };
  grandLbl.alignment = { horizontal: 'right', vertical: 'middle' };
  grandLbl.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: tintArgb } };

  const grandVal = ws.getCell(totalRow, 6);
  grandVal.value = { formula: `SUM(F${firstDataRow}:F${lastDataRow})`, result: sumResult };
  grandVal.font = { name: 'Calibri', size: 11, bold: true, color: { argb: primaryArgb } };
  grandVal.numFmt = '#,##0.00';
  grandVal.alignment = { horizontal: 'right', vertical: 'middle' };
  grandVal.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: tintArgb } };

  const noteCell = ws.getCell(totalRow, 7);
  noteCell.value = 'Excl. VAT unless noted';
  noteCell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF475569' } };
  noteCell.alignment = { horizontal: 'left', vertical: 'middle' };
  noteCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: tintArgb } };

  for (let c = 1; c <= 7; c++) {
    ws.getCell(totalRow, c).border = thinBorder;
  }
  ws.getRow(totalRow).height = 24;

  ws.pageSetup = {
    orientation: 'landscape',
    paperSize: 9,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };
}

function populateSummarySheet(
  ws: ExcelJS.Worksheet,
  payload: {
    brand: BrandKey;
    project_code: string;
    project_name: string;
    client?: string;
    consultant?: string;
    location?: string;
    revision?: string;
    foam?: Record<string, unknown>;
    hydraulic?: Record<string, unknown>;
    pump?: Record<string, unknown>;
  }
) {
  const brand = getBrand(payload.brand);
  const primaryArgb = 'FF' + brand.hexPrimary.replace('#', '');
  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };

  let rowIdx = applyBrandHeader(ws, brand.key, 'Consolidated Engineering Results Summary', [
    ['Project Code', payload.project_code],
    ['Project Name', payload.project_name],
    ['Client', payload.client || '-'],
    ['Consultant / Contractor', payload.consultant || brand.name],
    ['Location / Revision', `${payload.location || '-'}  |  ${payload.revision || 'Rev 00'}`],
    ['Generated On', nowUtc()],
  ]);

  [26, 22, 14, 14, 24, 24, 24].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  const writeSection = (title: string, rows: Array<[string, string | number, string, string]>) => {
    ws.mergeCells(rowIdx, 1, rowIdx, 7);
    const hdr = ws.getCell(rowIdx, 1);
    hdr.value = title;
    hdr.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    hdr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: primaryArgb } };
    hdr.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    ws.getRow(rowIdx).height = 22;
    rowIdx++;

    for (const [param, val, unit, note] of rows) {
      ws.getCell(rowIdx, 1).value = param;
      ws.getCell(rowIdx, 1).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF334155' } };
      ws.mergeCells(rowIdx, 2, rowIdx, 3);
      const valCell = ws.getCell(rowIdx, 2);
      valCell.value = val;
      valCell.alignment = { horizontal: 'right', vertical: 'middle' };
      ws.getCell(rowIdx, 4).value = unit;
      ws.getCell(rowIdx, 4).alignment = { horizontal: 'center', vertical: 'middle' };
      ws.mergeCells(rowIdx, 5, rowIdx, 7);
      ws.getCell(rowIdx, 5).value = note;
      ws.getCell(rowIdx, 5).font = { name: 'Calibri', size: 9, color: { argb: 'FF475569' } };
      for (let c = 1; c <= 7; c++) {
        ws.getCell(rowIdx, c).border = thinBorder;
      }
      rowIdx++;
    }
    rowIdx++;
  };

  const foam = payload.foam || {};
  const hyd = payload.hydraulic || {};
  const pump = payload.pump || {};

  writeSection('Phase 2 — Foam Demand (NFPA 11)', [
    ['Solution Flow Qs', String(foam.solution_flow_lpm ?? '-'), 'L/min', 'Design discharge rate'],
    ['Concentration', String(foam.concentration_pct ?? '-'), '%', 'Proportioning ratio'],
    ['Duration', String(foam.duration_min ?? '-'), 'min', 'Discharge duration'],
    ['Reserve Factor', String(foam.reserve_pct ?? '-'), '%', 'Concentrate reserve'],
    ['Concentrate Required', String(foam.concentrate_required_l ?? '-'), 'L', 'Primary discharge'],
    ['Water Required', String(foam.water_required_l ?? '-'), 'L', 'Primary solution water'],
    ['Concentrate w/ Reserve', String(foam.total_concentrate_with_reserve_l ?? '-'), 'L', 'Primary + reserve'],
    ['Total Volume w/ Reserve', String(foam.total_with_reserve_l ?? '-'), 'L', 'Combined total'],
  ]);

  writeSection('Phase 3 & 5 — Hydraulic Loss', [
    ['Calculation Method', String(hyd.method ?? '-'), '-', 'Hazen-Williams / Darcy-Weisbach'],
    ['Pipe Size (Sch 40)', `${hyd.pipe_dn ?? '-'} (ID ${hyd.pipe_id_mm ?? '-'} mm)`, 'mm', 'ASME B36.10M'],
    ['Velocity', String(hyd.velocity_ms ?? '-'), 'm/s', 'Verify <= 6.1 m/s'],
    ['Friction Loss', String(hyd.friction_loss_bar ?? '-'), 'bar', `${hyd.friction_loss_bar_per_m ?? '-'} bar/m`],
    ['Minor Loss (K)', String(hyd.minor_loss_bar ?? '-'), 'bar', `${hyd.minor_loss_m ?? '-'} m head`],
    ['Elevation Head', String(hyd.elevation_loss_bar ?? '-'), 'bar', `${hyd.elevation_head_m ?? '-'} m static`],
    ['Total Pressure Drop', String(hyd.total_pressure_drop_bar ?? '-'), 'bar', `${hyd.total_head_m ?? '-'} m head`],
  ]);

  writeSection('Phase 6 — Pump Duty Point (NFPA 20)', [
    ['Rated Flow', String(pump.flow_lpm ?? '-'), 'L/min', `${pump.flow_m3h ?? '-'} m³/h`],
    ['Rated Head', String(pump.head_m ?? '-'), 'm', `${pump.head_bar ?? '-'} bar`],
    ['Efficiency', String(pump.efficiency ?? '-'), 'ratio', '0–1 pump efficiency'],
    ['Hydraulic Power', String(pump.hydraulic_power_kw ?? '-'), 'kW', 'Water power'],
    ['Brake Power', String(pump.brake_power_kw ?? '-'), 'kW', 'Shaft input power'],
    ['Recommended Motor', String(pump.recommended_motor_kw ?? '-'), 'kW', String(pump.motor_sizing_note ?? '')],
  ]);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Ensure initial store exists & deduplicated
  loadStore();

  // 1) Favicon handler before static middleware
  app.get('/favicon.ico', (_req: Request, res: Response) => {
    res.status(204).end();
  });

  // 2) Health Check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      app: 'GPFIRE v3.0',
      timestamp: nowUtc(),
    });
  });

  // 3) Pipe Sizes & NFPA References
  app.get('/api/hydraulic/pipe-sizes', (_req: Request, res: Response) => {
    res.json({ pipe_sizes: getPipeCatalog() });
  });

  app.get('/api/references/nfpa', (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : '';
    const category = typeof req.query.category === 'string' ? req.query.category.slice(0, 40) : '';
    const references = filterReferences(q, category);
    res.json({
      count: references.length,
      manual_check_notice:
        'Reference summaries are for engineering guidance only. Verify the adopted code edition with the Authority Having Jurisdiction (Civil Defence).',
      references,
    });
  });

  // 4) Engineering Calculation APIs
  app.post('/api/foam/calculate', (req: Request, res: Response) => {
    try {
      const result = calculateFoamDemand({
        solution_flow_lpm: Number(req.body?.solution_flow_lpm),
        concentration_pct: Number(req.body?.concentration_pct),
        duration_min: Number(req.body?.duration_min),
        reserve_pct: Number(req.body?.reserve_pct ?? 0),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ detail: err instanceof Error ? err.message : 'Invalid foam calculation request' });
    }
  });

  app.post('/api/hydraulic/calculate', (req: Request, res: Response) => {
    try {
      const method = req.body?.method === 'Darcy-Weisbach' ? 'Darcy-Weisbach' : 'Hazen-Williams';
      const result = calculateHydraulicLoss({
        flow_lpm: Number(req.body?.flow_lpm),
        pipe_length_m: Number(req.body?.pipe_length_m),
        method,
        pipe_dn: String(req.body?.pipe_dn || 'DN100'),
        c_factor: Number(req.body?.c_factor ?? 120),
        minor_loss_k: Number(req.body?.minor_loss_k ?? 0),
        elevation_m: Number(req.body?.elevation_m ?? 0),
        is_foam_fluid: Boolean(req.body?.is_foam_fluid),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ detail: err instanceof Error ? err.message : 'Invalid hydraulic calculation request' });
    }
  });

  app.post('/api/pump/duty', (req: Request, res: Response) => {
    try {
      const result = calculatePumpDuty({
        flow_lpm: Number(req.body?.flow_lpm),
        head_m: Number(req.body?.head_m),
        efficiency: Number(req.body?.efficiency ?? 0.72),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ detail: err instanceof Error ? err.message : 'Invalid pump duty request' });
    }
  });

  // 5) Projects Persistence (Upsert strictly keyed on project_code)
  app.get('/api/projects', (_req: Request, res: Response) => {
    const store = loadStore();
    const attachments = loadAttachments();
    const counts = new Map<string, number>();
    for (const att of attachments) {
      const key = att.project_code.toUpperCase();
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    res.json({
      projects: store.projects.map((p) => ({
        ...p,
        attachment_count: counts.get(p.project_code.toUpperCase()) || 0,
      })),
    });
  });

  app.get('/api/projects/by-code/:projectCode', (req: Request, res: Response) => {
    const code = String(req.params.projectCode || '').trim().toUpperCase();
    if (!code) {
      res.status(400).json({ detail: 'Project code is required.' });
      return;
    }
    const store = loadStore();
    const project = store.projects.find((p) => p.project_code.toUpperCase() === code);
    if (!project) {
      res.status(404).json({ detail: `Project '${code}' not found.` });
      return;
    }
    res.json({ project });
  });

  app.post('/api/projects', (req: Request, res: Response) => {
    const code = String(req.body?.project_code || '').trim().toUpperCase().slice(0, 64);
    const name = String(req.body?.name || '').trim().slice(0, 200);
    if (!code || !name) {
      res.status(400).json({ detail: 'Both project_code and name are required.' });
      return;
    }

    const store = loadStore();
    const now = nowUtc();
    const existingIdx = store.projects.findIndex((p) => p.project_code.toUpperCase() === code);
    const client = String(req.body?.client || '').trim().slice(0, 160);
    const consultant = String(req.body?.consultant || '').trim().slice(0, 160);
    const location = String(req.body?.location || '').trim().slice(0, 200);
    const revision = String(req.body?.revision || 'Rev 00').trim().slice(0, 40) || 'Rev 00';
    const review_status = String(req.body?.review_status || 'Saved').trim().slice(0, 60) || 'Saved';
    const rawData = req.body?.data && typeof req.body.data === 'object' ? req.body.data : {};

    let action: 'created' | 'updated';
    let savedRecord: ProjectRecord;

    if (existingIdx >= 0) {
      const existing = store.projects[existingIdx];
      savedRecord = {
        ...existing,
        project_code: code,
        name,
        client,
        consultant,
        location,
        revision,
        review_status,
        data: rawData,
        updated_at: now,
      };
      store.projects[existingIdx] = savedRecord;
      action = 'updated';
    } else {
      const id = store.nextId++;
      savedRecord = {
        id,
        project_code: code,
        name,
        client,
        consultant,
        location,
        revision,
        review_status,
        data: rawData,
        updated_at: now,
      };
      store.projects.push(savedRecord);
      action = 'created';
    }

    const cleanStore = deduplicateProjects(store);
    saveStore(cleanStore);

    res.json({
      action,
      id: savedRecord.id,
      project_code: savedRecord.project_code,
      project: savedRecord,
    });
  });

  app.delete('/api/projects/:projectId', (req: Request, res: Response) => {
    const id = Number(req.params.projectId);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ detail: 'Invalid project ID.' });
      return;
    }
    const store = loadStore();
    const target = store.projects.find((p) => p.id === id);
    if (!target) {
      res.status(404).json({ detail: `Project ID ${id} not found.` });
      return;
    }
    store.projects = store.projects.filter((p) => p.id !== id);
    saveStore(store);

    // Clean up project-scoped attachments on project removal
    const targetCode = target.project_code.toUpperCase();
    const attachments = loadAttachments();
    const remaining: StoredAttachment[] = [];
    for (const att of attachments) {
      if (att.project_code.toUpperCase() === targetCode) {
        const diskPath = resolveConfinedUploadPath(att.storage_rel_path);
        if (diskPath && fs.existsSync(diskPath)) {
          try {
            fs.unlinkSync(diskPath);
          } catch {
            // ignore unlink errors
          }
        }
      } else {
        remaining.push(att);
      }
    }
    if (remaining.length !== attachments.length) {
      saveAttachments(remaining);
    }
    res.json({ deleted: true, id });
  });

  // 5b) Per-Project Documents & Attachments (strictly scoped to project_code)
  app.get('/api/projects/:projectCode/attachments', (req: Request, res: Response) => {
    const code = String(req.params.projectCode || '').trim().toUpperCase();
    if (!SAFE_PROJECT_CODE_RE.test(code)) {
      res.status(400).json({ detail: 'Invalid project code.' });
      return;
    }
    const items = loadAttachments()
      .filter((a) => a.project_code.toUpperCase() === code)
      .sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at))
      .map(toPublicAttachment);
    res.json({ project_code: code, count: items.length, attachments: items });
  });

  app.post('/api/projects/:projectCode/attachments', (req: Request, res: Response) => {
    const code = String(req.params.projectCode || '').trim().toUpperCase();
    if (!SAFE_PROJECT_CODE_RE.test(code)) {
      res.status(400).json({ detail: 'Invalid project code.' });
      return;
    }
    const store = loadStore();
    const project = store.projects.find((p) => p.project_code.toUpperCase() === code);
    if (!project) {
      res.status(404).json({ detail: `Project '${code}' not found. Save the project first.` });
      return;
    }

    uploadMiddleware.single('file')(req, res, (err: unknown) => {
      if (err) {
        const msg =
          err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
            ? `File exceeds maximum allowed size of ${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB.`
            : 'Invalid file upload request.';
        res.status(400).json({ detail: msg });
        return;
      }

      const file = req.file;
      if (!file || !file.originalname) {
        res.status(400).json({ detail: 'No file selected for upload.' });
        return;
      }
      if (file.size <= 0) {
        res.status(400).json({ detail: 'Uploaded file is empty.' });
        return;
      }

      const displayFilename = sanitizeDisplayFilename(file.originalname);
      if (!isAllowedAttachmentFilename(displayFilename)) {
        res.status(400).json({
          detail: 'Unsupported file type. Allowed: .png, .jpg, .jpeg, .webp, .dwf, .dwfx, .pdf',
        });
        return;
      }

      const ext = getFileExtension(displayFilename);
      const id = crypto.randomUUID();
      const storedFilename = `${id}${ext}`;
      const relPath = path.join(code, storedFilename);
      const diskPath = resolveConfinedUploadPath(relPath);
      if (!diskPath) {
        res.status(400).json({ detail: 'Invalid storage path.' });
        return;
      }

      fs.mkdirSync(path.dirname(diskPath), { recursive: true });
      fs.writeFileSync(diskPath, file.buffer);

      const record: StoredAttachment = {
        id,
        project_code: code,
        original_filename: displayFilename,
        file_ext: ext,
        file_type: getAttachmentCategory(ext),
        mime_type: MIME_BY_EXT[ext] || 'application/octet-stream',
        size_bytes: file.size,
        uploaded_at: nowUtc(),
        storage_rel_path: relPath,
      };

      const attachments = loadAttachments();
      attachments.push(record);
      saveAttachments(attachments);

      res.status(201).json({ attachment: toPublicAttachment(record) });
    });
  });

  app.get('/api/attachments/:attachmentId/download', (req: Request, res: Response) => {
    const attachmentId = String(req.params.attachmentId || '').trim();
    if (!attachmentId) {
      res.status(400).json({ detail: 'Attachment ID is required.' });
      return;
    }
    const attachments = loadAttachments();
    const record = attachments.find((a) => a.id === attachmentId);
    if (!record) {
      res.status(404).json({ detail: 'Attachment not found.' });
      return;
    }
    const diskPath = resolveConfinedUploadPath(record.storage_rel_path);
    if (!diskPath || !fs.existsSync(diskPath)) {
      res.status(404).json({ detail: 'Attachment file is missing from storage.' });
      return;
    }

    const safeHeaderName = record.original_filename.replace(/["\\\r\n]/g, '_');
    res.setHeader('Content-Type', record.mime_type || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${safeHeaderName}"`);
    res.sendFile(diskPath);
  });

  app.delete('/api/attachments/:attachmentId', (req: Request, res: Response) => {
    const attachmentId = String(req.params.attachmentId || '').trim();
    if (!attachmentId) {
      res.status(400).json({ detail: 'Attachment ID is required.' });
      return;
    }
    const attachments = loadAttachments();
    const record = attachments.find((a) => a.id === attachmentId);
    if (!record) {
      res.status(404).json({ detail: 'Attachment not found.' });
      return;
    }

    const diskPath = resolveConfinedUploadPath(record.storage_rel_path);
    if (diskPath && fs.existsSync(diskPath)) {
      try {
        fs.unlinkSync(diskPath);
      } catch {
        // proceed with metadata removal
      }
    }

    const remaining = attachments.filter((a) => a.id !== attachmentId);
    saveAttachments(remaining);
    res.json({ deleted: true, id: attachmentId, project_code: record.project_code });
  });

  // 6) Real Excel Exports with Live Formulas (=D*E, =SUM)
  app.post('/api/export/boq', async (req: Request, res: Response) => {
    try {
      const brand = getBrand(req.body?.brand);
      const projectCode = String(req.body?.project_code || `${brand.prefix}2026-001`).trim();
      const workbook = new ExcelJS.Workbook();
      workbook.creator = brand.name;
      const ws = workbook.addWorksheet('BOQ (AED)');
      populateBoqSheet(ws, {
        brand: brand.key,
        project_code: projectCode,
        project_name: String(req.body?.project_name || 'Untitled Fire Protection Project'),
        client: String(req.body?.client || ''),
        consultant: String(req.body?.consultant || brand.name),
        location: String(req.body?.location || ''),
        revision: String(req.body?.revision || 'Rev 00'),
        items: Array.isArray(req.body?.items) ? req.body.items : [],
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const filename = `${sanitizeFilename(projectCode, 'GPFIRE')}_BOQ.xlsx`;
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(Buffer.from(buffer));
    } catch {
      res.status(500).json({ detail: 'Failed to generate BOQ Excel workbook.' });
    }
  });

  app.post('/api/export/xlsx', async (req: Request, res: Response) => {
    try {
      const brand = getBrand(req.body?.brand);
      const projectCode = String(req.body?.project_code || `${brand.prefix}2026-001`).trim();
      const workbook = new ExcelJS.Workbook();
      workbook.creator = brand.name;

      const wsSummary = workbook.addWorksheet('Phase 9 Summary');
      populateSummarySheet(wsSummary, {
        brand: brand.key,
        project_code: projectCode,
        project_name: String(req.body?.project_name || 'Untitled Fire Protection Project'),
        client: String(req.body?.client || ''),
        consultant: String(req.body?.consultant || brand.name),
        location: String(req.body?.location || ''),
        revision: String(req.body?.revision || 'Rev 00'),
        foam: req.body?.foam,
        hydraulic: req.body?.hydraulic,
        pump: req.body?.pump,
      });

      const wsBoq = workbook.addWorksheet('BOQ (AED)');
      populateBoqSheet(wsBoq, {
        brand: brand.key,
        project_code: projectCode,
        project_name: String(req.body?.project_name || 'Untitled Fire Protection Project'),
        client: String(req.body?.client || ''),
        consultant: String(req.body?.consultant || brand.name),
        location: String(req.body?.location || ''),
        revision: String(req.body?.revision || 'Rev 00'),
        items: Array.isArray(req.body?.items) ? req.body.items : [],
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const filename = `${sanitizeFilename(projectCode, 'GPFIRE')}_Report.xlsx`;
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(Buffer.from(buffer));
    } catch {
      res.status(500).json({ detail: 'Failed to generate engineering Excel report.' });
    }
  });

  // 7) Packaging Deliverables Reader (strictly allowlisted paths inside workspace root)
  app.get('/api/deliverables', (_req: Request, res: Response) => {
    const rootDir = path.resolve(process.cwd());
    const files: DeliverableFile[] = [];
    for (const entry of DELIVERABLE_MANIFEST) {
      const resolved = path.resolve(rootDir, entry.relPath);
      if (!resolved.startsWith(rootDir + path.sep)) continue;
      if (!fs.existsSync(resolved)) continue;
      files.push({
        id: entry.id,
        path: entry.relPath,
        label: entry.label,
        language: entry.language,
        description: entry.description,
        content: fs.readFileSync(resolved, 'utf-8'),
      });
    }
    res.json({ files });
  });

  // Mount Vite middleware in dev, or dist/ static assets in production
  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GPFIRE v3.0 server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start GPFIRE server:', err);
  process.exit(1);
});
