import type {
  FoamInputs,
  FoamResult,
  HydraulicInputs,
  HydraulicResult,
  NfpaReference,
  PipeSize,
  PumpInputs,
  PumpResult,
} from './types.ts';

const GRAVITY = 9.80665;
const WATER_DENSITY = 998.2;
const FOAM_DENSITY = 1015.0;
const WATER_KINEMATIC_VISCOSITY = 1.004e-6;
const FOAM_KINEMATIC_VISCOSITY = 1.85e-6;
const STEEL_ROUGHNESS_MM = 0.0457;

interface InternalPipe extends PipeSize {
  area_m2: number;
}

const RAW_PIPES: Array<{ dn: string; nps: string; od_mm: number; wall_mm: number; id_mm: number }> = [
  { dn: 'DN50', nps: '2"', od_mm: 60.3, wall_mm: 3.91, id_mm: 52.48 },
  { dn: 'DN65', nps: '2-1/2"', od_mm: 73.0, wall_mm: 5.16, id_mm: 62.68 },
  { dn: 'DN80', nps: '3"', od_mm: 88.9, wall_mm: 5.49, id_mm: 77.92 },
  { dn: 'DN100', nps: '4"', od_mm: 114.3, wall_mm: 6.02, id_mm: 102.26 },
  { dn: 'DN125', nps: '5"', od_mm: 141.3, wall_mm: 6.55, id_mm: 128.2 },
  { dn: 'DN150', nps: '6"', od_mm: 168.3, wall_mm: 7.11, id_mm: 154.08 },
  { dn: 'DN200', nps: '8"', od_mm: 219.1, wall_mm: 8.18, id_mm: 202.74 },
];

export const PIPE_CATALOG: InternalPipe[] = RAW_PIPES.map((p) => {
  const area_m2 = (Math.PI * Math.pow(p.id_mm / 1000, 2)) / 4;
  return {
    ...p,
    area_m2,
    area_mm2: Number((area_m2 * 1_000_000).toFixed(1)),
  };
});

const PIPE_MAP = new Map<string, InternalPipe>(PIPE_CATALOG.map((p) => [p.dn, p]));

const IEC_MOTOR_RATINGS_KW = [
  1.5, 2.2, 3.0, 4.0, 5.5, 7.5, 11.0, 15.0, 18.5, 22.0,
  30.0, 37.0, 45.0, 55.0, 75.0, 90.0, 110.0, 132.0, 160.0,
  200.0, 250.0, 315.0, 355.0, 400.0, 450.0, 500.0,
];

