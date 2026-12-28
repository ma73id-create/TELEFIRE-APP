import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Printer,
  Save,
  Plus,
  Search,
  Download,
  Trash2,
  Calculator,
  Droplets,
  Gauge,
  AlertCircle,
  Sun,
  Moon,
  Link2,
  Link2Off,
  RotateCcw,
} from 'lucide-react';
import {
  calculateFoamDemand,
  calculateHydraulicLoss,
  calculatePumpDuty,
} from './shared/engines.ts';
import {
  applyAutoSyncInputs,
  filterProjectsByBrandAndQuery,
  inferProjectBrand,
  syncBoqWithEngineering,
} from './shared/sync.ts';
import {
  BRAND_IDENTITIES,
  type ActiveTab,
  type AutoSyncOverrides,
  type BoqItem,
  type BrandKey,
  type FoamInputs,
  type FoamResult,
  type HydraulicInputs,
  type HydraulicResult,
  type PipeSize,
  type ProjectRecord,
  type PumpInputs,
  type PumpResult,
  type ThemeMode,
} from './shared/types.ts';
import { BrandMark } from './components/BrandMark.tsx';
import { ReferencesView } from './components/ReferencesView.tsx';
import { BoqTable } from './components/BoqTable.tsx';
import { SummaryView } from './components/SummaryView.tsx';
import { DeliverablesView } from './components/DeliverablesView.tsx';
import { SavedProjectsTable } from './components/SavedProjectsTable.tsx';
import { ProjectWorkspaceDrawer } from './components/ProjectWorkspaceDrawer.tsx';

const DEFAULT_FOAM: FoamInputs = {
  solution_flow_lpm: 1800,
  concentration_pct: 3,
  duration_min: 30,
  reserve_pct: 100,
};

const DEFAULT_HYDRAULIC: HydraulicInputs = {
  flow_lpm: 1800,
  pipe_length_m: 85,
  method: 'Hazen-Williams',
  pipe_dn: 'DN100',
  c_factor: 120,
  minor_loss_k: 6.5,
  elevation_m: 9.0,
  is_foam_fluid: true,
};

const DEFAULT_PUMP: PumpInputs = {
  flow_lpm: 1800,
  head_m: 41.32,
  efficiency: 0.72,
};

const DEFAULT_OVERRIDES: AutoSyncOverrides = {
  hyd_flow: false,
  pump_flow: false,
  pump_head: false,
};

const DEFAULT_BOQ: BoqItem[] = [
  {
    id: 'init-1',
    description: 'Balanced Pressure Foam Proportioning Skid (DN100, 3% AFFF)',
    unit: 'Set',
    qty: 1,
    unit_rate: 48500,
    notes: 'UL/FM listed',
  },
  {
    id: 'init-2',
    description: 'Foam Concentrate Bladder Tank 2,000 L incl. AR-AFFF 3%',
    unit: 'No.',
    qty: 2,
    unit_rate: 56000,
    notes: 'Primary + 100% reserve',
  },
  {
    id: 'init-3',
    description: 'Black Steel Pipe Sch 40 DN100 incl. fittings & supports',
    unit: 'm',
    qty: 85,
    unit_rate: 310,
    notes: 'ASTM A53 Gr.B',
    sync_key: 'pipe_length',
  },
  {
    id: 'init-4',
    description: 'Foam Concentrate Supply AR-AFFF 3% (Primary + Reserve)',
    unit: 'L',
    qty: 3240,
    unit_rate: 28,
    notes: 'Synced to Phase 2 total',
    sync_key: 'foam_concentrate',
  },
];

