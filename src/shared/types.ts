export type BrandKey = 'GP' | 'TEL';
export type ThemeMode = 'light' | 'dark';

export interface BrandIdentity {
  key: BrandKey;
  name: string;
  shortName: string;
  role: string;
  prefix: 'GP-' | 'TEL-';
  hexPrimary: string;
  hexPrimaryHover: string;
  hexAccentGold?: string;
  hexTint: string;
  hexBorder: string;
  address: string;
}

export const BRAND_IDENTITIES: Record<BrandKey, BrandIdentity> = {
  GP: {
    key: 'GP',
    name: 'GREEN PEN CONSULTANCY L.L.C.',
    shortName: 'Green Pen Consultancy',
    role: 'Fire Protection Engineering Consultancy',
    prefix: 'GP-',
    hexPrimary: '#14532D',
    hexPrimaryHover: '#166534',
    hexTint: '#ECFDF5',
    hexBorder: '#BBF7D0',
    address: 'Dubai & Abu Dhabi, United Arab Emirates',
  },
  TEL: {
    key: 'TEL',
    name: 'TELE FIRE ELECTROMECHANICAL WORKS L.L.C.',
    shortName: 'Tele Fire Electromechanical',
    role: 'Fire Protection Contracting & Systems',
    prefix: 'TEL-',
    hexPrimary: '#7F1D1D',
    hexPrimaryHover: '#661313',
    hexAccentGold: '#C99A2E',
    hexTint: '#FDF4F3',
    hexBorder: '#EFC9C4',
    address: 'Sharjah & Dubai, United Arab Emirates',
  },
};

export interface PipeSize {
  dn: string;
  nps: string;
  od_mm: number;
  wall_mm: number;
  id_mm: number;
  area_mm2: number;
}

export interface NfpaReference {
  code: string;
  category: string;
  clause: string;
  title: string;
  summary: string;
  edition_note: string;
}

export interface FoamInputs {
  solution_flow_lpm: number;
  concentration_pct: number;
  duration_min: number;
  reserve_pct: number;
}

export interface FoamResult extends FoamInputs {
  concentrate_flow_lpm: number;
  water_flow_lpm: number;
  total_solution_l: number;
  concentrate_required_l: number;
  reserve_concentrate_l: number;
  total_concentrate_with_reserve_l: number;
  water_required_l: number;
  total_with_reserve_l: number;
}

export interface HydraulicInputs {
  flow_lpm: number;
  pipe_length_m: number;
  method: 'Hazen-Williams' | 'Darcy-Weisbach';
  pipe_dn: string;
  c_factor: number;
  minor_loss_k: number;
  elevation_m: number;
  is_foam_fluid: boolean;
}

export interface HydraulicResult extends HydraulicInputs {
  pipe_id_mm: number;
  fluid_density_kg_m3: number;
  velocity_ms: number;
  reynolds_number: number;
  friction_factor_f: number | null;
  friction_loss_bar_per_m: number;
  friction_loss_bar: number;
  friction_loss_m: number;
  minor_loss_bar: number;
  minor_loss_m: number;
  elevation_loss_bar: number;
  elevation_head_m: number;
  total_pressure_drop_bar: number;
  total_head_m: number;
  notes: string;
}

export interface PumpInputs {
  flow_lpm: number;
  head_m: number;
  efficiency: number;
}

export interface PumpResult extends PumpInputs {
  flow_m3h: number;
  head_bar: number;
  hydraulic_power_kw: number;
  brake_power_kw: number;
  recommended_motor_kw: number;
  nfpa20_150_flow_lpm: number;
  nfpa20_min_head_at_150_m: number;
  nfpa20_max_churn_head_m: number;
  motor_sizing_note: string;
}

export type BoqSyncKey = 'pipe_length' | 'foam_concentrate' | 'pump_set';

export interface BoqItem {
  id: string;
  description: string;
  unit: string;
  qty: number;
  unit_rate: number;
  notes: string;
  sync_key?: BoqSyncKey;
  manual_override?: boolean;
}

export interface AutoSyncOverrides {
  hyd_flow: boolean;
  pump_flow: boolean;
  pump_head: boolean;
}

export interface ProjectDataPayload {
  brand: BrandKey;
  foam_inputs: FoamInputs;
  hydraulic_inputs: HydraulicInputs;
  pump_inputs: PumpInputs;
  boq: BoqItem[];
  auto_sync?: boolean;
  overrides?: AutoSyncOverrides;
}

export interface ProjectRecord {
  id: number;
  project_code: string;
  name: string;
  client: string;
  consultant: string;
  location: string;
  revision: string;
  review_status: string;
  data: ProjectDataPayload;
  updated_at: string;
  attachment_count?: number;
}

export interface ProjectAttachment {
  id: string;
  project_code: string;
  original_filename: string;
  file_ext: string;
  file_type: 'Image' | 'CAD Drawing' | 'PDF Document';
  mime_type: string;
  size_bytes: number;
  uploaded_at: string;
}

export interface DeliverableFile {
  id: string;
  path: string;
  label: string;
  language: string;
  description: string;
  content: string;
}

export type ActiveTab =
  | 'workspace'
  | 'references'
  | 'boq'
  | 'summary'
  | 'deliverables';