export const NFPA_REFERENCES: NfpaReference[] = [
  {
    code: 'NFPA 11',
    category: 'NFPA 11',
    clause: 'Section 4.3 / 5.2',
    title: 'Low-, Medium-, and High-Expansion Foam Systems',
    summary:
      'Minimum foam solution application rates, discharge durations (typically 30–65 min for flammable liquids), and reserve concentrate supply requirements.',
    edition_note: 'Verify adopted edition with AHJ (DCD / Civil Defence).',
  },
  {
    code: 'NFPA 11',
    category: 'NFPA 11',
    clause: 'Section 4.3.2.5',
    title: 'Foam Concentrate Reserve Supply',
    summary:
      'Requires 100% reserve foam concentrate unless alternate approved supply is available within 24 hours; verify exact project specification.',
    edition_note: 'Manual edition check required prior to submittal.',
  },
  {
    code: 'NFPA 11',
    category: 'NFPA 11',
    clause: 'Section 4.4 / Annex A',
    title: 'Hydraulic Design for Foam Solution Piping',
    summary:
      'When calculating foam concentrate or viscous AR-AFFF lines, Darcy-Weisbach with actual fluid viscosity and density should be used rather than water Hazen-Williams.',
    edition_note: 'Manual edition check required prior to submittal.',
  },
  {
    code: 'NFPA 13',
    category: 'NFPA 13',
    clause: 'Chapter 27 / 28',
    title: 'Hydraulic Calculation Procedures & C-Factors',
    summary:
      'Standard Hazen-Williams friction factors: Black steel wet systems C=120, dry/preaction C=100, galvanized C=120, copper/stainless C=150, cement-lined ductile iron C=140.',
    edition_note: 'Verify adopted edition with AHJ (DCD / Civil Defence).',
  },
  {
    code: 'NFPA 13',
    category: 'NFPA 13',
    clause: 'Section 27.2.4',
    title: 'Equivalent Pipe Length & Minor Losses',
    summary:
      'Fittings, elbows, tees, and control valves must be accounted for using equivalent length tables or validated minor loss coefficients (K).',
    edition_note: 'Verify adopted edition with AHJ (DCD / Civil Defence).',
  },
  {
    code: 'NFPA 15',
    category: 'NFPA 15',
    clause: 'Chapter 7 / 8',
    title: 'Water Spray Fixed Systems for Fire Protection',
    summary:
      'Exposure protection and cooling spray densities (e.g. 10.2 L/min/m² for vessels), pipe velocity recommendations (max 6.1 m/s typical), and strainer sizing.',
    edition_note: 'Verify adopted edition with AHJ (DCD / Civil Defence).',
  },
  {
    code: 'NFPA 20',
    category: 'NFPA 20',
    clause: 'Section 4.7 / 4.8',
    title: 'Stationary Fire Pumps — Rated Capacity & Churn',
    summary:
      'Pumps shall furnish not less than 150% of rated capacity at 65% of rated head. Maximum shutoff (churn) head shall not exceed 140% of rated head.',
    edition_note: 'Verify adopted edition with AHJ (DCD / Civil Defence).',
  },
  {
    code: 'NFPA 20',
    category: 'NFPA 20',
    clause: 'Section 9.5 / Table 4.27',
    title: 'Electric Motor Driver Sizing & Service Factor',
    summary:
      'Electric motor horsepower/kW must be non-overloading across the entire pump curve including 150% rated flow duty, sized to standard IEC/NEMA frames.',
    edition_note: 'Manual edition check required prior to submittal.',
  },
  {
    code: 'NFPA 30',
    category: 'NFPA 30',
    clause: 'Chapter 16 / 22',
    title: 'Flammable and Combustible Liquids Code',
    summary:
      'Hazard classification (Class I, II, III liquids), dike/bund containment sizing, tank spacing, and fire protection requirements for storage tank farms.',
    edition_note: 'Verify adopted edition with AHJ (DCD / Civil Defence).',
  },
  {
    code: 'UAE FLS Code',
    category: 'UAE FLS Code',
    clause: 'Chapter 9 / 11',
    title: 'Fire Protection Systems — Civil Defence Submittal',
    summary:
      'Local UAE design submittal criteria for foam suppression, fire pumps, hydraulic calculation sheets, consultant stamping, and contractor BOQ approvals.',
    edition_note: 'Check latest UAE Fire & Life Safety Code of Practice edition.',
  },
  {
    code: 'UAE FLS Code',
    category: 'UAE FLS Code',
    clause: 'Chapter 13',
    title: 'Industrial & Hazardous Occupancy Suppression',
    summary:
      'Additional requirements for industrial warehouses, oil & gas depots, bunded tank areas, and Civil Defence approved hydraulic software reports.',
    edition_note: 'Check latest UAE Fire & Life Safety Code of Practice edition.',
  },
];

