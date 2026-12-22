import React from 'react';
import { X, Database, ShieldCheck, Activity, FileText } from 'lucide-react';
import type { OverviewPayload } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
  overview: OverviewPayload;
}

export const MethodologyModal: React.FC<Props> = ({ open, onClose, overview }) => {
  if (!open) return null;
  const { dataset, mspcLimits } = overview;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
              Data Lineage & Analytical Methodology
            </p>
            <h2 className="text-lg font-bold text-slate-900">
              IndPenSim V3.1 Open Dataset & CPV Statistical Framework
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 px-6 py-5 text-sm text-slate-600">
          <div className="rounded-xl border border-teal-100 bg-teal-50/60 p-4">
            <div className="flex items-start gap-3">
              <Database className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" />
              <div className="space-y-1">
                <h3 className="font-semibold text-slate-900">{dataset.name}</h3>
                <p className="text-xs leading-relaxed text-slate-700">{dataset.citation}</p>
                <div className="mt-2 flex flex-wrap gap-2 text-xs font-medium">
                  <span className="rounded-md bg-white px-2 py-0.5 font-mono text-teal-800 ring-1 ring-teal-200">
                    DOI: {dataset.doi}
                  </span>
                  <span className="rounded-md bg-white px-2 py-0.5 text-slate-700 ring-1 ring-slate-200">
                    License: {dataset.license}
                  </span>
                  <span className="rounded-md bg-white px-2 py-0.5 font-mono text-slate-700 ring-1 ring-slate-200">
                    {dataset.totalBatches} Batches · {dataset.totalRawSamples.toLocaleString()} Raw Rows
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="flex items-center gap-2 font-semibold text-slate-900">
              <Activity className="h-4 w-4 text-indigo-600" />
              Campaign Structure (100,000 L Fed-Batch Bioreactor)
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="text-xs font-semibold text-slate-900">B001 – B030 · Recipe-Driven</div>
                <p className="mt-0.5 text-xs text-slate-600">
                  Fixed feeding recipes without closed-loop Raman feedback; wider batch-to-batch titer variance.
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="text-xs font-semibold text-slate-900">B031 – B060 · Operator-Controlled</div>
                <p className="mt-0.5 text-xs text-slate-600">
                  Manual operator adjustments introducing realistic human shift variability and suboptimal yields.
                </p>
              </div>
              <div className="rounded-lg border border-teal-200 bg-teal-50/40 p-3">
                <div className="text-xs font-semibold text-teal-900">B061 – B090 · Raman PAT / APC (Golden)</div>
                <p className="mt-0.5 text-xs text-slate-700">
                  Closed-loop Raman spectroscopy Advanced Process Control; 100% in-spec and primary Golden Batch cohort.
                </p>
              </div>
              <div className="rounded-lg border border-rose-200 bg-rose-50/40 p-3">
                <div className="text-xs font-semibold text-rose-900">B091 – B100 · Fault / Deviation Runs</div>
                <p className="mt-0.5 text-xs text-slate-700">
                  Documented industrial faults: aeration drops, cooling water failures, acidic pH excursions, and sugar feed disturbances.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="flex items-center gap-2 font-semibold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-teal-600" />
              Multivariate SPC (PCA Hotelling&apos;s T² &amp; SPE)
            </h3>
            <p className="text-xs leading-relaxed">
              Time-aligned batch standardization is fitted across the 30 Raman PAT Golden Batches (B061–B090)
              on 10 online CPPs and metabolic PAT signals ({mspcLimits.pcaVariables.join(', ')}). A 4-component
              PCA model captures{' '}
              <span className="font-mono font-semibold text-slate-900">
                {(mspcLimits.cumulativeVariance * 100).toFixed(1)}%
              </span>{' '}
              of normal operating variance. Empirical 95% warning and 99% action limits are calibrated at{' '}
              <span className="font-mono text-slate-900">
                T² = {mspcLimits.t2Warning95} / {mspcLimits.t2Action99}
              </span>{' '}
              and{' '}
              <span className="font-mono text-slate-900">
                SPE = {mspcLimits.speWarning95} / {mspcLimits.speAction99}
              </span>
              . Variable contribution plots combine squared standardized deviations and SPE residuals to rank root-cause sensors.
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="flex items-center gap-2 font-semibold text-slate-900">
              <FileText className="h-4 w-4 text-slate-700" />
              Stage 3 Continued Process Verification (CPV) &amp; Provenance
            </h3>
            <p className="text-xs leading-relaxed">
              Short-term capability (<span className="font-mono">Cp / Cpk</span>) uses moving-range within-subgroup
              standard deviation (<span className="font-mono">MR̄ / d₂, d₂ = 1.128</span>), while long-term performance
              (<span className="font-mono">Pp / Ppk</span>) uses overall campaign standard deviation against CQA specification
              limits (Penicillin Titer LSL = 20.0 g/L, USL = 38.0 g/L). Every chart point and offline lab assay preserves
              its exact raw CSV row index for cGMP data traceability.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
