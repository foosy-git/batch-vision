import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  FastForward,
  FlaskConical,
  Layers,
  LogIn,
  RefreshCw,
  Sliders,
  Sparkles,
  Workflow,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { auth, signInOperatorWithGoogle } from '../firebase';
import type {
  ControlStrategy,
  LiveBatchContext,
  LiveReactor,
  SchedulePayload,
  ScheduledBatchSlot,
} from '../types';

interface Props {
  user: User | null;
  onWatchLiveTwin: (ctx: LiveBatchContext) => void;
  onCampaignUpdated: () => void;
}

const STEP_COLORS: Record<string, { bar: string; badge: string; dot: string }> = {
  CIP_SIP: {
    bar: 'bg-slate-600',
    badge: 'bg-slate-100 text-slate-700 ring-slate-200',
    dot: 'bg-slate-600',
  },
  INOCULATION: {
    bar: 'bg-sky-600',
    badge: 'bg-sky-50 text-sky-800 ring-sky-200',
    dot: 'bg-sky-600',
  },
  GROWTH: {
    bar: 'bg-indigo-600',
    badge: 'bg-indigo-50 text-indigo-800 ring-indigo-200',
    dot: 'bg-indigo-600',
  },
  PRODUCTION: {
    bar: 'bg-teal-600',
    badge: 'bg-teal-50 text-teal-800 ring-teal-200',
    dot: 'bg-teal-600',
  },
  HARVEST: {
    bar: 'bg-amber-500',
    badge: 'bg-amber-50 text-amber-800 ring-amber-200',
    dot: 'bg-amber-500',
  },
};

