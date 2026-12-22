import type { BatchDetailPayload, BatchSummary, OverviewPayload } from '../types';

function triggerDownload(filename: string, content: string, mime = 'text/csv;charset=utf-8;') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportBatchCsv(batch: BatchDetailPayload, doi: string) {
  const m = batch.meta;
  const headerLines = [
    `# Batch Health — Batch Telemetry & Deviation Audit Export`,
    `# Batch ID,${m.batchCode},Control Strategy,${m.controlStrategy},Disposition,${m.status}`,
    `# Diagnostic,"${m.diagnosticLabel}",Final Titer (g/L),${m.finalTiterGL},Total Yield (kg),${m.totalPenicillinKg}`,
    `# Source Dataset,IndPenSim V3.1,DOI,${doi},Source File,${m.sourceFile}`,
    '',
    'Time_h,Source_Row,Fault_Ref,Penicillin_g_L,DO2_mg_L,Temp_C,pH,Sugar_Feed_L_h,Aeration_L_h,Volume_L,CO2_pct,OUR_g_min,PAA_Flow_L_h,Cooling_Water_L_h,Hotelling_T2,SPE_Q,Max_Abs_Z',
  ];

  const rows = batch.series.map((pt) =>
    [
      pt.timeH,
      pt.sourceRow,
      pt.faultRef,
      pt.penicillin ?? '',
      pt.do2 ?? '',
      pt.tempC ?? '',
      pt.ph ?? '',
      pt.sugarFeed ?? '',
      pt.aeration ?? '',
      pt.volume ?? '',
      pt.co2 ?? '',
      pt.our ?? '',
      pt.paaFlow ?? '',
      pt.coolingWater ?? '',
      pt.t2,
      pt.spe,
      pt.maxZ,
    ].join(',')
  );

  triggerDownload(
    `BatchHealth_${m.batchCode}_CPV_Audit.csv`,
    [...headerLines, ...rows].join('\n')
  );
}

export function exportCampaignCsv(batches: BatchSummary[], doi: string) {
  const headerLines = [
    `# Batch Health — 100-Batch Campaign Stage 3 CPV Summary`,
    `# Source Dataset,IndPenSim V3.1,DOI,${doi},Scale,100000 L`,
    '',
    'Batch_Code,Control_Strategy,QA_Disposition,Duration_h,Final_Titer_g_L,Peak_Titer_g_L,Total_Yield_kg,Mean_Temp_C,Min_pH,Max_pH,Min_DO2_mg_L,Peak_T2,Peak_SPE,T2_Alarms,SPE_Alarms,Out_of_Envelope_Pct,Fault_Window,Primary_Contributor,Diagnostic_Assessment,Source_File',
  ];

  const rows = batches.map((b) =>
    [
      b.batchCode,
      `"${b.controlStrategy}"`,
      b.status,
      b.durationH,
      b.finalTiterGL,
      b.peakTiterGL,
      b.totalPenicillinKg,
      b.meanTempC,
      b.minPh,
      b.maxPh,
      b.minDoMgL,
      b.maxT2,
      b.maxSpe,
      b.t2AlarmCount,
      b.speAlarmCount,
      b.outOfEnvelopePct,
      b.faultWindow ? `${b.faultWindow[0]}-${b.faultWindow[1]}h` : 'None',
      `"${b.contributors[0]?.label ?? 'N/A'} (${b.contributors[0]?.sharePct ?? 0}%)"`,
      `"${b.diagnosticLabel}"`,
      b.sourceFile,
    ].join(',')
  );

  triggerDownload(
    `BatchHealth_IndPenSim_100Batches_CPV_Registry.csv`,
    [...headerLines, ...rows].join('\n')
  );
}

