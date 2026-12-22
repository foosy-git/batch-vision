import React, { useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
  ReferenceLine,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  TrendingUp,
  Scale,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { OverviewPayload } from '../types';
import { getOperationalAdvice } from '../utils/diagnostics';
import { InfoTooltip } from './InfoTooltip';

interface Props {
  overview: OverviewPayload;
  onInvestigateBatch: (code: string, opts?: { variable?: string; jumpToOnset?: boolean }) => void;
  onOpenCpv: () => void;
  onOpenRegistry: () => void;
}

export const CampaignOverviewView: React.FC<Props> = ({
  overview,
  onInvestigateBatch,
  onOpenCpv,
  onOpenRegistry,
}) => {
  const raman = overview.cpvByRegime['Raman PAT / APC (B061-B090)'];
  const op = overview.cpvByRegime['Operator-Controlled (B031-B060)'];
  const recipe = overview.cpvByRegime['Recipe-Driven (B001-B030)'];
  const faults = overview.cpvByRegime['Fault / Deviation (B091-B100)'];
  const allNormal = overview.cpvByRegime['All Normal (B001-B090)'];

  const goldenYieldMean = raman?.yieldKg.mean ?? 2630;
  const titerGainPct =
    op.titer.mean > 0 ? (((raman.titer.mean - op.titer.mean) / op.titer.mean) * 100).toFixed(1) : '0';
  const sdReductionPct =
    op.titer.std > 0 ? (((op.titer.std - raman.titer.std) / op.titer.std) * 100).toFixed(0) : '0';

  const triageQueue = useMemo(() => {
    return overview.batches
      .filter((b) => b.status === 'Deviation' || b.faultActive)
      .map((b) => ({
        batch: b,
        advice: getOperationalAdvice(b, overview),
      }))
      .sort((a, b) => a.advice.yieldDeltaKg - b.advice.yieldDeltaKg);
  }, [overview]);

  const faultLossKg = useMemo(() => {
    return overview.batches
      .filter((b) => b.batchId >= 91)
      .reduce((acc, b) => acc + Math.max(0, goldenYieldMean - b.totalPenicillinKg), 0);
  }, [overview.batches, goldenYieldMean]);

  const regimeChartData = [
    {
      name: 'Recipe',
      span: 'B001–B030',
      meanTiter: recipe.titer.mean,
      inSpecPct: recipe.titer.inSpecPct,
      sd: recipe.titer.std,
      color: '#64748b',
    },
    {
      name: 'Operator',
      span: 'B031–B060',
      meanTiter: op.titer.mean,
      inSpecPct: op.titer.inSpecPct,
      sd: op.titer.std,
      color: '#d97706',
    },
    {
      name: 'Raman PAT',
      span: 'B061–B090',
      meanTiter: raman.titer.mean,
      inSpecPct: raman.titer.inSpecPct,
      sd: raman.titer.std,
      color: '#0f766e',
    },
    {
      name: 'Fault Runs',
      span: 'B091–B100',
      meanTiter: faults.titer.mean,
      inSpecPct: faults.titer.inSpecPct,
      sd: faults.titer.std,
      color: '#e11d48',
    },
  ];

  const openDeviationsCount = overview.batches.filter((b) => b.status === 'Deviation').length;
  const openAlertsCount = overview.batches.filter((b) => b.status === 'Alert').length;

  return (
    <div className="space-y-5">
      {/* 4 Executive Decision KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
              Right-First-Time (RFT)
              <InfoTooltip
                title="Right-First-Time (In-Spec Release)"
                body="Percentage of normal production batches meeting the 20.0 g/L minimum Penicillin Titer release specification (LSL) without rework or deviation."
              />
            </span>
            <CheckCircle2 className="h-4 w-4 text-teal-700" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {allNormal.titer.inSpecPct.toFixed(1)}%
            </span>
            <span className="rounded-full bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-teal-800">
              100% Raman PAT
            </span>
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500">
            Normal campaign (n=90) · Legacy Operator RFT: {op.titer.inSpecPct.toFixed(0)}%
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
              Golden Batch Harvest Titer
              <InfoTooltip
                title="Raman PAT Golden Benchmark"
                body="Mean final titer across the 30 closed-loop Raman PAT / APC batches (B061–B090) serving as the site Golden Batch reference."
              />
            </span>
            <TrendingUp className="h-4 w-4 text-teal-700" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {raman.titer.mean.toFixed(2)}
            </span>
            <span className="text-xs font-medium text-slate-500">g/L</span>
            <span className="rounded-full bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-teal-800">
              +{titerGainPct}% vs. Op
            </span>
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
            Mean Yield: {raman.yieldKg.mean.toFixed(0)} kg/batch · Ppk = {raman.titer.ppk?.toFixed(2)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
              Lots Requiring QA Disposition
              <InfoTooltip
                title="Deviation & Alert Queue"
                body="Batches with documented process faults or sub-spec harvest titer (<15 g/L) requiring QA Hold / MRB review, plus borderline Alert runs."
              />
            </span>
            <ShieldAlert className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-rose-700 tabular-nums">
              {openDeviationsCount}
            </span>
            <span className="text-xs font-semibold text-rose-700">Deviations</span>
            <span className="rounded-full bg-amber-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-800">
              +{openAlertsCount} Alerts
            </span>
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500">
            Includes all 10 documented fault runs (B091–B100)
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
              API Yield at Risk (Fault Runs)
              <InfoTooltip
                title="Estimated Yield Loss"
                body="Cumulative Penicillin mass (kg) lost across the 10 documented fault runs (B091–B100) compared against the Raman PAT Golden Batch mean yield."
                align="right"
              />
            </span>
            <Scale className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              -{Math.round(faultLossKg).toLocaleString()}
            </span>
            <span className="text-xs font-medium text-slate-500">kg API</span>
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500">
            Across 10 fault runs vs. {goldenYieldMean.toFixed(0)} kg Golden target
          </p>
        </div>
      </div>

      {/* Main Split: Prioritized Deviation Triage Queue + Control Strategy Impact */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Left: Prioritized Deviation Action Queue */}
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm xl:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Prioritized Deviation Triage Queue
              </h2>
              <p className="text-xs text-slate-500">
                Ranked by API yield loss vs. Golden Batch · Click Investigate to jump straight to fault onset
              </p>
            </div>
            <button
              onClick={onOpenRegistry}
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 hover:underline"
            >
              All 100 Batches →
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {triageQueue.slice(0, 6).map(({ batch, advice }) => (
              <div
                key={batch.batchCode}
                className="flex flex-col gap-3 px-5 py-3.5 transition hover:bg-slate-50/80 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-slate-900">
                      {batch.batchCode}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200">
                      <AlertTriangle className="h-3 w-3" />
                      {advice.disposition}
                    </span>
                    {advice.onsetHour !== null && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                        Onset t={advice.onsetHour.toFixed(0)}h
                      </span>
                    )}
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-700">
                      Driver: {advice.primaryDriverLabel.split(' (')[0]} ({advice.primaryDriverShare.toFixed(0)}%)
                    </span>
                  </div>
                  <p className="mt-1 truncate text-xs font-medium text-slate-800" title={batch.diagnosticLabel}>
                    {batch.diagnosticLabel}
                  </p>
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500">
                    {advice.recommendedAction}
                  </p>
                </div>

                <div className="flex shrink-0 items-center justify-between gap-4 sm:justify-end">
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-xs font-bold text-rose-700">
                      {batch.finalTiterGL.toFixed(1)} g/L
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {advice.yieldDeltaKg >= 0 ? '+' : ''}
                      {advice.yieldDeltaKg.toLocaleString()} kg
                    </div>
                  </div>
                  <button
                    onClick={() =>
                      onInvestigateBatch(batch.batchCode, {
                        variable: advice.primaryDriverVar,
                        jumpToOnset: true,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-700"
                  >
                    Investigate <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Systemic Control Strategy Business Case */}
        <div className="flex flex-col gap-4 xl:col-span-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Mean Harvest Titer by Control Strategy
                </h2>
                <p className="text-xs text-slate-500">
                  100-batch campaign vs. 20.0 g/L CQA release LSL
                </p>
              </div>
              <button
                onClick={onOpenCpv}
                className="text-xs font-semibold text-teal-700 hover:underline"
              >
                Full APQR →
              </button>
            </div>

            <div className="mt-4 h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={regimeChartData} margin={{ top: 10, right: 12, left: -10, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569', fontWeight: 500 }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} domain={[0, 35]} unit=" g/L" width={54} />
                  <Tooltip
                    formatter={(val: number, _name, item) => [
                      `${val.toFixed(2)} ± ${item.payload.sd.toFixed(2)} g/L (${item.payload.inSpecPct}% In-Spec)`,
                      `${item.payload.name} (${item.payload.span})`,
                    ]}
                  />
                  <ReferenceLine
                    y={20}
                    stroke="#e11d48"
                    strokeDasharray="4 4"
                    label={{ value: 'LSL 20 g/L', position: 'insideTopRight', fontSize: 10, fill: '#be123c' }}
                  />
                  <Bar dataKey="meanTiter" radius={[6, 6, 0, 0]} barSize={38} isAnimationActive={false}>
                    {regimeChartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Executive Systemic Lever Card */}
          <div className="rounded-xl border border-slate-200 bg-slate-900 p-5 text-white shadow-sm">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-teal-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-teal-300">
              <Sparkles className="h-3 w-3" /> Key Strategic Lever · PAT Rollout
            </div>
            <h3 className="mt-2 text-sm font-bold leading-snug">
              Closed-loop Raman PAT eliminates sub-spec titer failures
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
              Migrating manual operator-controlled lines to Raman PAT / APC increases mean harvest titer by{' '}
              <strong className="text-white">+{titerGainPct}%</strong>, reduces batch-to-batch standard deviation by{' '}
              <strong className="text-white">{sdReductionPct}%</strong>, and lifts lot release rate from{' '}
              <strong className="text-amber-300">{op.titer.inSpecPct.toFixed(0)}%</strong> to{' '}
              <strong className="text-teal-300">100%</strong>.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                onClick={onOpenCpv}
                className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-500"
              >
                Open Stage 3 CPV &amp; APQR
              </button>
              <button
                onClick={() => onInvestigateBatch('B075', { variable: 'penicillin', jumpToOnset: false })}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
              >
                Inspect Golden Run B075
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
