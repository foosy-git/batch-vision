import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceArea,
  ReferenceLine,
} from 'recharts';
import {
  Play,
  Pause,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  GitCompare,
  Crosshair,
  Clock,
  ArrowRight,
  ChevronDown,
} from 'lucide-react';
import type {
  BatchDetailPayload,
  EnvelopeSlice,
  EnvelopeVarStats,
  GoldenEnvelopePayload,
  OverviewPayload,
} from '../types';
import { getOperationalAdvice } from '../utils/diagnostics';
import { BatchPicker } from './BatchPicker';
import { InfoTooltip } from './InfoTooltip';

interface Props {
  overview: OverviewPayload;
  envelope: GoldenEnvelopePayload;
  activeBatch: BatchDetailPayload | null;
  compareBatch: BatchDetailPayload | null;
  selectedCode: string;
  compareCode: string;
  selectedVar: string;
  isLoadingBatch: boolean;
  jumpToOnsetToken: number;
  onSelectVar: (v: string) => void;
  onSelectCompare: (code: string) => void;
  onJumpToMspc: () => void;
}

const NON_NEGATIVE_VARS = new Set([
  'penicillin',
  'do2',
  'sugarFeed',
  'aeration',
  'volume',
  'co2',
  'paaFlow',
  'substrate',
  'coolingWater',
]);

const PRIMARY_VARS = [
  { key: 'penicillin', short: 'Penicillin Titer' },
  { key: 'tempC', short: 'Temperature' },
  { key: 'ph', short: 'Broth pH' },
  { key: 'do2', short: 'Dissolved O₂' },
];

const SECONDARY_VARS = [
  'sugarFeed',
  'aeration',
  'co2',
  'our',
  'paaFlow',
  'coolingWater',
  'volume',
  'substrate',
];

function getPhaseLabel(hour: number): string {
  if (hour < 24) return 'I · Inoculation';
  if (hour < 72) return 'II · Growth';
  if (hour < 190) return 'III · Production';
  return 'IV · Harvest';
}

