import React, { useMemo, useState } from 'react';
import {
  Search,
  Download,
  FileText,
  Eye,
  X,
  ArrowUpDown,
  AlertTriangle,
  CheckCircle2,
  Database,
} from 'lucide-react';
import type { BatchDetailPayload, BatchStatus, BatchSummary, ControlStrategy, OverviewPayload } from '../types';
import { exportBatchCsv, exportCampaignCsv, printDeviationReport } from '../utils/export';

interface Props {
  overview: OverviewPayload;
  onInspectBatch: (code: string) => void;
  onFetchBatch: (code: string) => Promise<BatchDetailPayload | null>;
}

type SortKey = 'batchId' | 'finalTiterGL' | 'totalPenicillinKg' | 'maxT2' | 'maxSpe' | 'durationH';

export const BatchRegistryView: React.FC<Props> = ({
  overview,
  onInspectBatch,
  onFetchBatch,
}) => {
  const [search, setSearch] = useState('');
  const [regimeFilter, setRegimeFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('batchId');
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [drawerBatch, setDrawerBatch] = useState<BatchDetailPayload | null>(null);
  const [drawerLoading, setDrawerLoading] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = overview.batches.filter((b) => {
      if (regimeFilter !== 'ALL' && b.controlStrategy !== regimeFilter) return false;
      if (statusFilter !== 'ALL' && b.status !== statusFilter) return false;
      if (q) {
        const hay = `${b.batchCode} ${b.controlStrategy} ${b.diagnosticLabel} ${b.contributors[0]?.label ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      const diff = Number(a[sortKey]) - Number(b[sortKey]);
      return sortAsc ? diff : -diff;
    });
  }, [overview.batches, search, regimeFilter, statusFilter, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(key === 'batchId');
    }
  };

  const openDossier = async (code: string) => {
    setDrawerLoading(true);
    const detail = await onFetchBatch(code);
    setDrawerBatch(detail);
    setDrawerLoading(false);
  };

  const statusBadge = (status: BatchStatus) => {
    if (status === 'Deviation')
      return 'bg-rose-50 text-rose-700 ring-1 ring-rose-200';
    if (status === 'Alert')
      return 'bg-amber-50 text-amber-700 ring-1 ring-amber-200';
    return 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200';
  };

  return (
    <div className="space-y-4">
      {/* Filter & Bulk Export Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search batch ID, fault mode, or CPP…"
              className="w-64 rounded-lg border border-slate-300 bg-white py-1.5 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
            />
          </div>

          <select
            value={regimeFilter}
            onChange={(e) => setRegimeFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-500 focus:outline-none"
          >
            <option value="ALL">All Control Regimes (100)</option>
            {(['Recipe-Driven', 'Operator-Controlled', 'Raman PAT / APC', 'Fault / Deviation'] as ControlStrategy[]).map(
              (r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              )
            )}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-500 focus:outline-none"
          >
            <option value="ALL">All QA Dispositions</option>
            <option value="In-Control">In-Control</option>
            <option value="Alert">Alert</option>
            <option value="Deviation">Deviation</option>
          </select>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="font-mono text-xs text-slate-500">
            Showing <strong className="text-slate-900">{filtered.length}</strong> / 100 batches
          </span>
          <button
            onClick={() => exportCampaignCsv(filtered, overview.dataset.doi)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" /> Export Campaign CSV
          </button>
        </div>
      </div>

      {/* High-Density Campaign Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">
                  <button onClick={() => toggleSort('batchId')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    Batch <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3">Control Strategy</th>
                <th className="px-3 py-3">QA Disposition</th>
                <th className="px-3 py-3 text-right">
                  <button onClick={() => toggleSort('finalTiterGL')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    Final Titer <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button onClick={() => toggleSort('totalPenicillinKg')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    Yield (kg) <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button onClick={() => toggleSort('maxT2')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    Peak T² <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button onClick={() => toggleSort('maxSpe')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    Peak SPE <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3">Diagnostic Assessment</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((b: BatchSummary) => (
                <tr key={b.batchCode} className="transition hover:bg-slate-50/80">
                  <td className="px-4 py-2.5 font-mono font-bold text-slate-900">{b.batchCode}</td>
                  <td className="px-3 py-2.5 text-slate-600">{b.controlStrategy}</td>
                  <td className="px-3 py-2.5">
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusBadge(b.status)}`}>
                      {b.status === 'In-Control' ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : (
                        <AlertTriangle className="h-3 w-3" />
                      )}
                      {b.status}
                    </span>
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-mono font-bold ${
                      b.finalTiterGL < 20 ? 'text-rose-600' : 'text-slate-900'
                    }`}
                  >
                    {b.finalTiterGL.toFixed(2)} g/L
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-700">
                    {b.totalPenicillinKg.toLocaleString()}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-mono ${
                      b.maxT2 > overview.mspcLimits.t2Action99 ? 'font-bold text-rose-600' : 'text-slate-600'
                    }`}
                  >
                    {b.maxT2.toFixed(1)}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-mono ${
                      b.maxSpe > overview.mspcLimits.speAction99 ? 'font-bold text-rose-600' : 'text-slate-600'
                    }`}
                  >
                    {b.maxSpe.toFixed(1)}
                  </td>
                  <td className="max-w-[170px] truncate px-2.5 py-2.5 text-slate-600" title={b.diagnosticLabel}>
                    {b.diagnosticLabel}
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        onClick={() => onInspectBatch(b.batchCode)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-teal-400 hover:text-teal-700"
                      >
                        <Eye className="h-3 w-3" /> Monitor
                      </button>
                      <button
                        onClick={() => openDossier(b.batchCode)}
                        className="inline-flex items-center gap-1 rounded-md bg-teal-50 px-2 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                      >
                        <FileText className="h-3 w-3" /> Dossier
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit-Ready Batch Dossier Slide-Over Drawer */}
      {(drawerBatch || drawerLoading) && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-sm"
          onClick={() => setDrawerBatch(null)}
        >
          <div
            className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {drawerLoading || !drawerBatch ? (
              <div className="flex flex-1 items-center justify-center text-sm text-slate-500">
                Loading batch audit dossier…
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-lg font-bold text-slate-900">
                        {drawerBatch.meta.batchCode}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusBadge(drawerBatch.meta.status)}`}
                      >
                        {drawerBatch.meta.status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {drawerBatch.meta.controlStrategy} · {drawerBatch.meta.durationH.toFixed(1)} h ·{' '}
                      {drawerBatch.meta.rawSampleCount.toLocaleString()} raw records
                    </p>
                  </div>
                  <button
                    onClick={() => setDrawerBatch(null)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 text-xs">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <div className="text-[10px] font-semibold uppercase text-slate-500">Final Titer</div>
                      <div className="mt-1 font-mono text-lg font-bold text-slate-900">
                        {drawerBatch.meta.finalTiterGL.toFixed(2)} g/L
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <div className="text-[10px] font-semibold uppercase text-slate-500">Total Yield</div>
                      <div className="mt-1 font-mono text-lg font-bold text-slate-900">
                        {drawerBatch.meta.totalPenicillinKg.toLocaleString()} kg
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <div className="text-[10px] font-semibold uppercase text-slate-500">Peak T² / SPE</div>
                      <div className="mt-1 font-mono text-lg font-bold text-slate-900">
                        {drawerBatch.meta.maxT2.toFixed(0)} / {drawerBatch.meta.maxSpe.toFixed(0)}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 p-4">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-teal-700">
                      Diagnostic Assessment
                    </div>
                    <p className="mt-1 text-sm font-semibold text-slate-900">
                      {drawerBatch.meta.diagnosticLabel}
                    </p>
                    <div className="mt-2 grid grid-cols-2 gap-2 text-slate-600">
                      <div>
                        Temp Range:{' '}
                        <strong className="font-mono text-slate-900">
                          {drawerBatch.meta.minTempC.toFixed(1)}–{drawerBatch.meta.maxTempC.toFixed(1)} °C
                        </strong>
                      </div>
                      <div>
                        pH Range:{' '}
                        <strong className="font-mono text-slate-900">
                          {drawerBatch.meta.minPh.toFixed(2)}–{drawerBatch.meta.maxPh.toFixed(2)}
                        </strong>
                      </div>
                      <div>
                        Min DO₂:{' '}
                        <strong className="font-mono text-slate-900">
                          {drawerBatch.meta.minDoMgL.toFixed(2)} mg/L
                        </strong>
                      </div>
                      <div>
                        Peak Biomass:{' '}
                        <strong className="font-mono text-slate-900">
                          {drawerBatch.meta.peakBiomassGL?.toFixed(2) ?? '—'} g/L
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Top Multivariate PCA Contributors
                    </div>
                    <div className="space-y-2">
                      {drawerBatch.meta.contributors.slice(0, 5).map((c) => (
                        <div key={c.variable} className="space-y-1">
                          <div className="flex justify-between font-medium">
                            <span className="text-slate-800">{c.label}</span>
                            <span className="font-mono text-slate-600">
                              {c.sharePct.toFixed(1)}% ({c.peakZ >= 0 ? '+' : ''}
                              {c.peakZ.toFixed(1)}σ)
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-teal-600"
                              style={{ width: `${Math.min(100, c.sharePct)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                      <Database className="h-3.5 w-3.5 text-teal-600" /> Data Lineage &amp; Provenance
                    </div>
                    <div className="mt-1.5 space-y-1 font-mono text-[11px] text-slate-600">
                      <div>Dataset: IndPenSim V3.1 (DOI {overview.dataset.doi})</div>
                      <div>Source File: {drawerBatch.meta.sourceFile}</div>
                      <div>Offline Lab Samples: {drawerBatch.offline.length} QC assays preserved</div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
                  <button
                    onClick={() => {
                      const code = drawerBatch.meta.batchCode;
                      setDrawerBatch(null);
                      onInspectBatch(code);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Open in Golden Monitor
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => exportBatchCsv(drawerBatch, overview.dataset.doi)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                    >
                      <Download className="h-3.5 w-3.5" /> CSV Audit
                    </button>
                    <button
                      onClick={() => printDeviationReport(drawerBatch, overview)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                    >
                      <FileText className="h-3.5 w-3.5" /> Print / Save PDF
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
