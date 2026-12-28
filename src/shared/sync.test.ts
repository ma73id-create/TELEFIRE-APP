import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateFoamDemand,
  calculateHydraulicLoss,
  calculatePumpDuty,
} from './engines.ts';
import {
  applyAutoSyncInputs,
  filterProjectsByBrandAndQuery,
  formatFileSize,
  getAttachmentCategory,
  inferProjectBrand,
  isAllowedAttachmentFilename,
  sanitizeDisplayFilename,
  syncBoqWithEngineering,
} from './sync.ts';
import type { BoqItem, ProjectRecord } from './types.ts';

test('foam demand calculation returns accurate primary and reserve volumes', () => {
  const res = calculateFoamDemand({
    solution_flow_lpm: 1800,
    concentration_pct: 3,
    duration_min: 30,
    reserve_pct: 100,
  });
  assert.equal(res.total_solution_l, 54000);
  assert.equal(res.concentrate_required_l, 1620);
  assert.equal(res.reserve_concentrate_l, 1620);
  assert.equal(res.total_concentrate_with_reserve_l, 3240);
  assert.equal(res.water_required_l, 52380);
  assert.equal(res.total_with_reserve_l, 55620);
});

test('auto-sync links Phase 2 flow to Hydraulics and Pump, respecting manual overrides', () => {
  const foamInputs = {
    solution_flow_lpm: 2500,
    concentration_pct: 3,
    duration_min: 30,
    reserve_pct: 100,
  };
  const hydInputs = {
    flow_lpm: 1800,
    pipe_length_m: 100,
    method: 'Hazen-Williams' as const,
    pipe_dn: 'DN100',
    c_factor: 120,
    minor_loss_k: 6.5,
    elevation_m: 9,
    is_foam_fluid: true,
  };
  const hydRes = calculateHydraulicLoss({ ...hydInputs, flow_lpm: 2500 });
  const pumpInputs = { flow_lpm: 1800, head_m: 50, efficiency: 0.72 };

  const synced = applyAutoSyncInputs({
    autoSync: true,
    overrides: { hyd_flow: false, pump_flow: false, pump_head: false },
    foamInputs,
    hydInputs,
    hydResult: hydRes,
    pumpInputs,
  });
  assert.equal(synced.hydInputs.flow_lpm, 2500);
  assert.equal(synced.pumpInputs.flow_lpm, 2500);
  assert.equal(synced.pumpInputs.head_m, Math.round(hydRes.total_head_m * 100) / 100);

  const overridden = applyAutoSyncInputs({
    autoSync: true,
    overrides: { hyd_flow: false, pump_flow: false, pump_head: true },
    foamInputs,
    hydInputs,
    hydResult: hydRes,
    pumpInputs,
  });
  assert.equal(overridden.pumpInputs.flow_lpm, 2500);
  assert.equal(overridden.pumpInputs.head_m, 50);

  const pumpRes = calculatePumpDuty(overridden.pumpInputs);
  assert.ok(pumpRes.recommended_motor_kw > pumpRes.brake_power_kw);
});

test('BOQ sync updates pipe length and foam concentrate rows unless manually overridden', () => {
  const foamRes = calculateFoamDemand({
    solution_flow_lpm: 2000,
    concentration_pct: 3,
    duration_min: 30,
    reserve_pct: 100,
  });
  const hydInputs = {
    flow_lpm: 2000,
    pipe_length_m: 140,
    method: 'Hazen-Williams' as const,
    pipe_dn: 'DN100',
    c_factor: 120,
    minor_loss_k: 6.5,
    elevation_m: 9,
    is_foam_fluid: true,
  };
  const items: BoqItem[] = [
    {
      id: 'pipe',
      description: 'Black Steel Pipe Sch 40 DN100',
      unit: 'm',
      qty: 85,
      unit_rate: 310,
      notes: '',
      sync_key: 'pipe_length',
    },
    {
      id: 'foam',
      description: 'Foam Concentrate Supply AR-AFFF 3%',
      unit: 'L',
      qty: 2000,
      unit_rate: 28,
      notes: '',
      sync_key: 'foam_concentrate',
      manual_override: true,
    },
  ];
  const updated = syncBoqWithEngineering(items, {
    autoSync: true,
    foamResult: foamRes,
    hydInputs,
    hydResult: calculateHydraulicLoss(hydInputs),
    pumpInputs: { flow_lpm: 2000, head_m: 60, efficiency: 0.72 },
  });
  assert.equal(updated[0].qty, 140);
  assert.equal(updated[1].qty, 2000);
});

