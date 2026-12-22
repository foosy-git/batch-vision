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
  Sparkles,
  FlaskConical,
  Download,
  FileText,
  Clock,
} from 'lucide-react';
import type {
  BatchDetailPayload,
  EnvelopeSlice,
  EnvelopeVarStats,
  GoldenEnvelopePayload,
  OverviewPayload,
} from '../types';
import { exportBatchCsv, printDeviationReport } from '../utils/export';

interface Props {
  overview: OverviewPayload;
  envelope: GoldenEnvelopePayload;
  activeBatch: BatchDetailPayload | null;
  compareBatch: BatchDetailPayload | null;
  selectedCode: string;
  compareCode: string;
  onSelectBatch: (code: string) => void;
  onSelectCompare: (code: string) => void;
  onJumpToMspc: () => void;
}

const SHOWCASE_BATCHES = [
  { code: 'B075', tag: 'Raman PAT Golden', tone: 'emerald' },
  { code: 'B091', tag: 'Sugar Feed Fault', tone: 'rose' },
  { code: 'B092', tag: 'pH Loop Excursion', tone: 'rose' },
  { code: 'B093', tag: 'Cooling Jacket Fault', tone: 'rose' },
  { code: 'B099', tag: 'Aeration & DO Drop', tone: 'rose' },
  { code: 'B042', tag: 'Operator Run', tone: 'amber' },
] as const;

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

const FEATURED_VARS = [
  'penicillin',
  'tempC',
  'ph',
  'do2',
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
  if (hour < 24) return 'Phase I · Inoculation & Lag';
  if (hour < 72) return 'Phase II · Exponential Biomass Growth';
  if (hour < 190) return 'Phase III · Fed-Batch Penicillin Synthesis';
  return 'Phase IV · Late Production & Harvest';
}

function statusPillClasses(status: string) {
  if (status === 'Deviation') return 'bg-rose-50 text-rose-700 ring-1 ring-rose-200';
  if (status === 'Alert') return 'bg-amber-50 text-amber-700 ring-1 ring-amber-200';
  return 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200';
}

