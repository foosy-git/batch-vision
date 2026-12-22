import React from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ReferenceArea,
} from 'recharts';
import {
  AlertOctagon,
  Activity,
  TrendingDown,
  FlaskConical,
  FileText,
  ArrowUpRight,
} from 'lucide-react';
import type { BatchDetailPayload, OverviewPayload } from '../types';
import { printDeviationReport } from '../utils/export';

interface Props {
  overview: OverviewPayload;
  activeBatch: BatchDetailPayload | null;
  selectedCode: string;
  onSelectBatch: (code: string) => void;
  onOpenMonitor: () => void;
}

export const MultivariateSpcView: React.FC<Props> = ({
  overview,
  activeBatch,
  selectedCode,
  onSelectBatch,
  onOpenMonitor,
}) => {
  if (!activeBatch) {
    return (
      <div className="flex h-80 items-center justify-center rounded-2xl border border-slate-200 bg-white text-sm text-slate-500">
        Loading Multivariate PCA diagnostics…
      </div>
    );
  }

  const { meta, series, offline } = activeBatch;
  const { mspcLimits } = overview;
  const goldenYieldKg = overview.cpvByRegime['Raman PAT / APC (B061-B090)']?.yieldKg.mean ?? 2630;
  const yieldDeltaKg = meta.totalPenicillinKg - goldenYieldKg;
  const faultBatches = overview.batches.filter((b) => b.batchId >= 91);

  const contribData = meta.contributors.slice(0, 8).map((c) => ({
    name: c.label.split(' (')[0],
    sharePct: c.sharePct,
    peakZ: c.peakZ,
    unit: c.unit,
  }));

  return (
    <div className="space-y-5">
      {/* Header & Batch Switcher */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-slate-900">
              Multivariate Statistical Process Control (PCA T² &amp; SPE) — {meta.batchCode}
            </h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                meta.status === 'Deviation'
                  ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                  : meta.status === 'Alert'
                  ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'
                  : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
              }`}
            >
              {meta.status}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            4-Component Batch-Unfolded PCA calibrated on Raman PAT Golden Runs (
            {(mspcLimits.cumulativeVariance * 100).toFixed(1)}% variance explained across 10 online CPPs)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedCode}
            onChange={(e) => onSelectBatch(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm font-semibold text-slate-900 focus:border-teal-500 focus:outline-none"
          >
            {overview.batches.map((b) => (
              <option key={b.batchCode} value={b.batchCode}>
                {b.batchCode} · {b.status} ({b.finalTiterGL.toFixed(1)} g/L)
              </option>
            ))}
          </select>
          <button
            onClick={onOpenMonitor}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Golden Monitor <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => printDeviationReport(activeBatch, overview)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
          >
            <FileText className="h-3.5 w-3.5" /> Investigation Brief
          </button>
        </div>
      </div>

      {/* 4 MSPC Diagnostic KPI Cards */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Peak Hotelling&apos;s T²</span>
            <Activity className="h-4 w-4 text-indigo-500" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {meta.maxT2.toFixed(1)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            99% Action Limit: <strong className="font-mono text-rose-600">{mspcLimits.t2Action99}</strong> ·{' '}
            {meta.t2AlarmCount} alarms
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Peak SPE (Q-Statistic)</span>
            <AlertOctagon className="h-4 w-4 text-rose-500" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {meta.maxSpe.toFixed(1)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            99% Action Limit: <strong className="font-mono text-rose-600">{mspcLimits.speAction99}</strong> ·{' '}
            {meta.speAlarmCount} alarms
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Yield Impact vs. Golden</span>
            <TrendingDown className="h-4 w-4 text-amber-500" />
          </div>
          <div
            className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
              yieldDeltaKg < -300 ? 'text-rose-600' : yieldDeltaKg >= 0 ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {yieldDeltaKg >= 0 ? '+' : ''}
            {yieldDeltaKg.toFixed(0)} kg
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            Batch Yield: <strong className="font-mono text-slate-800">{meta.totalPenicillinKg.toLocaleString()} kg</strong> ({meta.finalTiterGL.toFixed(2)} g/L)
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Out-of-±3σ Envelope</span>
            <FlaskConical className="h-4 w-4 text-teal-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {meta.outOfEnvelopePct.toFixed(1)}%
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {meta.faultWindow
              ? `Fault window: ${meta.faultWindow[0]}–${meta.faultWindow[1]} h`
              : `Peak drift at t = ${meta.peakAnomalyTimeH ?? 0} h`}
          </div>
        </div>
      </div>

      {/* Dual Synchronized Chemometrics Charts: Hotelling's T2 & SPE */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Hotelling&apos;s T² Control Chart</h3>
              <p className="text-xs text-slate-500">In-model multivariate process state drift</p>
            </div>
            <span className="font-mono text-[11px] text-slate-500">
              UCL₉₅={mspcLimits.t2Warning95} · UCL₉₉={mspcLimits.t2Action99}
            </span>
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="timeH"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickFormatter={(v) => `${v}h`}
                />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} width={46} />
                <Tooltip
                  formatter={(v: number) => [v.toFixed(2), "Hotelling's T²"]}
                  labelFormatter={(l) => `Batch Hour: ${l} h`}
                />
                {meta.faultWindow && (
                  <ReferenceArea
                    x1={meta.faultWindow[0]}
                    x2={meta.faultWindow[1]}
                    fill="#f43f5e"
                    fillOpacity={0.08}
                  />
                )}
                <ReferenceLine y={mspcLimits.t2Warning95} stroke="#d97706" strokeDasharray="4 4" />
                <ReferenceLine y={mspcLimits.t2Action99} stroke="#e11d48" strokeWidth={1.5} strokeDasharray="5 3" />
                <Area
                  type="monotone"
                  dataKey="t2"
                  stroke="#4f46e5"
                  fill="#4f46e5"
                  fillOpacity={0.14}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">SPE (Q-Statistic) Residual Chart</h3>
              <p className="text-xs text-slate-500">Unexplained sensor fault &amp; correlation breakdown</p>
            </div>
            <span className="font-mono text-[11px] text-slate-500">
              UCL₉₅={mspcLimits.speWarning95} · UCL₉₉={mspcLimits.speAction99}
            </span>
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="timeH"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickFormatter={(v) => `${v}h`}
                />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} width={46} />
                <Tooltip
                  formatter={(v: number) => [v.toFixed(2), 'SPE (Q-Stat)']}
                  labelFormatter={(l) => `Batch Hour: ${l} h`}
                />
                {meta.faultWindow && (
                  <ReferenceArea
                    x1={meta.faultWindow[0]}
                    x2={meta.faultWindow[1]}
                    fill="#f43f5e"
                    fillOpacity={0.08}
                  />
                )}
                <ReferenceLine y={mspcLimits.speWarning95} stroke="#d97706" strokeDasharray="4 4" />
                <ReferenceLine y={mspcLimits.speAction99} stroke="#e11d48" strokeWidth={1.5} strokeDasharray="5 3" />
                <Area
                  type="monotone"
                  dataKey="spe"
                  stroke="#0d9488"
                  fill="#0d9488"
                  fillOpacity={0.16}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Root-Cause Contribution Plot + Diagnostic Assessment & Offline QC Table */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-6">
          <h3 className="text-sm font-bold text-slate-900">
            Root-Cause Variable Contribution Breakdown
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Relative share of PCA T² &amp; SPE anomaly energy by sensor (hover for peak Z-score)
          </p>
          <div className="mt-3 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={contribData}
                layout="vertical"
                margin={{ top: 4, right: 24, left: 20, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis
                  type="number"
                  domain={[0, 100]}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickFormatter={(v) => `${v}%`}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={132}
                  tick={{ fontSize: 11, fill: '#334155', fontWeight: 500 }}
                />
                <Tooltip
                  formatter={(val: number, _name, item) => [
                    `${val.toFixed(1)}% (Peak z = ${item.payload.peakZ >= 0 ? '+' : ''}${item.payload.peakZ}σ)`,
                    'Anomaly Share',
                  ]}
                />
                <Bar dataKey="sharePct" radius={[0, 6, 6, 0]} barSize={18} isAnimationActive={false}>
                  {contribData.map((entry, idx) => (
                    <Cell
                      key={entry.name}
                      fill={idx === 0 ? '#e11d48' : idx === 1 ? '#f59e0b' : '#0d9488'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-6">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Engineering Diagnostic Assessment
            </h3>
            <div
              className={`mt-2 rounded-xl border p-3.5 ${
                meta.faultActive
                  ? 'border-rose-200 bg-rose-50/70'
                  : 'border-teal-200 bg-teal-50/50'
              }`}
            >
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Primary Finding
              </div>
              <div className="mt-1 text-sm font-bold text-slate-900">{meta.diagnosticLabel}</div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                Operating bounds recorded across {meta.rawSampleCount.toLocaleString()} raw telemetry points:
                Temperature <span className="font-mono font-semibold">{meta.minTempC.toFixed(1)}–{meta.maxTempC.toFixed(1)} °C</span>,
                Broth pH <span className="font-mono font-semibold">{meta.minPh.toFixed(2)}–{meta.maxPh.toFixed(2)}</span>,
                Min DO₂ <span className="font-mono font-semibold">{meta.minDoMgL.toFixed(2)} mg/L</span>,
                Min Aeration <span className="font-mono font-semibold">{meta.minAeration.toFixed(1)} L/h</span>.
              </p>
            </div>
          </div>

          <div className="flex-1">
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Offline QC Lab Assays ({offline.length} Samples)
              </h4>
              <span className="font-mono text-[11px] text-slate-400">{meta.sourceFile}</span>
            </div>
            <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-2.5 py-2">Hour</th>
                    <th className="px-2.5 py-2">Row</th>
                    <th className="px-2.5 py-2 text-right">P (g/L)</th>
                    <th className="px-2.5 py-2 text-right">Biomass</th>
                    <th className="px-2.5 py-2 text-right">PAA</th>
                    <th className="px-2.5 py-2 text-right">Visc (cP)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {offline.map((s) => (
                    <tr key={`${s.timeH}-${s.sourceRow}`} className="hover:bg-slate-50">
                      <td className="px-2.5 py-1.5 font-semibold text-slate-800">{s.timeH.toFixed(1)}h</td>
                      <td className="px-2.5 py-1.5 text-slate-400">#{s.sourceRow}</td>
                      <td className="px-2.5 py-1.5 text-right text-slate-900">
                        {s.penicillinOffline?.toFixed(2) ?? '—'}
                      </td>
                      <td className="px-2.5 py-1.5 text-right text-slate-700">
                        {s.biomassOffline?.toFixed(2) ?? '—'}
                      </td>
                      <td className="px-2.5 py-1.5 text-right text-slate-700">
                        {s.paaOffline?.toFixed(0) ?? '—'}
                      </td>
                      <td className="px-2.5 py-1.5 text-right text-slate-700">
                        {s.viscosityOffline?.toFixed(1) ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Documented Fault Campaign Matrix (B091-B100) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Documented Fault &amp; Deviation Campaign Matrix (B091–B100)
            </h3>
            <p className="text-xs text-slate-500">
              Click any faulty run to inspect its Hotelling&apos;s T², SPE, and sensor contribution signature
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          {faultBatches.map((fb) => {
            const active = fb.batchCode === selectedCode;
            const top = fb.contributors[0];
            return (
              <button
                key={fb.batchCode}
                onClick={() => onSelectBatch(fb.batchCode)}
                className={`rounded-xl border p-3 text-left transition ${
                  active
                    ? 'border-rose-500 bg-rose-50/70 ring-1 ring-rose-500/30'
                    : 'border-slate-200 bg-slate-50/50 hover:border-slate-300 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-bold text-slate-900">{fb.batchCode}</span>
                  <span
                    className={`font-mono text-xs font-bold tabular-nums ${
                      fb.finalTiterGL < 20 ? 'text-rose-600' : 'text-emerald-700'
                    }`}
                  >
                    {fb.finalTiterGL.toFixed(1)} g/L
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-[11px] font-medium leading-snug text-slate-700">
                  {fb.diagnosticLabel}
                </p>
                <div className="mt-2 flex items-center justify-between border-t border-slate-200/70 pt-1.5 font-mono text-[10px] text-slate-500">
                  <span>{top ? `${top.variable} (${top.sharePct}%)` : '—'}</span>
                  <span>{fb.faultWindow ? `${fb.faultWindow[0]}–${fb.faultWindow[1]}h` : ''}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
