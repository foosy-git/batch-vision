import type { BatchSummary, OverviewPayload } from '../types';

export interface OperationalAdvice {
  disposition: 'QA Hold / MRB' | 'Engineering Review' | 'Release Ready';
  headline: string;
  recommendedAction: string;
  yieldDeltaKg: number;
  titerDeltaGL: number;
  onsetHour: number | null;
  primaryDriverVar: string;
  primaryDriverLabel: string;
  primaryDriverShare: number;
}

export function getOperationalAdvice(
  batch: BatchSummary,
  overview: OverviewPayload
): OperationalAdvice {
  const golden = overview.cpvByRegime['Raman PAT / APC (B061-B090)'];
  const goldenTiter = golden?.titer.mean ?? 29.41;
  const goldenYield = golden?.yieldKg.mean ?? 2630;

  const titerDeltaGL = Number((batch.finalTiterGL - goldenTiter).toFixed(2));
  const yieldDeltaKg = Number((batch.totalPenicillinKg - goldenYield).toFixed(0));
  const onsetHour = batch.faultWindow ? batch.faultWindow[0] : batch.peakAnomalyTimeH;
  const topDriver = batch.contributors[0] ?? {
    variable: 'penicillin',
    label: 'Penicillin Titer (P)',
    sharePct: 0,
  };

  if (batch.status === 'In-Control') {
    return {
      disposition: 'Release Ready',
      headline: 'Nominal operation within Golden Batch & CQA release specifications.',
      recommendedAction:
        'No process deviations detected. Eligible for standard QA batch record review and lot release.',
      yieldDeltaKg,
      titerDeltaGL,
      onsetHour: null,
      primaryDriverVar: topDriver.variable,
      primaryDriverLabel: topDriver.label,
      primaryDriverShare: topDriver.sharePct,
    };
  }

  let recommendedAction =
    'Initiate MSAT deviation triage, review sensor calibration logs, and evaluate lot impact prior to QA disposition.';

  if (batch.minAeration <= 22.0 || batch.minDoMgL < 8.0) {
    recommendedAction =
      'Inspect sparger air-flow controller and compressor header pressure; place lot on QA Hold for MRB yield/potency impact assessment.';
  } else if (batch.minPh < 6.15) {
    recommendedAction =
      'Inspect Acid/Base dosing valve and inline pH probe calibration; hold lot for QA Material Review Board (MRB) review.';
  } else if (batch.maxTempC > 27.0) {
    recommendedAction =
      'Inspect cooling water jacket control valve and heat-exchanger fouling; verify thermal stability impact with QA/MSAT.';
  } else if (topDriver.variable === 'sugarFeed') {
    recommendedAction =
      'Verify substrate feed pump flowrate and Raman PAT setpoint tracking; review sub-spec titer with QA for disposition.';
  } else if (!batch.faultActive && batch.finalTiterGL < 20.0) {
    recommendedAction =
      'Sub-spec harvest titer under legacy control. Review feeding profile vs. Raman PAT Golden Batch and evaluate APC migration.';
  }

  return {
    disposition: batch.status === 'Deviation' ? 'QA Hold / MRB' : 'Engineering Review',
    headline: `${batch.diagnosticLabel}${onsetHour !== null ? ` (onset ~${onsetHour.toFixed(0)}h)` : ''}`,
    recommendedAction,
    yieldDeltaKg,
    titerDeltaGL,
    onsetHour,
    primaryDriverVar: topDriver.variable,
    primaryDriverLabel: topDriver.label,
    primaryDriverShare: topDriver.sharePct,
  };
}
