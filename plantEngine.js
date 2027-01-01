const HOUR_MS = 3_600_000;
const CIP_DURATION_H = 12; // Real-world 12-hour Clean-in-Place & Steam-in-Place turnaround
const CHECKPOINT_INTERVAL_MS = 60_000; // Persist live telemetry snapshot at most once per minute
const UPCOMING_WAVES_PER_REACTOR = 3; // 4 reactors × 3 back-to-back waves = 12 upcoming batches

const REACTOR_LINES = [
  {
    reactorId: 'R-201A',
    lineName: 'Production Line A',
    controlMode: 'Raman PAT / APC',
    defaultStrategy: 'Raman PAT / APC',
    pool: ['B068', 'B072', 'B079', 'B083', 'B088', 'B064', 'B071', 'B085'],
    initialBatch: 'B068',
    initialElapsedH: 46.5, // Step 3 · Exponential Growth
  },
  {
    reactorId: 'R-201B',
    lineName: 'Production Line B',
    controlMode: 'Raman PAT / APC',
    defaultStrategy: 'Raman PAT / APC',
    pool: ['B075', 'B081', 'B066', 'B077', 'B089', 'B062', 'B074', 'B086'],
    initialBatch: 'B075',
    initialElapsedH: 148.2, // Step 4 · Fed-Batch Synthesis
  },
  {
    reactorId: 'R-201C',
    lineName: 'Legacy Line C',
    controlMode: 'Operator-Controlled',
    defaultStrategy: 'Operator-Controlled',
    pool: ['B042', 'B018', 'B051', 'B012', 'B039', 'B024', 'B055', 'B009'],
    initialBatch: 'B042',
    initialElapsedH: 206.4, // Step 5 · Late Harvest & Recovery
  },
  {
    reactorId: 'R-201D',
    lineName: 'Reliability Line D',
    controlMode: 'Raman PAT / APC',
    defaultStrategy: 'Raman PAT / APC',
    pool: ['B092', 'B076', 'B093', 'B082', 'B099', 'B070', 'B091', 'B084'],
    initialBatch: 'B092',
    initialElapsedH: 152.0, // Step 4 · Active Excursion Stress Window
  },
];

const STRATEGY_POOLS = {
  'Raman PAT / APC': ['B075', 'B068', 'B072', 'B079', 'B081', 'B083', 'B088', 'B066', 'B077', 'B089'],
  'Operator-Controlled': ['B042', 'B051', 'B039', 'B055', 'B034', 'B046', 'B058', 'B049'],
  'Recipe-Driven': ['B018', 'B012', 'B024', 'B009', 'B015', 'B021', 'B028', 'B006'],
  'Fault / Deviation': ['B092', 'B093', 'B099', 'B091', 'B095', 'B097'],
};

const PROCESS_STEP_DEFS = [
  {
    stepNumber: 1,
    stepCode: 'CIP_SIP',
    name: 'CIP / SIP & Media Prep',
    shortName: 'CIP / SIP',
    equipment: 'CIP Skid · R-201 · F-101',
    keyCpps: ['121.1 °C SIP Hold', 'Pressure Decay', 'Sterile Charge'],
    activeOperation: 'Caustic/acid wash, 121.1 °C steam sterilization & sterile batch media fill',
  },
  {
    stepNumber: 2,
    stepCode: 'INOCULATION',
    name: 'Inoculation & Lag Phase',
    shortName: 'Inoculation',
    equipment: 'R-101 Seed Train · R-201',
    keyCpps: ['Temp 25.0 °C', 'pH 6.50', 'Base Aeration'],
    activeOperation: '10% seed train transfer & mycelial lag-phase adaptation',
  },
  {
    stepNumber: 3,
    stepCode: 'GROWTH',
    name: 'Exponential Biomass Growth',
    shortName: 'Growth',
    equipment: 'R-201 · C-101 Air · HX-101 Jacket',
    keyCpps: ['DO₂ > 8.5 mg/L', 'Cooling Water Fc', 'OUR / CER'],
    activeOperation: 'Rapid fungal proliferation with escalating aeration & jacket cooling load',
  },
  {
    stepNumber: 4,
    stepCode: 'PRODUCTION',
    name: 'Fed-Batch Penicillin Synthesis',
    shortName: 'Synthesis',
    equipment: 'T-101 Sugar · T-102 PAA · AT-203 Raman',
    keyCpps: ['Sugar Feed Fs', 'PAA Feed Fpaa', 'PCA T² / SPE'],
    activeOperation: 'Secondary metabolite biosynthesis under continuous carbon & precursor feed',
  },
  {
    stepNumber: 5,
    stepCode: 'HARVEST',
    name: 'Late Synthesis & Broth Harvest',
    shortName: 'Harvest',
    equipment: 'R-201 · T-401 Recovery · E-301',
    keyCpps: ['Titer ≥ 20 g/L', 'Broth Volume', 'Viscosity'],
    activeOperation: 'Final titer plateau verification, broth chill-down & T-401 harvest transfer',
  },
];

export const FAULT_SCENARIOS = {
  ph_excursion: {
    batchCode: 'B092',
    simHour: 150.0,
    label: 'Acidic pH Loop Excursion (AE-201 / T-103)',
  },
  cooling_fault: {
    batchCode: 'B093',
    simHour: 82.0,
    label: 'Cooling Jacket Thermal Excursion (HX-101 / TT-201)',
  },
  aeration_drop: {
    batchCode: 'B099',
    simHour: 74.0,
    label: 'Sterile Aeration Drop & DO2 Collapse (C-101 / FIC-104)',
  },
  sugar_feed_fault: {
    batchCode: 'B091',
    simHour: 112.0,
    label: 'Sugar Feed Disturbance (T-101 / FIC-101)',
  },
};

function round(val, digits = 2) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function lerp(a, b, t) {
  if (a === null || a === undefined) return b ?? 0;
  if (b === null || b === undefined) return a ?? 0;
  return a + (b - a) * t;
}

function hashString(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seedStr) {
  let a = hashString(seedStr) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function formatBatchCode(batchId) {
  const n = Math.max(1, Math.floor(Number(batchId) || 1));
  return `B${String(n).padStart(3, '0')}`;
}

function parseBatchIdFromCode(code) {
  const m = String(code || '').trim().toUpperCase().match(/^B(\d+)$/);
  return m ? Number(m[1]) : 0;
}

/**
 * Generates a globally unique cGMP-style Batch / Lot ID for every new run:
 * e.g., BV-2701-A0109 (Plant BV · YYMM start · Reactor Line A-D · 4-digit global batch seq).
 */
function formatUniqueBatchId(reactorId, batchSeq, startedAtMs) {
  const d = new Date(startedAtMs || Date.now());
  const yy = String(d.getUTCFullYear()).slice(-2);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const line = String(reactorId || 'R-201A').slice(-1).toUpperCase();
  const seq = String(Math.max(1, Number(batchSeq) || 1)).padStart(4, '0');
  return `BV-${yy}${mm}-${line}${seq}`;
}

function formatInoculumLot(reactorId, batchSeq, startedAtMs) {
  const d = new Date(startedAtMs || Date.now());
  const yy = String(d.getUTCFullYear()).slice(-2);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const line = String(reactorId || 'R-201A').slice(-1).toUpperCase();
  return `SEED-${yy}${mm}-${line}${String(batchSeq % 100).padStart(2, '0')}`;
}

function buildStepPlan(plannedDurationH) {
  const dur = Math.max(168, round(plannedDurationH || 228, 1));
  const inocEnd = 24;
  const growthEnd = 72;
  const prodEnd = Math.min(dur - 18, Math.max(140, round(dur * 0.82, 0)));
  return [
    {
      ...PROCESS_STEP_DEFS[0],
      startH: -CIP_DURATION_H,
      endH: 0,
      durationH: CIP_DURATION_H,
    },
    {
      ...PROCESS_STEP_DEFS[1],
      startH: 0,
      endH: inocEnd,
      durationH: inocEnd,
    },
    {
      ...PROCESS_STEP_DEFS[2],
      startH: inocEnd,
      endH: growthEnd,
      durationH: growthEnd - inocEnd,
    },
    {
      ...PROCESS_STEP_DEFS[3],
      startH: growthEnd,
      endH: prodEnd,
      durationH: prodEnd - growthEnd,
    },
    {
      ...PROCESS_STEP_DEFS[4],
      startH: prodEnd,
      endH: dur,
      durationH: round(dur - prodEnd, 1),
    },
  ];
}

function resolveStepStatus(lifecycleState, simHour, plannedDurationH, customStepPlan) {
  const plan = Array.isArray(customStepPlan) && customStepPlan.length === 5
    ? customStepPlan
    : buildStepPlan(plannedDurationH);

  if (lifecycleState === 'CIP_SIP') {
    const cipElapsed = clamp(simHour, 0, CIP_DURATION_H);
    const stepTimeline = plan.map((s, idx) => ({
      stepNumber: s.stepNumber,
      stepCode: s.stepCode,
      name: s.name,
      shortName: s.shortName,
      startH: s.startH,
      endH: s.endH,
      durationH: s.durationH,
      equipment: s.equipment,
      status: idx === 0 ? 'active' : 'upcoming',
    }));
    const s0 = plan[0];
    return {
      phaseLabel: `Step 1/5 · ${s0.name}`,
      currentStep: {
        stepNumber: 1,
        stepCode: s0.stepCode,
        name: s0.name,
        shortName: s0.shortName,
        elapsedInStepH: round(cipElapsed, 1),
        stepDurationH: CIP_DURATION_H,
        stepProgressPct: round((cipElapsed / CIP_DURATION_H) * 100, 1),
        equipment: s0.equipment,
        activeOperation: s0.activeOperation,
      },
      stepTimeline,
    };
  }

  let activeIdx = 4;
  for (let i = 1; i < plan.length; i++) {
    if (simHour < plan[i].endH || i === plan.length - 1) {
      activeIdx = i;
      break;
    }
  }
  const activeDef = plan[activeIdx];
  const elapsedInStep = clamp(simHour - activeDef.startH, 0, activeDef.durationH);
  const stepTimeline = plan.map((s, idx) => ({
    stepNumber: s.stepNumber,
    stepCode: s.stepCode,
    name: s.name,
    shortName: s.shortName,
    startH: s.startH,
    endH: s.endH,
    durationH: s.durationH,
    equipment: s.equipment,
    status: idx < activeIdx ? 'completed' : idx === activeIdx ? 'active' : 'upcoming',
  }));

  return {
    phaseLabel: `Step ${activeDef.stepNumber}/5 · ${activeDef.name}`,
    currentStep: {
      stepNumber: activeDef.stepNumber,
      stepCode: activeDef.stepCode,
      name: activeDef.name,
      shortName: activeDef.shortName,
      elapsedInStepH: round(elapsedInStep, 1),
      stepDurationH: activeDef.durationH,
      stepProgressPct: round(
        activeDef.durationH > 0 ? (elapsedInStep / activeDef.durationH) * 100 : 100,
        1
      ),
      equipment: activeDef.equipment,
      activeOperation: activeDef.activeOperation,
    },
    stepTimeline,
  };
}

function microJitter(seedStr, nowMs, amp) {
  let h = 0;
  for (let i = 0; i < seedStr.length; i++) {
    h = (h * 31 + seedStr.charCodeAt(i)) & 0xffff;
  }
  const sec = Math.floor(nowMs / 5000);
  return Math.sin(sec * 0.73 + h) * amp;
}

function percentile(sortedArr, p) {
  if (!sortedArr.length) return 0;
  const idx = clamp(Math.floor(sortedArr.length * p), 0, sortedArr.length - 1);
  return sortedArr[idx];
}

function computeCapability(values, lsl = null, usl = null) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  const n = nums.length;
  if (n === 0) {
    return {
      n: 0,
      mean: 0,
      std: 0,
      sigmaWithin: 0,
      min: 0,
      max: 0,
      lsl,
      usl,
      ucl3: 0,
      lcl3: 0,
      cp: null,
      cpk: null,
      pp: null,
      ppk: null,
      inSpecPct: 100,
    };
  }
  const mean = nums.reduce((a, b) => a + b, 0) / n;
  const variance = n > 1 ? nums.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) : 0;
  const std = Math.sqrt(variance);
  let mrSum = 0;
  for (let i = 1; i < n; i++) mrSum += Math.abs(nums[i] - nums[i - 1]);
  const sigmaWithin = n > 1 ? (mrSum / (n - 1)) / 1.128 : std;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const inSpec = nums.filter(
    (v) => (lsl === null || v >= lsl) && (usl === null || v <= usl)
  ).length;
  const cp = lsl !== null && usl !== null && sigmaWithin > 0 ? (usl - lsl) / (6 * sigmaWithin) : null;
  const pp = lsl !== null && usl !== null && std > 0 ? (usl - lsl) / (6 * std) : null;
  let cpk = null;
  let ppk = null;
  if (sigmaWithin > 0) {
    const parts = [];
    if (lsl !== null) parts.push((mean - lsl) / (3 * sigmaWithin));
    if (usl !== null) parts.push((usl - mean) / (3 * sigmaWithin));
    if (parts.length) cpk = Math.min(...parts);
  }
  if (std > 0) {
    const parts = [];
    if (lsl !== null) parts.push((mean - lsl) / (3 * std));
    if (usl !== null) parts.push((usl - mean) / (3 * std));
    if (parts.length) ppk = Math.min(...parts);
  }
  return {
    n,
    mean: round(mean, 2),
    std: round(std, 2),
    sigmaWithin: round(sigmaWithin, 2),
    min: round(min, 2),
    max: round(max, 2),
    lsl,
    usl,
    ucl3: round(mean + 3 * sigmaWithin, 2),
    lcl3: round(mean - 3 * sigmaWithin, 2),
    cp: cp !== null ? round(cp, 2) : null,
    cpk: cpk !== null ? round(cpk, 2) : null,
    pp: pp !== null ? round(pp, 2) : null,
    ppk: ppk !== null ? round(ppk, 2) : null,
    inSpecPct: round((inSpec / n) * 100, 1),
  };
}