function fmt(val: number | undefined | null, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '--';
  return val.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function readInitialTheme(): ThemeMode {
  try {
    return localStorage.getItem('gpfire_theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export default function App() {
  const [brand, setBrand] = useState<BrandKey>('GP');
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [activeTab, setActiveTab] = useState<ActiveTab>('workspace');

  // Saved projects & top toolbar state
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [brandFilter, setBrandFilter] = useState<'ALL' | 'GP' | 'TEL'>('ALL');
  const [projectSearch, setProjectSearch] = useState('');
  const [selectedCode, setSelectedCode] = useState('');
  const [currentProjectId, setCurrentProjectId] = useState<number | null>(null);
  const [statusLabel, setStatusLabel] = useState('New Project (Unsaved)');
  const [workspaceProject, setWorkspaceProject] = useState<ProjectRecord | null>(null);

  // Project metadata
  const [projectCode, setProjectCode] = useState('GP-2026-002');
  const [projectName, setProjectName] = useState('');
  const [client, setClient] = useState('');
  const [consultant, setConsultant] = useState(BRAND_IDENTITIES.GP.name);
  const [location, setLocation] = useState('');
  const [revision, setRevision] = useState('Rev 00');

  // Pipe catalog
  const [pipeSizes, setPipeSizes] = useState<PipeSize[]>([]);

  // Cross-calculation auto-sync state
  const [autoSync, setAutoSync] = useState(true);
  const [overrides, setOverrides] = useState<AutoSyncOverrides>(DEFAULT_OVERRIDES);

  // Engineering inputs & outputs (seeded with synchronous initial calculation)
  const [foamInputs, setFoamInputs] = useState<FoamInputs>(DEFAULT_FOAM);
  const [foamResult, setFoamResult] = useState<FoamResult | null>(() => {
    try {
      return calculateFoamDemand(DEFAULT_FOAM);
    } catch {
      return null;
    }
  });

  const [hydInputs, setHydInputs] = useState<HydraulicInputs>(DEFAULT_HYDRAULIC);
  const [hydResult, setHydResult] = useState<HydraulicResult | null>(() => {
    try {
      return calculateHydraulicLoss(DEFAULT_HYDRAULIC);
    } catch {
      return null;
    }
  });

  const [pumpInputs, setPumpInputs] = useState<PumpInputs>(() => {
    const initialHyd = calculateHydraulicLoss(DEFAULT_HYDRAULIC);
    return {
      ...DEFAULT_PUMP,
      head_m: Math.round(initialHyd.total_head_m * 100) / 100,
    };
  });
  const [pumpResult, setPumpResult] = useState<PumpResult | null>(() => {
    try {
      const initialHyd = calculateHydraulicLoss(DEFAULT_HYDRAULIC);
      return calculatePumpDuty({
        ...DEFAULT_PUMP,
        head_m: Math.round(initialHyd.total_head_m * 100) / 100,
      });
    } catch {
      return null;
    }
  });

  const [boqItems, setBoqItems] = useState<BoqItem[]>(DEFAULT_BOQ);
  const [lastRefreshed, setLastRefreshed] = useState(() => nowTimeLabel());

  // Feedback / loading flags
  const [toast, setToast] = useState<{ text: string; isError: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const projectNameInputRef = useRef<HTMLInputElement>(null);

  const brandMeta = BRAND_IDENTITIES[brand];

  // Sync theme and brand attributes on documentElement for consistent portals, scrollbars, and print
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('gpfire_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute('data-brand', brand);
  }, [brand]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const showToast = useCallback((text: string, isError = false) => {
    setToast({ text, isError });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  // Unified reactive calculation + cross-phase auto-sync pipeline
  const applyPipeline = useCallback(
    (params: {
      foam: FoamInputs;
      hyd: HydraulicInputs;
      pump: PumpInputs;
      syncEnabled: boolean;
      currentOverrides: AutoSyncOverrides;
      boq?: BoqItem[];
    }) => {
      let nextFoamRes: FoamResult | null = null;
      try {
        nextFoamRes = calculateFoamDemand(params.foam);
      } catch {
        nextFoamRes = null;
      }

      // First sync Hydraulics flow from Phase 2 (when enabled & not overridden)
      const stage1Hyd: HydraulicInputs =
        params.syncEnabled && !params.currentOverrides.hyd_flow
          ? { ...params.hyd, flow_lpm: params.foam.solution_flow_lpm }
          : params.hyd;

      let nextHydRes: HydraulicResult | null = null;
      try {
        nextHydRes = calculateHydraulicLoss(stage1Hyd);
      } catch {
        nextHydRes = null;
      }

      // Then sync Pump flow & total dynamic head from Hydraulics
      const { hydInputs: finalHyd, pumpInputs: finalPump } = applyAutoSyncInputs({
        autoSync: params.syncEnabled,
        overrides: params.currentOverrides,
        foamInputs: params.foam,
        hydInputs: stage1Hyd,
        hydResult: nextHydRes,
        pumpInputs: params.pump,
      });

      let nextPumpRes: PumpResult | null = null;
      try {
        nextPumpRes = calculatePumpDuty(finalPump);
      } catch {
        nextPumpRes = null;
      }

      setFoamInputs(params.foam);
      setFoamResult(nextFoamRes);
      setHydInputs(finalHyd);
      setHydResult(nextHydRes);
      setPumpInputs(finalPump);
      setPumpResult(nextPumpRes);

      if (params.boq) {
        setBoqItems(
          syncBoqWithEngineering(params.boq, {
            autoSync: params.syncEnabled,
            foamResult: nextFoamRes,
            hydInputs: finalHyd,
            hydResult: nextHydRes,
            pumpInputs: finalPump,
          })
        );
      } else {
        setBoqItems((prev) =>
          syncBoqWithEngineering(prev, {
            autoSync: params.syncEnabled,
            foamResult: nextFoamRes,
            hydInputs: finalHyd,
            hydResult: nextHydRes,
            pumpInputs: finalPump,
          })
        );
      }

      setLastRefreshed(nowTimeLabel());
      return { nextFoamRes, nextHydRes, nextPumpRes, finalHyd, finalPump };
    },
    []
  );

  const generateNextCode = useCallback(
    (targetBrand: BrandKey, list: ProjectRecord[] = projects): string => {
      const prefix = `${BRAND_IDENTITIES[targetBrand].prefix}2026-`;
      let maxNum = 0;
      for (const p of list) {
        const c = (p.project_code || '').toUpperCase();
        if (c.startsWith(prefix)) {
          const parsed = parseInt(c.slice(prefix.length), 10);
          if (!Number.isNaN(parsed) && parsed > maxNum) {
            maxNum = parsed;
          }
        }
      }
      return `${prefix}${String(maxNum + 1).padStart(3, '0')}`;
    },
    [projects]
  );

  const switchBrand = (target: BrandKey) => {
    setBrand(target);
    const meta = BRAND_IDENTITIES[target];
    setConsultant(meta.name);
    if (!currentProjectId) {
      const upper = projectCode.trim().toUpperCase();
      if (!upper || upper.startsWith('GP-') || upper.startsWith('TEL-')) {
        setProjectCode(generateNextCode(target));
      }
    }
    showToast(`Switched active identity to ${meta.name}.`);
  };

  const fetchProjects = useCallback(async () => {
    const res = await fetch('/api/projects');
    if (!res.ok) return [];
    const data = await res.json();
    const list: ProjectRecord[] = data.projects || [];
    setProjects(list);
    // Keep currently open workspace drawer metadata fresh
    setWorkspaceProject((prev) => {
      if (!prev) return null;
      return list.find((p) => p.project_code.toUpperCase() === prev.project_code.toUpperCase()) || prev;
    });
    return list;
  }, []);

  const runFoamCalc = useCallback(
    async (inputs: FoamInputs = foamInputs): Promise<FoamResult | null> => {
      const res = await fetch('/api/foam/calculate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(inputs),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showToast(err.detail || 'Foam calculation failed.', true);
        return null;
      }
      const result: FoamResult = await res.json();
      setFoamResult(result);
      applyPipeline({
        foam: inputs,
        hyd: hydInputs,
        pump: pumpInputs,
        syncEnabled: autoSync,
        currentOverrides: overrides,
      });
      return result;
    },
    [foamInputs, hydInputs, pumpInputs, autoSync, overrides, applyPipeline, showToast]
  );

  const runHydCalc = useCallback(
    async (inputs: HydraulicInputs = hydInputs): Promise<HydraulicResult | null> => {
      const res = await fetch('/api/hydraulic/calculate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(inputs),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showToast(err.detail || 'Hydraulic calculation failed.', true);
        return null;
      }
      const result: HydraulicResult = await res.json();
      setHydResult(result);
      applyPipeline({
        foam: foamInputs,
        hyd: inputs,
        pump: pumpInputs,
        syncEnabled: autoSync,
        currentOverrides: overrides,
      });
      return result;
    },
    [foamInputs, hydInputs, pumpInputs, autoSync, overrides, applyPipeline, showToast]
  );

  const runPumpCalc = useCallback(
    async (inputs: PumpInputs = pumpInputs): Promise<PumpResult | null> => {
      const res = await fetch('/api/pump/duty', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(inputs),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showToast(err.detail || 'Pump duty calculation failed.', true);
        return null;
      }
      const result: PumpResult = await res.json();
      setPumpResult(result);
      setLastRefreshed(nowTimeLabel());
      return result;
    },
    [pumpInputs, showToast]
  );

  const refreshAllCalculations = useCallback(
    async (
      f = foamInputs,
      h = hydInputs,
      p = pumpInputs,
      syncFlag = autoSync,
      ov = overrides
    ) => {
      const { finalHyd, finalPump } = applyPipeline({
        foam: f,
        hyd: h,
        pump: p,
        syncEnabled: syncFlag,
        currentOverrides: ov,
      });
      await Promise.all([
        fetch('/api/foam/calculate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(f),
        }).catch(() => null),
        fetch('/api/hydraulic/calculate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(finalHyd),
        }).catch(() => null),
        fetch('/api/pump/duty', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(finalPump),
        }).catch(() => null),
      ]);
      setLastRefreshed(nowTimeLabel());
    },
    [foamInputs, hydInputs, pumpInputs, autoSync, overrides, applyPipeline]
  );

  // Initial data load
  useEffect(() => {
    const boot = async () => {
      const [pipesRes, projectList] = await Promise.all([
        fetch('/api/hydraulic/pipe-sizes'),
        fetchProjects(),
      ]);
      if (pipesRes.ok) {
        const pData = await pipesRes.json();
        setPipeSizes(pData.pipe_sizes || []);
      }
      setProjectCode(generateNextCode('GP', projectList));
      await refreshAllCalculations(
        DEFAULT_FOAM,
        DEFAULT_HYDRAULIC,
        DEFAULT_PUMP,
        true,
        DEFAULT_OVERRIDES
      );
    };
    void boot();
  }, []);

  const filteredProjects = useMemo(
    () => filterProjectsByBrandAndQuery(projects, brandFilter, projectSearch),
    [projects, brandFilter, projectSearch]
  );

  const loadProjectRecord = useCallback(
    async (proj: ProjectRecord) => {
      const inferredBrand = inferProjectBrand(proj);

      setBrand(inferredBrand);
      setCurrentProjectId(proj.id);
      setProjectCode(proj.project_code);
      setProjectName(proj.name);
      setClient(proj.client || '');
      setConsultant(proj.consultant || BRAND_IDENTITIES[inferredBrand].name);
      setLocation(proj.location || '');
      setRevision(proj.revision || 'Rev 00');
      setSelectedCode(proj.project_code);
      setStatusLabel(`Loaded (${proj.project_code} · ${proj.revision})`);

      const nextFoam = proj.data?.foam_inputs || DEFAULT_FOAM;
      const nextHyd = proj.data?.hydraulic_inputs || DEFAULT_HYDRAULIC;
      const nextPump = proj.data?.pump_inputs || DEFAULT_PUMP;
      const nextBoq = Array.isArray(proj.data?.boq) ? proj.data.boq : [];
      const nextAutoSync = proj.data?.auto_sync !== false;

      // Preserve saved historical values by flagging overrides if they differ from computed defaults
      let computedHydHead: number | null = null;
      try {
        computedHydHead = Math.round(calculateHydraulicLoss(nextHyd).total_head_m * 100) / 100;
      } catch {
        computedHydHead = null;
      }
      const nextOverrides: AutoSyncOverrides = proj.data?.overrides || {
        hyd_flow: nextHyd.flow_lpm !== nextFoam.solution_flow_lpm,
        pump_flow: nextPump.flow_lpm !== nextHyd.flow_lpm,
        pump_head:
          computedHydHead !== null && Math.abs(nextPump.head_m - computedHydHead) > 0.1,
      };

      setAutoSync(nextAutoSync);
      setOverrides(nextOverrides);
      setBoqItems(nextBoq);
      setActiveTab('workspace');
      setWorkspaceProject(null);

      await refreshAllCalculations(nextFoam, nextHyd, nextPump, nextAutoSync, nextOverrides);
      showToast(`Loaded ${proj.project_code} and refreshed all Phase 2–9 outputs.`);
    },
    [refreshAllCalculations, showToast]
  );

  const handleAutoFill = async () => {
    const targetCode = selectedCode || projectCode.trim();
    if (!targetCode) {
      showToast('Select a saved project from the dropdown first.', true);
      return;
    }
    const res = await fetch(`/api/projects/by-code/${encodeURIComponent(targetCode)}`);
    if (!res.ok) {
      showToast(`Project '${targetCode}' was not found.`, true);
      return;
    }
    const data = await res.json();
    await loadProjectRecord(data.project as ProjectRecord);
  };

  const handleNewProject = () => {
    const nextCode = generateNextCode(brand);
    setCurrentProjectId(null);
    setSelectedCode('');
    setProjectCode(nextCode);
    setProjectName('');
    setClient('');
    setConsultant(BRAND_IDENTITIES[brand].name);
    setLocation('');
    setRevision('Rev 00');
    setStatusLabel('New Project (Unsaved)');
    setAutoSync(true);
    setOverrides(DEFAULT_OVERRIDES);
    const freshBoq: BoqItem[] = [
      {
        id: `new-pipe-${Date.now()}`,
        description: 'Black Steel Pipe Sch 40 DN100 incl. fittings & supports',
        unit: 'm',
        qty: DEFAULT_HYDRAULIC.pipe_length_m,
        unit_rate: 310,
        notes: 'Synced to Hydraulic length',
        sync_key: 'pipe_length',
      },
      {
        id: `new-foam-${Date.now() + 1}`,
        description: 'Foam Concentrate Supply AR-AFFF 3% (Primary + Reserve)',
        unit: 'L',
        qty: 3240,
        unit_rate: 28,
        notes: 'Synced to Phase 2 total',
        sync_key: 'foam_concentrate',
      },
    ];
    applyPipeline({
      foam: DEFAULT_FOAM,
      hyd: DEFAULT_HYDRAULIC,
      pump: DEFAULT_PUMP,
      syncEnabled: true,
      currentOverrides: DEFAULT_OVERRIDES,
      boq: freshBoq,
    });
    setActiveTab('workspace');
    setTimeout(() => {
      projectNameInputRef.current?.focus();
    }, 30);
    showToast(`Initialized ${nextCode} — ready for entry.`);
  };

  const handleSaveProject = async () => {
    const code = projectCode.trim().toUpperCase();
    const name = projectName.trim();
    if (!code || !name) {
      showToast('Project Code and Project Name are required before saving.', true);
      projectNameInputRef.current?.focus();
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project_code: code,
          name,
          client: client.trim(),
          consultant: consultant.trim() || brandMeta.name,
          location: location.trim(),
          revision: revision.trim() || 'Rev 00',
          review_status: 'Saved',
          data: {
            brand,
            foam_inputs: foamInputs,
            hydraulic_inputs: hydInputs,
            pump_inputs: pumpInputs,
            boq: boqItems,
            auto_sync: autoSync,
            overrides,
          },
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showToast(err.detail || 'Save failed.', true);
        return;
      }
      const data = await res.json();
      setCurrentProjectId(data.id);
      setProjectCode(data.project_code);
      setSelectedCode(data.project_code);
      setStatusLabel(`Saved (${data.action === 'updated' ? 'Updated' : 'Created'}: ${data.project_code})`);
      await fetchProjects();
      showToast(`Project ${data.project_code} ${data.action} cleanly (no duplicates).`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProject = async () => {
    if (!currentProjectId) {
      showToast('Load a saved project before deleting.', true);
      return;
    }
    const res = await fetch(`/api/projects/${currentProjectId}`, { method: 'DELETE' });
    if (!res.ok) {
      showToast('Unable to delete project.', true);
      return;
    }
    const updatedList = await fetchProjects();
    setCurrentProjectId(null);
    setSelectedCode('');
    setProjectCode(generateNextCode(brand, updatedList));
    setProjectName('');
    setStatusLabel('New Project (Unsaved)');
    showToast('Saved project removed.');
  };

  const handleToggleAutoSync = () => {
    const next = !autoSync;
    setAutoSync(next);
    if (next) {
      applyPipeline({
        foam: foamInputs,
        hyd: hydInputs,
        pump: pumpInputs,
        syncEnabled: true,
        currentOverrides: overrides,
      });
      showToast('Auto-sync enabled: Phase 2 → Hydraulics → Pump → BOQ → Summary.');
    } else {
      showToast('Auto-sync paused: fields can be edited independently.');
    }
  };

  const handleResetOverride = (field: keyof AutoSyncOverrides) => {
    const nextOverrides: AutoSyncOverrides = { ...overrides, [field]: false };
    setOverrides(nextOverrides);
    applyPipeline({
      foam: foamInputs,
      hyd: hydInputs,
      pump: pumpInputs,
      syncEnabled: true,
      currentOverrides: nextOverrides,
    });
    showToast('Field re-linked to automatic cross-calculation sync.');
  };

  const updateFoamField = <K extends keyof FoamInputs>(key: K, val: FoamInputs[K]) => {
    const nextFoam = { ...foamInputs, [key]: val };
    applyPipeline({
      foam: nextFoam,
      hyd: hydInputs,
      pump: pumpInputs,
      syncEnabled: autoSync,
      currentOverrides: overrides,
    });
  };

  const updateHydField = <K extends keyof HydraulicInputs>(key: K, val: HydraulicInputs[K]) => {
    const nextHyd = { ...hydInputs, [key]: val };
    const nextOverrides: AutoSyncOverrides =
      key === 'flow_lpm' && autoSync ? { ...overrides, hyd_flow: true } : overrides;
    if (nextOverrides !== overrides) setOverrides(nextOverrides);
    applyPipeline({
      foam: foamInputs,
      hyd: nextHyd,
      pump: pumpInputs,
      syncEnabled: autoSync,
      currentOverrides: nextOverrides,
    });
  };

  const updatePumpField = <K extends keyof PumpInputs>(key: K, val: PumpInputs[K]) => {
    const nextPump = { ...pumpInputs, [key]: val };
    let nextOverrides = overrides;
    if (autoSync) {
      if (key === 'flow_lpm') nextOverrides = { ...overrides, pump_flow: true };
      if (key === 'head_m') nextOverrides = { ...overrides, pump_head: true };
    }
    if (nextOverrides !== overrides) setOverrides(nextOverrides);
    applyPipeline({
      foam: foamInputs,
      hyd: hydInputs,
      pump: nextPump,
      syncEnabled: autoSync,
      currentOverrides: nextOverrides,
    });
  };

  const downloadExcel = async (endpoint: '/api/export/boq' | '/api/export/xlsx', suffix: string) => {
    setExporting(true);
    try {
      const code = projectCode.trim() || `${brandMeta.prefix}2026-001`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brand,
          project_code: code,
          project_name: projectName.trim() || 'Untitled Fire Protection Project',
          client: client.trim(),
          consultant: consultant.trim() || brandMeta.name,
          location: location.trim(),
          revision: revision.trim() || 'Rev 00',
          items: boqItems,
          foam: foamResult || {},
          hydraulic: hydResult || {},
          pump: pumpResult || {},
        }),
      });
      if (!res.ok) {
        showToast('Excel export failed.', true);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${code}_${suffix}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(`Downloaded ${a.download} with live Excel formulas.`);
    } finally {
      setExporting(false);
    }
  };

  // Visual proportions for Phase 2 foam bar
  const foamMix = useMemo(() => {
    if (!foamResult || foamResult.total_with_reserve_l <= 0) {
      return { waterPct: 94, concPct: 3, resPct: 3 };
    }
    const tot = foamResult.total_with_reserve_l;
    return {
      waterPct: (foamResult.water_required_l / tot) * 100,
      concPct: (foamResult.concentrate_required_l / tot) * 100,
      resPct: (foamResult.reserve_concentrate_l / tot) * 100,
    };
  }, [foamResult]);

  const navItems: Array<{ key: ActiveTab; label: string }> = [
    { key: 'workspace', label: 'Calculator' },
    { key: 'references', label: 'References' },
    { key: 'boq', label: 'BOQ (AED)' },
    { key: 'summary', label: 'Summary' },
    { key: 'deliverables', label: 'Packaging' },
  ];

  return (
    <div data-brand={brand} className="min-h-screen flex flex-col app-canvas">
      {/* Top Navigation Bar */}
      <header className="no-print sticky top-0 z-30 app-surface border-b-2 brand-border">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3 sm:gap-6">
          <button
            type="button"
            onClick={() => setActiveTab('workspace')}
            className="flex items-center gap-2 text-left whitespace-nowrap min-w-0 shrink cursor-pointer"
          >
            <BrandMark brand={brand} size={28} />
            <span className="text-[14px] sm:text-[15px] font-bold tracking-tight brand-text truncate">
              {brandMeta.shortName}
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium app-text-secondary">
            {navItems.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                    active
                      ? 'brand-text brand-border font-semibold'
                      : 'border-transparent hover:text-[var(--text-primary)]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-semibold app-text app-surface-subtle border app-border-strong rounded-md app-row-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5 brand-accent-text" />
                  <span className="hidden sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 brand-text" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              aria-label="Print PDF"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-4 py-2 text-xs font-semibold rounded-md brand-bg brand-bg-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Print PDF</span>
            </button>
          </div>
        </div>
      </header>

      {/* Print-only Brand Header (Always Clean Light Mode) */}
      <div className="print-only px-6 pt-4 pb-3 border-b-2 brand-border mb-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandMark brand={brand} size={36} />
            <div>
              <h1 className="text-lg font-bold brand-text">{brandMeta.name}</h1>
              <p className="text-xs text-slate-600">
                GPFIRE v3.0 — {brandMeta.role} · {brandMeta.address}
              </p>
            </div>
          </div>
          <div className="text-right text-xs font-mono-num text-slate-700">
            <div className="font-semibold">{projectCode || 'UNSAVED'}</div>
            <div>{revision || 'Rev 00'}</div>
          </div>
        </div>
        <div className="mt-2 pt-2 border-t border-slate-200 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-700">
          <span><strong>Project:</strong> {projectName || 'Untitled Fire Protection Project'}</span>
          <span><strong>Client:</strong> {client || '-'}</span>
          <span><strong>Location:</strong> {location || '-'}</span>
          <span><strong>Consultant / Contractor:</strong> {consultant || brandMeta.name}</span>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-6 py-5 space-y-5">
        {/* Dual Brand Identity Switcher */}
        <div className="no-print flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight app-text">
              GPFIRE v3.0 — Foam &amp; Hydraulic Design Calculator
            </h1>
            <p className="text-xs app-text-muted mt-0.5">
              {brandMeta.name} · {brandMeta.role} · Prefix{' '}
              <span className="font-mono-num font-semibold brand-text">{brandMeta.prefix}</span>
            </p>
          </div>

          <div
            role="group"
            aria-label="Dual Brand Identity Switcher"
            className="flex flex-col sm:inline-flex sm:flex-row w-full sm:w-auto items-stretch sm:items-center gap-1 p-1 app-surface-subtle border app-border rounded-lg self-start"
          >
            <button
              type="button"
              onClick={() => switchBrand('GP')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer text-center ${
                brand === 'GP'
                  ? 'bg-[#14532D] dark:bg-[#15803D] text-white'
                  : 'app-text-secondary app-row-hover'
              }`}
            >
              Green Pen Consultancy (GP-)
            </button>
            <button
              type="button"
              onClick={() => switchBrand('TEL')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer text-center ${
                brand === 'TEL'
                  ? 'bg-[#7F1D1D] dark:bg-[#991B1B] text-[#FFF8EC] ring-1 ring-[#D4AF37]/50'
                  : 'app-text-secondary app-row-hover'
              }`}
            >
              Tele Fire Electromechanical (TEL-)
            </button>
          </div>
        </div>

        {/* Mobile Nav Strip */}
        <div className="no-print flex md:hidden items-center gap-1 overflow-x-auto pb-1">
          {navItems.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setActiveTab(item.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                activeTab === item.key
                  ? 'brand-bg'
                  : 'app-surface border app-border app-text-secondary'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Top Action Bar: Search, Filter, Auto-Fill, + New Project, Save */}
        <section
          aria-label="Project Search and Actions"
          className="no-print app-surface border app-border rounded-lg p-4 flex flex-wrap items-end gap-3"
        >
          <div className="flex flex-col gap-1 w-28">
            <label htmlFor="brandFilter" className="text-[11px] font-semibold app-text-secondary">
              Brand Filter
            </label>
            <select
              id="brandFilter"
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value as 'ALL' | 'GP' | 'TEL')}
              className="px-2.5 py-2 text-xs font-medium border rounded-md app-input"
            >
              <option value="ALL">All</option>
              <option value="GP">GP-</option>
              <option value="TEL">TEL-</option>
            </select>
          </div>

          <div className="flex flex-col gap-1 flex-1 min-w-[200px]">
            <label htmlFor="projectSearch" className="text-[11px] font-semibold app-text-secondary">
              Search Saved Projects
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 app-text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="projectSearch"
                type="text"
                value={projectSearch}
                onChange={(e) => setProjectSearch(e.target.value)}
                placeholder="Code, name, client, or location..."
                className="w-full pl-8 pr-2.5 py-2 text-xs border rounded-md app-input"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1 flex-1 min-w-[220px]">
            <label htmlFor="projectSelect" className="text-[11px] font-semibold app-text-secondary">
              Quick Select ({filteredProjects.length})
            </label>
            <select
              id="projectSelect"
              value={selectedCode}
              onChange={(e) => setSelectedCode(e.target.value)}
              className="px-2.5 py-2 text-xs border rounded-md app-input"
            >
              <option value="">-- Select Saved Project --</option>
              {filteredProjects.map((p) => (
                <option key={p.id} value={p.project_code}>
                  {p.project_code} — {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleAutoFill()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold app-text app-surface border app-border-strong rounded-md app-row-hover transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" /> Auto-Fill
            </button>
            <button
              type="button"
              onClick={handleNewProject}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold app-text app-surface border app-border-strong rounded-md app-row-hover transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" /> New Project
            </button>
            <button
              type="button"
              onClick={() => void handleSaveProject()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md brand-bg brand-bg-hover transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save Project'}
            </button>
            {currentProjectId && (
              <button
                type="button"
                onClick={() => void handleDeleteProject()}
                aria-label="Delete project"
                className="inline-flex items-center justify-center p-2 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900/70 rounded-md hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </section>

        {/* Quiet metadata, Auto-Sync toggle & feedback strip */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 text-xs app-text-secondary px-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              Record: <strong className="font-semibold brand-text">{statusLabel}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Active Prefix: <span className="font-mono-num brand-text font-semibold">{brandMeta.prefix}</span>
            </span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={handleToggleAutoSync}
              className={`inline-flex items-center gap-1.5 text-left font-semibold cursor-pointer hover:underline ${
                autoSync ? 'brand-text' : 'app-text-muted'
              }`}
              aria-pressed={autoSync}
            >
              {autoSync ? (
                <>
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Auto-Sync On
                    <span className="hidden sm:inline"> (Phase 2 → Hydraulics → Pump → BOQ → Summary)</span>
                  </span>
                </>
              ) : (
                <>
                  <Link2Off className="w-3.5 h-3.5 shrink-0" />
                  <span>Auto-Sync Paused</span>
                </>
              )}
            </button>
          </div>
          {toast && (
            <span
              role="status"
              className={`inline-flex items-center gap-1.5 font-medium ${
                toast.isError ? 'text-red-700 dark:text-red-400' : 'brand-text'
              }`}
            >
              {toast.isError && <AlertCircle className="w-3.5 h-3.5" />}
              {toast.text}
            </span>
          )}
        </div>

        {/* Saved Projects List / Table (per-project Documents drawer trigger, NO global upload bar) */}
        <SavedProjectsTable
          projects={filteredProjects}
          activeProjectCode={projectCode}
          onOpenWorkspace={(proj) => setWorkspaceProject(proj)}
          onLoadProject={(proj) => void loadProjectRecord(proj)}
        />

        {/* Workspace Tab */}
        {activeTab === 'workspace' && (
          <div className="space-y-5">
            {/* Phase 2 — Foam Demand Calculator */}
            <section className="app-surface border app-border rounded-lg p-5 print-section">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b app-border">
                <div className="flex items-center gap-2.5">
                  <Droplets className="w-4 h-4 brand-text shrink-0" />
                  <div>
                    <h2 className="text-base font-semibold app-text">
                      Phase 2 — Foam Demand Calculator
                    </h2>
                    <p className="text-xs app-text-muted">
                      NFPA 11 solution flow, concentrate ratio, water demand, and reserve supply
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void runFoamCalc()}
                  className="no-print inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md brand-bg brand-bg-hover transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Calculator className="w-3.5 h-3.5" /> Calculate Foam
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 mt-4">
                <div className="flex flex-col gap-1">
                  <label htmlFor="projectCode" className="text-xs font-medium app-text-secondary">
                    Project Code
                  </label>
                  <input
                    id="projectCode"
                    type="text"
                    value={projectCode}
                    onChange={(e) => setProjectCode(e.target.value.toUpperCase())}
                    className="px-3 py-2 text-sm font-mono-num border rounded-md app-input"
                  />
                </div>
                <div className="flex flex-col gap-1 sm:col-span-2">
                  <label htmlFor="projectName" className="text-xs font-medium app-text-secondary">
                    Project Name
                  </label>
                  <input
                    ref={projectNameInputRef}
                    id="projectName"
                    type="text"
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    placeholder="e.g., Tank Farm Bund Foam Suppression System"
                    className="px-3 py-2 text-sm border rounded-md app-input"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="revision" className="text-xs font-medium app-text-secondary">
                    Revision
                  </label>
                  <input
                    id="revision"
                    type="text"
                    value={revision}
                    onChange={(e) => setRevision(e.target.value)}
                    className="px-3 py-2 text-sm font-mono-num border rounded-md app-input"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="client" className="text-xs font-medium app-text-secondary">
                    Client
                  </label>
                  <input
                    id="client"
                    type="text"
                    value={client}
                    onChange={(e) => setClient(e.target.value)}
                    placeholder="Client organization"
                    className="px-3 py-2 text-sm border rounded-md app-input"
                  />
                </div>
                <div className="flex flex-col gap-1 sm:col-span-2">
                  <label htmlFor="consultant" className="text-xs font-medium app-text-secondary">
                    Consultant / Contractor Identity
                  </label>
                  <input
                    id="consultant"
                    type="text"
                    value={consultant}
                    onChange={(e) => setConsultant(e.target.value)}
                    className="px-3 py-2 text-sm border rounded-md app-input"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="location" className="text-xs font-medium app-text-secondary">
                    Location
                  </label>
                  <input
                    id="location"
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Emirate / Industrial Zone"
                    className="px-3 py-2 text-sm border rounded-md app-input"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="foamFlow" className="text-xs font-medium app-text-secondary">
                    Solution Flow Qs (L/min)
                  </label>
                  <input
                    id="foamFlow"
                    type="number"
                    min="0"
                    step="10"
                    value={foamInputs.solution_flow_lpm}
                    onChange={(e) =>
                      updateFoamField('solution_flow_lpm', Number(e.target.value) || 0)
                    }
                    className="px-3 py-2 text-sm font-mono-num border rounded-md app-input"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="foamConc" className="text-xs font-medium app-text-secondary">
                    Concentration c (%)
                  </label>
                  <input
                    id="foamConc"
                    type="number"
                    min="0.1"
                    max="100"
                    step="0.5"
                    value={foamInputs.concentration_pct}
                    onChange={(e) =>
                      updateFoamField('concentration_pct', Number(e.target.value) || 0)
                    }
                    className="px-3 py-2 text-sm font-mono-num border rounded-md app-input"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="foamDuration" className="text-xs font-medium app-text-secondary">
                    Duration (min)
                  </label>
                  <input
                    id="foamDuration"
                    type="number"
                    min="0"
                    step="1"
                    value={foamInputs.duration_min}
                    onChange={(e) => updateFoamField('duration_min', Number(e.target.value) || 0)}
                    className="px-3 py-2 text-sm font-mono-num border rounded-md app-input"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="foamReserve" className="text-xs font-medium app-text-secondary">
                    Reserve (%)
                  </label>
                  <input
                    id="foamReserve"
                    type="number"
                    min="0"
                    step="5"
                    value={foamInputs.reserve_pct}
                    onChange={(e) => updateFoamField('reserve_pct', Number(e.target.value) || 0)}
                    className="px-3 py-2 text-sm font-mono-num border rounded-md app-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-5 pt-4 border-t app-border">
                <div className="brand-tint-bg border brand-soft-border rounded-md p-3">
                  <div className="text-[11px] font-medium app-text-secondary">Foam Concentrate Required</div>
                  <div className="font-mono-num text-xl font-semibold brand-text mt-1">
                    {fmt(foamResult?.concentrate_required_l, 1)}{' '}
                    <span className="text-xs font-normal app-text-secondary">L</span>
                  </div>
                </div>
                <div className="app-surface-subtle border app-border rounded-md p-3">
                  <div className="text-[11px] font-medium app-text-secondary">Water Required</div>
                  <div className="font-mono-num text-xl font-semibold app-text mt-1">
                    {fmt(foamResult?.water_required_l, 1)}{' '}
                    <span className="text-xs font-normal app-text-secondary">L</span>
                  </div>
                </div>
                <div className="brand-tint-bg border brand-soft-border rounded-md p-3">
                  <div className="text-[11px] font-medium app-text-secondary">Concentrate w/ Reserve</div>
                  <div className="font-mono-num text-xl font-semibold brand-text mt-1">
                    {fmt(foamResult?.total_concentrate_with_reserve_l, 1)}{' '}
                    <span className="text-xs font-normal app-text-secondary">L</span>
                  </div>
                </div>
                <div className="app-surface-subtle border app-border rounded-md p-3">
                  <div className="text-[11px] font-medium app-text-secondary">Total Volume w/ Reserve</div>
                  <div className="font-mono-num text-xl font-semibold app-text mt-1">
                    {fmt(foamResult?.total_with_reserve_l, 1)}{' '}
                    <span className="text-xs font-normal app-text-secondary">L</span>
                  </div>
                </div>
              </div>

              {/* Clean proportional fluid bar */}
              <div className="mt-3">
                <div className="h-2.5 w-full rounded-full overflow-hidden flex app-surface-subtle border app-border">
                  <div
                    style={{ width: `${foamMix.waterPct}%` }}
                    className="bg-slate-500 dark:bg-slate-400 h-full"
                    title="Water volume share"
                  />
                  <div
                    style={{ width: `${Math.max(foamMix.concPct, 2)}%` }}
                    className="brand-bg h-full"
                    title="Primary foam concentrate share"
                  />
                  <div
                    style={{ width: `${Math.max(foamMix.resPct, foamInputs.reserve_pct > 0 ? 2 : 0)}%` }}
                    className="bg-amber-600 dark:bg-[#d4af37] h-full"
                    title="Reserve foam concentrate share"
                  />
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-[11px] app-text-muted mt-1.5">
                  <span>Water: {fmt(foamResult?.water_flow_lpm, 1)} L/min</span>
                  <span>Primary Concentrate: {fmt(foamResult?.concentrate_flow_lpm, 1)} L/min</span>
                  <span>Reserve Concentrate: {fmt(foamResult?.reserve_concentrate_l, 1)} L</span>
                </div>
              </div>
            </section>

            {/* Phase 3 & 5 — Hydraulic Loss Calculator */}
            <section className="app-surface border app-border rounded-lg p-5 print-section">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b app-border">
                <div className="flex items-center gap-2.5">
                  <Gauge className="w-4 h-4 brand-text shrink-0" />
                  <div>
                    <h2 className="text-base font-semibold app-text">
                      Phase 3 &amp; 5 — Hydraulic Loss Calculator
                    </h2>
                    <p className="text-xs app-text-muted">
                      ASME B36.10M Schedule 40 (DN50–DN200) · Hazen-Williams / Darcy-Weisbach
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void runHydCalc()}
                  className="no-print inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md brand-bg brand-bg-hover transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Calculator className="w-3.5 h-3.5" /> Calculate Hydraulics
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 mt-4">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="hydFlow" className="text-xs font-medium app-text-secondary">
                      Flow (L/min)
                    </label>
                    {autoSync && (
                      overrides.hyd_flow ? (
                        <button
                          type="button"
                          onClick={() => handleResetOverride('hyd_flow')}
                          className="no-print inline-flex items-center gap-0.5 text-[10px] font-semibold brand-accent-text hover:underline cursor-pointer"
                          title="Reset hydraulic flow to follow Phase 2 Qs"
                        >
                          <RotateCcw className="w-2.5 h-2.5" /> Manual · Reset
                        </button>
                      ) : (
                        <span className="no-print inline-flex items-center gap-0.5 text-[10px] font-medium brand-text">
                          <Link2 className="w-2.5 h-2.5" /> Synced to Qs
                        </span>
                      )
                    )}
                  </div>
                  <input
                    id="hydFlow"
                    type="number"
                    min="0"
                    step="10"
                    value={hydInputs.flow_lpm}
                    onChange={(e) => updateHydField('flow_lpm', Number(e.target.value) || 0)}
                    className="px-3 py-2 text-sm font-mono-num border rounded-md app-input"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="hydLength" className="text-xs font-medium app-text-secondary">
                    Pipe Length (m)
                  </label>
                  <input
                    id="hydLength"
                    type="number"
                    min="0"
                    step="1"
                    value={hydInputs.pipe_length_m}
                    onChange={(e) => updateHydField('pipe_length_m', Number(e.target.value) || 0)}
                    className="px-3 py-2 text-sm font-mono-num border rounded-md app-input"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="hydMethod" className="text-xs font-medium app-text-secondary">
                    Calculation Method
                  </label>
                  <select
                    id="hydMethod"
                    value={hydInputs.method}
                    onChange={(e) =>
                      updateHydField('method', e.target.value as 'Hazen-Williams' | 'Darcy-Weisbach')
                    }
                    className="px-3 py-2 text-sm border rounded-md app-input"
                  >
                    <option value="Hazen-Williams">Hazen-Williams</option>
                    <option value="Darcy-Weisbach">Darcy-Weisbach</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="hydPipeSize" className="text-xs font-medium app-text-secondary">
                    Pipe Size (Sch 40)
                  </label>
                  <select
                    id="hydPipeSize"
                    value={hydInputs.pipe_dn}
                    onChange={(e) => updateHydField('pipe_dn', e.target.value)}
                    className="px-3 py-2 text-sm font-mono-num border rounded-md app-input"
                  >
                    {(pipeSizes.length > 0
                      ? pipeSizes
                      : [{ dn: 'DN100', nps: '4"', id_mm: 102.26, od_mm: 114.3, wall_mm: 6.02, area_mm2: 8213 }]
                    ).map((p) => (
                      <option key={p.dn} value={p.dn}>
                        {p.dn} ({p.nps} · ID {p.id_mm} mm)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="hydCFactor" className="text-xs font-medium app-text-secondary">
                    C-Factor (Hazen-Williams)
                  </label>
                  <input
                    id="hydCFactor"
                    type="number"
                    min="1"
                    step="5"
                    value={hydInputs.c_factor}
                    onChange={(e) => updateHydField('c_factor', Number(e.target.value) || 120)}
                    className="px-3 py-2 text-sm font-mono-num border rounded-md app-input"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="hydMinorK" className="text-xs font-medium app-text-secondary">
                    Minor Loss Sum (K)
                  </label>
                  <input
                    id="hydMinorK"
                    type="number"
                    min="0"
                    step="0.5"
                    value={hydInputs.minor_loss_k}
                    onChange={(e) => updateHydField('minor_loss_k', Number(e.target.value) || 0)}
                    className="px-3 py-2 text-sm font-mono-num border rounded-md app-input"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="hydElevation" className="text-xs font-medium app-text-secondary">
                    Elevation Change (m)
                  </label>
                  <input
                    id="hydElevation"
                    type="number"
                    step="0.5"
                    value={hydInputs.elevation_m}
                    onChange={(e) => updateHydField('elevation_m', Number(e.target.value) || 0)}
                    className="px-3 py-2 text-sm font-mono-num border rounded-md app-input"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-sm app-text cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={hydInputs.is_foam_fluid}
                      onChange={(e) => updateHydField('is_foam_fluid', e.target.checked)}
                      className="w-4 h-4 rounded border app-border-strong accent-[var(--brand-primary)]"
                    />
                    Foam solution fluid check
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mt-5 pt-4 border-t app-border">
                <div className="app-surface-subtle border app-border rounded-md p-3">
                  <div className="text-[11px] font-medium app-text-secondary">Velocity</div>
                  <div
                    className={`font-mono-num text-xl font-semibold mt-1 ${
                      (hydResult?.velocity_ms ?? 0) > 6.1
                        ? 'text-red-700 dark:text-red-400'
                        : 'app-text'
                    }`}
                  >
                    {fmt(hydResult?.velocity_ms, 2)}{' '}
                    <span className="text-xs font-normal app-text-secondary">m/s</span>
                  </div>
                </div>
                <div className="app-surface-subtle border app-border rounded-md p-3">
                  <div className="text-[11px] font-medium app-text-secondary">Friction Loss</div>
                  <div className="font-mono-num text-xl font-semibold app-text mt-1">
                    {fmt(hydResult?.friction_loss_bar, 3)}{' '}
                    <span className="text-xs font-normal app-text-secondary">bar</span>
                  </div>
                  <div className="font-mono-num text-[11px] app-text-muted">
                    {fmt(hydResult?.friction_loss_bar_per_m, 4)} bar/m · {fmt(hydResult?.friction_loss_m, 2)} m
                  </div>
                </div>
                <div className="app-surface-subtle border app-border rounded-md p-3">
                  <div className="text-[11px] font-medium app-text-secondary">Minor Loss (K)</div>
                  <div className="font-mono-num text-xl font-semibold app-text mt-1">
                    {fmt(hydResult?.minor_loss_bar, 3)}{' '}
                    <span className="text-xs font-normal app-text-secondary">bar</span>
                  </div>
                  <div className="font-mono-num text-[11px] app-text-muted">
                    {fmt(hydResult?.minor_loss_m, 2)} m head
                  </div>
                </div>
                <div className="app-surface-subtle border app-border rounded-md p-3">
                  <div className="text-[11px] font-medium app-text-secondary">Elevation Head</div>
                  <div className="font-mono-num text-xl font-semibold app-text mt-1">
                    {fmt(hydResult?.elevation_loss_bar, 3)}{' '}
                    <span className="text-xs font-normal app-text-secondary">bar</span>
                  </div>
                  <div className="font-mono-num text-[11px] app-text-muted">
                    {fmt(hydResult?.elevation_head_m, 2)} m static
                  </div>
                </div>
                <div className="brand-tint-bg border brand-soft-border rounded-md p-3">
                  <div className="text-[11px] font-medium app-text-secondary">Total Pressure Drop</div>
                  <div className="font-mono-num text-xl font-semibold brand-text mt-1">
                    {fmt(hydResult?.total_pressure_drop_bar, 3)}{' '}
                    <span className="text-xs font-normal app-text-secondary">bar</span>
                  </div>
                  <div className="font-mono-num text-[11px] app-text-secondary">
                    {fmt(hydResult?.total_head_m, 2)} m total head
                  </div>
                </div>
              </div>

              {hydResult && (
                <div className="mt-3 text-xs app-text-secondary app-surface-subtle border app-border rounded-md px-3.5 py-2.5">
                  <strong className="app-text">{hydResult.method}</strong> · Re ={' '}
                  <span className="font-mono-num">{hydResult.reynolds_number.toLocaleString('en-US')}</span>
                  {hydResult.friction_factor_f !== null && (
                    <> · Darcy f = <span className="font-mono-num">{hydResult.friction_factor_f}</span></>
                  )}{' '}
                  · ρ = <span className="font-mono-num">{hydResult.fluid_density_kg_m3}</span> kg/m³ — {hydResult.notes}
                </div>
              )}
            </section>

            {/* Phase 6 — Pump Duty Point Calculator */}
            <section className="app-surface border app-border rounded-lg p-5 print-section">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b app-border">
                <div>
                  <h2 className="text-base font-semibold app-text">
                    Phase 6 — Pump Duty Point Calculator
                  </h2>
                  <p className="text-xs app-text-muted">
                    Hydraulic power, brake shaft power, IEC motor sizing, and NFPA 20 curve check points
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void runPumpCalc()}
                  className="no-print inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md brand-bg brand-bg-hover transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Calculator className="w-3.5 h-3.5" /> Calculate Pump
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 mt-4">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="pumpFlow" className="text-xs font-medium app-text-secondary">
                      Rated Flow (L/min)
                    </label>
                    {autoSync && (
                      overrides.pump_flow ? (
                        <button
                          type="button"
                          onClick={() => handleResetOverride('pump_flow')}
                          className="no-print inline-flex items-center gap-0.5 text-[10px] font-semibold brand-accent-text hover:underline cursor-pointer"
                          title="Reset pump flow to follow Hydraulics flow"
                        >
                          <RotateCcw className="w-2.5 h-2.5" /> Manual · Reset
                        </button>
                      ) : (
                        <span className="no-print inline-flex items-center gap-0.5 text-[10px] font-medium brand-text">
                          <Link2 className="w-2.5 h-2.5" /> Synced to Hyd.
                        </span>
                      )
                    )}
                  </div>
                  <input
                    id="pumpFlow"
                    type="number"
                    min="0"
                    step="10"
                    value={pumpInputs.flow_lpm}
                    onChange={(e) => updatePumpField('flow_lpm', Number(e.target.value) || 0)}
                    className="px-3 py-2 text-sm font-mono-num border rounded-md app-input"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="pumpHead" className="text-xs font-medium app-text-secondary">
                      Total Dynamic Head (m)
                    </label>
                    {autoSync && (
                      overrides.pump_head ? (
                        <button
                          type="button"
                          onClick={() => handleResetOverride('pump_head')}
                          className="no-print inline-flex items-center gap-0.5 text-[10px] font-semibold brand-accent-text hover:underline cursor-pointer"
                          title="Reset pump head to follow Hydraulics total head"
                        >
                          <RotateCcw className="w-2.5 h-2.5" /> Manual · Reset
                        </button>
                      ) : (
                        <span className="no-print inline-flex items-center gap-0.5 text-[10px] font-medium brand-text">
                          <Link2 className="w-2.5 h-2.5" /> Synced to Head
                        </span>
                      )
                    )}
                  </div>
                  <input
                    id="pumpHead"
                    type="number"
                    min="0"
                    step="0.5"
                    value={pumpInputs.head_m}
                    onChange={(e) => updatePumpField('head_m', Number(e.target.value) || 0)}
                    className="px-3 py-2 text-sm font-mono-num border rounded-md app-input"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="pumpEff" className="text-xs font-medium app-text-secondary">
                    Pump Efficiency (0–1)
                  </label>
                  <input
                    id="pumpEff"
                    type="number"
                    min="0.1"
                    max="1"
                    step="0.01"
                    value={pumpInputs.efficiency}
                    onChange={(e) =>
                      updatePumpField('efficiency', Number(e.target.value) || 0.72)
                    }
                    className="px-3 py-2 text-sm font-mono-num border rounded-md app-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-5 pt-4 border-t app-border">
                <div className="app-surface-subtle border app-border rounded-md p-3">
                  <div className="text-[11px] font-medium app-text-secondary">Hydraulic Power</div>
                  <div className="font-mono-num text-xl font-semibold app-text mt-1">
                    {fmt(pumpResult?.hydraulic_power_kw, 2)}{' '}
                    <span className="text-xs font-normal app-text-secondary">kW</span>
                  </div>
                  <div className="font-mono-num text-[11px] app-text-muted">
                    {fmt(pumpResult?.flow_m3h, 1)} m³/h @ {fmt(pumpResult?.head_bar, 2)} bar
                  </div>
                </div>
                <div className="app-surface-subtle border app-border rounded-md p-3">
                  <div className="text-[11px] font-medium app-text-secondary">Brake Power</div>
                  <div className="font-mono-num text-xl font-semibold app-text mt-1">
                    {fmt(pumpResult?.brake_power_kw, 2)}{' '}
                    <span className="text-xs font-normal app-text-secondary">kW</span>
                  </div>
                  <div className="text-[11px] app-text-muted">
                    At {(pumpInputs.efficiency * 100).toFixed(0)}% efficiency
                  </div>
                </div>
                <div className="brand-tint-bg border brand-soft-border rounded-md p-3">
                  <div className="text-[11px] font-medium app-text-secondary">Recommended Motor Sizing</div>
                  <div className="font-mono-num text-xl font-semibold brand-text mt-1">
                    {pumpResult ? pumpResult.recommended_motor_kw : '--'}{' '}
                    <span className="text-xs font-normal app-text-secondary">kW (IEC)</span>
                  </div>
                  <div className="text-[11px] app-text-secondary">15% non-overloading margin</div>
                </div>
              </div>

              {pumpResult && (
                <div className="mt-3 text-xs app-text-secondary app-surface-subtle border app-border rounded-md px-3.5 py-2.5">
                  {pumpResult.motor_sizing_note}
                </div>
              )}
            </section>

            {/* Quick inline Summary beneath Calculator */}
            <SummaryView
              foam={foamResult}
              hydraulic={hydResult}
              pump={pumpResult}
              boq={boqItems}
              lastRefreshed={lastRefreshed}
              onRefresh={() => void refreshAllCalculations()}
              onExportFull={() => void downloadExcel('/api/export/xlsx', 'Report')}
              exporting={exporting}
            />
          </div>
        )}

        {activeTab === 'references' && <ReferencesView />}

        {activeTab === 'boq' && (
          <BoqTable
            items={boqItems}
            autoSync={autoSync}
            onChange={(next) => {
              const synced = syncBoqWithEngineering(next, {
                autoSync,
                foamResult,
                hydInputs,
                hydResult,
                pumpInputs,
              });
              setBoqItems(synced);
              setLastRefreshed(nowTimeLabel());
            }}
            onExportBoq={() => void downloadExcel('/api/export/boq', 'BOQ')}
            exporting={exporting}
          />
        )}

        {activeTab === 'summary' && (
          <SummaryView
            foam={foamResult}
            hydraulic={hydResult}
            pump={pumpResult}
            boq={boqItems}
            lastRefreshed={lastRefreshed}
            onRefresh={() => void refreshAllCalculations()}
            onExportFull={() => void downloadExcel('/api/export/xlsx', 'Report')}
            exporting={exporting}
          />
        )}

        {activeTab === 'deliverables' && <DeliverablesView />}
      </main>

      <footer className="no-print border-t app-border app-surface mt-8">
        <div className="max-w-[1380px] mx-auto px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-xs app-text-muted">
          <span>{brandMeta.name} · {brandMeta.address}</span>
          <span>GPFIRE v3.0 — Foam &amp; Hydraulic Design Calculator</span>
        </div>
      </footer>

      {/* Dedicated Per-Project Workspace & Scoped Documents Drawer */}
      <ProjectWorkspaceDrawer
        project={workspaceProject}
        onClose={() => setWorkspaceProject(null)}
        onLoadToCalculator={(proj) => void loadProjectRecord(proj)}
        onAttachmentsChanged={() => void fetchProjects()}
      />
    </div>
  );
}
