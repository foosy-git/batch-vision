import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Scatter,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ReferenceArea,
} from 'recharts';
import { Award, TrendingUp, AlertCircle, CheckCircle2 } from 'lucide-react';
import type { CapabilityMetrics, OverviewPayload } from '../types';
import { InfoTooltip } from './InfoTooltip';

interface Props {
  overview: OverviewPayload;
  onInspectBatch: (code: string) => void;
}

type CpvMetricKey = 'finalTiterGL' | 'totalPenicillinKg' | 'durationH' | 'meanTempC' | 'meanPh';
type TableMode = 'compare' | 'raman' | 'operator' | 'recipe';

const METRIC_CONFIG: Record<
  CpvMetricKey,
  {
    label: string;
    unit: string;
    regimeField: 'titer' | 'yieldKg' | 'durationH' | 'temperatureC' | 'ph';
    lsl: number;
    usl: number;
  }
> = {
  finalTiterGL: {
    label: 'Final Penicillin Titer (CQA)',
    unit: 'g/L',
    regimeField: 'titer',
    lsl: 20.0,
    usl: 38.0,
  },
  totalPenicillinKg: {
    label: 'Total Harvest Yield (CQA)',
    unit: 'kg',
    regimeField: 'yieldKg',
    lsl: 1800,
    usl: 3600,
  },
  durationH: {
    label: 'Batch Run Duration (CPP)',
    unit: 'h',
    regimeField: 'durationH',
    lsl: 200,
    usl: 250,
  },
  meanTempC: {
    label: 'Mean Broth Temperature (CPP)',
    unit: '°C',
    regimeField: 'temperatureC',
    lsl: 24.0,
    usl: 26.0,
  },
  meanPh: {
    label: 'Mean Broth pH (CPP)',
    unit: 'pH',
    regimeField: 'ph',
    lsl: 6.3,
    usl: 6.7,
  },
};

