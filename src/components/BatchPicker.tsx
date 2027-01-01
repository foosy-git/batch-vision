import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, Check } from 'lucide-react';
import type { BatchSummary } from '../types';

interface Props {
  batches: BatchSummary[];
  selectedCode: string;
  onSelect: (code: string) => void;
  excludeCode?: string;
  allowNone?: boolean;
  label?: string;
  compact?: boolean;
}

const GROUPS = [
  { key: 'LIVE_PLANT', label: 'Live Plant Runs (B101+)', dot: 'bg-indigo-600' },
  { key: 'Fault / Deviation', label: 'Fault / Deviation (B091–B100)', dot: 'bg-rose-600' },
  { key: 'Raman PAT / APC', label: 'Raman PAT Golden (B061–B090)', dot: 'bg-teal-600' },
  { key: 'Operator-Controlled', label: 'Operator-Controlled (B031–B060)', dot: 'bg-amber-500' },
  { key: 'Recipe-Driven', label: 'Recipe-Driven (B001–B030)', dot: 'bg-slate-400' },
] as const;

export const BatchPicker: React.FC<Props> = ({
  batches,
  selectedCode,
  onSelect,
  excludeCode,
  allowNone = false,
  label,
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const selected = useMemo(
    () => batches.find((b) => b.batchCode === selectedCode) ?? null,
    [batches, selectedCode]
  );

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GROUPS.map((g) => {
      const items = batches.filter((b) => {
        const isLivePlant = b.sourceType === 'live_plant' || b.batchId > 100;
        if (g.key === 'LIVE_PLANT') {
          if (!isLivePlant) return false;
        } else {
          if (isLivePlant || b.controlStrategy !== g.key) return false;
        }
        if (excludeCode && b.batchCode === excludeCode) return false;
        if (!q) return true;
        return (
          b.batchCode.toLowerCase().includes(q) ||
          (b.liveBatchId || '').toLowerCase().includes(q) ||
          (b.reactorId || '').toLowerCase().includes(q) ||
          b.diagnosticLabel.toLowerCase().includes(q) ||
          b.status.toLowerCase().includes(q)
        );
      });
      if (g.key === 'LIVE_PLANT') {
        items.sort((a, b) => b.batchId - a.batchId);
      }
      return { ...g, items };
    }).filter((g) => g.items.length > 0);
  }, [batches, query, excludeCode]);

  const statusDot = (status?: string) => {
    if (status === 'Deviation') return 'bg-rose-600';
    if (status === 'Alert') return 'bg-amber-500';
    return 'bg-teal-600';
  };

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white text-left transition hover:border-slate-300 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/15 ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-1.5 text-xs shadow-sm'
        }`}
      >
        <span className="flex items-center gap-2 truncate">
          {label && (
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              {label}
            </span>
          )}
          {selected ? (
            <>
              <span className={`h-2 w-2 shrink-0 rounded-full ${statusDot(selected.status)}`} />
              <span className="font-mono font-bold text-slate-900">{selected.batchCode}</span>
              <span className="hidden text-slate-500 sm:inline">
                {selected.finalTiterGL.toFixed(1)} g/L
              </span>
              {!compact && (
                <span className="hidden max-w-[140px] truncate rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 md:inline">
                  {selected.controlStrategy.split(' ')[0]}
                </span>
              )}
            </>
          ) : (
            <span className="font-medium text-slate-500">None</span>
          )}
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
      </button>

      {open && (
        <div className="absolute left-0 z-50 mt-1.5 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="border-b border-slate-100 p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search batch ID or fault (e.g. B092, pH)…"
                autoFocus
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto p-1.5">
            {allowNone && (
              <button
                type="button"
                onClick={() => {
                  onSelect('');
                  setOpen(false);
                }}
                className={`mb-1 flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs ${
                  !selectedCode
                    ? 'bg-slate-100 font-semibold text-slate-900'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span>No comparison overlay</span>
                {!selectedCode && <Check className="h-3.5 w-3.5 text-teal-700" />}
              </button>
            )}

            {grouped.map((grp) => (
              <div key={grp.key} className="mb-2 last:mb-0">
                <div className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <span className={`h-1.5 w-1.5 rounded-full ${grp.dot}`} />
                  {grp.label}
                </div>
                {grp.items.map((b) => {
                  const isSel = b.batchCode === selectedCode;
                  return (
                    <button
                      key={b.batchCode}
                      type="button"
                      onClick={() => {
                        onSelect(b.batchCode);
                        setOpen(false);
                        setQuery('');
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                        isSel
                          ? 'bg-teal-50 text-teal-950'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDot(b.status)}`} />
                          <span className="font-mono font-bold text-slate-900">{b.batchCode}</span>
                          <span className="truncate text-[11px] text-slate-500">
                            {b.faultActive ? b.diagnosticLabel : b.status}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 font-mono text-[11px] font-semibold tabular-nums ${
                          b.finalTiterGL < 20 ? 'text-rose-600' : 'text-slate-700'
                        }`}
                      >
                        {b.finalTiterGL.toFixed(1)} g/L
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}

            {grouped.length === 0 && (
              <div className="py-6 text-center text-xs text-slate-400">
                No matching batches found
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