function formatDateTime(ms: number) {
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatShortDay(ms: number) {
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

function strategyBarStyle(strategy: string, isAlarm?: boolean) {
  if (isAlarm || strategy === 'Fault / Deviation') {
    return 'bg-rose-600 text-white border-rose-700';
  }
  if (strategy === 'Raman PAT / APC') {
    return 'bg-teal-700 text-white border-teal-800';
  }
  if (strategy === 'Operator-Controlled') {
    return 'bg-amber-600 text-white border-amber-700';
  }
  return 'bg-slate-700 text-white border-slate-800';
}

export const ManufacturingScheduleView: React.FC<Props> = ({
  user,
  onWatchLiveTwin,
  onCampaignUpdated,
}) => {
  const [data, setData] = useState<SchedulePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [reactorFilter, setReactorFilter] = useState<string>('ALL');
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [editingSlot, setEditingSlot] = useState<ScheduledBatchSlot | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: 'ok' | 'err';
    text: string;
    showStandaloneLink?: boolean;
  } | null>(null);

  // Form fields for customizing simulated process inputs on a scheduled slot
  const [formStrategy, setFormStrategy] = useState<ControlStrategy>('Raman PAT / APC');
  const [formDurationH, setFormDurationH] = useState<number>(228);
  const [formTempC, setFormTempC] = useState<number>(25.0);
  const [formPh, setFormPh] = useState<number>(6.5);
  const [formDo, setFormDo] = useState<number>(13.5);
  const [formSugar, setFormSugar] = useState<number>(92);
  const [formPaa, setFormPaa] = useState<number>(9.2);
  const [formAir, setFormAir] = useState<number>(70);
  const [formInoculum, setFormInoculum] = useState<string>('');

  const fetchSchedule = async () => {
    try {
      const res = await fetch('/api/plant/schedule');
      if (!res.ok) return;
      const json: SchedulePayload = await res.json();
      setData(json);
      if (!selectedSlotId && json.schedule.length > 0) {
        setSelectedSlotId(json.schedule[0].slotId);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSchedule();
    const timer = window.setInterval(fetchSchedule, 15000);
    return () => window.clearInterval(timer);
  }, []);

  const ensureSignedIn = async (): Promise<User | null> => {
    if (auth.currentUser) return auth.currentUser;
    const res = await signInOperatorWithGoogle();
    if (!res.user) {
      setFeedback({
        tone: 'err',
        text: res.errorMessage ?? 'Sign in with Google to edit scheduled batch inputs.',
        showStandaloneLink: res.needsStandaloneBrowser,
      });
      return null;
    }
    return res.user;
  };

  const openEditor = (slot: ScheduledBatchSlot) => {
    setEditingSlot(slot);
    setFormStrategy(slot.processInputs.controlStrategy);
    setFormDurationH(slot.processInputs.plannedDurationH);
    setFormTempC(slot.processInputs.tempSetpointC);
    setFormPh(slot.processInputs.phSetpoint);
    setFormDo(slot.processInputs.doTargetMgL);
    setFormSugar(slot.processInputs.sugarFeedBaseLH);
    setFormPaa(slot.processInputs.paaFeedBaseLH);
    setFormAir(slot.processInputs.aerationRateLMin);
    setFormInoculum(slot.processInputs.inoculumLot);
  };

  const handleSaveSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSlot) return;
    setFeedback(null);
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;
    setBusyKey(`save-${editingSlot.slotId}`);
    try {
      const token = await activeUser.getIdToken();
      const res = await fetch(`/api/plant/schedule/${encodeURIComponent(editingSlot.slotId)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          reactorId: editingSlot.reactorId,
          processInputs: {
            controlStrategy: formStrategy,
            plannedDurationH: Number(formDurationH),
            tempSetpointC: Number(formTempC),
            phSetpoint: Number(formPh),
            doTargetMgL: Number(formDo),
            sugarFeedBaseLH: Number(formSugar),
            paaFeedBaseLH: Number(formPaa),
            aerationRateLMin: Number(formAir),
            inoculumLot: formInoculum,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update schedule');
      setData(json);
      setSelectedSlotId(editingSlot.slotId);
      setEditingSlot(null);
      setFeedback({
        tone: 'ok',
        text: `Updated simulated process inputs for ${editingSlot.batchCode} (${editingSlot.liveBatchId}) and re-chained back-to-back timestamps.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to save schedule inputs',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleStartNextOnReactor = async (reactor: LiveReactor) => {
    setFeedback(null);
    const activeUser = await ensureSignedIn();
    if (!activeUser) return;
    setBusyKey(`start-${reactor.reactorId}`);
    try {
      const token = await activeUser.getIdToken();
      const res = await fetch(
        `/api/plant/reactors/${encodeURIComponent(reactor.reactorId)}/start-next`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({}),
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to initiate next batch');
      await fetchSchedule();
      onCampaignUpdated();
      const updatedR = json.reactors?.find((x: LiveReactor) => x.reactorId === reactor.reactorId);
      setFeedback({
        tone: 'ok',
        text: `Archived previous run and initiated ${updatedR?.batchCode || 'next batch'} (${updatedR?.liveBatchId || ''}) on ${reactor.reactorId}. Campaign library updated.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to initiate next scheduled batch',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const ganttBounds = useMemo(() => {
    if (!data) return { startMs: Date.now(), endMs: Date.now() + 30 * 86_400_000, ticks: [] as number[] };
    const startMs = data.serverTimeMs;
    const maxEnd = Math.max(
      ...data.schedule.map((s) => s.plannedEndMs),
      startMs + 28 * 86_400_000
    );
    const spanMs = Math.max(maxEnd - startMs, 14 * 86_400_000);
    const ticks: number[] = [];
    const tickCount = 6;
    for (let i = 0; i <= tickCount; i++) {
      ticks.push(Math.round(startMs + (spanMs * i) / tickCount));
    }
    return { startMs, endMs: startMs + spanMs, ticks };
  }, [data]);

  const filteredSchedule = useMemo(() => {
    if (!data) return [];
    if (reactorFilter === 'ALL') return data.schedule;
    return data.schedule.filter((s) => s.reactorId === reactorFilter);
  }, [data, reactorFilter]);

  const selectedSlot = useMemo(() => {
    if (!data) return null;
    return data.schedule.find((s) => s.slotId === selectedSlotId) ?? data.schedule[0] ?? null;
  }, [data, selectedSlotId]);

  if (loading || !data) {
    return (
      <div className="flex h-80 items-center justify-center rounded-xl border border-slate-200 bg-white text-sm text-slate-500">
        Analyzing 100+ batch durations &amp; loading 4-bioreactor schedule…
      </div>
    );
  }

  const { processAnalysis: pa, reactors, schedule, summary } = data;
  const ganttSpan = Math.max(1, ganttBounds.endMs - ganttBounds.startMs);

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-3 py-1 text-xs font-bold text-teal-300">
            <CalendarClock className="h-3.5 w-3.5" />
            BACK-TO-BACK 4-VESSEL SCHEDULE
          </span>
          <div>
            <div className="text-xs font-bold text-slate-900">
              Process Duration Analysis &amp; Rolling Campaign Plan (R-201A – R-201D)
            </div>
            <div className="text-[11px] text-slate-500">
              Derived from {pa.totalAnalyzedBatches} batches ({pa.historicalBatchCount} IndPenSim baseline +{' '}
              {pa.newPlantBatchCount} stored live plant runs) · Auto-replenishing back-to-back queue
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={fetchSchedule}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          {!user && (
            <button
              onClick={ensureSignedIn}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-700"
            >
              <LogIn className="h-3.5 w-3.5" /> Sign in to Customize Inputs
            </button>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.tone === 'ok'
              ? 'border-teal-200 bg-teal-50 text-teal-900'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{feedback.text}</span>
          <div className="flex items-center gap-3">
            {feedback.showStandaloneLink && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 font-semibold text-white hover:bg-teal-700"
              >
                Open in Browser <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <button onClick={() => setFeedback(null)} className="text-[11px] font-bold opacity-70">
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* 1. 4 Executive Capacity & Cadence KPI Cards */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Cumulative Batch Library</span>
            <FlaskConical className="h-4 w-4 text-teal-700" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {pa.totalAnalyzedBatches}
            </span>
            <span className="text-xs font-semibold text-teal-700">
              100 base + {pa.newPlantBatchCount} new
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Mean Vessel Cycle Time</span>
            <Clock className="h-4 w-4 text-slate-500" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {pa.fullCycleMeanH.toFixed(1)}h
            </span>
            <span className="text-xs text-slate-500">
              {pa.fermentationStats.meanH.toFixed(0)}h ferm + {pa.cipTurnaroundH}h CIP
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>4-Vessel Optimal Stagger</span>
            <Layers className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {pa.optimalStaggerH.toFixed(1)}h
            </span>
            <span className="text-xs text-slate-500">
              ~{pa.monthlyThroughputBatches} lots/mo ({pa.annualThroughputBatches}/yr)
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Suite Utilization &amp; Queue</span>
            <Sparkles className="h-4 w-4 text-teal-700" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-teal-700 tabular-nums">
              {pa.suiteUtilizationPct.toFixed(1)}%
            </span>
            <span className="text-xs text-slate-500">
              {summary.scheduledUpcomingCount ?? schedule.length} upcoming queued
            </span>
          </div>
        </div>
      </div>

      {/* 2. Empirical Process Duration & Individual Step Analysis */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Process Duration &amp; Individual Unit-Operation Step Analysis
            </h2>
            <p className="text-xs text-slate-500">
              Empirical fermentation range across {pa.totalAnalyzedBatches} batches: Min{' '}
              <strong className="font-mono text-slate-800">{pa.fermentationStats.minH}h</strong> · Median{' '}
              <strong className="font-mono text-slate-800">{pa.fermentationStats.p50H}h</strong> · Mean{' '}
              <strong className="font-mono text-slate-800">{pa.fermentationStats.meanH}h</strong> · P90{' '}
              <strong className="font-mono text-slate-800">{pa.fermentationStats.p90H}h</strong> · Max{' '}
              <strong className="font-mono text-slate-800">{pa.fermentationStats.maxH}h</strong> (+{' '}
              {pa.cipTurnaroundH}h CIP/SIP turnaround)
            </p>
          </div>
          <span className="rounded-lg bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 ring-1 ring-teal-200">
            Zero-Gap Fit: 4 Vessels × 100 m³ → 1 Harvest every {(pa.optimalStaggerH / 24).toFixed(1)} days
          </span>
        </div>

        {/* Proportional 5-Step Bar */}
        <div className="mt-3">
          <div className="flex h-7 w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
            {pa.steps.map((step) => {
              const style = STEP_COLORS[step.stepCode] ?? STEP_COLORS.PRODUCTION;
              return (
                <div
                  key={step.stepCode}
                  style={{ width: `${Math.max(5, step.shareOfCyclePct)}%` }}
                  className={`${style.bar} flex items-center justify-center border-r border-white/25 px-1.5 text-[10px] font-bold text-white last:border-r-0`}
                  title={`${step.name}: ${step.meanH}h (${step.shareOfCyclePct}%)`}
                >
                  <span className="truncate">
                    {step.stepNumber}. {step.shortName} ({step.meanH}h)
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* 5 Step Breakdown Cards */}
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          {pa.steps.map((step) => {
            const style = STEP_COLORS[step.stepCode] ?? STEP_COLORS.PRODUCTION;
            return (
              <div
                key={step.stepCode}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold ring-1 ${style.badge}`}
                    >
                      Step {step.stepNumber}
                    </span>
                    <span className="font-mono text-[11px] font-bold text-slate-900 tabular-nums">
                      {step.meanH}h ({step.shareOfCyclePct}%)
                    </span>
                  </div>
                  <div className="mt-1.5 text-xs font-bold text-slate-900">{step.name}</div>
                  <div className="mt-0.5 text-[10px] font-medium text-slate-500">
                    {step.equipment}
                  </div>
                  <p className="mt-1.5 text-[11px] leading-snug text-slate-600">
                    {step.activeOperation}
                  </p>
                </div>
                <div className="mt-2.5 border-t border-slate-200/80 pt-2">
                  <div className="flex items-center justify-between font-mono text-[10px] text-slate-500 tabular-nums">
                    <span>Min–P90:</span>
                    <strong className="text-slate-800">
                      {step.minH}h – {step.p90H}h
                    </strong>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {step.keyCpps.map((cpp) => (
                      <span
                        key={cpp}
                        className="rounded bg-white px-1.5 py-0.5 text-[9px] font-semibold text-slate-600 ring-1 ring-slate-200"
                      >
                        {cpp}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Regime Duration Comparison Strip */}
        <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-3 py-2">Campaign Cohort / Control Regime</th>
                <th className="px-3 py-2 text-right">Batches</th>
                <th className="px-3 py-2 text-right">Min Dur</th>
                <th className="px-3 py-2 text-right">Mean Dur</th>
                <th className="px-3 py-2 text-right">Max Dur</th>
                <th className="px-3 py-2 text-right">Mean Titer</th>
                <th className="px-3 py-2 text-right">In-Spec (≥20 g/L)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pa.byRegime.map((rg) => (
                <tr
                  key={rg.regime}
                  className={rg.regime.includes('Live Plant') ? 'bg-teal-50/40 font-semibold' : ''}
                >
                  <td className="px-3 py-2 font-medium text-slate-900">{rg.regime}</td>
                  <td className="px-3 py-2 text-right font-mono">{rg.count}</td>
                  <td className="px-3 py-2 text-right font-mono text-slate-600">{rg.minH}h</td>
                  <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">
                    {rg.meanH}h
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-slate-600">{rg.maxH}h</td>
                  <td className="px-3 py-2 text-right font-mono text-teal-800">
                    {rg.meanTiterGL.toFixed(1)} g/L
                  </td>
                  <td className="px-3 py-2 text-right font-mono">{rg.inSpecPct.toFixed(0)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. 4-Bioreactor Back-to-Back Gantt Schedule Timeline */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              4-Bioreactor Back-to-Back Master Schedule (Gantt Timeline)
            </h2>
            <p className="text-xs text-slate-500">
              Click any scheduled bar to inspect its simulated process data inputs and step plan, or click a live vessel to open its Digital Twin.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[10px] font-semibold text-slate-600">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-teal-700" /> Raman PAT / APC
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-amber-600" /> Operator-Controlled
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-slate-700" /> Recipe-Driven
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-slate-300" /> 12h CIP/SIP
            </span>
          </div>
        </div>

        <div className="mt-3 overflow-x-auto">
          <div className="min-w-[780px] space-y-2.5">
            {/* Timeline Axis */}
            <div className="grid grid-cols-12 items-center gap-3 text-[10px] font-mono text-slate-400">
              <div className="col-span-2 font-sans font-bold uppercase tracking-wider text-slate-500">
                Bioreactor
              </div>
              <div className="relative col-span-10 flex justify-between border-b border-slate-200 pb-1">
                {ganttBounds.ticks.map((t, i) => (
                  <span key={t} className={i === 0 ? 'font-bold text-teal-700' : ''}>
                    {i === 0 ? 'NOW' : formatShortDay(t)}
                  </span>
                ))}
              </div>
            </div>

            {/* 4 Swimlanes */}
            {reactors.map((r) => {
              const rSlots = schedule
                .filter((s) => s.reactorId === r.reactorId)
                .sort((a, b) => a.sequenceOrder - b.sequenceOrder);

              const activeEndMs =
                r.lifecycleState === 'CIP_SIP'
                  ? Math.max(ganttBounds.startMs + 3_600_000, r.cipEndsAtMs)
                  : Math.round(
                      ganttBounds.startMs + Math.max(1, r.durationH - r.simHour) * 3_600_000
                    );
              const activeWidthPct = Math.min(
                100,
                Math.max(2, ((activeEndMs - ganttBounds.startMs) / ganttSpan) * 100)
              );

              return (
                <div key={r.reactorId} className="grid grid-cols-12 items-center gap-3">
                  <div className="col-span-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-slate-900">
                        {r.reactorId}
                      </span>
                      <span
                        className={`h-2 w-2 rounded-full ${
                          r.lifecycleState === 'ALARM'
                            ? 'bg-rose-600'
                            : r.lifecycleState === 'CIP_SIP'
                            ? 'bg-slate-500'
                            : 'bg-teal-600 animate-pulse'
                        }`}
                      />
                    </div>
                    <div className="truncate text-[10px] text-slate-500">{r.lineName}</div>
                  </div>

                  <div className="relative col-span-10 h-11 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                    {/* Active Running Batch or Active CIP */}
                    <button
                      type="button"
                      onClick={() =>
                        r.lifecycleState !== 'CIP_SIP' &&
                        onWatchLiveTwin({
                          reactorId: r.reactorId,
                          lineName: r.lineName,
                          liveBatchId: r.liveBatchId,
                          batchCode: r.batchCode,
                          simHour: r.simHour,
                          lifecycleState: r.lifecycleState,
                          controlMode: r.controlMode,
                        })
                      }
                      style={{ left: '0%', width: `${activeWidthPct}%` }}
                      className={`absolute bottom-1 top-1 flex flex-col justify-center overflow-hidden rounded-md border px-2 text-left shadow-sm transition hover:brightness-110 ${
                        r.lifecycleState === 'CIP_SIP'
                          ? 'border-slate-400 bg-slate-300 text-slate-800'
                          : strategyBarStyle(r.controlMode, r.lifecycleState === 'ALARM')
                      }`}
                      title={`LIVE: ${r.batchCode} (${r.liveBatchId}) · ${r.phase}`}
                    >
                      <div className="flex items-center gap-1 truncate font-mono text-[10px] font-bold">
                        <span>{r.lifecycleState === 'CIP_SIP' ? 'CIP/SIP' : `LIVE ${r.batchCode}`}</span>
                      </div>
                      <div className="truncate text-[9px] opacity-90">
                        {r.lifecycleState === 'CIP_SIP'
                          ? '12h Turnaround'
                          : `${r.currentStep?.shortName || r.phase} · ${r.progressPct.toFixed(0)}%`}
                      </div>
                    </button>

                    {/* Upcoming CIP + Scheduled Batches Back-to-Back */}
                    {rSlots.map((slot) => {
                      const cipLeft = Math.max(
                        0,
                        ((slot.cipStartMs - ganttBounds.startMs) / ganttSpan) * 100
                      );
                      const cipWidth = Math.max(
                        0.9,
                        ((slot.cipEndMs - slot.cipStartMs) / ganttSpan) * 100
                      );
                      const leftPct = Math.max(
                        0,
                        ((slot.plannedStartMs - ganttBounds.startMs) / ganttSpan) * 100
                      );
                      const widthPct = Math.min(
                        100 - leftPct,
                        Math.max(2, ((slot.plannedEndMs - slot.plannedStartMs) / ganttSpan) * 100)
                      );
                      const isSel = selectedSlot?.slotId === slot.slotId;

                      return (
                        <React.Fragment key={slot.slotId}>
                          {slot.cipStartMs >= ganttBounds.startMs && (
                            <div
                              style={{ left: `${cipLeft}%`, width: `${cipWidth}%` }}
                              className="absolute bottom-1.5 top-1.5 rounded-sm bg-slate-300/90"
                              title={`12h CIP/SIP Turnaround before ${slot.batchCode}`}
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedSlotId(slot.slotId)}
                            style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                            className={`absolute bottom-1 top-1 flex flex-col justify-center overflow-hidden rounded-md border px-2 text-left transition ${strategyBarStyle(
                              slot.processInputs.controlStrategy
                            )} ${
                              isSel
                                ? 'ring-2 ring-slate-900 ring-offset-1 brightness-110'
                                : 'opacity-85 hover:opacity-100'
                            }`}
                            title={`${slot.batchCode} (${slot.liveBatchId}) · ${slot.processInputs.plannedDurationH}h · ${slot.processInputs.controlStrategy}`}
                          >
                            <div className="truncate font-mono text-[10px] font-bold">
                              {slot.batchCode} · {slot.processInputs.plannedDurationH}h
                            </div>
                            <div className="truncate text-[9px] opacity-90">
                              {slot.liveBatchId} · {slot.processInputs.expectedTiterGL.toFixed(1)} g/L
                            </div>
                          </button>
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 4. Bottom Split: Upcoming Schedule Queue Table + Selected Slot Inspector */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Queue Table (8 cols) */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Upcoming Manufacturing Queue &amp; Simulated Inputs
              </h3>
              <p className="text-[11px] text-slate-500">
                Batches automatically initiate on each vessel right after 12h CIP/SIP and append to the campaign library.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {['ALL', 'R-201A', 'R-201B', 'R-201C', 'R-201D'].map((rid) => (
                <button
                  key={rid}
                  onClick={() => setReactorFilter(rid)}
                  className={`rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition ${
                    reactorFilter === rid
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {rid === 'ALL' ? 'All (4)' : rid}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-2.5 py-2">Vessel</th>
                  <th className="px-2.5 py-2">Batch ID</th>
                  <th className="px-2.5 py-2">Planned Window</th>
                  <th className="px-2.5 py-2">Simulated Inputs</th>
                  <th className="px-2.5 py-2 text-right">Est. Titer</th>
                  <th className="px-2.5 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSchedule.map((slot) => {
                  const isSel = selectedSlot?.slotId === slot.slotId;
                  const parentReactor = reactors.find((r) => r.reactorId === slot.reactorId);
                  return (
                    <tr
                      key={slot.slotId}
                      onClick={() => setSelectedSlotId(slot.slotId)}
                      className={`cursor-pointer transition ${
                        isSel ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-2.5 py-2.5">
                        <div className="font-mono font-bold text-slate-900">{slot.reactorId}</div>
                        <div className="text-[10px] text-slate-500">
                          Wave #{slot.sequenceOrder}
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-teal-300">
                            {slot.batchCode}
                          </span>
                          {!slot.autoGenerated && (
                            <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[9px] font-bold text-indigo-700 ring-1 ring-indigo-200">
                              CUSTOM
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                          {slot.liveBatchId}
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5">
                        <div className="font-medium text-slate-800">
                          {formatDateTime(slot.plannedStartMs)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          → {formatDateTime(slot.plannedEndMs)} ({slot.processInputs.plannedDurationH}h)
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5">
                        <div className="text-[11px] font-semibold text-slate-800">
                          {slot.processInputs.controlStrategy}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500">
                          Fs {slot.processInputs.sugarFeedBaseLH} · PAA {slot.processInputs.paaFeedBaseLH} ·{' '}
                          {slot.processInputs.tempSetpointC}°C · pH {slot.processInputs.phSetpoint}
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono font-bold text-teal-800">
                        {slot.processInputs.expectedTiterGL.toFixed(1)} g/L
                      </td>
                      <td
                        className="whitespace-nowrap px-2.5 py-2.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => openEditor(slot)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-teal-600 hover:text-teal-800"
                          >
                            <Sliders className="h-3 w-3" /> Inputs
                          </button>
                          {slot.sequenceOrder === 1 && parentReactor && (
                            <button
                              disabled={Boolean(busyKey)}
                              onClick={() => handleStartNextOnReactor(parentReactor)}
                              className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                              title={`Archive current ${parentReactor.batchCode} & start ${slot.batchCode} now`}
                            >
                              <FastForward className="h-3 w-3" /> Start Now
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Selected Scheduled Batch Recipe & Step Plan Inspector (4 cols) */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-4">
          {selectedSlot ? (
            <div className="space-y-3">
              <div className="flex items-start justify-between border-b border-slate-100 pb-2.5">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-bold text-teal-300">
                      {selectedSlot.batchCode}
                    </span>
                    <span className="font-mono text-xs font-bold text-slate-900">
                      {selectedSlot.liveBatchId}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {selectedSlot.reactorId} ({selectedSlot.lineName}) · Wave #{selectedSlot.sequenceOrder}
                  </div>
                </div>
                <button
                  onClick={() => openEditor(selectedSlot)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-white"
                >
                  <Sliders className="h-3 w-3" /> Edit
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                <div className="rounded-lg bg-slate-50 p-2.5">
                  <div className="text-[10px] text-slate-400">Control Regime</div>
                  <div className="mt-0.5 font-semibold text-slate-900">
                    {selectedSlot.processInputs.controlStrategy}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5">
                  <div className="text-[10px] text-slate-400">Seed Inoculum Lot</div>
                  <div className="mt-0.5 font-mono font-bold text-slate-900">
                    {selectedSlot.processInputs.inoculumLot}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5">
                  <div className="text-[10px] text-slate-400">Sugar / PAA Feed</div>
                  <div className="mt-0.5 font-mono font-bold text-slate-900">
                    {selectedSlot.processInputs.sugarFeedBaseLH} / {selectedSlot.processInputs.paaFeedBaseLH} L/h
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5">
                  <div className="text-[10px] text-slate-400">Temp / pH / DO₂</div>
                  <div className="mt-0.5 font-mono font-bold text-slate-900">
                    {selectedSlot.processInputs.tempSetpointC}°C · {selectedSlot.processInputs.phSetpoint} ·{' '}
                    {selectedSlot.processInputs.doTargetMgL}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5">
                  <div className="text-[10px] text-slate-400">Sterile Aeration</div>
                  <div className="mt-0.5 font-mono font-bold text-slate-900">
                    {selectedSlot.processInputs.aerationRateLMin} L/min
                  </div>
                </div>
                <div className="rounded-lg bg-teal-50 p-2.5">
                  <div className="text-[10px] text-teal-700">Predicted Harvest Titer</div>
                  <div className="mt-0.5 font-mono font-bold text-teal-900">
                    {selectedSlot.processInputs.expectedTiterGL.toFixed(2)} g/L
                  </div>
                </div>
              </div>

              {/* Planned Step Sequence */}
              <div>
                <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Planned Process Steps ({selectedSlot.processInputs.plannedDurationH}h + 12h CIP/SIP)
                </div>
                <div className="space-y-1.5">
                  {selectedSlot.processInputs.stepPlan.map((sp) => {
                    const st = STEP_COLORS[sp.stepCode] ?? STEP_COLORS.PRODUCTION;
                    return (
                      <div
                        key={sp.stepCode}
                        className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`h-2 w-2 shrink-0 rounded-full ${st.dot}`} />
                          <div className="truncate">
                            <span className="font-semibold text-slate-800">{sp.name}</span>
                            <span className="ml-1.5 text-[10px] text-slate-400">{sp.equipment}</span>
                          </div>
                        </div>
                        <span className="ml-2 shrink-0 font-mono text-[10px] font-bold text-slate-700 tabular-nums">
                          {sp.durationH}h
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-700" /> Automatic Back-to-Back Execution
                </div>
                <p className="mt-0.5 leading-relaxed">
                  CIP/SIP starts {formatDateTime(selectedSlot.cipStartMs)}; inoculation auto-triggers at{' '}
                  <strong className="text-slate-900">{formatDateTime(selectedSlot.plannedStartMs)}</strong> and
                  stores the full telemetry record as <strong className="font-mono">{selectedSlot.batchCode}</strong>.
                </p>
              </div>
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-slate-400">
              Select a scheduled batch to inspect its simulated inputs.
            </div>
          )}
        </div>
      </div>

      {/* Customize Simulated Process Inputs Modal */}
      {editingSlot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          onClick={() => setEditingSlot(null)}
        >
          <form
            onSubmit={handleSaveSlot}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-bold text-teal-300">
                    {editingSlot.batchCode}
                  </span>
                  <h3 className="text-sm font-bold text-slate-900">
                    Customize Simulated Process Inputs ({editingSlot.reactorId})
                  </h3>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {editingSlot.liveBatchId} · Changes automatically recalculate predicted titer and downstream schedule times.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingSlot(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  Control Strategy
                </label>
                <select
                  value={formStrategy}
                  onChange={(e) => setFormStrategy(e.target.value as ControlStrategy)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  <option value="Raman PAT / APC">Raman PAT / APC (Golden Closed-Loop)</option>
                  <option value="Operator-Controlled">Operator-Controlled</option>
                  <option value="Recipe-Driven">Recipe-Driven</option>
                  <option value="Fault / Deviation">Fault / Deviation (Stress Test)</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  Planned Duration (h)
                </label>
                <input
                  type="number"
                  min={176}
                  max={280}
                  step={2}
                  value={formDurationH}
                  onChange={(e) => setFormDurationH(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  Seed Inoculum Lot
                </label>
                <input
                  type="text"
                  maxLength={24}
                  value={formInoculum}
                  onChange={(e) => setFormInoculum(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  Temp Setpoint (°C)
                </label>
                <input
                  type="number"
                  min={23.5}
                  max={27.5}
                  step={0.1}
                  value={formTempC}
                  onChange={(e) => setFormTempC(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  Broth pH Setpoint
                </label>
                <input
                  type="number"
                  min={6.1}
                  max={6.9}
                  step={0.02}
                  value={formPh}
                  onChange={(e) => setFormPh(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  Sugar Feed Fs (L/h)
                </label>
                <input
                  type="number"
                  min={60}
                  max={140}
                  step={1}
                  value={formSugar}
                  onChange={(e) => setFormSugar(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  PAA Precursor Feed (L/h)
                </label>
                <input
                  type="number"
                  min={4}
                  max={16}
                  step={0.2}
                  value={formPaa}
                  onChange={(e) => setFormPaa(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  DO₂ Target (mg/L)
                </label>
                <input
                  type="number"
                  min={9}
                  max={16}
                  step={0.2}
                  value={formDo}
                  onChange={(e) => setFormDo(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  Sterile Aeration (L/min)
                </label>
                <input
                  type="number"
                  min={45}
                  max={95}
                  step={1}
                  value={formAir}
                  onChange={(e) => setFormAir(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setEditingSlot(null)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(busyKey)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                <Workflow className="h-3.5 w-3.5" />
                {busyKey ? 'Saving…' : 'Save Inputs & Re-Chain Schedule'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
