import { useEffect, useState } from 'react';
import { Search, AlertTriangle } from 'lucide-react';
import type { NfpaReference } from '../shared/types.ts';

const CATEGORIES = [
  'All',
  'NFPA 11',
  'NFPA 13',
  'NFPA 15',
  'NFPA 20',
  'NFPA 30',
  'UAE FLS Code',
];

export function ReferencesView() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [items, setItems] = useState<NfpaReference[]>([]);
  const [notice, setNotice] = useState(
    'Verify the adopted code edition against the Authority Having Jurisdiction (Civil Defence) prior to formal submittal.'
  );
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const catParam = category === 'All' ? '' : category;
        const res = await fetch(
          `/api/references/nfpa?q=${encodeURIComponent(query.trim())}&category=${encodeURIComponent(catParam)}`
        );
        if (!res.ok) return;
        const data = await res.json();
        if (active) {
          setItems(data.references || []);
          if (data.manual_check_notice) setNotice(data.manual_check_notice);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    const timer = setTimeout(load, 120);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, category]);

  return (
    <section className="app-surface border app-border rounded-lg p-5 print-section">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 pb-4 border-b app-border">
        <div>
          <h2 className="text-base font-semibold app-text">
            References — NFPA &amp; UAE FLS Code
          </h2>
          <p className="text-xs app-text-muted mt-0.5">
            Searchable engineering clauses across NFPA 11, 13, 15, 20, 30, and UAE Fire &amp; Life Safety Code.
          </p>
        </div>
        <div className="relative w-full md:w-72 no-print">
          <Search className="w-4 h-4 app-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search clause, standard, or topic..."
            className="w-full pl-9 pr-3 py-2 text-sm border rounded-md app-input"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 py-3 no-print">
        {CATEGORIES.map((cat) => {
          const active = category === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'brand-bg'
                  : 'app-surface-subtle app-text-secondary app-row-hover border app-border'
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>

      <div className="flex items-start gap-2.5 bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/60 rounded-md px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 mb-4">
        <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
        <span>
          <strong className="font-semibold">Manual Edition Check Required:</strong> {notice}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="app-surface-subtle border-y app-border text-left text-xs font-semibold app-text-secondary">
              <th className="py-2.5 px-3 w-[14%]">Standard</th>
              <th className="py-2.5 px-3 w-[16%]">Clause</th>
              <th className="py-2.5 px-3 w-[24%]">Topic</th>
              <th className="py-2.5 px-3 w-[46%]">Summary &amp; Check Note</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {loading && items.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-8 text-center app-text-muted text-xs">
                  Loading code references...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-8 text-center app-text-muted text-xs">
                  No clauses matched your search filter.
                </td>
              </tr>
            ) : (
              items.map((ref, idx) => (
                <tr key={`${ref.code}-${ref.clause}-${idx}`} className="app-row-hover align-top">
                  <td className="py-3 px-3 font-semibold brand-text whitespace-nowrap">
                    {ref.code}
                  </td>
                  <td className="py-3 px-3 font-mono-num text-xs app-text-secondary">
                    {ref.clause}
                  </td>
                  <td className="py-3 px-3 font-medium app-text">{ref.title}</td>
                  <td className="py-3 px-3 app-text-secondary text-xs leading-relaxed">
                    <p>{ref.summary}</p>
                    <p className="app-text-muted mt-1">{ref.edition_note}</p>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
