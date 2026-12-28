import { Plus, Trash2, FileSpreadsheet, Link2, RotateCcw } from 'lucide-react';
import type { BoqItem } from '../shared/types.ts';
import { detectBoqSyncKey } from '../shared/sync.ts';

interface BoqTableProps {
  items: BoqItem[];
  autoSync: boolean;
  onChange: (items: BoqItem[]) => void;
  onExportBoq: () => void;
  exporting?: boolean;
}

function fmtCurrency(val: number): string {
  return Number.isFinite(val)
    ? val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '0.00';
}

export function BoqTable({ items, autoSync, onChange, onExportBoq, exporting }: BoqTableProps) {
  const grandTotal = items.reduce(
    (sum, item) => sum + (Number(item.qty) || 0) * (Number(item.unit_rate) || 0),
    0
  );

  const updateItem = (idx: number, patch: Partial<BoqItem>, markManual = false) => {
    const next = items.map((item, i) => {
      if (i !== idx) return item;
      const syncKey = detectBoqSyncKey(item);
      if (markManual && syncKey) {
        return { ...item, ...patch, sync_key: syncKey, manual_override: true };
      }
      return { ...item, ...patch };
    });
    onChange(next);
  };

  const resetItemSync = (idx: number) => {
    const next = items.map((item, i) =>
      i === idx ? { ...item, manual_override: false } : item
    );
    onChange(next);
  };

  const addRow = () => {
    onChange([
      ...items,
      {
        id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        description: '',
        unit: 'No.',
        qty: 1,
        unit_rate: 0,
        notes: '',
      },
    ]);
  };

  const removeRow = (idx: number) => {
    onChange(items.filter((_, i) => i !== idx));
  };

  return (
    <section className="app-surface border app-border rounded-lg p-5 print-section">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b app-border">
        <div>
          <h2 className="text-base font-semibold app-text">
            Phase 7 &amp; 8 — Bill of Quantities (BOQ — AED)
          </h2>
          <p className="text-xs app-text-muted mt-0.5">
            Editable schedule linked to Phase 2 &amp; Hydraulics when Auto-Sync is active. Excel export includes live formulas (=D*E and =SUM).
          </p>
        </div>
        <div className="flex items-center gap-2 no-print">
          <button
            type="button"
            onClick={addRow}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium app-text app-surface border app-border-strong rounded-md app-row-hover transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" /> Add Row
          </button>
          <button
            type="button"
            onClick={onExportBoq}
            disabled={exporting}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md brand-bg brand-bg-hover transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            {exporting ? 'Exporting...' : 'Export BOQ (.xlsx)'}
          </button>
        </div>
      </div>

      <div className="overflow-x-auto mt-4">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="app-surface-subtle border-y app-border text-xs font-semibold app-text-secondary">
              <th className="py-2.5 px-2 text-center w-[5%]">#</th>
              <th className="py-2.5 px-2 text-left w-[33%]">Description</th>
              <th className="py-2.5 px-2 text-center w-[8%]">Unit</th>
              <th className="py-2.5 px-2 text-right w-[12%]">Qty</th>
              <th className="py-2.5 px-2 text-right w-[13%]">Unit Rate (AED)</th>
              <th className="py-2.5 px-2 text-right w-[13%]">Total (AED)</th>
              <th className="py-2.5 px-2 text-left w-[12%]">Notes</th>
              <th className="py-2.5 px-2 text-center w-[4%] no-print"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {items.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-xs app-text-muted">
                  No BOQ line items yet. Click &ldquo;Add Row&rdquo; to add materials or equipment.
                </td>
              </tr>
            ) : (
              items.map((item, idx) => {
                const rowTotal = (Number(item.qty) || 0) * (Number(item.unit_rate) || 0);
                const syncKey = detectBoqSyncKey(item);
                const isLinked = autoSync && Boolean(syncKey) && !item.manual_override;
                const isOverridden = autoSync && Boolean(syncKey) && Boolean(item.manual_override);
                return (
                  <tr key={item.id} className="app-row-hover align-middle">
                    <td className="py-2 px-2 text-center font-mono-num text-xs app-text-muted">
                      {idx + 1}
                    </td>
                    <td className="py-1.5 px-1.5">
                      <input
                        type="text"
                        value={item.description}
                        onChange={(e) => updateItem(idx, { description: e.target.value })}
                        placeholder="Equipment or piping description"
                        className="w-full px-2 py-1.5 text-xs border rounded app-input"
                      />
                    </td>
                    <td className="py-1.5 px-1.5">
                      <input
                        type="text"
                        value={item.unit}
                        onChange={(e) => updateItem(idx, { unit: e.target.value })}
                        className="w-full px-2 py-1.5 text-xs text-center border rounded app-input"
                      />
                    </td>
                    <td className="py-1.5 px-1.5">
                      <div className="flex flex-col items-end gap-0.5">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={item.qty}
                          onChange={(e) =>
                            updateItem(idx, { qty: Number(e.target.value) || 0 }, true)
                          }
                          className="w-full px-2 py-1.5 text-xs text-right font-mono-num border rounded app-input"
                        />
                        {isLinked && syncKey !== 'pump_set' && (
                          <span className="no-print inline-flex items-center gap-0.5 text-[10px] brand-text font-medium">
                            <Link2 className="w-2.5 h-2.5" /> Auto-linked
                          </span>
                        )}
                        {isOverridden && syncKey !== 'pump_set' && (
                          <button
                            type="button"
                            onClick={() => resetItemSync(idx)}
                            className="no-print inline-flex items-center gap-0.5 text-[10px] brand-accent-text hover:underline cursor-pointer"
                            title="Reset quantity back to auto-sync"
                          >
                            <RotateCcw className="w-2.5 h-2.5" /> Manual · Reset
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-1.5 px-1.5">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.unit_rate}
                        onChange={(e) => updateItem(idx, { unit_rate: Number(e.target.value) || 0 })}
                        className="w-full px-2 py-1.5 text-xs text-right font-mono-num border rounded app-input"
                      />
                    </td>
                    <td className="py-2 px-2 text-right font-mono-num text-xs font-semibold app-text whitespace-nowrap">
                      {fmtCurrency(rowTotal)}
                    </td>
                    <td className="py-1.5 px-1.5">
                      <input
                        type="text"
                        value={item.notes}
                        onChange={(e) => updateItem(idx, { notes: e.target.value })}
                        placeholder="UL/FM, spec..."
                        className="w-full px-2 py-1.5 text-xs border rounded app-input"
                      />
                    </td>
                    <td className="py-1.5 px-1 text-center no-print">
                      <button
                        type="button"
                        onClick={() => removeRow(idx)}
                        aria-label="Delete BOQ row"
                        className="p-1.5 app-text-muted hover:text-red-700 dark:hover:text-red-400 rounded hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          <tfoot>
            <tr className="brand-tint-bg border-t-2 brand-border">
              <td colSpan={5} className="py-3 px-3 text-right text-xs font-bold brand-text uppercase tracking-wide">
                Grand Total (AED)
              </td>
              <td className="py-3 px-2 text-right font-mono-num text-sm font-bold brand-text whitespace-nowrap">
                {fmtCurrency(grandTotal)}
              </td>
              <td colSpan={2} className="py-3 px-2 text-[11px] app-text-secondary">
                Excl. VAT
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