function capBadge(cpk: number | null) {
  if (cpk === null) return { label: 'N/A', cls: 'bg-slate-100 text-slate-600' };
  if (cpk >= 1.0) return { label: 'Capable', cls: 'bg-teal-50 text-teal-800 ring-1 ring-teal-200' };
  if (cpk >= 0.67) return { label: 'Marginal', cls: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200' };
  return { label: 'Incapable', cls: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200' };
}

export const CpvCapabilityView: React.FC<Props> = ({ overview, onInspectBatch }) => {
  const [metric, setMetric] = useState<CpvMetricKey>('finalTiterGL');
  const [tableMode, setTableMode] = useState<TableMode>('compare');
  const [highlightNelson, setHighlightNelson] = useState<boolean>(false);

  const cfg = METRIC_CONFIG[metric];

  const ramanRegime = overview.cpvByRegime['Raman PAT / APC (B061-B090)'];
  const opRegime = overview.cpvByRegime['Operator-Controlled (B031-B060)'];
  const recipeRegime = overview.cpvByRegime['Recipe-Driven (B001-B030)'];
  const faultRegime = overview.cpvByRegime['Fault / Deviation (B091-B100)'];

  const ramanStats: CapabilityMetrics = ramanRegime[cfg.regimeField];
  const titerGainPct =
    opRegime.titer.mean > 0
      ? (((ramanRegime.titer.mean - opRegime.titer.mean) / opRegime.titer.mean) * 100).toFixed(1)
      : '0';
  const sdReductionPct =
    opRegime.titer.std > 0
      ? (((opRegime.titer.std - ramanRegime.titer.std) / opRegime.titer.std) * 100).toFixed(0)
      : '0';

  const nelsonCount = Object.keys(overview.nelsonFlags).length;

  const iChartData = useMemo(() => {
    return overview.batches.map((b) => {
      const val = b[metric];
      const nelson = overview.nelsonFlags[b.batchCode];
      const isNelson = metric === 'finalTiterGL' && Boolean(nelson);
      return {
        batchId: b.batchId,
        batchCode: b.batchCode,
        controlStrategy: b.controlStrategy,
        value: val,
        recipeVal: b.batchId <= 30 && (!highlightNelson || !isNelson) ? val : null,
        operatorVal: b.batchId >= 31 && b.batchId <= 60 && (!highlightNelson || !isNelson) ? val : null,
        ramanVal: b.batchId >= 61 && b.batchId <= 90 && (!highlightNelson || !isNelson) ? val : null,
        faultVal: b.batchId >= 91 && (!highlightNelson || !isNelson) ? val : null,
        nelsonVal: highlightNelson && isNelson ? val : null,
        nelson: metric === 'finalTiterGL' ? nelson : undefined,
      };
    });
  }, [overview.batches, overview.nelsonFlags, metric, highlightNelson]);

  const histogramData = useMemo(() => {
    const bins = [
      { label: '0–10', min: 0, max: 10 },
      { label: '10–15', min: 10, max: 15 },
      { label: '15–20', min: 15, max: 20 },
      { label: '20–25', min: 20, max: 25 },
      { label: '25–30', min: 25, max: 30 },
      { label: '30–35', min: 30, max: 35 },
      { label: '35+', min: 35, max: 99 },
    ];
    return bins.map((bin) => {
      const inBin = overview.batches.filter(
        (b) => b.finalTiterGL >= bin.min && b.finalTiterGL < bin.max
      );
      return {
        range: `${bin.label}`,
        Recipe: inBin.filter((b) => b.batchId <= 30).length,
        Operator: inBin.filter((b) => b.batchId >= 31 && b.batchId <= 60).length,
        RamanPAT: inBin.filter((b) => b.batchId >= 61 && b.batchId <= 90).length,
        Fault: inBin.filter((b) => b.batchId >= 91).length,
      };
    });
  }, [overview.batches]);

  const regimeCards = [
    {
      title: 'Recipe-Driven',
      span: 'B001 – B030',
      data: recipeRegime,
      accent: 'border-slate-200',
      dot: 'bg-slate-500',
    },
    {
      title: 'Operator-Controlled',
      span: 'B031 – B060',
      data: opRegime,
      accent: 'border-amber-200',
      dot: 'bg-amber-500',
    },
    {
      title: 'Raman PAT / APC (Golden)',
      span: 'B061 – B090',
      data: ramanRegime,
      accent: 'border-teal-300 bg-teal-50/30',
      dot: 'bg-teal-700',
    },
    {
      title: 'Fault / Deviation Runs',
      span: 'B091 – B100',
      data: faultRegime,
      accent: 'border-rose-200 bg-rose-50/30',
      dot: 'bg-rose-600',
    },
  ];

  const selectedSingleRegime =
    tableMode === 'operator'
      ? { label: 'Operator-Controlled (B031–B060)', data: opRegime }
      : tableMode === 'recipe'
      ? { label: 'Recipe-Driven (B001–B030)', data: recipeRegime }
      : { label: 'Raman PAT Golden (B061–B090)', data: ramanRegime };

  return (
    <div className="space-y-4">
      {/* Executive Stage 3 CPV Summary Banner */}
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-5 text-white shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-teal-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-teal-300">
              <Award className="h-3.5 w-3.5" /> FDA Stage 3 CPV · APQR Executive Summary
            </div>
            <h2 className="mt-2 text-base font-bold tracking-tight sm:text-lg">
              Raman PAT / Advanced Process Control eliminates sub-spec titer failures
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              Closed-loop Raman PAT control (B061–B090) boosts mean harvest titer by{' '}
              <strong className="text-white">+{titerGainPct}%</strong> over manual operator control,
              cuts standard deviation by <strong className="text-white">{sdReductionPct}%</strong>, and
              achieves <strong className="text-teal-300">100.0% in-spec lot release</strong> (LSL = 20.0 g/L).
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-lg bg-white/10 px-3.5 py-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                Raman Mean
              </div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums">
                {ramanRegime.titer.mean.toFixed(1)} <span className="text-xs font-normal">g/L</span>
              </div>
            </div>
            <div className="rounded-lg bg-white/10 px-3.5 py-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                Raman Ppk
              </div>
              <div className="mt-0.5 font-mono text-lg font-bold text-teal-300 tabular-nums">
                {ramanRegime.titer.ppk?.toFixed(2)}
              </div>
            </div>
            <div className="rounded-lg bg-white/10 px-3.5 py-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                In-Spec
              </div>
              <div className="mt-0.5 font-mono text-lg font-bold text-teal-300 tabular-nums">
                {ramanRegime.titer.inSpecPct.toFixed(0)}%
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 4 Regime Comparison Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {regimeCards.map((card) => {
          const t = card.data.titer;
          const badge = capBadge(t.ppk);
          return (
            <div key={card.title} className={`rounded-xl border bg-white p-4 shadow-sm ${card.accent}`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full ${card.dot}`} />
                  <span className="text-xs font-bold text-slate-900">{card.title}</span>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                  {badge.label}
                </span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                {card.span} (n={card.data.count})
              </div>
              <div className="mt-2.5 flex items-baseline">
                <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {t.mean.toFixed(2)}
                </span>
                <span className="ml-1 text-xs text-slate-500">± {t.std.toFixed(2)} g/L</span>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-200/70 pt-2.5 text-center font-mono text-xs tabular-nums">
                <div>
                  <div className="text-[10px] text-slate-400">Cpk</div>
                  <div className="font-bold text-slate-800">{t.cpk?.toFixed(2) ?? '—'}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">Ppk</div>
                  <div className="font-bold text-slate-800">{t.ppk?.toFixed(2) ?? '—'}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">In-Spec</div>
                  <div className="font-bold text-slate-800">{t.inSpecPct.toFixed(0)}%</div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Campaign-Wide Dynamic I-Chart (B001–Latest) */}
      {(() => {
        const maxBatchId = Math.max(100, ...overview.batches.map((b) => b.batchId));
        const maxBatchCode = `B${String(maxBatchId).padStart(3, '0')}`;
        const dynamicTicks = [1, 15, 30, 45, 60, 75, 90, 100];
        if (maxBatchId > 100) dynamicTicks.push(maxBatchId);
        return (
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Campaign Stage 3 CPV I-Chart (B001–{maxBatchCode})
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Click any batch point to open its Golden Batch trajectory · Includes {overview.batches.length} total batches.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(METRIC_CONFIG) as CpvMetricKey[]).map((k) => (
              <button
                key={k}
                onClick={() => setMetric(k)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  metric === k
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {METRIC_CONFIG[k].label.split(' (')[0]}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 h-[300px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={iChartData} margin={{ top: 12, right: 18, left: 4, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="batchId"
                type="number"
                domain={[1, maxBatchId]}
                ticks={dynamicTicks}
                tickFormatter={(v) => `B${String(v).padStart(3, '0')}`}
                tick={{ fontSize: 11, fill: '#64748b' }}
              />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} width={56} domain={['auto', 'auto']} />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const row = payload[0].payload;
                  return (
                    <div className="rounded-xl border border-slate-200 bg-white/95 p-3 text-xs shadow-lg">
                      <div className="font-mono font-bold text-slate-900">
                        {row.batchCode} · {row.controlStrategy}
                      </div>
                      <div className="mt-1 font-mono text-sm font-bold text-teal-700">
                        {Number(row.value).toFixed(2)} {cfg.unit}
                      </div>
                      {row.nelson && (
                        <div className="mt-1.5 rounded-md bg-amber-50 px-2 py-1 text-[11px] text-amber-800">
                          {row.nelson.reasons[0]}
                        </div>
                      )}
                      <div className="mt-1 text-[10px] text-slate-400">Click dot to inspect batch</div>
                    </div>
                  );
                }}
              />

              <ReferenceArea x1={61} x2={90} fill="#0f766e" fillOpacity={0.05} />
              <ReferenceArea x1={91} x2={100} fill="#e11d48" fillOpacity={0.06} />
              {maxBatchId > 100 && (
                <ReferenceArea x1={101} x2={maxBatchId} fill="#4f46e5" fillOpacity={0.07} />
              )}

              <ReferenceLine
                y={cfg.lsl}
                stroke="#e11d48"
                strokeWidth={1.4}
                strokeDasharray="5 3"
                label={{ value: `LSL ${cfg.lsl}`, position: 'insideTopRight', fontSize: 10, fill: '#be123c' }}
              />
              <ReferenceLine
                y={cfg.usl}
                stroke="#e11d48"
                strokeWidth={1.1}
                strokeDasharray="5 3"
                label={{ value: `USL ${cfg.usl}`, position: 'insideBottomRight', fontSize: 10, fill: '#be123c' }}
              />
              <ReferenceLine
                y={ramanStats.mean}
                stroke="#0f766e"
                strokeDasharray="3 3"
                label={{
                  value: `Golden μ=${ramanStats.mean.toFixed(1)}`,
                  position: 'insideBottomRight',
                  fontSize: 10,
                  fill: '#0f766e',
                }}
              />

              <Line
                type="monotone"
                dataKey="value"
                stroke="#cbd5e1"
                strokeWidth={1.1}
                dot={false}
                isAnimationActive={false}
              />
              <Scatter
                dataKey="recipeVal"
                name="Recipe-Driven"
                fill={highlightNelson ? '#cbd5e1' : '#64748b'}
                onClick={(d) => d?.batchCode && onInspectBatch(d.batchCode)}
                cursor="pointer"
                isAnimationActive={false}
              />
              <Scatter
                dataKey="operatorVal"
                name="Operator-Controlled"
                fill={highlightNelson ? '#cbd5e1' : '#d97706'}
                onClick={(d) => d?.batchCode && onInspectBatch(d.batchCode)}
                cursor="pointer"
                isAnimationActive={false}
              />
              <Scatter
                dataKey="ramanVal"
                name="Raman PAT / APC"
                fill={highlightNelson ? '#cbd5e1' : '#0f766e'}
                onClick={(d) => d?.batchCode && onInspectBatch(d.batchCode)}
                cursor="pointer"
                isAnimationActive={false}
              />
              <Scatter
                dataKey="faultVal"
                name="Fault / Deviation"
                fill={highlightNelson ? '#cbd5e1' : '#e11d48'}
                onClick={(d) => d?.batchCode && onInspectBatch(d.batchCode)}
                cursor="pointer"
                isAnimationActive={false}
              />
              {highlightNelson && (
                <Scatter
                  dataKey="nelsonVal"
                  name="Nelson Rule Violation"
                  fill="#e11d48"
                  onClick={(d) => d?.batchCode && onInspectBatch(d.batchCode)}
                  cursor="pointer"
                  isAnimationActive={false}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-600">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-slate-500" /> Recipe (B001–B030)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-600" /> Operator (B031–B060)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-teal-700" /> Raman PAT (B061–B090)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-600" /> Fault Runs (B091–B100)
            </span>
            {maxBatchId > 100 && (
              <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-700">
                <span className="h-2.5 w-2.5 rounded-full bg-indigo-600" /> Live Plant (B101–{maxBatchCode})
              </span>
            )}
          </div>

          {metric === 'finalTiterGL' && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => setHighlightNelson((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  highlightNelson
                    ? 'bg-rose-600 text-white'
                    : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100'
                }`}
              >
                <AlertCircle className="h-3.5 w-3.5" />
                {highlightNelson
                  ? `Showing ${nelsonCount} Nelson Violations (Reset)`
                  : `Highlight ${nelsonCount} Nelson Run-Rule Flags`}
              </button>
              <InfoTooltip
                title="Western Electric / Nelson Run Rules"
                body="Flags non-random statistical patterns (beyond ±3σ, 2 of 3 beyond ±2σ, or 7 consecutive runs on one side of the Golden Batch mean)."
                align="right"
              />
            </div>
          )}
        </div>
      </div>
        );
      })()}

      {/* Bottom Split: Titer Histogram + Multi-Regime APQR Capability Table */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Titer Distribution (g/L)</h3>
              <p className="text-xs text-slate-500">Raman PAT clusters tightly at 25–35 g/L</p>
            </div>
            <TrendingUp className="h-4 w-4 text-teal-700" />
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={histogramData} margin={{ top: 8, right: 8, left: -16, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="range" tick={{ fontSize: 10, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Bar dataKey="Recipe" stackId="a" fill="#64748b" />
                <Bar dataKey="Operator" stackId="a" fill="#d97706" />
                <Bar dataKey="RamanPAT" name="Raman PAT" stackId="a" fill="#0f766e" />
                <Bar dataKey="Fault" stackId="a" fill="#e11d48" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-8">
          <div className="mb-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                Stage 3 CPV Capability Matrix (APQR)
                <InfoTooltip
                  title="Cp/Cpk vs. Pp/Ppk"
                  body="Cpk measures short-term within-subgroup capability (moving range σ); Ppk measures overall long-term campaign performance against LSL/USL. Values ≥ 1.00 indicate a capable process."
                />
              </h3>
              <p className="text-xs text-slate-500">
                Compare process capability across control strategies or drill into a single cohort
              </p>
            </div>

            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
              {(
                [
                  { id: 'compare', label: 'Side-by-Side' },
                  { id: 'raman', label: 'Raman PAT' },
                  { id: 'operator', label: 'Operator' },
                  { id: 'recipe', label: 'Recipe' },
                ] as { id: TableMode; label: string }[]
              ).map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTableMode(t.id)}
                  className={`rounded-md px-2.5 py-1 transition ${
                    tableMode === t.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            {tableMode === 'compare' ? (
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Parameter (Spec)</th>
                    <th className="px-3 py-2.5 text-right">Recipe Ppk / In-Spec</th>
                    <th className="px-3 py-2.5 text-right">Operator Ppk / In-Spec</th>
                    <th className="px-3 py-2.5 text-right text-teal-800">Raman PAT Ppk / In-Spec</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(Object.keys(METRIC_CONFIG) as CpvMetricKey[]).map((k) => {
                    const mCfg = METRIC_CONFIG[k];
                    const rec = recipeRegime[mCfg.regimeField];
                    const opr = opRegime[mCfg.regimeField];
                    const ram = ramanRegime[mCfg.regimeField];
                    const ramBadge = capBadge(ram.ppk);
                    return (
                      <tr key={k} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-slate-900">{mCfg.label}</div>
                          <div className="font-mono text-[10px] text-slate-400">
                            {mCfg.lsl}–{mCfg.usl} {mCfg.unit}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-600">
                          <span className="font-semibold">{rec.ppk?.toFixed(2) ?? '—'}</span>
                          <span className="ml-1.5 text-[11px] text-slate-400">
                            ({rec.inSpecPct.toFixed(0)}%)
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-600">
                          <span className="font-semibold">{opr.ppk?.toFixed(2) ?? '—'}</span>
                          <span className="ml-1.5 text-[11px] text-slate-400">
                            ({opr.inSpecPct.toFixed(0)}%)
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          <span className={`inline-block rounded px-1.5 py-0.5 font-bold ${ramBadge.cls}`}>
                            {ram.ppk?.toFixed(2) ?? '—'}
                          </span>
                          <span className="ml-1.5 text-[11px] font-semibold text-teal-800">
                            ({ram.inSpecPct.toFixed(0)}%)
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">{selectedSingleRegime.label}</th>
                    <th className="px-3 py-2.5 text-right">Spec</th>
                    <th className="px-3 py-2.5 text-right">Mean ± SD</th>
                    <th className="px-3 py-2.5 text-right">Cp</th>
                    <th className="px-3 py-2.5 text-right">Cpk</th>
                    <th className="px-3 py-2.5 text-right">Ppk</th>
                    <th className="px-3 py-2.5 text-right">In-Spec</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(Object.keys(METRIC_CONFIG) as CpvMetricKey[]).map((k) => {
                    const mCfg = METRIC_CONFIG[k];
                    const stats = selectedSingleRegime.data[mCfg.regimeField];
                    const badge = capBadge(stats.ppk);
                    return (
                      <tr key={k} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 font-semibold text-slate-900">{mCfg.label}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-500">
                          {mCfg.lsl}–{mCfg.usl}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-900">
                          {stats.mean.toFixed(2)} ± {stats.std.toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-600">
                          {stats.cp?.toFixed(2) ?? '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900">
                          {stats.cpk?.toFixed(2) ?? '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <span className={`inline-block rounded px-1.5 py-0.5 font-mono font-bold ${badge.cls}`}>
                            {stats.ppk?.toFixed(2) ?? '—'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-800">
                          {stats.inSpecPct.toFixed(1)}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          <div className="mt-2 flex items-center justify-end gap-1.5 text-[11px] font-medium text-teal-800">
            <CheckCircle2 className="h-3.5 w-3.5" /> APQR Stage 3 Verification Ready
          </div>
        </div>
      </div>
    </div>
  );
};