export function createPlantEngine({ db, loadBatch, overviewData, envelopeData }) {
  const mspcLimits = overviewData.mspcLimits;
  const historicalBatches = overviewData.batches;
  const historicalByCode = new Map(historicalBatches.map((b) => [b.batchCode, b]));
  const goldenEnv = envelopeData.ramanPat;

  // In-memory store / cache (backed by Firestore when ADC is configured)
  let memoryReactors = null;
  let memoryCompleted = [];
  let memoryAlarms = [];
  let memoryPlantBatches = new Map(); // batchCode ('B101'..) -> full BatchDetailPayload
  let memorySchedule = []; // ScheduledBatchSlot[]
  let storeHydrated = false;
  let firestoreEnabled = Boolean(db);
  let lastWriteCheckMs = 0;

  function getBatchDetailSync(code) {
    const norm = String(code || '').toUpperCase().trim();
    if (memoryPlantBatches.has(norm)) return memoryPlantBatches.get(norm);
    // Also allow lookup by unique cGMP liveBatchId (e.g. BV-2701-A0109)
    for (const detail of memoryPlantBatches.values()) {
      if (detail?.meta?.liveBatchId?.toUpperCase() === norm) {
        return detail;
      }
    }
    return loadBatch(norm);
  }

  function getNextAvailableBatchId(extraReserved = []) {
    let maxId = 100;
    for (const b of historicalBatches) {
      if (b.batchId > maxId) maxId = b.batchId;
    }
    for (const detail of memoryPlantBatches.values()) {
      const id = detail?.meta?.batchId || parseBatchIdFromCode(detail?.meta?.batchCode);
      if (id > maxId) maxId = id;
    }
    for (const slot of memorySchedule) {
      if (slot.batchId > maxId) maxId = slot.batchId;
    }
    for (const id of extraReserved) {
      if (id > maxId) maxId = id;
    }
    return maxId + 1;
  }

  /**
   * Analyzes process durations and individual fermentation step windows across all
   * historical (100) + newly stored batches, and derives 4-bioreactor back-to-back fit.
   */
  function analyzeProcessDurations(allSummaries) {
    const list = allSummaries && allSummaries.length ? allSummaries : historicalBatches;
    const durs = list.map((b) => b.durationH).filter((v) => v > 0).sort((a, b) => a - b);
    const meanH = durs.reduce((a, b) => a + b, 0) / Math.max(1, durs.length);
    const p10H = percentile(durs, 0.1);
    const p50H = percentile(durs, 0.5);
    const p90H = percentile(durs, 0.9);
    const minH = durs[0] ?? 167;
    const maxH = durs[durs.length - 1] ?? 290;

    const fullCycleMeanH = round(meanH + CIP_DURATION_H, 1);
    const optimalStaggerH = round(fullCycleMeanH / 4, 1);
    const monthlyThroughputBatches = round((4 * 24 * 30) / fullCycleMeanH, 1);
    const annualThroughputBatches = Math.round((4 * 24 * 365) / fullCycleMeanH);
    const suiteUtilizationPct = round((meanH / fullCycleMeanH) * 100, 1);

    // Compute empirical step stats across all batches
    const prodDurs = list.map((b) => Math.max(90, Math.min(b.durationH - 18, round(b.durationH * 0.82, 0)) - 72)).sort((a, b) => a - b);
    const harvestDurs = list.map((b) => Math.max(18, b.durationH - Math.min(b.durationH - 18, round(b.durationH * 0.82, 0)))).sort((a, b) => a - b);

    const meanProd = prodDurs.reduce((a, b) => a + b, 0) / Math.max(1, prodDurs.length);
    const meanHarvest = harvestDurs.reduce((a, b) => a + b, 0) / Math.max(1, harvestDurs.length);

    const steps = [
      {
        ...PROCESS_STEP_DEFS[0],
        meanH: CIP_DURATION_H,
        minH: CIP_DURATION_H,
        p50H: CIP_DURATION_H,
        p90H: CIP_DURATION_H,
        startH: -CIP_DURATION_H,
        endH: 0,
        shareOfCyclePct: round((CIP_DURATION_H / fullCycleMeanH) * 100, 1),
      },
      {
        ...PROCESS_STEP_DEFS[1],
        meanH: 24.0,
        minH: 22.0,
        p50H: 24.0,
        p90H: 26.0,
        startH: 0,
        endH: 24,
        shareOfCyclePct: round((24.0 / fullCycleMeanH) * 100, 1),
      },
      {
        ...PROCESS_STEP_DEFS[2],
        meanH: 48.0,
        minH: 44.0,
        p50H: 48.0,
        p90H: 52.0,
        startH: 24,
        endH: 72,
        shareOfCyclePct: round((48.0 / fullCycleMeanH) * 100, 1),
      },
      {
        ...PROCESS_STEP_DEFS[3],
        meanH: round(meanProd, 1),
        minH: round(prodDurs[0] ?? 90, 1),
        p50H: round(percentile(prodDurs, 0.5), 1),
        p90H: round(percentile(prodDurs, 0.9), 1),
        startH: 72,
        endH: round(72 + meanProd, 1),
        shareOfCyclePct: round((meanProd / fullCycleMeanH) * 100, 1),
      },
      {
        ...PROCESS_STEP_DEFS[4],
        meanH: round(meanHarvest, 1),
        minH: round(harvestDurs[0] ?? 18, 1),
        p50H: round(percentile(harvestDurs, 0.5), 1),
        p90H: round(percentile(harvestDurs, 0.9), 1),
        startH: round(72 + meanProd, 1),
        endH: round(meanH, 1),
        shareOfCyclePct: round((meanHarvest / fullCycleMeanH) * 100, 1),
      },
    ];

    const regimeBuckets = new Map();
    for (const b of list) {
      const key = b.sourceType === 'live_plant' ? 'Live Plant Runs (B101+)' : b.controlStrategy;
      if (!regimeBuckets.has(key)) regimeBuckets.set(key, []);
      regimeBuckets.get(key).push(b);
    }

    const byRegime = Array.from(regimeBuckets.entries()).map(([regime, items]) => {
      const rd = items.map((x) => x.durationH).sort((a, b) => a - b);
      const rm = rd.reduce((a, b) => a + b, 0) / Math.max(1, rd.length);
      const meanTiter = items.reduce((a, b) => a + b.finalTiterGL, 0) / Math.max(1, items.length);
      const inSpec = items.filter((x) => x.finalTiterGL >= 20.0).length;
      return {
        regime,
        count: items.length,
        minH: round(rd[0] ?? 0, 1),
        meanH: round(rm, 1),
        p50H: round(percentile(rd, 0.5), 1),
        maxH: round(rd[rd.length - 1] ?? 0, 1),
        meanTiterGL: round(meanTiter, 2),
        inSpecPct: round((inSpec / Math.max(1, items.length)) * 100, 1),
      };
    });

    return {
      totalAnalyzedBatches: list.length,
      historicalBatchCount: historicalBatches.length,
      newPlantBatchCount: list.filter((b) => b.sourceType === 'live_plant').length,
      fermentationStats: {
        minH: round(minH, 1),
        p10H: round(p10H, 1),
        p50H: round(p50H, 1),
        meanH: round(meanH, 1),
        p90H: round(p90H, 1),
        maxH: round(maxH, 1),
      },
      cipTurnaroundH: CIP_DURATION_H,
      fullCycleMeanH,
      bioreactorCount: REACTOR_LINES.length,
      optimalStaggerH,
      monthlyThroughputBatches,
      annualThroughputBatches,
      suiteUtilizationPct,
      steps,
      byRegime,
    };
  }

  /**
   * Builds realistic simulated process data inputs for a scheduled or newly initiated batch.
   */
  function buildSimulatedProcessInputs({
    reactorId,
    batchId,
    startedAtMs,
    controlStrategy,
    templateBatchCode,
    overrides = {},
  }) {
    const lineCfg = REACTOR_LINES.find((l) => l.reactorId === reactorId) ?? REACTOR_LINES[0];
    const strategy =
      overrides.controlStrategy ||
      controlStrategy ||
      lineCfg.defaultStrategy ||
      'Raman PAT / APC';

    const pool = STRATEGY_POOLS[strategy] || lineCfg.pool;
    const rng = createRng(`${reactorId}:${batchId}:${strategy}`);
    const pickedTemplate =
      templateBatchCode && historicalByCode.has(templateBatchCode)
        ? templateBatchCode
        : pool[Math.floor(rng() * pool.length)];

    const tplMeta = historicalByCode.get(pickedTemplate) ?? historicalBatches[74];
    const tplDetail = loadBatch(pickedTemplate) ?? loadBatch('B075');

    const defaultDur = clamp(
      Math.round(tplMeta.durationH + (rng() - 0.5) * 14),
      196,
      252
    );
    const plannedDurationH = clamp(
      round(Number(overrides.plannedDurationH) || defaultDur, 0),
      176,
      280
    );

    const tempSetpointC = clamp(
      round(Number(overrides.tempSetpointC) || (25.0 + (rng() - 0.5) * 0.24), 2),
      23.5,
      27.5
    );
    const phSetpoint = clamp(
      round(Number(overrides.phSetpoint) || (6.5 + (rng() - 0.5) * 0.06), 2),
      6.1,
      6.9
    );
    const doTargetMgL = clamp(
      round(Number(overrides.doTargetMgL) || (13.4 + (rng() - 0.5) * 0.9), 1),
      9.0,
      16.0
    );

    const baseSugar = tplMeta.meanSugarFeed > 20 ? tplMeta.meanSugarFeed : 88;
    const sugarFeedBaseLH = clamp(
      round(Number(overrides.sugarFeedBaseLH) || (baseSugar * (0.97 + rng() * 0.06)), 1),
      60,
      140
    );

    const paaValues = (tplDetail?.series || [])
      .map((p) => p.paaFlow)
      .filter((v) => typeof v === 'number' && v > 0);
    const avgPaa = paaValues.length
      ? paaValues.reduce((a, b) => a + b, 0) / paaValues.length
      : 9.0;
    const paaFeedBaseLH = clamp(
      round(Number(overrides.paaFeedBaseLH) || (avgPaa * (0.96 + rng() * 0.08)), 2),
      4.0,
      16.0
    );

    const baseAir = tplMeta.meanAeration > 20 ? tplMeta.meanAeration : 66;
    const aerationRateLMin = clamp(
      round(Number(overrides.aerationRateLMin) || (baseAir * (0.97 + rng() * 0.06)), 1),
      45,
      95
    );

    const inoculumLot =
      typeof overrides.inoculumLot === 'string' && overrides.inoculumLot.trim()
        ? overrides.inoculumLot.trim().slice(0, 24)
        : formatInoculumLot(reactorId, batchId, startedAtMs);

    // Physics-informed predicted titer from scheduled inputs
    const tempPenalty = Math.abs(tempSetpointC - 25.0) * 1.6;
    const phPenalty = Math.abs(phSetpoint - 6.5) * 14.0;
    const sugarFactor = clamp(sugarFeedBaseLH / Math.max(baseSugar, 40), 0.88, 1.1);
    const paaFactor = clamp(paaFeedBaseLH / Math.max(avgPaa, 4), 0.9, 1.08);
    const durFactor = clamp(plannedDurationH / Math.max(tplMeta.durationH, 160), 0.9, 1.08);
    const expectedTiterGL = round(
      Math.max(
        8.5,
        tplMeta.finalTiterGL * (0.55 + 0.25 * sugarFactor + 0.1 * paaFactor + 0.1 * durFactor) -
          tempPenalty -
          phPenalty
      ),
      2
    );

    return {
      controlStrategy: strategy,
      templateBatchCode: pickedTemplate,
      plannedDurationH,
      tempSetpointC,
      phSetpoint,
      doTargetMgL,
      sugarFeedBaseLH,
      paaFeedBaseLH,
      aerationRateLMin,
      inoculumLot,
      expectedTiterGL,
      stepPlan: buildStepPlan(plannedDurationH),
    };
  }

  /**
   * Synthesizes a complete, IndPenSim-compatible BatchDetailPayload (meta + 2h series + offline)
   * driven by the batch's scheduled simulated process inputs so it seamlessly joins the 100 batches.
   */
  function synthesizeBatchDetail({
    batchId,
    batchCode,
    liveBatchId,
    reactorId,
    startedAtMs,
    completedAtMs = 0,
    isLiveRunning = false,
    processInputs,
    overrideDiagnosticLabel = '',
  }) {
    const tplCode = processInputs.templateBatchCode || 'B075';
    const tplDetail = loadBatch(tplCode) ?? loadBatch('B075');
    const tplMeta = historicalByCode.get(tplCode) ?? historicalBatches[74];
    const rng = createRng(`${batchCode}:${liveBatchId}:${tplCode}`);

    const targetDurH = Math.max(168, round(processInputs.plannedDurationH || tplMeta.durationH, 1));
    const srcSeries = tplDetail.series;
    const srcMaxH = srcSeries[srcSeries.length - 1]?.timeH || tplMeta.durationH;

    const baseSugar = Math.max(40, tplMeta.meanSugarFeed || 88);
    const baseAir = Math.max(35, tplMeta.meanAeration || 66);
    const paaPts = srcSeries.map((p) => p.paaFlow).filter((v) => typeof v === 'number' && v > 0);
    const basePaa = paaPts.length ? paaPts.reduce((a, b) => a + b, 0) / paaPts.length : 9.0;

    const sugarScale = clamp(processInputs.sugarFeedBaseLH / baseSugar, 0.82, 1.2);
    const paaScale = clamp(processInputs.paaFeedBaseLH / basePaa, 0.82, 1.2);
    const airScale = clamp(processInputs.aerationRateLMin / baseAir, 0.82, 1.2);
    const tempDelta = processInputs.tempSetpointC - 25.0;
    const phDelta = processInputs.phSetpoint - 6.5;
    const doDelta = processInputs.doTargetMgL - 13.4;

    const tempPenalty = Math.abs(tempDelta) * 0.055;
    const phPenalty = Math.abs(phDelta) * 0.35;
    const titerGain = clamp(
      (0.55 + 0.25 * clamp(sugarScale, 0.9, 1.1) + 0.12 * clamp(paaScale, 0.9, 1.08) + 0.08 * clamp(airScale, 0.92, 1.08)) *
        (1 - tempPenalty - phPenalty) *
        (0.97 + rng() * 0.06),
      0.55,
      1.15
    );
    const stressBump =
      (Math.abs(tempDelta) > 0.7 ? Math.abs(tempDelta) * 14 : 0) +
      (Math.abs(phDelta) > 0.12 ? Math.abs(phDelta) * 65 : 0) +
      (processInputs.doTargetMgL < 10.5 ? (10.5 - processInputs.doTargetMgL) * 12 : 0);

    // Sample on a 2h grid up to targetDurH (~95-125 points, compact for Firestore)
    const stepH = targetDurH > 240 ? 2.5 : 2.0;
    const series = [];
    let idx = 0;

    for (let h = 0; h <= targetDurH + 0.001; h += stepH) {
      const timeH = round(Math.min(h, targetDurH), 1);
      const mappedSrcH = (timeH / targetDurH) * srcMaxH;
      while (idx < srcSeries.length - 2 && srcSeries[idx + 1].timeH < mappedSrcH) {
        idx++;
      }
      const p0 = srcSeries[idx];
      const p1 = srcSeries[Math.min(idx + 1, srcSeries.length - 1)];
      const span = Math.max(p1.timeH - p0.timeH, 0.001);
      const frac = clamp((mappedSrcH - p0.timeH) / span, 0, 1);

      const jitter = (amp) => (rng() - 0.5) * 2 * amp;

      const penicillin = round(
        Math.max(0, lerp(p0.penicillin, p1.penicillin, frac) * titerGain + jitter(0.18)),
        3
      );
      const tempC = round(lerp(p0.tempC, p1.tempC, frac) + tempDelta + jitter(0.08), 2);
      const ph = round(clamp(lerp(p0.ph, p1.ph, frac) + phDelta + jitter(0.015), 5.0, 7.6), 4);
      const do2 = round(
        Math.max(0.5, lerp(p0.do2, p1.do2, frac) * clamp(airScale, 0.9, 1.1) + doDelta * 0.35 + jitter(0.15)),
        3
      );
      const sugarFeed = round(Math.max(0, lerp(p0.sugarFeed, p1.sugarFeed, frac) * sugarScale + jitter(0.6)), 2);
      const aeration = round(Math.max(0, lerp(p0.aeration, p1.aeration, frac) * airScale + jitter(0.5)), 2);
      const volume = round(Math.max(40000, lerp(p0.volume, p1.volume, frac)), 0);
      const co2 = round(Math.max(0, lerp(p0.co2, p1.co2, frac) * (0.95 + 0.05 * sugarScale)), 4);
      const our = round(Math.max(0, lerp(p0.our, p1.our, frac) * (0.95 + 0.05 * airScale)), 4);
      const paaFlow = round(Math.max(0, lerp(p0.paaFlow, p1.paaFlow, frac) * paaScale + jitter(0.1)), 4);
      const substrate = round(Math.max(0, lerp(p0.substrate, p1.substrate, frac)), 4);
      const coolingWater = round(Math.max(0, lerp(p0.coolingWater, p1.coolingWater, frac) * (1 - tempDelta * 0.04)), 3);
      const cer = round(Math.max(0, lerp(p0.cer, p1.cer, frac)), 4);
      const pressure = round(Math.max(0.5, lerp(p0.pressure, p1.pressure, frac) + jitter(0.01)), 3);
      const baseFlow = round(Math.max(0, lerp(p0.baseFlow, p1.baseFlow, frac)), 2);
      const acidFlow = round(Math.max(0, lerp(p0.acidFlow, p1.acidFlow, frac)), 2);

      const faultRef = p0.faultRef === 1 || p1.faultRef === 1 || stressBump > 15 ? 1 : 0;
      const t2 = round(Math.max(0, lerp(p0.t2, p1.t2, frac) + stressBump * (timeH > 40 ? 0.65 : 0.15) + Math.abs(jitter(0.35))), 2);
      const spe = round(Math.max(0, lerp(p0.spe, p1.spe, frac) + stressBump * (timeH > 40 ? 0.18 : 0.05) + Math.abs(jitter(0.08))), 2);
      const maxZ = round(Math.max(0, lerp(p0.maxZ, p1.maxZ, frac) + (stressBump > 10 ? 1.2 : 0)), 2);

      series.push({
        timeH,
        actualTimeH: timeH,
        sourceRow: batchId * 1000 + series.length,
        sourceRowRange: [batchId * 1000 + series.length, batchId * 1000 + series.length],
        faultRef,
        t2,
        spe,
        maxZ,
        penicillin,
        do2,
        tempC,
        ph,
        sugarFeed,
        aeration,
        volume,
        co2,
        our,
        paaFlow,
        substrate,
        coolingWater,
        cer,
        pressure,
        baseFlow,
        acidFlow,
      });

      if (timeH >= targetDurH) break;
    }

    const lastPt = series[series.length - 1];
    const titers = series.map((p) => p.penicillin ?? 0);
    const temps = series.map((p) => p.tempC ?? 25);
    const phs = series.map((p) => p.ph ?? 6.5);
    const dos = series.map((p) => p.do2 ?? 13);
    const airs = series.map((p) => p.aeration ?? 65);
    const sugars = series.map((p) => p.sugarFeed ?? 85);
    const t2s = series.map((p) => p.t2 ?? 0);
    const spes = series.map((p) => p.spe ?? 0);

    const finalTiterGL = round(lastPt?.penicillin ?? processInputs.expectedTiterGL, 2);
    const peakTiterGL = round(Math.max(...titers), 2);
    const finalVolumeL = Math.round(lastPt?.volume ?? tplMeta.finalVolumeL ?? 90000);
    const totalPenicillinKg = Math.round((finalTiterGL * finalVolumeL) / 1000);
    const maxT2 = round(Math.max(...t2s), 2);
    const meanT2 = round(t2s.reduce((a, b) => a + b, 0) / Math.max(1, t2s.length), 2);
    const maxSpe = round(Math.max(...spes), 2);
    const meanSpe = round(spes.reduce((a, b) => a + b, 0) / Math.max(1, spes.length), 2);
    const t2AlarmCount = series.filter((p) => p.t2 > mspcLimits.t2Action99).length;
    const speAlarmCount = series.filter((p) => p.spe > mspcLimits.speAction99).length;
    const outPts = series.filter(
      (p) => p.t2 > mspcLimits.t2Warning95 || p.spe > mspcLimits.speWarning95 || p.maxZ > 2.5
    ).length;
    const outOfEnvelopePct = round((outPts / Math.max(1, series.length)) * 100, 1);

    let peakAnomalyPt = null;
    for (const p of series) {
      if (!peakAnomalyPt || p.t2 + p.spe > peakAnomalyPt.t2 + peakAnomalyPt.spe) {
        peakAnomalyPt = p;
      }
    }

    const faultActive =
      processInputs.controlStrategy === 'Fault / Deviation' ||
      tplMeta.faultActive ||
      stressBump > 15;

    let status = 'In-Control';
    if (
      faultActive ||
      finalTiterGL < 20.0 ||
      maxT2 > mspcLimits.t2Action99 ||
      maxSpe > mspcLimits.speAction99
    ) {
      status = 'Deviation';
    } else if (
      maxT2 > mspcLimits.t2Warning95 ||
      maxSpe > mspcLimits.speWarning95 ||
      outOfEnvelopePct > 15
    ) {
      status = 'Alert';
    }

    let diagnosticLabel = overrideDiagnosticLabel || '';
    if (!diagnosticLabel) {
      if (stressBump > 15) {
        diagnosticLabel =
          Math.abs(phDelta) > 0.12
            ? 'Scheduled pH Setpoint Offset Excursion'
            : Math.abs(tempDelta) > 0.7
            ? 'Scheduled Thermal Setpoint Drift'
            : 'Dissolved Oxygen Stress Run';
      } else if (tplMeta.faultActive) {
        diagnosticLabel = tplMeta.diagnosticLabel;
      } else if (status === 'In-Control') {
        diagnosticLabel = `Nominal Scheduled Run (${processInputs.controlStrategy})`;
      } else {
        diagnosticLabel = 'Minor Process Variance Within Review Band';
      }
    }

    const offline = (tplDetail.offline || []).map((o, i) => ({
      timeH: round((o.timeH / Math.max(srcMaxH, 1)) * targetDurH, 1),
      sourceRow: batchId * 1000 + i,
      sourceFile: `Live Suite ${reactorId} · ${liveBatchId}`,
      penicillinOffline: o.penicillinOffline !== null ? round(o.penicillinOffline * titerGain, 2) : null,
      biomassOffline: o.biomassOffline !== null ? round(o.biomassOffline * (0.98 + 0.04 * rng()), 2) : null,
      paaOffline: o.paaOffline !== null ? round(o.paaOffline * paaScale, 2) : null,
      nh3Offline: o.nh3Offline,
      viscosityOffline: o.viscosityOffline,
    }));

    const meta = {
      batchId,
      batchCode,
      liveBatchId,
      reactorId,
      sourceType: 'live_plant',
      isLiveRunning,
      startedAtMs,
      completedAtMs: completedAtMs || (isLiveRunning ? 0 : Math.round(startedAtMs + targetDurH * HOUR_MS)),
      templateBatchCode: tplCode,
      processInputs,
      controlStrategy: processInputs.controlStrategy,
      dataSplit: isLiveRunning ? 'Live Plant (Running)' : 'Live Plant (Archived)',
      sourceFile: `Live Suite ${reactorId} (${liveBatchId}) · Seed ${tplCode}`,
      rawSampleCount: series.length * 10,
      durationH: targetDurH,
      finalTiterGL,
      peakTiterGL,
      finalVolumeL,
      totalPenicillinKg,
      productivityGLH: round(finalTiterGL / Math.max(targetDurH, 1), 4),
      peakBiomassGL: tplMeta.peakBiomassGL,
      maxViscosityCP: tplMeta.maxViscosityCP,
      meanTempC: round(temps.reduce((a, b) => a + b, 0) / Math.max(1, temps.length), 2),
      minTempC: round(Math.min(...temps), 2),
      maxTempC: round(Math.max(...temps), 2),
      meanPh: round(phs.reduce((a, b) => a + b, 0) / Math.max(1, phs.length), 2),
      minPh: round(Math.min(...phs), 2),
      maxPh: round(Math.max(...phs), 2),
      minDoMgL: round(Math.min(...dos), 2),
      meanDoMgL: round(dos.reduce((a, b) => a + b, 0) / Math.max(1, dos.length), 2),
      meanAeration: round(airs.reduce((a, b) => a + b, 0) / Math.max(1, airs.length), 1),
      minAeration: round(Math.min(...airs), 1),
      meanSugarFeed: round(sugars.reduce((a, b) => a + b, 0) / Math.max(1, sugars.length), 1),
      faultActive,
      faultWindow: faultActive ? tplMeta.faultWindow ?? [60, 160] : null,
      maxT2,
      meanT2,
      maxSpe,
      meanSpe,
      t2AlarmCount,
      speAlarmCount,
      outOfEnvelopePct,
      peakAnomalyTimeH: peakAnomalyPt ? peakAnomalyPt.timeH : null,
      contributors: tplMeta.contributors || [],
      diagnosticLabel,
      status,
    };

    return { meta, series, offline };
  }

  function interpolateAtHour(batchDetail, simHour, reactorId, nowMs) {
    const series = batchDetail?.series;
    if (!series || series.length === 0) return null;

    const clamped = Math.max(0, Math.min(simHour, series[series.length - 1].timeH));
    let idx = 0;
    while (idx < series.length - 2 && series[idx + 1].timeH < clamped) {
      idx++;
    }
    const p0 = series[idx];
    const p1 = series[Math.min(idx + 1, series.length - 1)];
    const span = Math.max(p1.timeH - p0.timeH, 0.001);
    const frac = clamp((clamped - p0.timeH) / span, 0, 1);

    const titer = Math.max(0, lerp(p0.penicillin, p1.penicillin, frac) + microJitter(`${reactorId}:P`, nowMs, 0.015));
    const tempC = lerp(p0.tempC, p1.tempC, frac) + microJitter(`${reactorId}:T`, nowMs, 0.02);
    const ph = lerp(p0.ph, p1.ph, frac) + microJitter(`${reactorId}:pH`, nowMs, 0.004);
    const do2 = Math.max(0, lerp(p0.do2, p1.do2, frac) + microJitter(`${reactorId}:DO`, nowMs, 0.03));
    const volume = Math.max(0, lerp(p0.volume, p1.volume, frac));
    const aeration = Math.max(0, lerp(p0.aeration, p1.aeration, frac));
    const sugarFeed = Math.max(0, lerp(p0.sugarFeed, p1.sugarFeed, frac));
    const t2 = Math.max(0, lerp(p0.t2, p1.t2, frac));
    const spe = Math.max(0, lerp(p0.spe, p1.spe, frac));
    const maxZ = Math.max(0, lerp(p0.maxZ, p1.maxZ, frac));
    const faultRef = p0.faultRef === 1 || p1.faultRef === 1 ? 1 : 0;

    const snappedH = Math.round(clamped / 2) * 2;
    const envSlice =
      goldenEnv.find((s) => s.timeH === snappedH) ?? goldenEnv[goldenEnv.length - 1];
    const goldenTiter = envSlice?.penicillin?.mean ?? 0;

    let severity = 'normal';
    if (faultRef === 1 || t2 > mspcLimits.t2Action99 || spe > mspcLimits.speAction99 || maxZ > 3.0) {
      severity = 'alarm';
    } else if (t2 > mspcLimits.t2Warning95 || spe > mspcLimits.speWarning95 || maxZ > 2.0) {
      severity = 'warn';
    }

    return {
      simHour: round(clamped, 2),
      liveTiterGL: round(titer, 2),
      goldenTiterGL: round(goldenTiter, 2),
      liveTempC: round(tempC, 2),
      livePh: round(ph, 2),
      liveDoMgL: round(do2, 2),
      liveVolumeL: round(volume, 0),
      liveAeration: round(aeration, 1),
      liveSugarFeed: round(sugarFeed, 1),
      liveT2: round(t2, 1),
      liveSpe: round(spe, 1),
      maxZ: round(maxZ, 2),
      faultRef,
      severity,
    };
  }

  /**
   * Ensures every reactor (R-201A..D) has UPCOMING_WAVES_PER_REACTOR back-to-back
   * scheduled batches chained cleanly right after its current run + 12h CIP/SIP.
   */
  function alignAndFillSchedule(reactors, existingSchedule, nowMs) {
    const byReactor = new Map();
    for (const line of REACTOR_LINES) {
      byReactor.set(
        line.reactorId,
        existingSchedule
          .filter((s) => s.reactorId === line.reactorId && s.status === 'SCHEDULED')
          .sort((a, b) => a.sequenceOrder - b.sequenceOrder || a.plannedStartMs - b.plannedStartMs)
      );
    }

    const reservedIds = existingSchedule.map((s) => s.batchId);
    let nextIdCursor = getNextAvailableBatchId(reservedIds);
    const alignedAll = [];
    let mutated = false;

    for (const r of reactors) {
      const lineCfg = REACTOR_LINES.find((l) => l.reactorId === r.reactorId) ?? REACTOR_LINES[0];
      const queue = [...(byReactor.get(r.reactorId) || [])];

      // Determine exact timestamp when the current vessel finishes its active batch or CIP
      let cursorMs;
      let needsInitialCip = true;
      if (r.lifecycleState === 'CIP_SIP') {
        cursorMs = Math.max(nowMs, r.cipEndsAtMs || nowMs + CIP_DURATION_H * HOUR_MS);
        needsInitialCip = false;
      } else {
        const remainingH = Math.max(0.25, (r.durationH || 228) - (r.simHour || 0));
        cursorMs = Math.round(nowMs + remainingH * HOUR_MS);
        needsInitialCip = true;
      }

      // Top up queue to UPCOMING_WAVES_PER_REACTOR slots
      while (queue.length < UPCOMING_WAVES_PER_REACTOR) {
        const newBatchId = nextIdCursor++;
        const newBatchCode = formatBatchCode(newBatchId);
        const cipStartMs = needsInitialCip ? cursorMs : Math.round(cursorMs - CIP_DURATION_H * HOUR_MS);
        const cipEndMs = needsInitialCip ? Math.round(cursorMs + CIP_DURATION_H * HOUR_MS) : cursorMs;
        const plannedStartMs = cipEndMs;
        const inputs = buildSimulatedProcessInputs({
          reactorId: r.reactorId,
          batchId: newBatchId,
          startedAtMs: plannedStartMs,
          controlStrategy: lineCfg.defaultStrategy,
        });
        const plannedEndMs = Math.round(plannedStartMs + inputs.plannedDurationH * HOUR_MS);
        queue.push({
          slotId: `SCHED-${r.reactorId}-${newBatchCode}`,
          reactorId: r.reactorId,
          lineName: r.lineName,
          batchId: newBatchId,
          batchCode: newBatchCode,
          liveBatchId: formatUniqueBatchId(r.reactorId, newBatchId, plannedStartMs),
          sequenceOrder: queue.length + 1,
          cipStartMs,
          cipEndMs,
          plannedStartMs,
          plannedEndMs,
          processInputs: inputs,
          status: 'SCHEDULED',
          autoGenerated: true,
        });
        cursorMs = plannedEndMs;
        needsInitialCip = true;
        mutated = true;
      }

      // Re-chain timestamps tightly back-to-back from current reactor completion
      let chainCursor =
        r.lifecycleState === 'CIP_SIP'
          ? Math.max(nowMs, r.cipEndsAtMs || nowMs + CIP_DURATION_H * HOUR_MS)
          : Math.round(nowMs + Math.max(0.25, (r.durationH || 228) - (r.simHour || 0)) * HOUR_MS);
      let chainNeedsCip = r.lifecycleState !== 'CIP_SIP';

      for (let i = 0; i < queue.length; i++) {
        const slot = queue[i];
        const cipStartMs = chainNeedsCip
          ? chainCursor
          : Math.round(chainCursor - CIP_DURATION_H * HOUR_MS);
        const cipEndMs = chainNeedsCip
          ? Math.round(chainCursor + CIP_DURATION_H * HOUR_MS)
          : chainCursor;
        const plannedStartMs = cipEndMs;
        const durH = slot.processInputs?.plannedDurationH || 228;
        const plannedEndMs = Math.round(plannedStartMs + durH * HOUR_MS);
        const liveBatchId = formatUniqueBatchId(r.reactorId, slot.batchId, plannedStartMs);

        if (
          Math.abs((slot.plannedStartMs || 0) - plannedStartMs) > 60_000 ||
          slot.sequenceOrder !== i + 1 ||
          slot.liveBatchId !== liveBatchId
        ) {
          mutated = true;
        }

        const updatedSlot = {
          ...slot,
          lineName: r.lineName,
          liveBatchId,
          sequenceOrder: i + 1,
          cipStartMs,
          cipEndMs,
          plannedStartMs,
          plannedEndMs,
        };
        alignedAll.push(updatedSlot);
        chainCursor = plannedEndMs;
        chainNeedsCip = true;
      }
    }

    alignedAll.sort((a, b) => a.plannedStartMs - b.plannedStartMs || a.batchId - b.batchId);
    return { schedule: alignedAll, mutated };
  }

  function buildInitialSeed(nowMs) {
    const reactors = [];
    const completed = [];
    const alarms = [];
    const plantBatches = new Map();

    // First build 2 prior completed batches per reactor (8 total: B101..B108)
    const priorDrafts = [];
    for (const line of REACTOR_LINES) {
      const startedNowMs = Math.round(nowMs - line.initialElapsedH * HOUR_MS);
      let cursorEndMs = startedNowMs - CIP_DURATION_H * HOUR_MS;
      for (let prev = 1; prev <= 2; prev++) {
        const tplCode = line.pool[prev % line.pool.length];
        const tplMeta = historicalByCode.get(tplCode);
        const prevStartMs = Math.round(cursorEndMs - tplMeta.durationH * HOUR_MS);
        priorDrafts.push({
          line,
          tplCode,
          startedAtMs: prevStartMs,
          completedAtMs: cursorEndMs,
        });
        cursorEndMs = prevStartMs - CIP_DURATION_H * HOUR_MS;
      }
    }
    priorDrafts.sort((a, b) => a.startedAtMs - b.startedAtMs);

    let batchSeq = 101;
    for (const d of priorDrafts) {
      const bId = batchSeq++;
      const bCode = formatBatchCode(bId);
      const liveBatchId = formatUniqueBatchId(d.line.reactorId, bId, d.startedAtMs);
      const tplMeta = historicalByCode.get(d.tplCode);
      const inputs = buildSimulatedProcessInputs({
        reactorId: d.line.reactorId,
        batchId: bId,
        startedAtMs: d.startedAtMs,
        controlStrategy: tplMeta.controlStrategy,
        templateBatchCode: d.tplCode,
        overrides: { plannedDurationH: tplMeta.durationH },
      });
      const detail = synthesizeBatchDetail({
        batchId: bId,
        batchCode: bCode,
        liveBatchId,
        reactorId: d.line.reactorId,
        startedAtMs: d.startedAtMs,
        completedAtMs: d.completedAtMs,
        isLiveRunning: false,
        processInputs: inputs,
      });
      plantBatches.set(bCode, detail);
      const runId = `${d.line.reactorId}-RUN-${bId}`;
      completed.push({
        runId,
        batchId: bId,
        liveBatchId,
        reactorId: d.line.reactorId,
        batchCode: bCode,
        templateBatchCode: d.tplCode,
        controlStrategy: detail.meta.controlStrategy,
        startedAtMs: d.startedAtMs,
        completedAtMs: d.completedAtMs,
        durationH: detail.meta.durationH,
        finalTiterGL: detail.meta.finalTiterGL,
        totalPenicillinKg: detail.meta.totalPenicillinKg,
        maxT2: detail.meta.maxT2,
        maxSpe: detail.meta.maxSpe,
        status: detail.meta.status,
        diagnosticLabel: detail.meta.diagnosticLabel,
      });
      if (detail.meta.status === 'Deviation') {
        alarms.push({
          alarmId: `ALM-${runId}-HIST`,
          reactorId: d.line.reactorId,
          runId,
          liveBatchId,
          batchCode: bCode,
          simHour: detail.meta.peakAnomalyTimeH ?? 90,
          severity: 'alarm',
          message: `${detail.meta.diagnosticLabel} — Final Titer ${detail.meta.finalTiterGL.toFixed(1)} g/L`,
          primaryDriver: detail.meta.contributors[0]?.label ?? 'Process Sensor',
          createdAtMs: Math.round(d.startedAtMs + (detail.meta.peakAnomalyTimeH ?? 90) * HOUR_MS),
          acknowledged: true,
          acknowledgedByUid: 'system-seed',
          acknowledgedByName: 'Shift Lead (Handover)',
          acknowledgedAtMs: Math.round(d.startedAtMs + ((detail.meta.peakAnomalyTimeH ?? 90) + 1) * HOUR_MS),
          ackNote: 'Lot routed to QA MRB review; equipment loop inspected during CIP/SIP turnaround.',
        });
      }
    }

    // Now assign the 4 currently running batches (B109..B112)
    for (const line of REACTOR_LINES) {
      const bId = batchSeq++;
      const bCode = formatBatchCode(bId);
      const startedAtMs = Math.round(nowMs - line.initialElapsedH * HOUR_MS);
      const liveBatchId = formatUniqueBatchId(line.reactorId, bId, startedAtMs);
      const tplMeta = historicalByCode.get(line.initialBatch);
      const inputs = buildSimulatedProcessInputs({
        reactorId: line.reactorId,
        batchId: bId,
        startedAtMs,
        controlStrategy: tplMeta.controlStrategy,
        templateBatchCode: line.initialBatch,
        overrides: { plannedDurationH: tplMeta.durationH },
      });
      const detail = synthesizeBatchDetail({
        batchId: bId,
        batchCode: bCode,
        liveBatchId,
        reactorId: line.reactorId,
        startedAtMs,
        isLiveRunning: true,
        processInputs: inputs,
      });
      plantBatches.set(bCode, detail);

      const tel = interpolateAtHour(detail, line.initialElapsedH, line.reactorId, nowMs);
      const stepInfo = resolveStepStatus(
        tel.severity === 'alarm' ? 'ALARM' : 'RUNNING',
        tel.simHour,
        detail.meta.durationH,
        inputs.stepPlan
      );
      const runId = `${line.reactorId}-RUN-${bId}`;

      reactors.push({
        reactorId: line.reactorId,
        lineName: line.lineName,
        controlMode: detail.meta.controlStrategy,
        runNumber: bId,
        batchId: bId,
        runId,
        liveBatchId,
        nextBatchId: '',
        batchCode: bCode,
        templateBatchCode: line.initialBatch,
        processInputs: inputs,
        lifecycleState: tel.severity === 'alarm' ? 'ALARM' : 'RUNNING',
        phase: stepInfo.phaseLabel,
        currentStep: stepInfo.currentStep,
        stepTimeline: stepInfo.stepTimeline,
        startedAtMs,
        cipEndsAtMs: 0,
        durationH: detail.meta.durationH,
        simHour: tel.simHour,
        progressPct: round(Math.min(100, (tel.simHour / detail.meta.durationH) * 100), 1),
        liveTiterGL: tel.liveTiterGL,
        liveTempC: tel.liveTempC,
        livePh: tel.livePh,
        liveDoMgL: tel.liveDoMgL,
        liveVolumeL: tel.liveVolumeL,
        liveAeration: tel.liveAeration,
        liveSugarFeed: tel.liveSugarFeed,
        liveT2: tel.liveT2,
        liveSpe: tel.liveSpe,
        severity: tel.severity,
        activeFaultLabel:
          tel.severity === 'alarm'
            ? detail.meta.diagnosticLabel
            : tel.severity === 'warn'
            ? 'Minor ±2σ Process Drift'
            : 'Nominal Operation',
        lastSyncedAtMs: nowMs,
      });

      if (tel.severity === 'alarm') {
        alarms.push({
          alarmId: `ALM-${runId}-${Math.floor(tel.simHour)}`,
          reactorId: line.reactorId,
          runId,
          liveBatchId,
          batchCode: bCode,
          simHour: tel.simHour,
          severity: 'alarm',
          message: `${detail.meta.diagnosticLabel} — T²=${tel.liveT2}, SPE=${tel.liveSpe}`,
          primaryDriver: detail.meta.contributors[0]?.label ?? 'Process Parameter',
          createdAtMs: nowMs - 25 * 60_000,
          acknowledged: false,
          acknowledgedByUid: '',
          acknowledgedByName: '',
          acknowledgedAtMs: 0,
          ackNote: '',
        });
      }
    }

    memoryPlantBatches = plantBatches;
    const { schedule } = alignAndFillSchedule(reactors, [], nowMs);
    return { reactors, completed, alarms, plantBatches, schedule };
  }

  /**
   * Migrates pre-existing Firestore docs (which previously only stored B001-B100 template codes)
   * into full sequential B101+ plant_batches + back-to-back plant_schedule without losing history.
   */
  function migrateExistingStateIfNeeded({ reactors, completed, alarms, plantBatches, schedule }, nowMs) {
    let migrated = false;
    const batchMap = new Map(plantBatches);
    let updatedCompleted = [...completed];
    let updatedReactors = [...reactors];
    let updatedAlarms = [...alarms];

    if (batchMap.size === 0) {
      migrated = true;
      let nextSeq = 101;
      const runIdToBatchCode = new Map();

      // Upgrade existing completed batches oldest -> newest into B101..B10x
      const sortedOld = [...updatedCompleted].sort((a, b) => (a.startedAtMs || 0) - (b.startedAtMs || 0));
      for (const c of sortedOld) {
        const bId = nextSeq++;
        const bCode = formatBatchCode(bId);
        const tplCode = historicalByCode.has(c.batchCode) ? c.batchCode : 'B075';
        const tplMeta = historicalByCode.get(tplCode) ?? historicalBatches[74];
        const liveBatchId = formatUniqueBatchId(c.reactorId, bId, c.startedAtMs);
        const inputs = buildSimulatedProcessInputs({
          reactorId: c.reactorId,
          batchId: bId,
          startedAtMs: c.startedAtMs,
          controlStrategy: c.controlStrategy || tplMeta.controlStrategy,
          templateBatchCode: tplCode,
          overrides: { plannedDurationH: c.durationH || tplMeta.durationH },
        });
        const detail = synthesizeBatchDetail({
          batchId: bId,
          batchCode: bCode,
          liveBatchId,
          reactorId: c.reactorId,
          startedAtMs: c.startedAtMs,
          completedAtMs: c.completedAtMs,
          isLiveRunning: false,
          processInputs: inputs,
          overrideDiagnosticLabel: c.diagnosticLabel,
        });
        batchMap.set(bCode, detail);
        runIdToBatchCode.set(c.runId, { bId, bCode, liveBatchId, tplCode });
      }

      updatedCompleted = updatedCompleted.map((c) => {
        const mapped = runIdToBatchCode.get(c.runId);
        if (!mapped) return c;
        const det = batchMap.get(mapped.bCode);
        return {
          ...c,
          batchId: mapped.bId,
          batchCode: mapped.bCode,
          liveBatchId: mapped.liveBatchId,
          templateBatchCode: mapped.tplCode,
          finalTiterGL: det.meta.finalTiterGL,
          totalPenicillinKg: det.meta.totalPenicillinKg,
        };
      });

      // Upgrade the 4 currently running reactors into sequential B10x+
      updatedReactors = updatedReactors.map((r) => {
        const bId = nextSeq++;
        const bCode = formatBatchCode(bId);
        const tplCode = historicalByCode.has(r.templateBatchCode)
          ? r.templateBatchCode
          : historicalByCode.has(r.batchCode)
          ? r.batchCode
          : 'B075';
        const tplMeta = historicalByCode.get(tplCode) ?? historicalBatches[74];
        const liveBatchId = formatUniqueBatchId(r.reactorId, bId, r.startedAtMs);
        const inputs = buildSimulatedProcessInputs({
          reactorId: r.reactorId,
          batchId: bId,
          startedAtMs: r.startedAtMs,
          controlStrategy: tplMeta.controlStrategy,
          templateBatchCode: tplCode,
          overrides: { plannedDurationH: r.durationH || tplMeta.durationH },
        });
        const detail = synthesizeBatchDetail({
          batchId: bId,
          batchCode: bCode,
          liveBatchId,
          reactorId: r.reactorId,
          startedAtMs: r.startedAtMs,
          isLiveRunning: true,
          processInputs: inputs,
        });
        batchMap.set(bCode, detail);
        runIdToBatchCode.set(r.runId, { bId, bCode, liveBatchId, tplCode });
        return {
          ...r,
          runNumber: bId,
          batchId: bId,
          liveBatchId,
          batchCode: bCode,
          templateBatchCode: tplCode,
          controlMode: detail.meta.controlStrategy,
          processInputs: inputs,
          durationH: detail.meta.durationH,
        };
      });

      updatedAlarms = updatedAlarms.map((a) => {
        const mapped = runIdToBatchCode.get(a.runId);
        if (!mapped) return a;
        return { ...a, batchCode: mapped.bCode, liveBatchId: mapped.liveBatchId };
      });
    }

    memoryPlantBatches = batchMap;
    const { schedule: alignedSchedule, mutated: schedMutated } = alignAndFillSchedule(
      updatedReactors,
      schedule,
      nowMs
    );
    if (schedMutated) migrated = true;

    return {
      reactors: updatedReactors,
      completed: updatedCompleted,
      alarms: updatedAlarms,
      plantBatches: batchMap,
      schedule: alignedSchedule,
      migrated,
    };
  }

  async function commitFullState(storageMode, { reactors, completed, alarms, plantBatches, schedule, deletedSlotIds = [] }) {
    memoryReactors = reactors;
    memoryCompleted = completed.sort((a, b) => b.completedAtMs - a.completedAtMs).slice(0, 60);
    memoryAlarms = alarms.sort((a, b) => b.createdAtMs - a.createdAtMs).slice(0, 40);
    memoryPlantBatches = new Map(plantBatches);
    memorySchedule = schedule;
    storeHydrated = true;

    if (storageMode !== 'firestore' || !db) return;

    // Chunk Firestore batch commits (staying well under 400 ops per commit)
    const ops = [];
    for (const r of reactors) {
      ops.push({ type: 'set', ref: db.collection('plant_reactors').doc(r.reactorId), data: r });
    }
    for (const c of completed) {
      ops.push({ type: 'set', ref: db.collection('completed_batches').doc(c.runId), data: c });
    }
    for (const a of alarms) {
      ops.push({ type: 'set', ref: db.collection('plant_alarms').doc(a.alarmId), data: a });
    }
    for (const [code, detail] of plantBatches.entries()) {
      ops.push({ type: 'set', ref: db.collection('plant_batches').doc(code), data: detail });
    }
    for (const s of schedule) {
      ops.push({ type: 'set', ref: db.collection('plant_schedule').doc(s.slotId), data: s });
    }
    for (const delId of deletedSlotIds) {
      ops.push({ type: 'delete', ref: db.collection('plant_schedule').doc(delId) });
    }

    for (let i = 0; i < ops.length; i += 250) {
      const wb = db.batch();
      for (const op of ops.slice(i, i + 250)) {
        if (op.type === 'delete') wb.delete(op.ref);
        else wb.set(op.ref, op.data);
      }
      await wb.commit();
    }
  }

  async function readStateFromStore(nowMs) {
    if (firestoreEnabled && db) {
      try {
        const [rSnap, cSnap, aSnap, bSnap, sSnap] = await Promise.all([
          db.collection('plant_reactors').get(),
          db.collection('completed_batches').orderBy('completedAtMs', 'desc').limit(60).get(),
          db.collection('plant_alarms').orderBy('createdAtMs', 'desc').limit(40).get(),
          storeHydrated ? Promise.resolve(null) : db.collection('plant_batches').get(),
          db.collection('plant_schedule').get(),
        ]);

        if (rSnap.empty) {
          const seed = buildInitialSeed(nowMs);
          await commitFullState('firestore', seed);
          return {
            reactors: seed.reactors,
            completed: seed.completed.sort((x, y) => y.completedAtMs - x.completedAtMs),
            alarms: seed.alarms.sort((x, y) => y.createdAtMs - x.createdAtMs),
            plantBatches: seed.plantBatches,
            schedule: seed.schedule,
            storageMode: 'firestore',
          };
        }

        if (bSnap) {
          const loadedMap = new Map();
          for (const d of bSnap.docs) {
            loadedMap.set(d.id, d.data());
          }
          memoryPlantBatches = loadedMap;
        }

        const raw = {
          reactors: rSnap.docs.map((d) => d.data()).sort((a, b) => a.reactorId.localeCompare(b.reactorId)),
          completed: cSnap.docs.map((d) => d.data()),
          alarms: aSnap.docs.map((d) => d.data()),
          plantBatches: memoryPlantBatches,
          schedule: sSnap.docs.map((d) => d.data()),
        };

        const checked = migrateExistingStateIfNeeded(raw, nowMs);
        if (checked.migrated) {
          await commitFullState('firestore', checked);
        } else {
          memoryReactors = checked.reactors;
          memoryCompleted = checked.completed;
          memoryAlarms = checked.alarms;
          memorySchedule = checked.schedule;
          storeHydrated = true;
        }

        return { ...checked, storageMode: 'firestore' };
      } catch (err) {
        console.warn('Firestore unavailable, using local fallback:', err.message);
        if (!process.env.K_SERVICE) {
          firestoreEnabled = false;
        } else {
          throw err;
        }
      }
    }

    if (!memoryReactors) {
      const seed = buildInitialSeed(nowMs);
      memoryReactors = seed.reactors;
      memoryCompleted = seed.completed.sort((x, y) => y.completedAtMs - x.completedAtMs);
      memoryAlarms = seed.alarms.sort((x, y) => y.createdAtMs - x.createdAtMs);
      memoryPlantBatches = seed.plantBatches;
      memorySchedule = seed.schedule;
      storeHydrated = true;
    }

    return {
      reactors: memoryReactors,
      completed: memoryCompleted,
      alarms: memoryAlarms,
      plantBatches: memoryPlantBatches,
      schedule: memorySchedule,
      storageMode: 'memory',
    };
  }

  /**
   * Deterministic 24/7 wall-clock catch-up tick (1x real-world industrial cadence).
   * Pops upcoming back-to-back scheduled batches on CIP/SIP completion, synthesizes
   * & stores each new batch into `plant_batches` (B101+), and refills the 4-reactor queue.
   */
  async function syncPlantState(forcePersist = false) {
    const nowMs = Date.now();
    const state = await readStateFromStore(nowMs);
    const shouldCheckpoint = forcePersist || nowMs - lastWriteCheckMs >= CHECKPOINT_INTERVAL_MS;

    const newCompleted = [];
    const newAlarms = [];
    const mutatedBatches = new Map();
    const deletedSlotIds = [];
    let workingSchedule = [...state.schedule];
    const updatedReactors = [];
    let stateMutated = false;

    for (const r of state.reactors) {
      const lineCfg = REACTOR_LINES.find((l) => l.reactorId === r.reactorId) ?? REACTOR_LINES[0];
      let cur = { ...r };
      let safetyLoops = 0;

      while (safetyLoops < 10) {
        safetyLoops++;

        if (cur.lifecycleState === 'CIP_SIP') {
          // Find next queued scheduled batch for this reactor
          const reactorSlots = workingSchedule
            .filter((s) => s.reactorId === cur.reactorId && s.status === 'SCHEDULED')
            .sort((a, b) => a.sequenceOrder - b.sequenceOrder || a.plannedStartMs - b.plannedStartMs);
          let nextSlot = reactorSlots[0];

          if (nowMs >= (cur.cipEndsAtMs || 0)) {
            // Initiate the next back-to-back scheduled batch right at cipEndsAtMs!
            const startMs = cur.cipEndsAtMs || nowMs;
            let newBatchId;
            let newBatchCode;
            let newLiveBatchId;
            let inputs;

            if (nextSlot) {
              newBatchId = nextSlot.batchId;
              newBatchCode = nextSlot.batchCode;
              newLiveBatchId = formatUniqueBatchId(cur.reactorId, newBatchId, startMs);
              inputs = nextSlot.processInputs;
              deletedSlotIds.push(nextSlot.slotId);
              workingSchedule = workingSchedule.filter((s) => s.slotId !== nextSlot.slotId);
            } else {
              newBatchId = getNextAvailableBatchId(workingSchedule.map((s) => s.batchId));
              newBatchCode = formatBatchCode(newBatchId);
              newLiveBatchId = formatUniqueBatchId(cur.reactorId, newBatchId, startMs);
              inputs = buildSimulatedProcessInputs({
                reactorId: cur.reactorId,
                batchId: newBatchId,
                startedAtMs: startMs,
                controlStrategy: lineCfg.defaultStrategy,
              });
            }

            const detail = synthesizeBatchDetail({
              batchId: newBatchId,
              batchCode: newBatchCode,
              liveBatchId: newLiveBatchId,
              reactorId: cur.reactorId,
              startedAtMs: startMs,
              isLiveRunning: true,
              processInputs: inputs,
            });
            state.plantBatches.set(newBatchCode, detail);
            mutatedBatches.set(newBatchCode, detail);

            cur = {
              ...cur,
              runNumber: newBatchId,
              batchId: newBatchId,
              runId: `${cur.reactorId}-RUN-${newBatchId}`,
              liveBatchId: newLiveBatchId,
              nextBatchId: '',
              batchCode: newBatchCode,
              templateBatchCode: inputs.templateBatchCode,
              controlMode: detail.meta.controlStrategy,
              processInputs: inputs,
              lifecycleState: 'RUNNING',
              startedAtMs: startMs,
              cipEndsAtMs: 0,
              durationH: detail.meta.durationH,
              activeFaultLabel: 'Nominal Operation',
            };
            stateMutated = true;
            continue;
          }

          // Still in CIP/SIP turnaround
          const remainingH = Math.max(0, (cur.cipEndsAtMs - nowMs) / HOUR_MS);
          const cipElapsedH = Math.max(0, CIP_DURATION_H - remainingH);
          const upcomingBatchId =
            nextSlot?.liveBatchId ||
            cur.nextBatchId ||
            formatUniqueBatchId(cur.reactorId, (cur.batchId || 108) + 1, cur.cipEndsAtMs || nowMs);
          const stepInfo = resolveStepStatus('CIP_SIP', cipElapsedH, cur.durationH, cur.processInputs?.stepPlan);

          cur = {
            ...cur,
            nextBatchId: upcomingBatchId,
            phase: stepInfo.phaseLabel,
            currentStep: stepInfo.currentStep,
            stepTimeline: stepInfo.stepTimeline,
            simHour: round(cipElapsedH, 2),
            progressPct: round(Math.min(100, (cipElapsedH / CIP_DURATION_H) * 100), 1),
            liveTiterGL: 0,
            liveTempC: 121.1,
            livePh: 7.0,
            liveDoMgL: 0,
            liveVolumeL: 0,
            liveAeration: 0,
            liveSugarFeed: 0,
            liveT2: 0,
            liveSpe: 0,
            severity: 'normal',
            activeFaultLabel: `CIP/SIP Sterilization · Next: ${upcomingBatchId} (${remainingH.toFixed(1)}h)`,
            lastSyncedAtMs: nowMs,
          };
          break;
        }

        // Running batch — resolve its full BatchDetailPayload (from plant_batches or historical fallback)
        const elapsedH = Math.max(0, (nowMs - cur.startedAtMs) / HOUR_MS);
        let batchDetail = state.plantBatches.get(cur.batchCode) || getBatchDetailSync(cur.batchCode);
        if (!batchDetail) {
          const fallbackInputs =
            cur.processInputs ||
            buildSimulatedProcessInputs({
              reactorId: cur.reactorId,
              batchId: cur.batchId || cur.runNumber || 109,
              startedAtMs: cur.startedAtMs,
              templateBatchCode: cur.templateBatchCode || lineCfg.initialBatch,
            });
          batchDetail = synthesizeBatchDetail({
            batchId: cur.batchId || cur.runNumber || 109,
            batchCode: cur.batchCode,
            liveBatchId: cur.liveBatchId,
            reactorId: cur.reactorId,
            startedAtMs: cur.startedAtMs,
            isLiveRunning: true,
            processInputs: fallbackInputs,
          });
          state.plantBatches.set(cur.batchCode, batchDetail);
          mutatedBatches.set(cur.batchCode, batchDetail);
          stateMutated = true;
        }
        const batchMeta = batchDetail.meta;

        if (elapsedH >= batchMeta.durationH) {
          // Batch harvested! Lock it into plant_batches + completed_batches and begin 12h CIP/SIP
          const completedAtMs = Math.round(cur.startedAtMs + batchMeta.durationH * HOUR_MS);
          const finalizedDetail = {
            ...batchDetail,
            meta: {
              ...batchMeta,
              isLiveRunning: false,
              dataSplit: 'Live Plant (Archived)',
              completedAtMs,
            },
          };
          state.plantBatches.set(cur.batchCode, finalizedDetail);
          mutatedBatches.set(cur.batchCode, finalizedDetail);

          newCompleted.push({
            runId: cur.runId,
            batchId: batchMeta.batchId,
            liveBatchId: cur.liveBatchId,
            reactorId: cur.reactorId,
            batchCode: cur.batchCode,
            templateBatchCode: batchMeta.templateBatchCode || cur.templateBatchCode || 'B075',
            controlStrategy: batchMeta.controlStrategy,
            startedAtMs: cur.startedAtMs,
            completedAtMs,
            durationH: batchMeta.durationH,
            finalTiterGL: batchMeta.finalTiterGL,
            totalPenicillinKg: batchMeta.totalPenicillinKg,
            maxT2: batchMeta.maxT2,
            maxSpe: batchMeta.maxSpe,
            status: batchMeta.status,
            diagnosticLabel: batchMeta.diagnosticLabel,
          });

          const nextSlot = workingSchedule
            .filter((s) => s.reactorId === cur.reactorId && s.status === 'SCHEDULED')
            .sort((a, b) => a.sequenceOrder - b.sequenceOrder)[0];

          cur = {
            ...cur,
            lifecycleState: 'CIP_SIP',
            cipEndsAtMs: completedAtMs + CIP_DURATION_H * HOUR_MS,
            nextBatchId:
              nextSlot?.liveBatchId ||
              formatUniqueBatchId(
                cur.reactorId,
                (cur.batchId || 108) + 1,
                completedAtMs + CIP_DURATION_H * HOUR_MS
              ),
            lastSyncedAtMs: nowMs,
          };
          stateMutated = true;
          continue;
        }

        // Active live batch telemetry interpolation
        const tel = interpolateAtHour(batchDetail, elapsedH, cur.reactorId, nowMs);
        const nextLifecycle = tel.severity === 'alarm' ? 'ALARM' : 'RUNNING';
        const stepInfo = resolveStepStatus(
          nextLifecycle,
          tel.simHour,
          batchMeta.durationH,
          cur.processInputs?.stepPlan || batchMeta.processInputs?.stepPlan
        );

        const alarmId = `ALM-${cur.runId}-LIVE`;
        const alreadyLogged = state.alarms.some((a) => a.alarmId === alarmId);

        if (tel.severity === 'alarm' && !alreadyLogged) {
          const topDriver = batchMeta.contributors?.[0]?.label ?? 'Process Parameter';
          newAlarms.push({
            alarmId,
            reactorId: cur.reactorId,
            runId: cur.runId,
            liveBatchId: cur.liveBatchId,
            batchCode: cur.batchCode,
            simHour: tel.simHour,
            severity: 'alarm',
            message: `${batchMeta.diagnosticLabel} — T²=${tel.liveT2}, SPE=${tel.liveSpe}`,
            primaryDriver: topDriver,
            createdAtMs: nowMs,
            acknowledged: false,
            acknowledgedByUid: '',
            acknowledgedByName: '',
            acknowledgedAtMs: 0,
            ackNote: '',
          });
          stateMutated = true;
        }

        cur = {
          ...cur,
          batchId: batchMeta.batchId,
          templateBatchCode: batchMeta.templateBatchCode || cur.templateBatchCode || 'B075',
          processInputs: cur.processInputs || batchMeta.processInputs,
          nextBatchId: '',
          lifecycleState: nextLifecycle,
          phase: stepInfo.phaseLabel,
          currentStep: stepInfo.currentStep,
          stepTimeline: stepInfo.stepTimeline,
          simHour: tel.simHour,
          progressPct: round(Math.min(100, (tel.simHour / batchMeta.durationH) * 100), 1),
          liveTiterGL: tel.liveTiterGL,
          liveTempC: tel.liveTempC,
          livePh: tel.livePh,
          liveDoMgL: tel.liveDoMgL,
          liveVolumeL: tel.liveVolumeL,
          liveAeration: tel.liveAeration,
          liveSugarFeed: tel.liveSugarFeed,
          liveT2: tel.liveT2,
          liveSpe: tel.liveSpe,
          severity: tel.severity,
          activeFaultLabel:
            tel.severity === 'alarm'
              ? batchMeta.diagnosticLabel
              : tel.severity === 'warn'
              ? '±2σ Warning Drift Detected'
              : 'Nominal Operation',
          lastSyncedAtMs: nowMs,
        };
        break;
      }

      updatedReactors.push(cur);
    }

    // Re-align and replenish the 4-reactor back-to-back schedule
    memoryPlantBatches = state.plantBatches;
    const { schedule: alignedSchedule, mutated: schedMutated } = alignAndFillSchedule(
      updatedReactors,
      workingSchedule,
      nowMs
    );
    if (schedMutated) stateMutated = true;

    // Persist incremental mutations or periodic checkpoints
    if (stateMutated || shouldCheckpoint) {
      lastWriteCheckMs = nowMs;
      if (state.storageMode === 'firestore' && db) {
        const wb = db.batch();
        for (const r of updatedReactors) {
          wb.set(db.collection('plant_reactors').doc(r.reactorId), r);
        }
        for (const c of newCompleted) {
          wb.set(db.collection('completed_batches').doc(c.runId), c);
        }
        for (const a of newAlarms) {
          wb.set(db.collection('plant_alarms').doc(a.alarmId), a);
        }
        for (const [code, det] of mutatedBatches.entries()) {
          wb.set(db.collection('plant_batches').doc(code), det);
        }
        if (schedMutated || deletedSlotIds.length > 0) {
          for (const delId of deletedSlotIds) {
            wb.delete(db.collection('plant_schedule').doc(delId));
          }
          for (const s of alignedSchedule) {
            wb.set(db.collection('plant_schedule').doc(s.slotId), s);
          }
        }
        await wb.commit();
      }
      memoryReactors = updatedReactors;
      memoryCompleted = [...newCompleted, ...state.completed]
        .sort((a, b) => b.completedAtMs - a.completedAtMs)
        .slice(0, 60);
      memoryAlarms = [...newAlarms, ...state.alarms]
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .slice(0, 40);
      memorySchedule = alignedSchedule;
    }

    const mergedCompleted = [...newCompleted, ...state.completed]
      .sort((a, b) => b.completedAtMs - a.completedAtMs)
      .slice(0, 60);
    const mergedAlarms = [...newAlarms, ...state.alarms]
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 40);

    // Enrich reactors with 48h sparkline & next back-to-back scheduled slot
    const enrichedReactors = updatedReactors.map((r) => {
      const nextSlot = alignedSchedule
        .filter((s) => s.reactorId === r.reactorId)
        .sort((a, b) => a.sequenceOrder - b.sequenceOrder)[0];

      const nextScheduled = nextSlot
        ? {
            slotId: nextSlot.slotId,
            batchId: nextSlot.batchId,
            batchCode: nextSlot.batchCode,
            liveBatchId: nextSlot.liveBatchId,
            plannedStartMs: nextSlot.plannedStartMs,
            plannedEndMs: nextSlot.plannedEndMs,
            plannedDurationH: nextSlot.processInputs.plannedDurationH,
            controlStrategy: nextSlot.processInputs.controlStrategy,
            expectedTiterGL: nextSlot.processInputs.expectedTiterGL,
          }
        : null;

      if (r.lifecycleState === 'CIP_SIP') {
        return { ...r, recentTrend: [], nextScheduled };
      }
      const detail = getBatchDetailSync(r.batchCode);
      const pts = (detail?.series || [])
        .filter((p) => p.timeH <= r.simHour && p.timeH >= Math.max(0, r.simHour - 48))
        .map((p) => ({
          timeH: p.timeH,
          penicillin: p.penicillin,
          tempC: p.tempC,
          ph: p.ph,
          do2: p.do2,
          t2: p.t2,
        }));
      return { ...r, recentTrend: pts, nextScheduled };
    });

    const totalYieldKg = mergedCompleted.reduce((acc, b) => acc + (b.totalPenicillinKg || 0), 0);
    const inSpecCount = mergedCompleted.filter((b) => b.finalTiterGL >= 20.0).length;
    const unackedAlarms = mergedAlarms.filter((a) => !a.acknowledged).length;

    const allSummaries = [
      ...historicalBatches,
      ...Array.from(memoryPlantBatches.values())
        .map((d) => d.meta)
        .sort((a, b) => a.batchId - b.batchId),
    ];

    return {
      serverTimeMs: nowMs,
      cadenceLabel: '1× Real-World Industrial Cadence (1 sim hr = 1 real hr)',
      storageMode: state.storageMode,
      summary: {
        activeReactors: enrichedReactors.filter((r) => r.lifecycleState !== 'CIP_SIP').length,
        cipReactors: enrichedReactors.filter((r) => r.lifecycleState === 'CIP_SIP').length,
        alarmReactors: enrichedReactors.filter((r) => r.lifecycleState === 'ALARM').length,
        unackedAlarms,
        completedRunsCount: mergedCompleted.length,
        totalCampaignBatches: allSummaries.length,
        newPlantBatchesCount: memoryPlantBatches.size,
        scheduledUpcomingCount: alignedSchedule.length,
        rollingRftPct:
          mergedCompleted.length > 0 ? round((inSpecCount / mergedCompleted.length) * 100, 1) : 100,
        cumulativeYieldKg: Math.round(totalYieldKg),
      },
      reactors: enrichedReactors,
      completedBatches: mergedCompleted,
      alarms: mergedAlarms,
      schedule: alignedSchedule,
      processAnalysis: analyzeProcessDurations(allSummaries),
      faultScenarios: Object.entries(FAULT_SCENARIOS).map(([key, val]) => ({
        key,
        ...val,
      })),
    };
  }

  /**
   * Returns the complete campaign overview combining the 100 historical IndPenSim
   * batches PLUS all newly generated/archived plant batches (B101+).
   */
  async function getExtendedOverview() {
    if (!storeHydrated) {
      await syncPlantState(false);
    }
    const newSummaries = Array.from(memoryPlantBatches.values())
      .map((d) => d.meta)
      .sort((a, b) => a.batchId - b.batchId);

    const combinedBatches = [...historicalBatches, ...newSummaries];
    const extraRawSamples = newSummaries.reduce((acc, b) => acc + (b.rawSampleCount || 0), 0);

    const cpvByRegime = { ...overviewData.cpvByRegime };
    if (newSummaries.length > 0) {
      cpvByRegime['Live Plant Runs (B101+)'] = {
        count: newSummaries.length,
        titer: computeCapability(newSummaries.map((b) => b.finalTiterGL), 20.0, null),
        yieldKg: computeCapability(newSummaries.map((b) => b.totalPenicillinKg), 1800, null),
        durationH: computeCapability(newSummaries.map((b) => b.durationH), null, null),
        temperatureC: computeCapability(newSummaries.map((b) => b.meanTempC), 24.0, 26.0),
        ph: computeCapability(newSummaries.map((b) => b.meanPh), 6.3, 6.7),
        deviationCount: newSummaries.filter((b) => b.status === 'Deviation').length,
        alertCount: newSummaries.filter((b) => b.status === 'Alert').length,
        inControlCount: newSummaries.filter((b) => b.status === 'In-Control').length,
      };
    }

    return {
      ...overviewData,
      dataset: {
        ...overviewData.dataset,
        totalBatches: combinedBatches.length,
        historicalBatches: historicalBatches.length,
        newPlantBatches: newSummaries.length,
        totalRawSamples: overviewData.dataset.totalRawSamples + extraRawSamples,
      },
      cpvByRegime,
      batches: combinedBatches,
      processAnalysis: analyzeProcessDurations(combinedBatches),
    };
  }

  /**
   * Resolves a full BatchDetailPayload for any historical (B001-B100) or new plant batch (B101+ / BV-...).
   */
  async function getBatchDetail(code) {
    const norm = String(code || '').toUpperCase().trim();
    const hist = loadBatch(norm);
    if (hist) return hist;

    if (!storeHydrated) {
      await syncPlantState(false);
    }
    const localHit = getBatchDetailSync(norm);
    if (localHit) return localHit;

    if (firestoreEnabled && db && /^B\d{3,4}$/.test(norm)) {
      const snap = await db.collection('plant_batches').doc(norm).get();
      if (snap.exists) {
        const data = snap.data();
        memoryPlantBatches.set(norm, data);
        return data;
      }
    }
    return null;
  }

  async function getScheduleSnapshot() {
    const live = await syncPlantState(false);
    return {
      serverTimeMs: live.serverTimeMs,
      cadenceLabel: live.cadenceLabel,
      storageMode: live.storageMode,
      summary: live.summary,
      processAnalysis: live.processAnalysis,
      reactors: live.reactors,
      schedule: live.schedule,
    };
  }

  /**
   * Operator action: Update/customize simulated process inputs on an upcoming scheduled slot.
   */
  async function updateScheduleSlot({ slotId, reactorId, overrides, operator }) {
    const nowMs = Date.now();
    const state = await readStateFromStore(nowMs);
    const cleanSlotId = String(slotId || '').trim();
    const target = state.schedule.find((s) => s.slotId === cleanSlotId);
    if (!target) throw new Error('Scheduled batch slot not found');

    const safeReactor = /^R-201[A-D]$/.test(reactorId) ? reactorId : target.reactorId;
    const validStrategies = [
      'Raman PAT / APC',
      'Operator-Controlled',
      'Recipe-Driven',
      'Fault / Deviation',
    ];
    const requestedStrategy = validStrategies.includes(overrides?.controlStrategy)
      ? overrides.controlStrategy
      : target.processInputs.controlStrategy;

    const updatedInputs = buildSimulatedProcessInputs({
      reactorId: safeReactor,
      batchId: target.batchId,
      startedAtMs: target.plannedStartMs,
      controlStrategy: requestedStrategy,
      templateBatchCode:
        requestedStrategy === target.processInputs.controlStrategy
          ? target.processInputs.templateBatchCode
          : undefined,
      overrides: {
        controlStrategy: requestedStrategy,
        plannedDurationH: overrides?.plannedDurationH ?? target.processInputs.plannedDurationH,
        tempSetpointC: overrides?.tempSetpointC ?? target.processInputs.tempSetpointC,
        phSetpoint: overrides?.phSetpoint ?? target.processInputs.phSetpoint,
        doTargetMgL: overrides?.doTargetMgL ?? target.processInputs.doTargetMgL,
        sugarFeedBaseLH: overrides?.sugarFeedBaseLH ?? target.processInputs.sugarFeedBaseLH,
        paaFeedBaseLH: overrides?.paaFeedBaseLH ?? target.processInputs.paaFeedBaseLH,
        aerationRateLMin: overrides?.aerationRateLMin ?? target.processInputs.aerationRateLMin,
        inoculumLot: overrides?.inoculumLot ?? target.processInputs.inoculumLot,
      },
    });

    const modifiedSchedule = state.schedule.map((s) =>
      s.slotId === cleanSlotId
        ? {
            ...s,
            processInputs: updatedInputs,
            autoGenerated: false,
            updatedBy: operator?.name || 'Scheduler',
            updatedAtMs: nowMs,
          }
        : s
    );

    const { schedule: aligned } = alignAndFillSchedule(state.reactors, modifiedSchedule, nowMs);

    if (state.storageMode === 'firestore' && db) {
      const wb = db.batch();
      for (const s of aligned) {
        wb.set(db.collection('plant_schedule').doc(s.slotId), s);
      }
      await wb.commit();
    }
    memorySchedule = aligned;
    return getScheduleSnapshot();
  }

  /**
   * Operator action: Initiate the next queued back-to-back batch on a bioreactor immediately
   * (archives the current batch into plant_batches + completed_batches and pops the next scheduled slot).
   */
  async function startNextScheduledBatch({ reactorId }) {
    if (!/^R-201[A-D]$/.test(reactorId)) throw new Error('Invalid reactor ID');
    const nowMs = Date.now();
    const state = await readStateFromStore(nowMs);
    const existing = state.reactors.find((r) => r.reactorId === reactorId);
    if (!existing) throw new Error('Reactor not found');

    const newCompleted = [];
    const mutatedBatches = new Map();
    const deletedSlotIds = [];
    let workingSchedule = [...state.schedule];

    // If currently running a batch, finalize and archive it into the 100+ batch library
    if (existing.lifecycleState !== 'CIP_SIP') {
      const curDetail = state.plantBatches.get(existing.batchCode);
      if (curDetail) {
        const finalized = {
          ...curDetail,
          meta: {
            ...curDetail.meta,
            isLiveRunning: false,
            dataSplit: 'Live Plant (Archived)',
            completedAtMs: nowMs,
          },
        };
        state.plantBatches.set(existing.batchCode, finalized);
        mutatedBatches.set(existing.batchCode, finalized);
        newCompleted.push({
          runId: existing.runId,
          batchId: finalized.meta.batchId,
          liveBatchId: existing.liveBatchId,
          reactorId,
          batchCode: existing.batchCode,
          templateBatchCode: finalized.meta.templateBatchCode || 'B075',
          controlStrategy: finalized.meta.controlStrategy,
          startedAtMs: existing.startedAtMs,
          completedAtMs: nowMs,
          durationH: finalized.meta.durationH,
          finalTiterGL: finalized.meta.finalTiterGL,
          totalPenicillinKg: finalized.meta.totalPenicillinKg,
          maxT2: finalized.meta.maxT2,
          maxSpe: finalized.meta.maxSpe,
          status: finalized.meta.status,
          diagnosticLabel: finalized.meta.diagnosticLabel,
        });
      }
    }

    // Pop the first queued scheduled slot for this reactor
    const nextSlot = workingSchedule
      .filter((s) => s.reactorId === reactorId && s.status === 'SCHEDULED')
      .sort((a, b) => a.sequenceOrder - b.sequenceOrder || a.plannedStartMs - b.plannedStartMs)[0];

    const newBatchId = nextSlot ? nextSlot.batchId : getNextAvailableBatchId(workingSchedule.map((s) => s.batchId));
    const newBatchCode = formatBatchCode(newBatchId);
    const startedAtMs = Math.round(nowMs - 2.0 * HOUR_MS); // Start 2h post-inoculation so initial telemetry is live
    const liveBatchId = formatUniqueBatchId(reactorId, newBatchId, startedAtMs);
    const inputs = nextSlot
      ? nextSlot.processInputs
      : buildSimulatedProcessInputs({ reactorId, batchId: newBatchId, startedAtMs });

    if (nextSlot) {
      deletedSlotIds.push(nextSlot.slotId);
      workingSchedule = workingSchedule.filter((s) => s.slotId !== nextSlot.slotId);
    }

    const detail = synthesizeBatchDetail({
      batchId: newBatchId,
      batchCode: newBatchCode,
      liveBatchId,
      reactorId,
      startedAtMs,
      isLiveRunning: true,
      processInputs: inputs,
    });
    state.plantBatches.set(newBatchCode, detail);
    mutatedBatches.set(newBatchCode, detail);

    const tel = interpolateAtHour(detail, 2.0, reactorId, nowMs);
    const stepInfo = resolveStepStatus('RUNNING', tel.simHour, detail.meta.durationH, inputs.stepPlan);

    const updatedReactor = {
      ...existing,
      runNumber: newBatchId,
      batchId: newBatchId,
      runId: `${reactorId}-RUN-${newBatchId}`,
      liveBatchId,
      nextBatchId: '',
      batchCode: newBatchCode,
      templateBatchCode: inputs.templateBatchCode,
      controlMode: detail.meta.controlStrategy,
      processInputs: inputs,
      lifecycleState: tel.severity === 'alarm' ? 'ALARM' : 'RUNNING',
      phase: stepInfo.phaseLabel,
      currentStep: stepInfo.currentStep,
      stepTimeline: stepInfo.stepTimeline,
      startedAtMs,
      cipEndsAtMs: 0,
      durationH: detail.meta.durationH,
      simHour: tel.simHour,
      progressPct: round((tel.simHour / detail.meta.durationH) * 100, 1),
      liveTiterGL: tel.liveTiterGL,
      liveTempC: tel.liveTempC,
      livePh: tel.livePh,
      liveDoMgL: tel.liveDoMgL,
      liveVolumeL: tel.liveVolumeL,
      liveAeration: tel.liveAeration,
      liveSugarFeed: tel.liveSugarFeed,
      liveT2: tel.liveT2,
      liveSpe: tel.liveSpe,
      severity: tel.severity,
      activeFaultLabel: `Back-to-Back Initiated (${inputs.inoculumLot})`,
      lastSyncedAtMs: nowMs,
    };

    const nextReactors = state.reactors.map((r) => (r.reactorId === reactorId ? updatedReactor : r));
    memoryPlantBatches = state.plantBatches;
    const { schedule: aligned } = alignAndFillSchedule(nextReactors, workingSchedule, nowMs);

    if (state.storageMode === 'firestore' && db) {
      const wb = db.batch();
      wb.set(db.collection('plant_reactors').doc(reactorId), updatedReactor);
      for (const c of newCompleted) wb.set(db.collection('completed_batches').doc(c.runId), c);
      for (const [code, det] of mutatedBatches.entries()) {
        wb.set(db.collection('plant_batches').doc(code), det);
      }
      for (const delId of deletedSlotIds) wb.delete(db.collection('plant_schedule').doc(delId));
      for (const s of aligned) wb.set(db.collection('plant_schedule').doc(s.slotId), s);
      await wb.commit();
    } else {
      memoryReactors = nextReactors;
      memoryCompleted = [...newCompleted, ...state.completed].slice(0, 60);
      memorySchedule = aligned;
    }

    return syncPlantState(false);
  }

  async function injectFault({ reactorId, scenarioKey, operator }) {
    const scenario = FAULT_SCENARIOS[scenarioKey];
    if (!scenario) throw new Error('Invalid fault scenario');
    if (!/^R-201[A-D]$/.test(reactorId)) throw new Error('Invalid reactor ID');

    const nowMs = Date.now();
    const state = await readStateFromStore(nowMs);
    const existing = state.reactors.find((r) => r.reactorId === reactorId);
    if (!existing) throw new Error('Reactor not found');

    const tplMeta = historicalByCode.get(scenario.batchCode);
    const newBatchId = getNextAvailableBatchId(state.schedule.map((s) => s.batchId));
    const newBatchCode = formatBatchCode(newBatchId);
    const runId = `${reactorId}-RUN-${newBatchId}`;
    const startedAtMs = Math.round(nowMs - scenario.simHour * HOUR_MS);
    const liveBatchId = formatUniqueBatchId(reactorId, newBatchId, startedAtMs);

    const inputs = buildSimulatedProcessInputs({
      reactorId,
      batchId: newBatchId,
      startedAtMs,
      controlStrategy: 'Fault / Deviation',
      templateBatchCode: scenario.batchCode,
      overrides: { plannedDurationH: tplMeta.durationH },
    });
    const detail = synthesizeBatchDetail({
      batchId: newBatchId,
      batchCode: newBatchCode,
      liveBatchId,
      reactorId,
      startedAtMs,
      isLiveRunning: true,
      processInputs: inputs,
      overrideDiagnosticLabel: scenario.label,
    });
    state.plantBatches.set(newBatchCode, detail);

    const tel = interpolateAtHour(detail, scenario.simHour, reactorId, nowMs);
    const stepInfo = resolveStepStatus('ALARM', tel.simHour, detail.meta.durationH, inputs.stepPlan);

    const updatedReactor = {
      ...existing,
      runNumber: newBatchId,
      batchId: newBatchId,
      runId,
      liveBatchId,
      nextBatchId: '',
      batchCode: newBatchCode,
      templateBatchCode: scenario.batchCode,
      controlMode: 'Fault / Deviation',
      processInputs: inputs,
      lifecycleState: 'ALARM',
      phase: stepInfo.phaseLabel,
      currentStep: stepInfo.currentStep,
      stepTimeline: stepInfo.stepTimeline,
      startedAtMs,
      cipEndsAtMs: 0,
      durationH: detail.meta.durationH,
      simHour: tel.simHour,
      progressPct: round(Math.min(100, (tel.simHour / detail.meta.durationH) * 100), 1),
      liveTiterGL: tel.liveTiterGL,
      liveTempC: tel.liveTempC,
      livePh: tel.livePh,
      liveDoMgL: tel.liveDoMgL,
      liveVolumeL: tel.liveVolumeL,
      liveAeration: tel.liveAeration,
      liveSugarFeed: tel.liveSugarFeed,
      liveT2: tel.liveT2,
      liveSpe: tel.liveSpe,
      severity: 'alarm',
      activeFaultLabel: scenario.label,
      lastSyncedAtMs: nowMs,
    };

    const alarmDoc = {
      alarmId: `ALM-${runId}-LIVE`,
      reactorId,
      runId,
      liveBatchId,
      batchCode: newBatchCode,
      simHour: tel.simHour,
      severity: 'alarm',
      message: `${scenario.label} (Simulated by ${operator.name}) — T²=${tel.liveT2}, SPE=${tel.liveSpe}`,
      primaryDriver: detail.meta.contributors[0]?.label ?? 'Process Sensor',
      createdAtMs: nowMs,
      acknowledged: false,
      acknowledgedByUid: '',
      acknowledgedByName: '',
      acknowledgedAtMs: 0,
      ackNote: '',
    };

    const nextReactors = state.reactors.map((r) => (r.reactorId === reactorId ? updatedReactor : r));
    memoryPlantBatches = state.plantBatches;
    const { schedule: aligned } = alignAndFillSchedule(nextReactors, state.schedule, nowMs);

    if (state.storageMode === 'firestore' && db) {
      const wb = db.batch();
      wb.set(db.collection('plant_reactors').doc(reactorId), updatedReactor);
      wb.set(db.collection('plant_batches').doc(newBatchCode), detail);
      wb.set(db.collection('plant_alarms').doc(alarmDoc.alarmId), alarmDoc);
      for (const s of aligned) wb.set(db.collection('plant_schedule').doc(s.slotId), s);
      await wb.commit();
    } else {
      memoryReactors = nextReactors;
      memoryAlarms = [alarmDoc, ...state.alarms].slice(0, 40);
      memorySchedule = aligned;
    }

    return syncPlantState(false);
  }

  async function restoreReactor({ reactorId, mode }) {
    if (!/^R-201[A-D]$/.test(reactorId)) throw new Error('Invalid reactor ID');
    const nowMs = Date.now();
    const state = await readStateFromStore(nowMs);
    const existing = state.reactors.find((r) => r.reactorId === reactorId);
    if (!existing) throw new Error('Reactor not found');

    let updatedReactor;
    let createdDetail = null;

    if (mode === 'cip') {
      const cipEnd = nowMs + CIP_DURATION_H * HOUR_MS;
      const nextSlot = state.schedule
        .filter((s) => s.reactorId === reactorId && s.status === 'SCHEDULED')
        .sort((a, b) => a.sequenceOrder - b.sequenceOrder)[0];
      const upcomingBatchId =
        nextSlot?.liveBatchId ||
        formatUniqueBatchId(reactorId, getNextAvailableBatchId(state.schedule.map((s) => s.batchId)), cipEnd);
      const stepInfo = resolveStepStatus('CIP_SIP', 0, existing.durationH, existing.processInputs?.stepPlan);
      updatedReactor = {
        ...existing,
        lifecycleState: 'CIP_SIP',
        phase: stepInfo.phaseLabel,
        currentStep: stepInfo.currentStep,
        stepTimeline: stepInfo.stepTimeline,
        cipEndsAtMs: cipEnd,
        nextBatchId: upcomingBatchId,
        severity: 'normal',
        activeFaultLabel: `Manual CIP/SIP Turnaround · Next: ${upcomingBatchId}`,
        lastSyncedAtMs: nowMs,
      };
    } else {
      const goldenCode = 'B075';
      const tplMeta = historicalByCode.get(goldenCode);
      const newBatchId = getNextAvailableBatchId(state.schedule.map((s) => s.batchId));
      const newBatchCode = formatBatchCode(newBatchId);
      const simHour = 96.0;
      const startedAtMs = Math.round(nowMs - simHour * HOUR_MS);
      const liveBatchId = formatUniqueBatchId(reactorId, newBatchId, startedAtMs);
      const inputs = buildSimulatedProcessInputs({
        reactorId,
        batchId: newBatchId,
        startedAtMs,
        controlStrategy: 'Raman PAT / APC',
        templateBatchCode: goldenCode,
        overrides: { plannedDurationH: tplMeta.durationH },
      });
      createdDetail = synthesizeBatchDetail({
        batchId: newBatchId,
        batchCode: newBatchCode,
        liveBatchId,
        reactorId,
        startedAtMs,
        isLiveRunning: true,
        processInputs: inputs,
      });
      state.plantBatches.set(newBatchCode, createdDetail);

      const tel = interpolateAtHour(createdDetail, simHour, reactorId, nowMs);
      const stepInfo = resolveStepStatus('RUNNING', tel.simHour, createdDetail.meta.durationH, inputs.stepPlan);
      updatedReactor = {
        ...existing,
        runNumber: newBatchId,
        batchId: newBatchId,
        runId: `${reactorId}-RUN-${newBatchId}`,
        liveBatchId,
        nextBatchId: '',
        batchCode: newBatchCode,
        templateBatchCode: goldenCode,
        controlMode: 'Raman PAT / APC',
        processInputs: inputs,
        lifecycleState: 'RUNNING',
        phase: stepInfo.phaseLabel,
        currentStep: stepInfo.currentStep,
        stepTimeline: stepInfo.stepTimeline,
        startedAtMs,
        cipEndsAtMs: 0,
        durationH: createdDetail.meta.durationH,
        simHour: tel.simHour,
        progressPct: round((tel.simHour / createdDetail.meta.durationH) * 100, 1),
        liveTiterGL: tel.liveTiterGL,
        liveTempC: tel.liveTempC,
        livePh: tel.livePh,
        liveDoMgL: tel.liveDoMgL,
        liveVolumeL: tel.liveVolumeL,
        liveAeration: tel.liveAeration,
        liveSugarFeed: tel.liveSugarFeed,
        liveT2: tel.liveT2,
        liveSpe: tel.liveSpe,
        severity: 'normal',
        activeFaultLabel: 'Nominal Operation (Raman PAT Restored)',
        lastSyncedAtMs: nowMs,
      };
    }

    const nextReactors = state.reactors.map((r) => (r.reactorId === reactorId ? updatedReactor : r));
    memoryPlantBatches = state.plantBatches;
    const { schedule: aligned } = alignAndFillSchedule(nextReactors, state.schedule, nowMs);

    if (state.storageMode === 'firestore' && db) {
      const wb = db.batch();
      wb.set(db.collection('plant_reactors').doc(reactorId), updatedReactor);
      if (createdDetail) {
        wb.set(db.collection('plant_batches').doc(createdDetail.meta.batchCode), createdDetail);
      }
      for (const s of aligned) wb.set(db.collection('plant_schedule').doc(s.slotId), s);
      await wb.commit();
    } else {
      memoryReactors = nextReactors;
      memorySchedule = aligned;
    }

    return syncPlantState(false);
  }

  async function acknowledgeAlarm({ alarmId, note, operator }) {
    const cleanId = String(alarmId || '').trim();
    if (!cleanId || cleanId.length > 80) throw new Error('Invalid alarm ID');
    const cleanNote = String(note || 'Acknowledged by operator').trim().slice(0, 300);
    const nowMs = Date.now();

    if (firestoreEnabled && db) {
      const ref = db.collection('plant_alarms').doc(cleanId);
      const snap = await ref.get();
      if (!snap.exists) throw new Error('Alarm not found');
      await ref.update({
        acknowledged: true,
        acknowledgedByUid: operator.uid,
        acknowledgedByName: operator.name,
        acknowledgedAtMs: nowMs,
        ackNote: cleanNote,
      });
    } else {
      memoryAlarms = memoryAlarms.map((a) =>
        a.alarmId === cleanId
          ? {
              ...a,
              acknowledged: true,
              acknowledgedByUid: operator.uid,
              acknowledgedByName: operator.name,
              acknowledgedAtMs: nowMs,
              ackNote: cleanNote,
            }
          : a
      );
    }

    return syncPlantState(false);
  }

  return {
    syncPlantState,
    getExtendedOverview,
    getBatchDetail,
    getScheduleSnapshot,
    updateScheduleSlot,
    startNextScheduledBatch,
    injectFault,
    restoreReactor,
    acknowledgeAlarm,
  };
}