export const GoldenBatchView: React.FC<Props> = ({
  overview,
  envelope,
  activeBatch,
  compareBatch,
  selectedCode,
  compareCode,
  onSelectBatch,
  onSelectCompare,
  onJumpToMspc,
}) => {
  const [selectedVar, setSelectedVar] = useState<string>('penicillin');
  const [cohort, setCohort] = useState<'ramanPat' | 'allNormal'>('ramanPat');
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(3);
  const [replayIndex, setReplayIndex] = useState<number>(999);

  const seriesLen = activeBatch?.series.length ?? 0;

  // Reset cursor to full batch when switching batch
  useEffect(() => {
    if (seriesLen > 0) {
      setReplayIndex(seriesLen - 1);
      setIsPlaying(false);
    }
  }, [selectedCode, seriesLen]);

  // Replay timer loop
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

  // Build synchronized time-series data for hero chart
  const chartData = useMemo(() => {
    if (!activeBatch) return [];
    const envByTime = new Map<number, EnvelopeSlice>();
    for (const sl of envSlices) envByTime.set(sl.timeH, sl);

    const cmpByTime = new Map<number, number | null>();
    if (compareBatch) {
      for (const pt of compareBatch.series) {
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
    const maxTimeH = activeBatch.series[Math.min(replayIndex, activeBatch.series.length - 1)]?.timeH ?? 240;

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
        t2: pt.t2,
        spe: pt.spe,
      };
    });
  }, [activeBatch, compareBatch, envSlices, selectedVar, replayIndex]);

  const currentPoint =
    activeBatch && activeBatch.series.length > 0
      ? activeBatch.series[Math.min(replayIndex, activeBatch.series.length - 1)]
      : null;

  const currentEnv = useMemo(() => {
    if (!currentPoint) return null;
    return envSlices.find((s) => s.timeH === currentPoint.timeH) ?? envSlices[envSlices.length - 1] ?? null;
  }, [currentPoint, envSlices]);

  // Build live alarms up to replayIndex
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
          message: `${parts.join(' · ')}${pt.faultRef === 1 ? ' · Active Fault Flag' : ''}`,
        });
      }
    });
    return events.reverse();
  }, [activeBatch, replayIndex, overview.mspcLimits]);

  // Mini sparkline datasets for 3 secondary CPPs
  const miniVars = useMemo(() => {
    const candidates = ['tempC', 'ph', 'do2', 'penicillin'].filter((k) => k !== selectedVar);
    return candidates.slice(0, 3);
  }, [selectedVar]);

  const miniChartMap = useMemo(() => {
    if (!activeBatch) return {};
    const envByTime = new Map<number, EnvelopeSlice>();
    for (const sl of envSlices) envByTime.set(sl.timeH, sl);
    const out: Record<string, { timeH: number; val: number | null; mean: number | null; band: [number, number] | null }[]> = {};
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

  if (!activeBatch || !currentPoint) {
    return (
      <div className="flex h-80 items-center justify-center rounded-2xl border border-slate-200 bg-white text-sm text-slate-500">
        Loading bioreactor batch telemetry…
      </div>
    );
  }

  const meta = activeBatch.meta;
  const liveKpis = [
    { key: 'penicillin', label: 'Penicillin Titer (CQA)', unit: 'g/L', digits: 2 },
    { key: 'tempC', label: 'Broth Temperature', unit: '°C', digits: 2 },
    { key: 'ph', label: 'Broth pH', unit: 'pH', digits: 2 },
    { key: 'do2', label: 'Dissolved Oxygen', unit: 'mg/L', digits: 2 },
  ];

  const handleTogglePlay = () => {
    if (!isPlaying && replayIndex >= seriesLen - 1) {
      setReplayIndex(0);
    }
    setIsPlaying((p) => !p);
  };

  return (
    <div className="space-y-5">
      {/* Control & Batch Selection Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Active Batch
              </label>
              <select
                value={selectedCode}
                onChange={(e) => onSelectBatch(e.target.value)}
                className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm font-semibold text-slate-900 shadow-sm focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
              >
                <optgroup label="Fault / Deviation Runs (B091–B100)">
                  {overview.batches.filter((b) => b.batchId >= 91).map((b) => (
                    <option key={b.batchCode} value={b.batchCode}>
                      {b.batchCode} — {b.finalTiterGL.toFixed(1)} g/L · {b.diagnosticLabel.slice(0, 34)}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Raman PAT / APC Golden (B061–B090)">
                  {overview.batches.filter((b) => b.batchId >= 61 && b.batchId <= 90).map((b) => (
                    <option key={b.batchCode} value={b.batchCode}>
                      {b.batchCode} — {b.finalTiterGL.toFixed(1)} g/L (Raman PAT)
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Operator-Controlled (B031–B060)">
                  {overview.batches.filter((b) => b.batchId >= 31 && b.batchId <= 60).map((b) => (
                    <option key={b.batchCode} value={b.batchCode}>
                      {b.batchCode} — {b.finalTiterGL.toFixed(1)} g/L (Operator)
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Recipe-Driven (B001–B030)">
                  {overview.batches.filter((b) => b.batchId <= 30).map((b) => (
                    <option key={b.batchCode} value={b.batchCode}>
                      {b.batchCode} — {b.finalTiterGL.toFixed(1)} g/L (Recipe)
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            <div>
              <label className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <GitCompare className="h-3 w-3" /> Compare Overlay
              </label>
              <select
                value={compareCode}
                onChange={(e) => onSelectCompare(e.target.value)}
                className="mt-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-sm text-slate-700 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              >
                <option value="">None</option>
                {overview.batches.map((b) => (
                  <option key={b.batchCode} value={b.batchCode}>
                    {b.batchCode} ({b.controlStrategy.split(' ')[0]} · {b.finalTiterGL.toFixed(1)} g/L)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Golden Envelope Cohort
              </label>
              <div className="mt-1 inline-flex rounded-lg bg-slate-100 p-0.5 text-xs font-medium">
                <button
                  onClick={() => setCohort('ramanPat')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    cohort === 'ramanPat'
                      ? 'bg-white text-teal-800 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Raman PAT (n=30)
                </button>
                <button
                  onClick={() => setCohort('allNormal')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    cohort === 'allNormal'
                      ? 'bg-white text-teal-800 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All Normal (n=90)
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${statusPillClasses(meta.status)}`}>
              {meta.status === 'In-Control' ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
              {meta.status} · {meta.controlStrategy}
            </span>
            <button
              onClick={() => exportBatchCsv(activeBatch, overview.dataset.doi)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" /> CSV
            </button>
            <button
              onClick={() => printDeviationReport(activeBatch, overview)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800"
            >
              <FileText className="h-3.5 w-3.5" /> Deviation Brief
            </button>
          </div>
        </div>

        {/* Showcase Quick-Select Chips */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
          <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <Sparkles className="h-3 w-3 text-teal-600" /> Quick Scenarios:
          </span>
          {SHOWCASE_BATCHES.map((item) => {
            const active = selectedCode === item.code;
            return (
              <button
                key={item.code}
                onClick={() => onSelectBatch(item.code)}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? 'bg-teal-700 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    active
                      ? 'bg-teal-200'
                      : item.tone === 'rose'
                      ? 'bg-rose-500'
                      : item.tone === 'amber'
                      ? 'bg-amber-500'
                      : 'bg-emerald-500'
                  }`}
                />
                <span className="font-mono font-semibold">{item.code}</span>
                <span className="hidden sm:inline">{item.tag}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Bioreactor Batch Replay Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2.5">
          <button
            onClick={handleTogglePlay}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-700"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {isPlaying ? 'Pause Replay' : replayIndex >= seriesLen - 1 ? 'Replay Batch' : 'Resume'}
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
        </div>

        <div className="flex flex-1 items-center gap-3 md:mx-4">
          <span className="font-mono text-xs font-medium text-slate-500">0h</span>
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
          <span className="font-mono text-xs font-medium text-slate-500">
            {meta.durationH.toFixed(0)}h
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 font-mono font-semibold text-slate-800 tabular-nums">
            <Clock className="h-3.5 w-3.5 text-teal-600" />
            t = {currentPoint.timeH.toFixed(1)} h
          </span>
          <span className="rounded-md bg-indigo-50 px-2.5 py-1 font-medium text-indigo-700">
            {getPhaseLabel(currentPoint.timeH)}
          </span>
          <span className="hidden rounded-md border border-slate-200 px-2 py-1 font-mono text-[11px] text-slate-500 lg:inline">
            CSV Row #{currentPoint.sourceRow}
          </span>
        </div>
      </div>

      {/* 4 Synchronized Live KPI Telemetry Cards */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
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
              : { text: 'IN SPEC', cls: 'bg-emerald-100 text-emerald-800' };
          const isSelected = selectedVar === kpi.key;

          return (
            <button
              key={kpi.key}
              onClick={() => setSelectedVar(kpi.key)}
              className={`rounded-2xl border p-4 text-left transition ${
                isSelected
                  ? 'border-teal-500 bg-teal-50/30 shadow-sm ring-1 ring-teal-500/30'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">{kpi.label}</span>
                <span className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${badge.cls}`}>
                  {badge.text}
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {val !== null ? val.toFixed(kpi.digits) : '—'}
                </span>
                <span className="text-xs font-medium text-slate-500">{kpi.unit}</span>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                <span>
                  Golden: <strong className="font-mono text-slate-700">{st ? st.mean.toFixed(kpi.digits) : '—'}</strong>
                </span>
                <span className={`font-mono font-semibold ${absZ > 3 ? 'text-rose-600' : absZ > 2 ? 'text-amber-600' : 'text-slate-600'}`}>
                  {z >= 0 ? '+' : ''}
                  {z.toFixed(1)}σ
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Hero Golden Batch Envelope Trajectory Chart */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">
                {activeVarMeta.label} Trajectory vs. Golden Batch Envelope
              </h2>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                {activeVarMeta.category}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Shaded corridors show {cohort === 'ramanPat' ? 'Raman PAT Golden (B061–B090)' : 'All Normal (B001–B090)'}{' '}
              ±2σ Warning and ±3σ Action limits.
              {meta.faultWindow && (
                <span className="ml-1.5 font-medium text-rose-600">
                  Documented fault window: {meta.faultWindow[0]}–{meta.faultWindow[1]} h.
                </span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-sm bg-indigo-500/15 ring-1 ring-indigo-300" /> ±3σ Action
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-sm bg-teal-500/20 ring-1 ring-teal-300" /> ±2σ Warning
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-indigo-600" /> Golden Mean
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className={`h-0.5 w-4 ${meta.faultActive ? 'bg-rose-600' : 'bg-teal-600'}`} /> {meta.batchCode}
            </span>
            {compareBatch && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 border-t-2 border-dashed border-violet-600" /> {compareBatch.meta.batchCode}
              </span>
            )}
            {selectedVar === 'penicillin' && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500" /> Offline QC Lab
              </span>
            )}
          </div>
        </div>

        {/* Variable Pill Selector */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {FEATURED_VARS.map((key) => {
            const vm = varMetaMap[key];
            if (!vm) return null;
            const active = selectedVar === key;
            return (
              <button
                key={key}
                onClick={() => setSelectedVar(key)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                }`}
              >
                {vm.label.split(' (')[0]}
              </button>
            );
          })}
        </div>

        <div className="mt-4 h-[350px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 10, right: 16, left: 4, bottom: 8 }}>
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
                width={56}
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
                          t = {row.timeH.toFixed(1)} h
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">
                          Row #{row.sourceRow}
                        </span>
                      </div>
                      <div className="mt-2 space-y-1 tabular-nums">
                        {row.activeVal !== null && (
                          <div className="flex justify-between gap-4">
                            <span className="font-medium text-slate-600">{meta.batchCode}:</span>
                            <span className="font-mono font-bold text-slate-900">
                              {Number(row.activeVal).toFixed(3)} {activeVarMeta.unit}
                            </span>
                          </div>
                        )}
                        {row.goldenMean !== null && (
                          <div className="flex justify-between gap-4">
                            <span className="text-slate-500">Golden Mean:</span>
                            <span className="font-mono text-indigo-700">
                              {Number(row.goldenMean).toFixed(3)} {activeVarMeta.unit}
                            </span>
                          </div>
                        )}
                        {row.band3 && (
                          <div className="flex justify-between gap-4">
                            <span className="text-slate-500">±3σ Envelope:</span>
                            <span className="font-mono text-slate-700">
                              [{row.band3[0].toFixed(2)}, {row.band3[1].toFixed(2)}]
                            </span>
                          </div>
                        )}
                        {row.z !== null && (
                          <div className="flex justify-between gap-4">
                            <span className="text-slate-500">Deviation Z-Score:</span>
                            <span
                              className={`font-mono font-semibold ${
                                Math.abs(row.z) > 3
                                  ? 'text-rose-600'
                                  : Math.abs(row.z) > 2
                                  ? 'text-amber-600'
                                  : 'text-emerald-700'
                              }`}
                            >
                              {row.z >= 0 ? '+' : ''}
                              {row.z}σ
                            </span>
                          </div>
                        )}
                        {row.compareVal !== null && compareBatch && (
                          <div className="flex justify-between gap-4 border-t border-slate-100 pt-1">
                            <span className="text-violet-700">{compareBatch.meta.batchCode}:</span>
                            <span className="font-mono font-semibold text-violet-700">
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

              {meta.faultWindow && (
                <ReferenceArea
                  x1={meta.faultWindow[0]}
                  x2={Math.min(meta.faultWindow[1], currentPoint.timeH)}
                  fill="#f43f5e"
                  fillOpacity={0.08}
                  stroke="#fda4af"
                  strokeDasharray="3 3"
                />
              )}

              <Area
                type="monotone"
                dataKey="band3"
                stroke="none"
                fill="#6366f1"
                fillOpacity={0.1}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="band2"
                stroke="none"
                fill="#14b8a6"
                fillOpacity={0.15}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="goldenMean"
                stroke="#4f46e5"
                strokeWidth={1.75}
                strokeDasharray="5 4"
                dot={false}
                isAnimationActive={false}
              />
              {compareBatch && (
                <Line
                  type="monotone"
                  dataKey="compareVal"
                  stroke="#7c3aed"
                  strokeWidth={2}
                  strokeDasharray="4 3"
                  dot={false}
                  isAnimationActive={false}
                />
              )}
              <Line
                type="monotone"
                dataKey="activeVal"
                stroke={meta.faultActive ? '#e11d48' : '#0d9488'}
                strokeWidth={2.6}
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

      {/* Bottom Split: Secondary CPP Sparklines + Live Alarm Console */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Secondary Synchronized CPPs */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-8">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Synchronized Secondary CPP Monitors
              </h3>
              <p className="text-xs text-slate-500">
                Click any panel to promote it to the primary Golden Batch chart
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
              <FlaskConical className="h-3.5 w-3.5 text-teal-600" />
              100,000 L Vessel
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
                  onClick={() => setSelectedVar(key)}
                  className="cursor-pointer rounded-xl border border-slate-200 bg-slate-50/50 p-3 transition hover:border-teal-400 hover:bg-white"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-800">
                      {vm?.label.split(' (')[0] ?? key}
                    </span>
                    <span className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                      {liveVal !== null ? liveVal.toFixed(2) : '—'} {vm?.unit}
                    </span>
                  </div>
                  <div className="mt-2 h-28 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={mData} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                        <XAxis dataKey="timeH" hide />
                        <YAxis domain={['auto', 'auto']} tick={{ fontSize: 10, fill: '#94a3b8' }} />
                        <Area
                          type="monotone"
                          dataKey="band"
                          stroke="none"
                          fill="#6366f1"
                          fillOpacity={0.12}
                          isAnimationActive={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="mean"
                          stroke="#6366f1"
                          strokeWidth={1}
                          strokeDasharray="3 3"
                          dot={false}
                          isAnimationActive={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="val"
                          stroke={meta.faultActive ? '#e11d48' : '#0d9488'}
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

        {/* Live Deviation & Alarm Console */}
        <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Real-Time Excursion &amp; Alarm Feed
              </h3>
              <p className="text-xs text-slate-500">
                Click any alarm to scrub replay cursor to exact onset
              </p>
            </div>
            <button
              onClick={onJumpToMspc}
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 hover:underline"
            >
              Root Cause →
            </button>
          </div>

          <div className="mt-3 flex-1 space-y-2 overflow-y-auto" style={{ maxHeight: '165px' }}>
            {alarmEvents.length === 0 ? (
              <div className="flex h-32 flex-col items-center justify-center rounded-xl border border-dashed border-emerald-200 bg-emerald-50/40 text-center">
                <CheckCircle2 className="h-6 w-6 text-emerald-600" />
                <p className="mt-1.5 text-xs font-semibold text-emerald-900">
                  No ±3σ or Multivariate Alarms Detected
                </p>
                <p className="text-[11px] text-emerald-700">
                  Batch operating cleanly within Golden Batch corridor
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
                  className={`flex w-full items-start justify-between gap-2 rounded-xl border p-2.5 text-left transition ${
                    ev.severity === 'critical'
                      ? 'border-rose-200 bg-rose-50/60 hover:bg-rose-50'
                      : 'border-amber-200 bg-amber-50/60 hover:bg-amber-50'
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
                      <span className="font-mono text-[10px] text-slate-500">
                        Row #{ev.sourceRow}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-700">{ev.message}</p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