function roundTo(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

export function getPipeCatalog(): PipeSize[] {
  return PIPE_CATALOG.map(({ dn, nps, od_mm, wall_mm, id_mm, area_mm2 }) => ({
    dn,
    nps,
    od_mm,
    wall_mm,
    id_mm,
    area_mm2,
  }));
}

export function filterReferences(query = '', category = ''): NfpaReference[] {
  const q = query.trim().toLowerCase();
  const cat = category.trim().toLowerCase();
  return NFPA_REFERENCES.filter((item) => {
    if (cat && cat !== 'all' && item.category.toLowerCase() !== cat) {
      return false;
    }
    if (!q) return true;
    const hay = `${item.code} ${item.category} ${item.clause} ${item.title} ${item.summary} ${item.edition_note}`.toLowerCase();
    return hay.includes(q);
  });
}

export function calculateFoamDemand(input: FoamInputs): FoamResult {
  const { solution_flow_lpm, concentration_pct, duration_min, reserve_pct } = input;
  if (
    !Number.isFinite(solution_flow_lpm) ||
    !Number.isFinite(concentration_pct) ||
    !Number.isFinite(duration_min) ||
    !Number.isFinite(reserve_pct) ||
    solution_flow_lpm < 0 ||
    concentration_pct <= 0 ||
    concentration_pct > 100 ||
    duration_min < 0 ||
    reserve_pct < 0
  ) {
    throw new Error('Invalid foam demand inputs. Ensure non-negative values and concentration in (0, 100].');
  }

  const total_solution_l = solution_flow_lpm * duration_min;
  const concentrate_flow_lpm = solution_flow_lpm * (concentration_pct / 100);
  const water_flow_lpm = solution_flow_lpm - concentrate_flow_lpm;

  const concentrate_required_l = total_solution_l * (concentration_pct / 100);
  const water_required_l = total_solution_l - concentrate_required_l;
  const reserve_concentrate_l = concentrate_required_l * (reserve_pct / 100);
  const total_concentrate_with_reserve_l = concentrate_required_l + reserve_concentrate_l;
  const total_with_reserve_l = water_required_l + total_concentrate_with_reserve_l;

  return {
    solution_flow_lpm: roundTo(solution_flow_lpm, 2),
    concentration_pct: roundTo(concentration_pct, 2),
    duration_min: roundTo(duration_min, 2),
    reserve_pct: roundTo(reserve_pct, 2),
    concentrate_flow_lpm: roundTo(concentrate_flow_lpm, 2),
    water_flow_lpm: roundTo(water_flow_lpm, 2),
    total_solution_l: roundTo(total_solution_l, 2),
    concentrate_required_l: roundTo(concentrate_required_l, 2),
    reserve_concentrate_l: roundTo(reserve_concentrate_l, 2),
    total_concentrate_with_reserve_l: roundTo(total_concentrate_with_reserve_l, 2),
    water_required_l: roundTo(water_required_l, 2),
    total_with_reserve_l: roundTo(total_with_reserve_l, 2),
  };
}

function swameeJainFrictionFactor(reynolds: number, relRoughness: number): number {
  if (reynolds <= 0) return 0;
  if (reynolds < 2300) return 64 / reynolds;
  const term = relRoughness / 3.7 + 5.74 / Math.pow(reynolds, 0.9);
  return 0.25 / Math.pow(Math.log10(term), 2);
}

export function calculateHydraulicLoss(input: HydraulicInputs): HydraulicResult {
  const pipe = PIPE_MAP.get(input.pipe_dn);
  if (!pipe) {
    throw new Error(`Unsupported pipe size '${input.pipe_dn}'.`);
  }
  if (
    input.flow_lpm < 0 ||
    input.pipe_length_m < 0 ||
    input.c_factor <= 0 ||
    input.minor_loss_k < 0
  ) {
    throw new Error('Invalid hydraulic inputs. Ensure flow, length, and K >= 0 and C-factor > 0.');
  }

  const d_m = pipe.id_mm / 1000;
  const flow_m3s = input.flow_lpm / 60000;
  const velocity_ms = pipe.area_m2 > 0 ? flow_m3s / pipe.area_m2 : 0;

  const density = input.is_foam_fluid ? FOAM_DENSITY : WATER_DENSITY;
  const viscosity = input.is_foam_fluid ? FOAM_KINEMATIC_VISCOSITY : WATER_KINEMATIC_VISCOSITY;
  const m_to_bar = (density * GRAVITY) / 100000;
  const reynolds = velocity_ms > 0 ? (velocity_ms * d_m) / viscosity : 0;

  const isDarcy = input.method === 'Darcy-Weisbach';
  const notes: string[] = [];

  if (input.is_foam_fluid && !isDarcy) {
    notes.push('Foam fluid selected: consider Darcy-Weisbach per NFPA 11 for viscous concentrate or AR-AFFF lines.');
  }

  let friction_factor_f: number | null = null;
  let friction_loss_bar_per_m = 0;
  let friction_loss_bar = 0;
  let friction_loss_m = 0;

  if (input.flow_lpm > 0 && input.pipe_length_m > 0) {
    if (!isDarcy) {
      friction_loss_bar_per_m =
        (6.05e5 * Math.pow(input.flow_lpm, 1.85)) /
        (Math.pow(input.c_factor, 1.85) * Math.pow(pipe.id_mm, 4.87));
      friction_loss_bar = friction_loss_bar_per_m * input.pipe_length_m;
      friction_loss_m = friction_loss_bar / m_to_bar;
    } else {
      const relRoughness = STEEL_ROUGHNESS_MM / 1000 / d_m;
      friction_factor_f = swameeJainFrictionFactor(reynolds, relRoughness);
      const velocity_head_m = Math.pow(velocity_ms, 2) / (2 * GRAVITY);
      friction_loss_m = friction_factor_f * (input.pipe_length_m / d_m) * velocity_head_m;
      friction_loss_bar = friction_loss_m * m_to_bar;
      friction_loss_bar_per_m = friction_loss_bar / input.pipe_length_m;
    }
  }

  const velocity_head_m = Math.pow(velocity_ms, 2) / (2 * GRAVITY);
  const minor_loss_m = input.minor_loss_k * velocity_head_m;
  const minor_loss_bar = minor_loss_m * m_to_bar;
  const elevation_head_m = input.elevation_m;
  const elevation_loss_bar = elevation_head_m * m_to_bar;

  const total_head_m = friction_loss_m + minor_loss_m + elevation_head_m;
  const total_pressure_drop_bar = friction_loss_bar + minor_loss_bar + elevation_loss_bar;

  if (velocity_ms > 6.1) {
    notes.push(`High velocity (${velocity_ms.toFixed(2)} m/s exceeds 6.1 m/s guideline). Consider increasing pipe size.`);
  } else if (velocity_ms > 4.5) {
    notes.push(`Elevated velocity (${velocity_ms.toFixed(2)} m/s). Verify surge and erosion allowances.`);
  } else {
    notes.push(`Velocity (${velocity_ms.toFixed(2)} m/s) is within standard fire protection limits.`);
  }

  return {
    ...input,
    pipe_id_mm: pipe.id_mm,
    fluid_density_kg_m3: density,
    velocity_ms: roundTo(velocity_ms, 3),
    reynolds_number: Math.round(reynolds),
    friction_factor_f: friction_factor_f !== null ? roundTo(friction_factor_f, 5) : null,
    friction_loss_bar_per_m: roundTo(friction_loss_bar_per_m, 5),
    friction_loss_bar: roundTo(friction_loss_bar, 4),
    friction_loss_m: roundTo(friction_loss_m, 3),
    minor_loss_bar: roundTo(minor_loss_bar, 4),
    minor_loss_m: roundTo(minor_loss_m, 3),
    elevation_loss_bar: roundTo(elevation_loss_bar, 4),
    elevation_head_m: roundTo(elevation_head_m, 3),
    total_pressure_drop_bar: roundTo(total_pressure_drop_bar, 4),
    total_head_m: roundTo(total_head_m, 3),
    notes: notes.join(' '),
  };
}

export function calculatePumpDuty(input: PumpInputs): PumpResult {
  if (input.flow_lpm < 0 || input.head_m < 0 || input.efficiency <= 0 || input.efficiency > 1) {
    throw new Error('Invalid pump inputs. Flow and head must be >= 0 and efficiency in (0, 1].');
  }

  const flow_m3s = input.flow_lpm / 60000;
  const flow_m3h = input.flow_lpm * 0.06;
  const head_bar = input.head_m * ((WATER_DENSITY * GRAVITY) / 100000);

  const hydraulic_power_kw = (WATER_DENSITY * GRAVITY * flow_m3s * input.head_m) / 1000;
  const brake_power_kw = hydraulic_power_kw / input.efficiency;
  const minRecommendedKw = brake_power_kw * 1.15;

  const recommended_motor_kw =
    minRecommendedKw > 0
      ? IEC_MOTOR_RATINGS_KW.find((r) => r >= minRecommendedKw) ?? Math.ceil(minRecommendedKw / 50) * 50
      : 0;

  const nfpa20_150_flow_lpm = input.flow_lpm * 1.5;
  const nfpa20_min_head_at_150_m = input.head_m * 0.65;
  const nfpa20_max_churn_head_m = input.head_m * 1.4;

  const motor_sizing_note = `Select standard ${recommended_motor_kw} kW IEC electric motor (15% non-overloading margin over ${brake_power_kw.toFixed(
    2
  )} kW brake power). Verify vendor curve at 150% flow (${nfpa20_150_flow_lpm.toFixed(
    0
  )} L/min @ ≥ ${nfpa20_min_head_at_150_m.toFixed(1)} m) and max churn ≤ ${nfpa20_max_churn_head_m.toFixed(1)} m.`;

  return {
    ...input,
    flow_m3h: roundTo(flow_m3h, 2),
    head_bar: roundTo(head_bar, 3),
    hydraulic_power_kw: roundTo(hydraulic_power_kw, 3),
    brake_power_kw: roundTo(brake_power_kw, 3),
    recommended_motor_kw,
    nfpa20_150_flow_lpm: roundTo(nfpa20_150_flow_lpm, 1),
    nfpa20_min_head_at_150_m: roundTo(nfpa20_min_head_at_150_m, 2),
    nfpa20_max_churn_head_m: roundTo(nfpa20_max_churn_head_m, 2),
    motor_sizing_note,
  };
}
