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
  ArrowUpRight,
} from 'lucide-react';
import type { BatchDetailPayload, OverviewPayload } from '../types';
import { getOperationalAdvice } from '../utils/diagnostics';
import { InfoTooltip } from './InfoTooltip';

interface Props {
  overview: OverviewPayload;
  activeBatch: BatchDetailPayload | null;
  selectedCode: string;
  onSelectBatch: (code: string) => void;
  onInvestigateVariable: (variableKey: string) => void;
}

export const MultivariateSpcView: React.FC<Props> = ({
  overview,
  activeBatch,
  selectedCode,
  onSelectBatch,
  onInvestigateVariable,
}) => {
  if (!activeBatch) {
    return (
      <div className="flex h-80 items-center justify-center rounded-xl border border-slate-200 bg-white text-sm text-slate-500">
        Loading Multivariate PCA diagnostics…
      </div>
    );
  }

  const { meta, series, offline } = activeBatch;
  const { mspcLimits } = overview;
  const advice = getOperationalAdvice(meta, overview);
  const faultBatches = overview.batches.filter((b) => b.batchId >= 91);

  const contribData = meta.contributors.slice(0, 8).map((c) => ({
    variable: c.variable,
    name: c.label.split(' (')[0],
    sharePct: c.sharePct,
    peakZ: c.peakZ,
    unit: c.unit,
  }));

  return (
    <div className="space-y-4">
      {/* 4 MSPC Diagnostic KPI Cards */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              Peak Hotelling&apos;s T²
              <InfoTooltip
                title="Hotelling's T² Statistic"
                body="Measures overall multivariate distance from the Golden Batch center across 10 correlated CPPs simultaneously. Breaches indicate sustained process drift."
              />
            </span>
            <Activity className="h-4 w-4 text-slate-500" />
          </div>
          <div
            className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
              meta.maxT2 > mspcLimits.t2Action99 ? 'text-rose-700' : 'text-slate-900'
            }`}
          >
            {meta.maxT2.toFixed(1)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            99% Action Limit: <strong className="font-mono text-slate-800">{mspcLimits.t2Action99}</strong> ·{' '}
            {meta.t2AlarmCount} alarms
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              Peak SPE (Q-Statistic)
              <InfoTooltip
                title="Squared Prediction Error (SPE)"
                body="Measures unexplained residual variance outside the 4-component PCA model. Sharp SPE spikes typically signal a broken sensor, stuck valve, or novel equipment fault."
              />
            </span>
            <AlertOctagon className="h-4 w-4 text-rose-600" />
          </div>
          <div
            className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
              meta.maxSpe > mspcLimits.speAction99 ? 'text-rose-700' : 'text-slate-900'
            }`}
          >
            {meta.maxSpe.toFixed(1)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            99% Action Limit: <strong className="font-mono text-slate-800">{mspcLimits.speAction99}</strong> ·{' '}
            {meta.speAlarmCount} alarms
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Yield Impact vs. Golden</span>
            <TrendingDown className="h-4 w-4 text-amber-600" />
          </div>
          <div
            className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
              advice.yieldDeltaKg < -300
                ? 'text-rose-700'
                : advice.yieldDeltaKg >= 0
                ? 'text-teal-700'
                : 'text-amber-700'
            }`}
          >
            {advice.yieldDeltaKg >= 0 ? '+' : ''}
            {advice.yieldDeltaKg.toLocaleString()} kg
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            Harvest: <strong className="font-mono text-slate-800">{meta.totalPenicillinKg.toLocaleString()} kg</strong> ({meta.finalTiterGL.toFixed(2)} g/L)
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Out-of-±3σ Envelope</span>
            <FlaskConical className="h-4 w-4 text-teal-700" />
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
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Hotelling&apos;s T² Control Chart</h3>
              <p className="text-xs text-slate-500">Multivariate state trajectory ({(mspcLimits.cumulativeVariance * 100).toFixed(1)}% variance)</p>
            </div>
            <span className="font-mono text-[11px] text-slate-500">
              UCL₉₅={mspcLimits.t2Warning95} · UCL₉₉={mspcLimits.t2Action99}
            </span>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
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
                    fill="#e11d48"
                    fillOpacity={0.07}
                  />
                )}
                <ReferenceLine y={mspcLimits.t2Warning95} stroke="#d97706" strokeDasharray="4 4" />
                <ReferenceLine y={mspcLimits.t2Action99} stroke="#e11d48" strokeWidth={1.5} strokeDasharray="5 3" />
                <Area
                  type="monotone"
                  dataKey="t2"
                  stroke="#334155"
                  fill="#64748b"
                  fillOpacity={0.14}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">SPE (Q-Statistic) Residual Chart</h3>
              <p className="text-xs text-slate-500">Sensor fault &amp; correlation breakdown detector</p>
            </div>
            <span className="font-mono text-[11px] text-slate-500">
              UCL₉₅={mspcLimits.speWarning95} · UCL₉₉={mspcLimits.speAction99}
            </span>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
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
                    fill="#e11d48"
                    fillOpacity={0.07}
                  />
                )}
                <ReferenceLine y={mspcLimits.speWarning95} stroke="#d97706" strokeDasharray="4 4" />
                <ReferenceLine y={mspcLimits.speAction99} stroke="#e11d48" strokeWidth={1.5} strokeDasharray="5 3" />
                <Area
                  type="monotone"
                  dataKey="spe"
                  stroke="#0f766e"
                  fill="#0f766e"
                  fillOpacity={0.14}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Interactive Root-Cause Contribution Plot + Diagnostic & Offline QC */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-6">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                Root-Cause Variable Contributions
                <InfoTooltip
                  title="PCA Contribution Plot"
                  body="Decomposes T² and SPE alarms into per-sensor shares. Click any bar to jump straight to that sensor's trajectory in the Golden Batch Monitor."
                />
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Click any bar to inspect that sensor&apos;s Golden Batch trajectory at fault onset
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
              Interactive <ArrowUpRight className="h-3 w-3" />
            </span>
          </div>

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
                    `${val.toFixed(1)}% (Peak z = ${item.payload.peakZ >= 0 ? '+' : ''}${item.payload.peakZ}σ) — Click to inspect`,
                    'Anomaly Share',
                  ]}
                />
                <Bar
                  dataKey="sharePct"
                  radius={[0, 6, 6, 0]}
                  barSize={18}
                  cursor="pointer"
                  onClick={(d) => d?.variable && onInvestigateVariable(d.variable)}
                  isAnimationActive={false}
                >
                  {contribData.map((entry, idx) => (
                    <Cell
                      key={entry.name}
                      fill={idx === 0 ? '#e11d48' : idx === 1 ? '#d97706' : '#0f766e'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-6">
          <div
            className={`rounded-xl border p-3.5 ${
              meta.faultActive ? 'border-rose-200 bg-rose-50/60' : 'border-slate-200 bg-slate-50/70'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                QA Disposition &amp; Engineering Action
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  meta.status === 'Deviation'
                    ? 'bg-rose-600 text-white'
                    : meta.status === 'Alert'
                    ? 'bg-amber-500 text-white'
                    : 'bg-teal-700 text-white'
                }`}
              >
                {advice.disposition}
              </span>
            </div>
            <div className="mt-1 text-sm font-bold text-slate-900">{advice.headline}</div>
            <p className="mt-1 text-xs leading-relaxed text-slate-700">
              {advice.recommendedAction}
            </p>
            <div className="mt-2 flex flex-wrap gap-3 border-t border-slate-200/70 pt-2 font-mono text-[11px] text-slate-600">
              <span>Temp: {meta.minTempC.toFixed(1)}–{meta.maxTempC.toFixed(1)}°C</span>
              <span>pH: {meta.minPh.toFixed(2)}–{meta.maxPh.toFixed(2)}</span>
              <span>Min DO₂: {meta.minDoMgL.toFixed(2)} mg/L</span>
            </div>
          </div>

          <div className="flex-1">
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Offline QC Lab Assays ({offline.length} Samples)
              </h4>
              <span className="font-mono text-[10px] text-slate-400">{meta.sourceFile}</span>
            </div>
            <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="sticky top-0 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-2.5 py-2">Hour</th>
                    <th className="px-2.5 py-2">Row</th>
                    <th className="px-2.5 py-2 text-right">P (g/L)</th>
                    <th className="px-2.5 py-2 text-right">Biomass</th>
                    <th className="px-2.5 py-2 text-right">PAA</th>
                    <th className="px-2.5 py-2 text-right">Visc</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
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
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3">
          <h3 className="text-sm font-bold text-slate-900">
            Documented Fault Campaign Matrix (B091–B100)
          </h3>
          <p className="text-xs text-slate-500">
            Select any faulted batch to load its PCA T², SPE, and root-cause profile
          </p>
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
                    : 'border-slate-200 bg-slate-50/40 hover:border-slate-300 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-bold text-slate-900">{fb.batchCode}</span>
                  <span
                    className={`font-mono text-xs font-bold tabular-nums ${
                      fb.finalTiterGL < 20 ? 'text-rose-600' : 'text-teal-700'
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