test('project filtering enforces GP/TEL separation and matches location, client, code, name', () => {
  const projects: ProjectRecord[] = [
    {
      id: 1,
      project_code: 'GP-2026-001',
      name: 'Jebel Ali Tank Farm',
      client: 'Emirates Storage',
      consultant: 'GREEN PEN CONSULTANCY L.L.C.',
      location: 'Dubai, UAE',
      revision: 'Rev 01',
      review_status: 'Saved',
      updated_at: '2026-01-01 00:00:00 UTC',
      data: {
        brand: 'GP',
        foam_inputs: { solution_flow_lpm: 1800, concentration_pct: 3, duration_min: 30, reserve_pct: 100 },
        hydraulic_inputs: { flow_lpm: 1800, pipe_length_m: 85, method: 'Hazen-Williams', pipe_dn: 'DN100', c_factor: 120, minor_loss_k: 6.5, elevation_m: 9, is_foam_fluid: true },
        pump_inputs: { flow_lpm: 1800, head_m: 85, efficiency: 0.72 },
        boq: [],
      },
    },
    {
      id: 2,
      project_code: 'TEL-2026-001',
      name: 'Chemical Warehouse Deluge',
      client: 'Gulf Chemicals',
      consultant: 'TELE FIRE ELECTROMECHANICAL WORKS L.L.C.',
      location: 'Hamriyah Free Zone, Sharjah',
      revision: 'Rev 00',
      review_status: 'Saved',
      updated_at: '2026-01-01 00:00:00 UTC',
      data: {
        brand: 'TEL',
        foam_inputs: { solution_flow_lpm: 1650, concentration_pct: 3, duration_min: 30, reserve_pct: 100 },
        hydraulic_inputs: { flow_lpm: 1650, pipe_length_m: 85, method: 'Hazen-Williams', pipe_dn: 'DN100', c_factor: 120, minor_loss_k: 6.5, elevation_m: 8, is_foam_fluid: true },
        pump_inputs: { flow_lpm: 1650, head_m: 78, efficiency: 0.72 },
        boq: [],
      },
    },
  ];

  assert.equal(inferProjectBrand(projects[0]), 'GP');
  assert.equal(inferProjectBrand(projects[1]), 'TEL');
  assert.equal(filterProjectsByBrandAndQuery(projects, 'GP', '').length, 1);
  assert.equal(filterProjectsByBrandAndQuery(projects, 'TEL', '')[0].project_code, 'TEL-2026-001');
  assert.equal(filterProjectsByBrandAndQuery(projects, 'ALL', 'hamriyah')[0].project_code, 'TEL-2026-001');
  assert.equal(filterProjectsByBrandAndQuery(projects, 'GP', 'hamriyah').length, 0);
});

test('attachment extension allowlist and filename sanitization enforce strict rules', () => {
  for (const name of ['plan.pdf', 'layout.DWF', 'model.dwfx', 'site.png', 'photo.JPG', 'a.jpeg', 'b.webp']) {
    assert.equal(isAllowedAttachmentFilename(name), true, `Expected allowed: ${name}`);
  }
  for (const bad of ['script.exe', 'shell.php', 'archive.zip', 'notes.txt', 'noext']) {
    assert.equal(isAllowedAttachmentFilename(bad), false, `Expected rejected: ${bad}`);
  }
  assert.equal(getAttachmentCategory('.dwfx'), 'CAD Drawing');
  assert.equal(getAttachmentCategory('.pdf'), 'PDF Document');
  assert.equal(getAttachmentCategory('.webp'), 'Image');
  assert.equal(formatFileSize(1536), '1.5 KB');
  assert.equal(sanitizeDisplayFilename('../../evil/plan?.pdf'), '.._.._evil_plan.pdf');
});