export const GoldenBatchView: React.FC<Props> = ({
  overview,
  envelope,
  activeBatch,
  compareBatch,
  selectedCode,
  compareCode,
  selectedVar,
  isLoadingBatch,
  jumpToOnsetToken,
  onSelectVar,
  onSelectCompare,
  onJumpToMspc,
}) => {
  const [cohort, setCohort] = useState<'ramanPat' | 'allNormal'>('ramanPat');
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(3);
  const [replayIndex, setReplayIndex] = useState<number>(999);
  const [rightPanelTab, setRightPanelTab] = useState<'alarms' | 'diff'>('alarms');

  const seriesLen = activeBatch?.series.length ?? 0;
  const effectiveCompare =
    compareBatch && compareBatch.meta.batchCode !== selectedCode ? compareBatch : null;

  const advice = useMemo(() => {
    if (!activeBatch) return null;
    return getOperationalAdvice(activeBatch.meta, overview);
  }, [activeBatch, overview]);

  // Helper to jump cursor to onset hour
  const jumpToHour = (targetH: number) => {
    if (!activeBatch || activeBatch.series.length === 0) return;
    setIsPlaying(false);
    let bestIdx = 0;
    let bestDiff = Infinity;
    activeBatch.series.forEach((pt, idx) => {
      const d = Math.abs(pt.timeH - targetH);
      if (d < bestDiff) {
        bestDiff = d;
        bestIdx = idx;
      }
    });
    setReplayIndex(bestIdx);
  };

  // Reset cursor when switching batch (or jump to onset if triggered)
  useEffect(() => {
    if (!activeBatch || seriesLen === 0) return;
    setIsPlaying(false);
    if (jumpToOnsetToken > 0 && advice?.onsetHour !== null && advice?.onsetHour !== undefined) {
      jumpToHour(advice.onsetHour);
    } else {
      setReplayIndex(seriesLen - 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCode, seriesLen, jumpToOnsetToken]);

  // Replay loop
  useEffect(() => {
    if (!isPlaying || seriesLen === 0) return;
    const intervalMs = Math.max(45, Math.round(240 / speed));
    const id = window.setInterval(() => {
      setReplayIndex((prev) => {
        if (prev >= seriesLen - 1) {
          setIsPlaying(false);
          return seriesLen - 1;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [isPlaying, speed, seriesLen]);

  const varMetaMap = useMemo(() => {
    const map: Record<string, { label: string; unit: string; category: string }> = {};
    for (const v of overview.dataset.variables) {
      map[v.key] = v;
    }
    return map;
  }, [overview.dataset.variables]);

  const activeVarMeta = varMetaMap[selectedVar] ?? {
    label: selectedVar,
    unit: '',
    category: 'CPP',
  };

  const envSlices: EnvelopeSlice[] = envelope[cohort];

  const chartData = useMemo(() => {
    if (!activeBatch) return [];
    const envByTime = new Map<number, EnvelopeSlice>();
    for (const sl of envSlices) envByTime.set(sl.timeH, sl);

    const cmpByTime = new Map<number, number | null>();
    if (effectiveCompare) {
      for (const pt of effectiveCompare.series) {
        cmpByTime.set(pt.timeH, (pt[selectedVar] as number | null) ?? null);
      }
    }

    const offlineByTime = new Map<number, { val: number; row: number }>();
    if (selectedVar === 'penicillin') {
      for (const s of activeBatch.offline) {
        if (s.penicillinOffline !== null) {
          const snapped = Math.round(s.timeH / 2) * 2;
          offlineByTime.set(snapped, { val: s.penicillinOffline, row: s.sourceRow });
        }
      }
    }

    const clampLow = (v: number) => (NON_NEGATIVE_VARS.has(selectedVar) ? Math.max(0, v) : v);
    const maxTimeH =
      activeBatch.series[Math.min(replayIndex, activeBatch.series.length - 1)]?.timeH ?? 240;

    return activeBatch.series.map((pt, idx) => {
      const sl = envByTime.get(pt.timeH);
      const stats = sl ? (sl[selectedVar] as EnvelopeVarStats | undefined) : undefined;
      const visible = idx <= replayIndex;
      const rawVal = pt[selectedVar] as number | null;
      const offlineHit = visible && pt.timeH <= maxTimeH ? offlineByTime.get(pt.timeH) : undefined;

      const lcl3 = stats ? clampLow(stats.lcl3) : null;
      const ucl3 = stats ? stats.ucl3 : null;
      const lcl2 = stats ? clampLow(stats.lcl2) : null;
      const ucl2 = stats ? stats.ucl2 : null;
      const z =
        rawVal !== null && stats && stats.std > 1e-6
          ? Number(((rawVal - stats.mean) / stats.std).toFixed(2))
          : null;

      return {
        timeH: pt.timeH,
        sourceRow: pt.sourceRow,
        faultRef: pt.faultRef,
        activeVal: visible ? rawVal : null,
        compareVal: visible ? (cmpByTime.get(pt.timeH) ?? null) : null,
        goldenMean: stats ? stats.mean : null,
        band3: lcl3 !== null && ucl3 !== null ? [lcl3, ucl3] : null,
        band2: lcl2 !== null && ucl2 !== null ? [lcl2, ucl2] : null,
        offlineVal: offlineHit ? offlineHit.val : null,
        offlineRow: offlineHit ? offlineHit.row : null,
        z,
      };
    });
  }, [activeBatch, effectiveCompare, envSlices, selectedVar, replayIndex]);

  const currentPoint =
    activeBatch && activeBatch.series.length > 0
      ? activeBatch.series[Math.min(replayIndex, activeBatch.series.length - 1)]
      : null;

  const currentEnv = useMemo(() => {
    if (!currentPoint) return null;
    return (
      envSlices.find((s) => s.timeH === currentPoint.timeH) ??
      envSlices[envSlices.length - 1] ??
      null
    );
  }, [currentPoint, envSlices]);

  const alarmEvents = useMemo(() => {
    if (!activeBatch) return [];
    const { t2Action99, speAction99 } = overview.mspcLimits;
    const events: {
      idx: number;
      timeH: number;
      sourceRow: number;
      severity: 'critical' | 'warning';
      message: string;
    }[] = [];

    let lastRecordedHour = -99;
    activeBatch.series.forEach((pt, idx) => {
      if (idx > replayIndex) return;
      const t2Hit = pt.t2 > t2Action99;
      const speHit = pt.spe > speAction99;
      const zHit = pt.maxZ > 3.0;
      if ((t2Hit || speHit || zHit) && pt.timeH - lastRecordedHour >= 6) {
        lastRecordedHour = pt.timeH;
        const parts: string[] = [];
        if (t2Hit) parts.push(`T²=${pt.t2.toFixed(1)}`);
        if (speHit) parts.push(`SPE=${pt.spe.toFixed(1)}`);
        if (zHit) parts.push(`|z|=${pt.maxZ.toFixed(1)}σ`);
        events.push({
          idx,
          timeH: pt.timeH,
          sourceRow: pt.sourceRow,
          severity: pt.faultRef === 1 || pt.spe > speAction99 * 2 ? 'critical' : 'warning',
          message: `${parts.join(' · ')}${pt.faultRef === 1 ? ' · Fault Active' : ''}`,
        });
      }
    });
    return events.reverse();
  }, [activeBatch, replayIndex, overview.mspcLimits]);

  const miniVars = useMemo(() => {
    const candidates = ['tempC', 'ph', 'do2', 'penicillin'].filter((k) => k !== selectedVar);
    return candidates.slice(0, 3);
  }, [selectedVar]);

  const miniChartMap = useMemo(() => {
    if (!activeBatch) return {};
    const envByTime = new Map<number, EnvelopeSlice>();
    for (const sl of envSlices) envByTime.set(sl.timeH, sl);
    const out: Record<
      string,
      { timeH: number; val: number | null; mean: number | null; band: [number, number] | null }[]
    > = {};
    for (const key of miniVars) {
      const clampLow = (v: number) => (NON_NEGATIVE_VARS.has(key) ? Math.max(0, v) : v);
      out[key] = activeBatch.series.map((pt, idx) => {
        const st = envByTime.get(pt.timeH)?.[key] as EnvelopeVarStats | undefined;
        return {
          timeH: pt.timeH,
          val: idx <= replayIndex ? ((pt[key] as number | null) ?? null) : null,
          mean: st ? st.mean : null,
          band: st ? [clampLow(st.lcl3), st.ucl3] : null,
        };
      });
    }
    return out;
  }, [activeBatch, envSlices, miniVars, replayIndex]);

  // Batch-to-batch diff rows when comparing two distinct batches
  const diffRows = useMemo(() => {
    if (!activeBatch || !effectiveCompare) return [];
    const a = activeBatch.meta;
    const b = effectiveCompare.meta;
    return [
      { label: 'Final Titer', unit: 'g/L', a: a.finalTiterGL, b: b.finalTiterGL, digits: 2, higherBetter: true },
      { label: 'Total Yield', unit: 'kg', a: a.totalPenicillinKg, b: b.totalPenicillinKg, digits: 0, higherBetter: true },
      { label: 'Duration', unit: 'h', a: a.durationH, b: b.durationH, digits: 1, higherBetter: false },
      { label: 'Mean Temp', unit: '°C', a: a.meanTempC, b: b.meanTempC, digits: 2, higherBetter: false },
      { label: 'Min Broth pH', unit: 'pH', a: a.minPh, b: b.minPh, digits: 2, higherBetter: true },
      { label: 'Min Dissolved O₂', unit: 'mg/L', a: a.minDoMgL, b: b.minDoMgL, digits: 2, higherBetter: true },
      { label: 'Peak Hotelling T²', unit: '', a: a.maxT2, b: b.maxT2, digits: 1, higherBetter: false },
    ];
  }, [activeBatch, effectiveCompare]);

  if (!activeBatch || !currentPoint || !advice) {
    return (
      <div className="flex h-80 items-center justify-center rounded-xl border border-slate-200 bg-white text-sm text-slate-500">
        Loading bioreactor batch telemetry…
      </div>
    );
  }

  const meta = activeBatch.meta;
  const liveKpis = [
    { key: 'penicillin', label: 'Penicillin Titer', unit: 'g/L', digits: 2 },
    { key: 'tempC', label: 'Temperature', unit: '°C', digits: 2 },
    { key: 'ph', label: 'Broth pH', unit: 'pH', digits: 2 },
    { key: 'do2', label: 'Dissolved O₂', unit: 'mg/L', digits: 2 },
  ];

  const handleTogglePlay = () => {
    if (!isPlaying && replayIndex >= seriesLen - 1) {
      setReplayIndex(0);
    }
    setIsPlaying((p) => !p);
  };

  const isSecondarySelected = SECONDARY_VARS.includes(selectedVar);

  return (
    <div className={`space-y-4 transition-opacity ${isLoadingBatch ? 'opacity-65' : 'opacity-100'}`}>
      {/* 1. Compact Unified Replay & Overlay Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleTogglePlay}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-700"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {isPlaying ? 'Pause' : replayIndex >= seriesLen - 1 ? 'Replay' : 'Resume'}
          </button>
          <button
            onClick={() => {
              setIsPlaying(false);
              setReplayIndex(0);
            }}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-100"
            title="Reset to t = 0 h"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
            {[1, 3, 8].map((s) => (
              <button
                key={s}
                onClick={() => setSpeed(s)}
                className={`rounded-md px-2 py-0.5 font-mono transition ${
                  speed === s ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {s}×
              </button>
            ))}
          </div>

          {advice.onsetHour !== null && (
            <button
              onClick={() => jumpToHour(advice.onsetHour!)}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
              title="Scrub replay cursor directly to fault onset"
            >
              <Crosshair className="h-3.5 w-3.5" />
              Jump to Onset ({advice.onsetHour.toFixed(0)}h)
            </button>
          )}
        </div>

        {/* Scrubber */}
        <div className="flex min-w-[200px] flex-1 items-center gap-2.5">
          <input
            type="range"
            min={0}
            max={Math.max(0, seriesLen - 1)}
            value={Math.min(replayIndex, Math.max(0, seriesLen - 1))}
            onChange={(e) => {
              setIsPlaying(false);
              setReplayIndex(Number(e.target.value));
            }}
            className="replay-slider w-full"
            aria-label="Batch replay time scrubber"
          />
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-100 px-2 py-1 font-mono text-[11px] font-semibold text-slate-800 tabular-nums">
            <Clock className="h-3 w-3 text-slate-500" />
            {currentPoint.timeH.toFixed(0)}h / {meta.durationH.toFixed(0)}h
          </span>
          <span className="hidden shrink-0 text-[11px] font-medium text-slate-500 xl:inline">
            {getPhaseLabel(currentPoint.timeH)}
          </span>
        </div>

        {/* Right: Compare Overlay & Cohort */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <GitCompare className="h-3.5 w-3.5 text-slate-400" />
            <BatchPicker
              batches={overview.batches}
              selectedCode={effectiveCompare ? compareCode : ''}
              onSelect={onSelectCompare}
              excludeCode={selectedCode}
              allowNone
              label="Overlay"
              compact
            />
          </div>

          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
            <button
              onClick={() => setCohort('ramanPat')}
              className={`rounded-md px-2 py-1 transition ${
                cohort === 'ramanPat' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Raman PAT
            </button>
            <button
              onClick={() => setCohort('allNormal')}
              className={`rounded-md px-2 py-1 transition ${
                cohort === 'allNormal' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              All Normal
            </button>
          </div>
        </div>
      </div>

      {/* 2. Operational Decision & Inline Top-3 Root-Cause Strip */}
      <div
        className={`flex flex-col gap-3 rounded-xl border px-4 py-3 lg:flex-row lg:items-center lg:justify-between ${
          meta.status === 'Deviation'
            ? 'border-rose-200 bg-rose-50/60'
            : meta.status === 'Alert'
            ? 'border-amber-200 bg-amber-50/60'
            : 'border-slate-200 bg-white'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                meta.status === 'Deviation'
                  ? 'bg-rose-600 text-white'
                  : meta.status === 'Alert'
                  ? 'bg-amber-500 text-white'
                  : 'bg-teal-700 text-white'
              }`}
            >
              {meta.status === 'In-Control' ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : (
                <AlertTriangle className="h-3 w-3" />
              )}
              {advice.disposition}
            </span>
            <span className="text-xs font-bold text-slate-900">{advice.headline}</span>
            <span
              className={`font-mono text-xs font-semibold tabular-nums ${
                advice.yieldDeltaKg < -250 ? 'text-rose-700' : 'text-slate-600'
              }`}
            >
              ({advice.yieldDeltaKg >= 0 ? '+' : ''}
              {advice.yieldDeltaKg.toLocaleString()} kg vs. Golden)
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">{advice.recommendedAction}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Top Drivers:
          </span>
          {meta.contributors.slice(0, 3).map((c) => {
            const isSel = selectedVar === c.variable;
            return (
              <button
                key={c.variable}
                onClick={() => onSelectVar(c.variable)}
                className={`rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition ${
                  isSel
                    ? 'bg-slate-900 text-white'
                    : 'bg-white/90 text-slate-700 ring-1 ring-slate-200 hover:ring-teal-500'
                }`}
                title="Click to inspect this sensor trajectory"
              >
                {c.label.split(' (')[0]} · {c.sharePct.toFixed(0)}%
              </button>
            );
          })}
          <button
            onClick={onJumpToMspc}
            className="ml-1 inline-flex items-center gap-0.5 text-xs font-semibold text-teal-700 hover:underline"
          >
            PCA <ArrowRight className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* 3. Compact Synchronized Live KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {liveKpis.map((kpi) => {
          const val = currentPoint[kpi.key] as number | null;
          const st = currentEnv?.[kpi.key] as EnvelopeVarStats | undefined;
          const z = val !== null && st && st.std > 1e-6 ? (val - st.mean) / st.std : 0;
          const absZ = Math.abs(z);
          const badge =
            absZ > 3
              ? { text: '±3σ ACTION', cls: 'bg-rose-100 text-rose-800' }
              : absZ > 2
              ? { text: '±2σ WARN', cls: 'bg-amber-100 text-amber-800' }
              : { text: 'IN SPEC', cls: 'bg-slate-100 text-slate-700' };
          const isSelected = selectedVar === kpi.key;

          return (
            <button
              key={kpi.key}
              onClick={() => onSelectVar(kpi.key)}
              className={`rounded-xl border px-3.5 py-2.5 text-left transition ${
                isSelected
                  ? 'border-teal-600 bg-teal-50/30 ring-1 ring-teal-600/20'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[11px] font-medium text-slate-500">{kpi.label}</span>
                <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${badge.cls}`}>
                  {badge.text}
                </span>
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <div>
                  <span className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {val !== null ? val.toFixed(kpi.digits) : '—'}
                  </span>
                  <span className="ml-1 text-[11px] text-slate-500">{kpi.unit}</span>
                </div>
                <span
                  className={`font-mono text-[11px] font-semibold tabular-nums ${
                    absZ > 3 ? 'text-rose-600' : absZ > 2 ? 'text-amber-600' : 'text-slate-500'
                  }`}
                >
                  {z >= 0 ? '+' : ''}
                  {z.toFixed(1)}σ
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* 4. Hero Golden Batch Trajectory Chart (Immediately Above the Fold) */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-3 lg:flex-row lg:items-center lg:justify-between">
          {/* 4-Tab Primary + Dropdown Secondary Variable Selector */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold">
              {PRIMARY_VARS.map((pv) => (
                <button
                  key={pv.key}
                  onClick={() => onSelectVar(pv.key)}
                  className={`rounded-md px-2.5 py-1 transition ${
                    selectedVar === pv.key
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {pv.short}
                </button>
              ))}
            </div>

            <div className="relative">
              <select
                value={isSecondarySelected ? selectedVar : ''}
                onChange={(e) => e.target.value && onSelectVar(e.target.value)}
                className={`appearance-none rounded-lg border py-1 pl-2.5 pr-7 text-xs font-semibold transition focus:outline-none ${
                  isSecondarySelected
                    ? 'border-teal-600 bg-teal-50 text-teal-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                }`}
              >
                <option value="">More CPPs (8)…</option>
                {SECONDARY_VARS.map((k) => (
                  <option key={k} value={k}>
                    {varMetaMap[k]?.label ?? k}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            </div>

            <InfoTooltip
              title="Golden Batch Envelope (±2σ / ±3σ)"
              body="Shaded bands represent the historical Golden Batch mean ±2σ (Warning) and ±3σ (Action) trajectories. Penicillin Titer also displays the 20.0 g/L CQA lot release LSL."
            />
          </div>

          {/* Calm Monochrome + Semantic Legend */}
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-3.5 rounded-sm bg-slate-400/20 ring-1 ring-slate-300" /> ±3σ
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-3.5 rounded-sm bg-teal-600/15 ring-1 ring-teal-500/30" /> ±2σ
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 border-t-2 border-dashed border-slate-500" /> Golden μ
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
              <span className={`h-0.5 w-4 ${meta.faultActive ? 'bg-rose-600' : 'bg-teal-700'}`} />
              {meta.batchCode}
            </span>
            {effectiveCompare && (
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <span className="h-0.5 w-4 border-t-2 border-dashed border-slate-800" />
                {effectiveCompare.meta.batchCode}
              </span>
            )}
            {selectedVar === 'penicillin' && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500" /> Offline QC
              </span>
            )}
          </div>
        </div>

        <div className="mt-3 h-[320px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 14, right: 16, left: 4, bottom: 6 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="timeH"
                type="number"
                domain={[0, 'dataMax']}
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickFormatter={(v) => `${v}h`}
                stroke="#cbd5e1"
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#64748b' }}
                stroke="#cbd5e1"
                width={52}
                domain={['auto', 'auto']}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const row = payload[0].payload;
                  return (
                    <div className="rounded-xl border border-slate-200 bg-white/95 p-3 text-xs shadow-lg backdrop-blur">
                      <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-1.5">
                        <span className="font-mono font-bold text-slate-900">
                          t = {row.timeH.toFixed(1)} h · {getPhaseLabel(row.timeH)}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">
                          Row #{row.sourceRow}
                        </span>
                      </div>
                      <div className="mt-2 space-y-1 tabular-nums">
                        {row.activeVal !== null && (
                          <div className="flex justify-between gap-4">
                            <span className="font-semibold text-slate-700">{meta.batchCode}:</span>
                            <span className="font-mono font-bold text-slate-900">
                              {Number(row.activeVal).toFixed(3)} {activeVarMeta.unit}
                            </span>
                          </div>
                        )}
                        {row.goldenMean !== null && (
                          <div className="flex justify-between gap-4">
                            <span className="text-slate-500">Golden Mean:</span>
                            <span className="font-mono text-slate-700">
                              {Number(row.goldenMean).toFixed(3)} {activeVarMeta.unit}
                            </span>
                          </div>
                        )}
                        {row.band3 && (
                          <div className="flex justify-between gap-4">
                            <span className="text-slate-500">±3σ Corridor:</span>
                            <span className="font-mono text-slate-600">
                              [{row.band3[0].toFixed(2)}, {row.band3[1].toFixed(2)}]
                            </span>
                          </div>
                        )}
                        {row.z !== null && (
                          <div className="flex justify-between gap-4">
                            <span className="text-slate-500">Deviation:</span>
                            <span
                              className={`font-mono font-semibold ${
                                Math.abs(row.z) > 3
                                  ? 'text-rose-600'
                                  : Math.abs(row.z) > 2
                                  ? 'text-amber-600'
                                  : 'text-teal-700'
                              }`}
                            >
                              {row.z >= 0 ? '+' : ''}
                              {row.z}σ
                            </span>
                          </div>
                        )}
                        {row.compareVal !== null && effectiveCompare && (
                          <div className="flex justify-between gap-4 border-t border-slate-100 pt-1">
                            <span className="font-medium text-slate-700">
                              {effectiveCompare.meta.batchCode}:
                            </span>
                            <span className="font-mono font-semibold text-slate-900">
                              {Number(row.compareVal).toFixed(3)} {activeVarMeta.unit}
                            </span>
                          </div>
                        )}
                        {row.offlineVal !== null && (
                          <div className="flex justify-between gap-4 border-t border-slate-100 pt-1 text-amber-700">
                            <span>Offline Lab QC:</span>
                            <span className="font-mono font-semibold">
                              {Number(row.offlineVal).toFixed(2)} g/L (Row #{row.offlineRow})
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                }}
              />

              {/* Subtle Fermentation Phase Dividers */}
              <ReferenceLine x={24} stroke="#e2e8f0" strokeDasharray="2 4" label={{ value: 'Growth', position: 'insideTopRight', fontSize: 10, fill: '#94a3b8' }} />
              <ReferenceLine x={72} stroke="#e2e8f0" strokeDasharray="2 4" label={{ value: 'Production', position: 'insideTopRight', fontSize: 10, fill: '#94a3b8' }} />
              <ReferenceLine x={190} stroke="#e2e8f0" strokeDasharray="2 4" label={{ value: 'Harvest', position: 'insideTopRight', fontSize: 10, fill: '#94a3b8' }} />

              {/* CQA Release LSL on Penicillin Titer */}
              {selectedVar === 'penicillin' && (
                <ReferenceLine
                  y={20}
                  stroke="#e11d48"
                  strokeWidth={1.3}
                  strokeDasharray="6 4"
                  label={{
                    value: 'CQA Release LSL (20.0 g/L)',
                    position: 'insideTopLeft',
                    fontSize: 10,
                    fill: '#be123c',
                  }}
                />
              )}

              {/* Fault Window Shading */}
              {meta.faultWindow && (
                <ReferenceArea
                  x1={meta.faultWindow[0]}
                  x2={Math.min(meta.faultWindow[1], currentPoint.timeH)}
                  fill="#e11d48"
                  fillOpacity={0.07}
                  stroke="#fda4af"
                  strokeDasharray="3 3"
                />
              )}

              <Area
                type="monotone"
                dataKey="band3"
                stroke="none"
                fill="#64748b"
                fillOpacity={0.12}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="band2"
                stroke="none"
                fill="#0f766e"
                fillOpacity={0.12}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="goldenMean"
                stroke="#64748b"
                strokeWidth={1.5}
                strokeDasharray="5 4"
                dot={false}
                isAnimationActive={false}
              />
              {effectiveCompare && (
                <Line
                  type="monotone"
                  dataKey="compareVal"
                  stroke="#334155"
                  strokeWidth={1.8}
                  strokeDasharray="4 3"
                  dot={false}
                  isAnimationActive={false}
                />
              )}
              <Line
                type="monotone"
                dataKey="activeVal"
                stroke={meta.faultActive ? '#e11d48' : '#0f766e'}
                strokeWidth={2.5}
                dot={false}
                activeDot={{ r: 5, strokeWidth: 2, stroke: '#ffffff' }}
                isAnimationActive={false}
              />
              {selectedVar === 'penicillin' && (
                <Scatter
                  dataKey="offlineVal"
                  fill="#f59e0b"
                  stroke="#ffffff"
                  strokeWidth={1.5}
                  isAnimationActive={false}
                />
              )}
              {replayIndex < seriesLen - 1 && (
                <ReferenceLine
                  x={currentPoint.timeH}
                  stroke="#0f172a"
                  strokeDasharray="2 2"
                  strokeWidth={1.5}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 5. Bottom Split: Secondary CPP Sparklines + Tabbed Alarm/Diff Panel */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Synchronized Secondary CPPs (Click to Focus)
            </h3>
            <span className="font-mono text-[11px] text-slate-400">
              {activeVarMeta.label} active
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {miniVars.map((key) => {
              const vm = varMetaMap[key];
              const mData = miniChartMap[key] ?? [];
              const liveVal = currentPoint[key] as number | null;
              return (
                <div
                  key={key}
                  onClick={() => onSelectVar(key)}
                  className="cursor-pointer rounded-xl border border-slate-200 bg-slate-50/50 p-3 transition hover:border-teal-500 hover:bg-white"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-800">
                      {vm?.label.split(' (')[0] ?? key}
                    </span>
                    <span className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                      {liveVal !== null ? liveVal.toFixed(2) : '—'} {vm?.unit}
                    </span>
                  </div>
                  <div className="mt-2 h-24 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={mData} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                        <XAxis dataKey="timeH" hide />
                        <YAxis domain={['auto', 'auto']} tick={{ fontSize: 10, fill: '#94a3b8' }} />
                        <Area
                          type="monotone"
                          dataKey="band"
                          stroke="none"
                          fill="#64748b"
                          fillOpacity={0.14}
                          isAnimationActive={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="mean"
                          stroke="#64748b"
                          strokeWidth={1}
                          strokeDasharray="3 3"
                          dot={false}
                          isAnimationActive={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="val"
                          stroke={meta.faultActive ? '#e11d48' : '#0f766e'}
                          strokeWidth={2}
                          dot={false}
                          isAnimationActive={false}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Tabbed Excursion Feed & Automated Batch Diff */}
        <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold">
              <button
                onClick={() => setRightPanelTab('alarms')}
                className={`rounded-md px-2.5 py-1 transition ${
                  rightPanelTab === 'alarms' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                }`}
              >
                Alarms ({alarmEvents.length})
              </button>
              <button
                onClick={() => setRightPanelTab('diff')}
                className={`rounded-md px-2.5 py-1 transition ${
                  rightPanelTab === 'diff' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                }`}
              >
                {effectiveCompare ? `Diff vs. ${effectiveCompare.meta.batchCode}` : 'Batch Diff'}
              </button>
            </div>
            <button
              onClick={onJumpToMspc}
              className="text-xs font-semibold text-teal-700 hover:underline"
            >
              Full PCA →
            </button>
          </div>

          {rightPanelTab === 'alarms' ? (
            <div className="mt-2.5 flex-1 space-y-2 overflow-y-auto" style={{ maxHeight: '150px' }}>
              {alarmEvents.length === 0 ? (
                <div className="flex h-32 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-center">
                  <CheckCircle2 className="h-5 w-5 text-teal-700" />
                  <p className="mt-1 text-xs font-semibold text-slate-800">
                    No ±3σ or PCA Alarms
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Batch operating within Golden Batch limits
                  </p>
                </div>
              ) : (
                alarmEvents.slice(0, 12).map((ev) => (
                  <button
                    key={`${ev.timeH}-${ev.sourceRow}`}
                    onClick={() => {
                      setIsPlaying(false);
                      setReplayIndex(ev.idx);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition ${
                      ev.severity === 'critical'
                        ? 'border-rose-200 bg-rose-50/50 hover:bg-rose-50'
                        : 'border-amber-200 bg-amber-50/50 hover:bg-amber-50'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-1.5">
                        <AlertTriangle
                          className={`h-3.5 w-3.5 shrink-0 ${
                            ev.severity === 'critical' ? 'text-rose-600' : 'text-amber-600'
                          }`}
                        />
                        <span className="font-mono text-xs font-bold text-slate-900">
                          t = {ev.timeH.toFixed(1)} h
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-600">{ev.message}</p>
                    </div>
                    <span className="text-[10px] font-semibold text-slate-400">Scrub →</span>
                  </button>
                ))
              )}
            </div>
          ) : (
            <div className="mt-2.5 flex-1 overflow-y-auto" style={{ maxHeight: '150px' }}>
              {!effectiveCompare ? (
                <div className="flex h-32 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-center text-xs text-slate-500">
                  Select a different batch in the <strong>Overlay</strong> picker above to view side-by-side parameter deltas.
                </div>
              ) : (
                <table className="w-full text-left text-[11px] tabular-nums">
                  <thead className="sticky top-0 bg-white text-[10px] font-bold uppercase text-slate-400">
                    <tr>
                      <th className="pb-1.5">Parameter</th>
                      <th className="pb-1.5 text-right">{meta.batchCode}</th>
                      <th className="pb-1.5 text-right">{effectiveCompare.meta.batchCode}</th>
                      <th className="pb-1.5 text-right">Delta</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {diffRows.map((r) => {
                      const delta = r.a - r.b;
                      const isBad = r.higherBetter ? delta < -0.5 : Math.abs(delta) > 2;
                      return (
                        <tr key={r.label}>
                          <td className="py-1 font-sans font-medium text-slate-700">{r.label}</td>
                          <td className="py-1 text-right font-semibold text-slate-900">
                            {r.a.toFixed(r.digits)}
                          </td>
                          <td className="py-1 text-right text-slate-500">
                            {r.b.toFixed(r.digits)}
                          </td>
                          <td
                            className={`py-1 text-right font-bold ${
                              isBad ? 'text-rose-600' : 'text-teal-700'
                            }`}
                          >
                            {delta >= 0 ? '+' : ''}
                            {delta.toFixed(r.digits)} {r.unit}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
