import { RefreshCw, FileSpreadsheet } from 'lucide-react';
import type { BoqItem, FoamResult, HydraulicResult, PumpResult } from '../shared/types.ts';

interface SummaryViewProps {
  foam: FoamResult | null;
  hydraulic: HydraulicResult | null;
  pump: PumpResult | null;
  boq: BoqItem[];
  lastRefreshed: string;
  onRefresh: () => void;
  onExportFull: () => void;
  exporting?: boolean;
}

function fmt(val: number | undefined | null, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '--';
  return val.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function SummaryView({
  foam,
  hydraulic,
  pump,
  boq,
  lastRefreshed,
  onRefresh,
  onExportFull,
  exporting,
}: SummaryViewProps) {
  const boqTotal = boq.reduce(
    (sum, item) => sum + (Number(item.qty) || 0) * (Number(item.unit_rate) || 0),
    0
  );

  const summaryRows: Array<{
    phase: string;
    parameter: string;
    value: string;
    unit: string;
    notes: string;
  }> = [
    {
      phase: 'Phase 2 — Foam Demand',
      parameter: 'Solution Flow Rate (Qs)',
      value: fmt(foam?.solution_flow_lpm, 1),
      unit: 'L/min',
      notes: foam ? `${foam.concentration_pct}% concentration · ${foam.duration_min} min` : 'Not calculated',
    },
    {
      phase: 'Phase 2 — Foam Demand',
      parameter: 'Foam Concentrate Required',
      value: fmt(foam?.concentrate_required_l, 1),
      unit: 'L',
      notes: foam ? `Primary discharge (${fmt(foam.concentrate_flow_lpm, 1)} L/min)` : 'Not calculated',
    },
    {
      phase: 'Phase 2 — Foam Demand',
      parameter: 'Water Required',
      value: fmt(foam?.water_required_l, 1),
      unit: 'L',
      notes: foam ? `Water flow ${fmt(foam.water_flow_lpm, 1)} L/min` : 'Not calculated',
    },
    {
      phase: 'Phase 2 — Foam Demand',
      parameter: 'Total Volume with Reserve',
      value: fmt(foam?.total_with_reserve_l, 1),
      unit: 'L',
      notes: foam ? `Includes ${foam.reserve_pct}% concentrate reserve (${fmt(foam.reserve_concentrate_l, 1)} L)` : 'Not calculated',
    },
    {
      phase: 'Phase 3 & 5 — Hydraulics',
      parameter: 'Pipe Size & Method',
      value: hydraulic ? `${hydraulic.pipe_dn}` : '--',
      unit: hydraulic ? `ID ${hydraulic.pipe_id_mm} mm` : '-',
      notes: hydraulic ? `${hydraulic.method} · Length ${hydraulic.pipe_length_m} m` : 'Not calculated',
    },
    {
      phase: 'Phase 3 & 5 — Hydraulics',
      parameter: 'Flow Velocity',
      value: fmt(hydraulic?.velocity_ms, 2),
      unit: 'm/s',
      notes: hydraulic ? (hydraulic.velocity_ms > 6.1 ? 'Exceeds 6.1 m/s guideline' : 'Within standard limits') : 'Not calculated',
    },
    {
      phase: 'Phase 3 & 5 — Hydraulics',
      parameter: 'Friction Loss',
      value: fmt(hydraulic?.friction_loss_bar, 3),
      unit: 'bar',
      notes: hydraulic ? `${fmt(hydraulic.friction_loss_bar_per_m, 4)} bar/m · ${fmt(hydraulic.friction_loss_m, 2)} m head` : 'Not calculated',
    },
    {
      phase: 'Phase 3 & 5 — Hydraulics',
      parameter: 'Total Pressure Drop',
      value: fmt(hydraulic?.total_pressure_drop_bar, 3),
      unit: 'bar',
      notes: hydraulic ? `Total head ${fmt(hydraulic.total_head_m, 2)} m (incl. K=${hydraulic.minor_loss_k}, elev=${hydraulic.elevation_m} m)` : 'Not calculated',
    },
    {
      phase: 'Phase 6 — Pump Duty',
      parameter: 'Hydraulic Power',
      value: fmt(pump?.hydraulic_power_kw, 2),
      unit: 'kW',
      notes: pump ? `${pump.flow_lpm} L/min (${pump.flow_m3h} m³/h) @ ${pump.head_m} m` : 'Not calculated',
    },
    {
      phase: 'Phase 6 — Pump Duty',
      parameter: 'Brake Power',
      value: fmt(pump?.brake_power_kw, 2),
      unit: 'kW',
      notes: pump ? `Pump efficiency ${(pump.efficiency * 100).toFixed(0)}%` : 'Not calculated',
    },
    {
      phase: 'Phase 6 — Pump Duty',
      parameter: 'Recommended Motor Rating',
      value: pump ? String(pump.recommended_motor_kw) : '--',
      unit: 'kW',
      notes: pump ? `IEC standard frame (15% margin); churn ≤ ${pump.nfpa20_max_churn_head_m} m` : 'Not calculated',
    },
    {
      phase: 'Phase 7 & 8 — BOQ',
      parameter: 'Grand Total (Excl. VAT)',
      value: fmt(boqTotal, 2),
      unit: 'AED',
      notes: `${boq.length} line item${boq.length === 1 ? '' : 's'}`,
    },
  ];

  return (
    <section className="app-surface border app-border rounded-lg p-5 print-section">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b app-border">
        <div>
          <h2 className="text-base font-semibold app-text">
            Phase 9 — Final Results Summary
          </h2>
          <p className="text-xs app-text-muted mt-0.5">
            Consolidated outputs across Foam Demand, Hydraulics, Pump Duty, and BOQ · Updated {lastRefreshed || 'just now'}
          </p>
        </div>
        <div className="flex items-center gap-2 no-print">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium app-text app-surface border app-border-strong rounded-md app-row-hover transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh Summary
          </button>
          <button
            type="button"
            onClick={onExportFull}
            disabled={exporting}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md brand-bg brand-bg-hover transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            {exporting ? 'Exporting...' : 'Export Full Report (.xlsx)'}
          </button>
        </div>
      </div>

      <div className="overflow-x-auto mt-4">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="app-surface-subtle border-y app-border text-xs font-semibold app-text-secondary">
              <th className="py-2.5 px-3 text-left w-[22%]">Phase / Module</th>
              <th className="py-2.5 px-3 text-left w-[26%]">Parameter</th>
              <th className="py-2.5 px-3 text-right w-[14%]">Value</th>
              <th className="py-2.5 px-3 text-left w-[12%]">Unit</th>
              <th className="py-2.5 px-3 text-left w-[26%]">Engineering Basis / Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {summaryRows.map((row, idx) => (
              <tr key={idx} className="app-row-hover">
                <td className="py-2.5 px-3 text-xs font-medium app-text-secondary">{row.phase}</td>
                <td className="py-2.5 px-3 text-xs font-semibold app-text">{row.parameter}</td>
                <td className="py-2.5 px-3 text-right font-mono-num text-xs font-semibold brand-text">
                  {row.value}
                </td>
                <td className="py-2.5 px-3 font-mono-num text-xs app-text-secondary">{row.unit}</td>
                <td className="py-2.5 px-3 text-xs app-text-muted">{row.notes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