export function printDeviationReport(batch: BatchDetailPayload, overview: OverviewPayload) {
  const m = batch.meta;
  const goldenMean = overview.cpvByRegime['Raman PAT / APC (B061-B090)']?.titer.mean ?? 29.41;
  const goldenYield = overview.cpvByRegime['Raman PAT / APC (B061-B090)']?.yieldKg.mean ?? 2630;
  const titerDelta = (m.finalTiterGL - goldenMean).toFixed(2);
  const yieldDelta = (m.totalPenicillinKg - goldenYield).toFixed(1);
  const nelson = overview.nelsonFlags[m.batchCode];

  const topContribsHtml = m.contributors
    .slice(0, 6)
    .map(
      (c) => `
      <tr>
        <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;font-weight:500;">${c.label}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;">${c.sharePct.toFixed(1)}%</td>
        <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;">${c.peakZ >= 0 ? '+' : ''}${c.peakZ.toFixed(2)}σ</td>
      </tr>`
    )
    .join('');

  const offlineHtml = batch.offline
    .slice(-8)
    .map(
      (s) => `
      <tr>
        <td style="padding:5px 8px;border-bottom:1px solid #e2e8f0;font-family:monospace;">${s.timeH.toFixed(1)} h</td>
        <td style="padding:5px 8px;border-bottom:1px solid #e2e8f0;font-family:monospace;">Row ${s.sourceRow}</td>
        <td style="padding:5px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;">${s.penicillinOffline?.toFixed(2) ?? '—'}</td>
        <td style="padding:5px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;">${s.biomassOffline?.toFixed(2) ?? '—'}</td>
        <td style="padding:5px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;">${s.paaOffline?.toFixed(1) ?? '—'}</td>
        <td style="padding:5px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;">${s.viscosityOffline?.toFixed(1) ?? '—'}</td>
      </tr>`
    )
    .join('');

  const badgeBg =
    m.status === 'Deviation' ? '#fee2e2' : m.status === 'Alert' ? '#fef3c7' : '#d1fae5';
  const badgeColor =
    m.status === 'Deviation' ? '#b91c1c' : m.status === 'Alert' ? '#b45309' : '#047857';

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Batch Health — ${m.batchCode} Deviation & CPV Brief</title>
  <style>
    body { font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif; color: #0f172a; margin: 32px; line-height: 1.5; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 14px; margin-bottom: 20px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 20px; }
    .card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; background: #f8fafc; }
    .label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #475569; font-weight: 600; }
    .val { font-size: 20px; font-weight: 700; font-family: ui-monospace, monospace; margin-top: 4px; }
    h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.05em; color: #0f766e; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-top: 22px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th { text-align: left; background: #f1f5f9; padding: 7px 10px; font-size: 11px; text-transform: uppercase; color: #475569; }
    .footer { margin-top: 28px; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 10px; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#0f766e;font-weight:700;">Batch Health · Stage 3 Process Verification Brief</div>
      <h1 style="margin:4px 0 2px;font-size:24px;">Batch ${m.batchCode} — Deviation & Process Capability Summary</h1>
      <div style="font-size:12px;color:#475569;">100,000 L Fed-Batch Fermentation (Penicillium chrysogenum) · Control Regime: <strong>${m.controlStrategy}</strong></div>
    </div>
    <div style="text-align:right;">
      <span style="display:inline-block;padding:5px 12px;border-radius:999px;font-weight:700;font-size:12px;background:${badgeBg};color:${badgeColor};">${m.status.toUpperCase()}</span>
      <div style="font-size:11px;color:#64748b;margin-top:6px;">Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC</div>
    </div>
  </div>

  <div class="grid">
    <div class="card">
      <div class="label">Final Penicillin Titer</div>
      <div class="val">${m.finalTiterGL.toFixed(2)} g/L</div>
      <div style="font-size:11px;color:#475569;">${Number(titerDelta) >= 0 ? '+' : ''}${titerDelta} g/L vs. Golden (${goldenMean.toFixed(1)})</div>
    </div>
    <div class="card">
      <div class="label">Total Batch Yield</div>
      <div class="val">${m.totalPenicillinKg.toLocaleString()} kg</div>
      <div style="font-size:11px;color:#475569;">${Number(yieldDelta) >= 0 ? '+' : ''}${yieldDelta} kg vs. Golden</div>
    </div>
    <div class="card">
      <div class="label">Peak Hotelling's T² / SPE</div>
      <div class="val">${m.maxT2.toFixed(1)} / ${m.maxSpe.toFixed(1)}</div>
      <div style="font-size:11px;color:#475569;">99% Action: ${overview.mspcLimits.t2Action99} / ${overview.mspcLimits.speAction99}</div>
    </div>
    <div class="card">
      <div class="label">Batch Duration & Fault Window</div>
      <div class="val">${m.durationH.toFixed(1)} h</div>
      <div style="font-size:11px;color:#475569;">${m.faultWindow ? `Fault: ${m.faultWindow[0]}–${m.faultWindow[1]} h` : 'No fault flag logged'}</div>
    </div>
  </div>

  <h2>1. Automated Engineering Diagnostic & QA Assessment</h2>
  <p style="font-size:13px;margin:8px 0;"><strong>Diagnostic Finding:</strong> ${m.diagnosticLabel}</p>
  <p style="font-size:13px;margin:6px 0;">
    <strong>Operating Extremes:</strong> Temp ${m.minTempC.toFixed(1)}–${m.maxTempC.toFixed(1)} °C (mean ${m.meanTempC.toFixed(2)} °C) ·
    pH ${m.minPh.toFixed(2)}–${m.maxPh.toFixed(2)} ·
    Min Dissolved O₂ ${m.minDoMgL.toFixed(2)} mg/L ·
    Min Aeration ${m.minAeration.toFixed(1)} L/h ·
    Out-of-±3σ Envelope: ${m.outOfEnvelopePct.toFixed(1)}% of run.
  </p>
  ${
    nelson
      ? `<p style="font-size:12px;color:#b45309;background:#fffbeb;border:1px solid #fde68a;padding:8px 10px;border-radius:6px;"><strong>Campaign SPC Run-Rule Flags:</strong> ${nelson.reasons.join(' | ')} (z = ${nelson.z})</p>`
      : ''
  }

  <h2>2. Multivariate PCA Root-Cause Variable Contributions</h2>
  <table>
    <thead>
      <tr>
        <th>Critical Process Parameter / PAT Signal</th>
        <th style="text-align:right;">Anomaly Contribution</th>
        <th style="text-align:right;">Peak Excursion (Z-Score)</th>
      </tr>
    </thead>
    <tbody>${topContribsHtml}</tbody>
  </table>

  <h2>3. Recent Offline QC Lab Assay Verifications</h2>
  <table>
    <thead>
      <tr>
        <th>Batch Hour</th>
        <th>Source Row</th>
        <th style="text-align:right;">Penicillin (g/L)</th>
        <th style="text-align:right;">Biomass (g/L)</th>
        <th style="text-align:right;">PAA (g/L)</th>
        <th style="text-align:right;">Viscosity (cP)</th>
      </tr>
    </thead>
    <tbody>${offlineHtml}</tbody>
  </table>

  <div class="footer">
    <strong>Data Lineage & Provenance:</strong> ${overview.dataset.name} · DOI: ${overview.dataset.doi} (${overview.dataset.license}) ·
    Source File: <code>${m.sourceFile}</code> (${m.rawSampleCount.toLocaleString()} raw telemetry records at 0.2 h resolution).
  </div>
</body>
</html>`;

  const w = window.open('', '_blank', 'width=960,height=780');
  if (!w) return;
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 250);
}
