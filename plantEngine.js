import fs from 'node:fs';
import path from 'node:path';

const HOUR_MS = 3_600_000;
const CIP_DURATION_H = 12; // Real-world 12-hour Clean-in-Place & Steam-in-Place turnaround
const CHECKPOINT_INTERVAL_MS = 60_000; // Persist live telemetry snapshot at most once per minute

const REACTOR_LINES = [
  {
    reactorId: 'R-201A',
    lineName: 'Production Line A',
    controlMode: 'Raman PAT / APC',
    pool: ['B068', 'B072', 'B079', 'B083', 'B088', 'B064', 'B071', 'B085'],
    initialBatch: 'B068',
    initialElapsedH: 46.5, // Phase II · Growth
  },
  {
    reactorId: 'R-201B',
    lineName: 'Production Line B',
    controlMode: 'Raman PAT / APC',
    pool: ['B075', 'B081', 'B066', 'B077', 'B089', 'B062', 'B074', 'B086'],
    initialBatch: 'B075',
    initialElapsedH: 148.2, // Phase III · Peak Golden Synthesis
  },
  {
    reactorId: 'R-201C',
    lineName: 'Legacy Line C',
    controlMode: 'Operator / Recipe',
    pool: ['B042', 'B018', 'B051', 'B012', 'B039', 'B024', 'B055', 'B009'],
    initialBatch: 'B042',
    initialElapsedH: 206.4, // Phase IV · Approaching Harvest
  },
  {
    reactorId: 'R-201D',
    lineName: 'Reliability Line D',
    controlMode: 'Mixed + Fault Stress',
    pool: ['B092', 'B076', 'B093', 'B082', 'B099', 'B070', 'B091', 'B084'],
    initialBatch: 'B092',
    initialElapsedH: 152.0, // Phase III · Active pH Excursion Window (80-160h)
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

function getPhaseForHour(h) {
  if (h < 24) return 'Phase I · Inoculation';
  if (h < 72) return 'Phase II · Growth';
  if (h < 190) return 'Phase III · Production';
  return 'Phase IV · Harvest';
}

/**
 * Generates a globally unique cGMP-style Batch / Lot ID for every new run:
 * e.g., BV-2612-A0104 (Plant BV · YYMM start · Reactor Line A-D · 4-digit sequence).
 */
function formatUniqueBatchId(reactorId, runNumber, startedAtMs) {
  const d = new Date(startedAtMs || Date.now());
  const yy = String(d.getUTCFullYear()).slice(-2);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const line = String(reactorId || 'R-201A').slice(-1).toUpperCase();
  const seq = String(Math.max(1, Number(runNumber) || 1)).padStart(4, '0');
  return `BV-${yy}${mm}-${line}${seq}`;
}

function parseRunNumberFromRunId(runId, fallback = 104) {
  const m = String(runId || '').match(/RUN-(\d+)/i);
  return m ? Number(m[1]) : fallback;
}

function lerp(a, b, t) {
  if (a === null || a === undefined) return b ?? 0;
  if (b === null || b === undefined) return a ?? 0;
  return a + (b - a) * t;
}

function round(val, digits = 2) {
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

/**
 * Deterministic tiny SCADA sensor micro-jitter based on wall-clock seconds so
 * live dashboards visibly breathe every 5 seconds without distorting IndPenSim physics.
 */
function microJitter(seedStr, nowMs, amp) {
  let h = 0;
  for (let i = 0; i < seedStr.length; i++) {
    h = (h * 31 + seedStr.charCodeAt(i)) & 0xffff;
  }
  const sec = Math.floor(nowMs / 5000);
  return Math.sin(sec * 0.73 + h) * amp;
}

export function createPlantEngine({ db, loadBatch, overviewData, envelopeData }) {
  const mspcLimits = overviewData.mspcLimits;
  const batchesByCode = new Map(overviewData.batches.map((b) => [b.batchCode, b]));
  const goldenEnv = envelopeData.ramanPat;

  // Fallback in-memory mirror if running locally without GCP ADC
  let memoryReactors = null;
  let memoryCompleted = [];
  let memoryAlarms = [];
  let firestoreEnabled = Boolean(db);
  let lastWriteCheckMs = 0;

  function interpolateAtHour(batchDetail, simHour, reactorId, nowMs) {
    const series = batchDetail.series;
    if (!series || series.length === 0) return null;

    const clamped = Math.max(0, Math.min(simHour, series[series.length - 1].timeH));
    let idx = 0;
    while (idx < series.length - 2 && series[idx + 1].timeH < clamped) {
      idx++;
    }
    const p0 = series[idx];
    const p1 = series[Math.min(idx + 1, series.length - 1)];
    const span = Math.max(p1.timeH - p0.timeH, 0.001);
    const frac = Math.max(0, Math.min(1, (clamped - p0.timeH) / span));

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

    // Compare against closest Golden Envelope slice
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
      phase: getPhaseForHour(clamped),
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

  function buildInitialSeed(nowMs) {
    const reactors = [];
    const completed = [];
    const alarms = [];

    for (const line of REACTOR_LINES) {
      const batchMeta = batchesByCode.get(line.initialBatch);
      const batchDetail = loadBatch(line.initialBatch);
      const startedAtMs = Math.round(nowMs - line.initialElapsedH * HOUR_MS);
      const runNumber = 104;
      const runId = `${line.reactorId}-RUN-${runNumber}`;
      const liveBatchId = formatUniqueBatchId(line.reactorId, runNumber, startedAtMs);
      const telemetry = interpolateAtHour(batchDetail, line.initialElapsedH, line.reactorId, nowMs);

      const reactorDoc = {
        reactorId: line.reactorId,
        lineName: line.lineName,
        controlMode: line.controlMode,
        runNumber,
        runId,
        liveBatchId,
        nextBatchId: '',
        batchCode: line.initialBatch,
        lifecycleState: telemetry.severity === 'alarm' ? 'ALARM' : 'RUNNING',
        phase: telemetry.phase,
        startedAtMs,
        cipEndsAtMs: 0,
        durationH: batchMeta.durationH,
        simHour: telemetry.simHour,
        progressPct: round(Math.min(100, (telemetry.simHour / batchMeta.durationH) * 100), 1),
        liveTiterGL: telemetry.liveTiterGL,
        liveTempC: telemetry.liveTempC,
        livePh: telemetry.livePh,
        liveDoMgL: telemetry.liveDoMgL,
        liveVolumeL: telemetry.liveVolumeL,
        liveAeration: telemetry.liveAeration,
        liveSugarFeed: telemetry.liveSugarFeed,
        liveT2: telemetry.liveT2,
        liveSpe: telemetry.liveSpe,
        severity: telemetry.severity,
        activeFaultLabel:
          telemetry.severity === 'alarm'
            ? batchMeta.diagnosticLabel
            : telemetry.severity === 'warn'
            ? 'Minor ±2σ Process Drift'
            : 'Nominal Operation',
        lastSyncedAtMs: nowMs,
      };
      reactors.push(reactorDoc);

      // Seed active alarm if currently in alarm state
      if (telemetry.severity === 'alarm') {
        const topDriver = batchMeta.contributors[0]?.label ?? 'Process Parameter';
        alarms.push({
          alarmId: `ALM-${runId}-${Math.floor(telemetry.simHour)}`,
          reactorId: line.reactorId,
          runId,
          liveBatchId,
          batchCode: line.initialBatch,
          simHour: telemetry.simHour,
          severity: 'alarm',
          message: `${batchMeta.diagnosticLabel} — T²=${telemetry.liveT2}, SPE=${telemetry.liveSpe}`,
          primaryDriver: topDriver,
          createdAtMs: nowMs - 25 * 60_000,
          acknowledged: false,
          acknowledgedByUid: '',
          acknowledgedByName: '',
          acknowledgedAtMs: 0,
          ackNote: '',
        });
      }

      // Seed 2 prior completed real-cadence runs per reactor leading right up to current run
      let cursorEndMs = startedAtMs - CIP_DURATION_H * HOUR_MS;
      for (let prev = 1; prev <= 2; prev++) {
        const prevCode = line.pool[prev % line.pool.length];
        const prevMeta = batchesByCode.get(prevCode);
        const prevStartMs = Math.round(cursorEndMs - prevMeta.durationH * HOUR_MS);
        const prevRunNum = runNumber - prev;
        const prevRunId = `${line.reactorId}-RUN-${prevRunNum}`;
        const prevBatchId = formatUniqueBatchId(line.reactorId, prevRunNum, prevStartMs);
        completed.push({
          runId: prevRunId,
          liveBatchId: prevBatchId,
          reactorId: line.reactorId,
          batchCode: prevCode,
          controlStrategy: prevMeta.controlStrategy,
          startedAtMs: prevStartMs,
          completedAtMs: cursorEndMs,
          durationH: prevMeta.durationH,
          finalTiterGL: prevMeta.finalTiterGL,
          totalPenicillinKg: prevMeta.totalPenicillinKg,
          maxT2: prevMeta.maxT2,
          maxSpe: prevMeta.maxSpe,
          status: prevMeta.status,
          diagnosticLabel: prevMeta.diagnosticLabel,
        });
        if (prevMeta.status === 'Deviation') {
          alarms.push({
            alarmId: `ALM-${prevRunId}-HIST`,
            reactorId: line.reactorId,
            runId: prevRunId,
            liveBatchId: prevBatchId,
            batchCode: prevCode,
            simHour: prevMeta.peakAnomalyTimeH ?? 90,
            severity: 'alarm',
            message: `${prevMeta.diagnosticLabel} — Final Titer ${prevMeta.finalTiterGL.toFixed(1)} g/L`,
            primaryDriver: prevMeta.contributors[0]?.label ?? 'Process Sensor',
            createdAtMs: Math.round(prevStartMs + (prevMeta.peakAnomalyTimeH ?? 90) * HOUR_MS),
            acknowledged: true,
            acknowledgedByUid: 'system-seed',
            acknowledgedByName: 'Shift Lead (Handover)',
            acknowledgedAtMs: Math.round(prevStartMs + ((prevMeta.peakAnomalyTimeH ?? 90) + 1) * HOUR_MS),
            ackNote: 'Lot routed to QA MRB review; equipment loop inspected during CIP/SIP turnaround.',
          });
        }
        cursorEndMs = prevStartMs - CIP_DURATION_H * HOUR_MS;
      }
    }

    return { reactors, completed, alarms };
  }

  async function readStateFromStore(nowMs) {
    if (firestoreEnabled && db) {
      try {
        const [rSnap, cSnap, aSnap] = await Promise.all([
          db.collection('plant_reactors').get(),
          db.collection('completed_batches').orderBy('completedAtMs', 'desc').limit(30).get(),
          db.collection('plant_alarms').orderBy('createdAtMs', 'desc').limit(30).get(),
        ]);

        if (rSnap.empty) {
          const seed = buildInitialSeed(nowMs);
          const batch = db.batch();
          for (const r of seed.reactors) {
            batch.set(db.collection('plant_reactors').doc(r.reactorId), r);
          }
          for (const c of seed.completed) {
            batch.set(db.collection('completed_batches').doc(c.runId), c);
          }
          for (const a of seed.alarms) {
            batch.set(db.collection('plant_alarms').doc(a.alarmId), a);
          }
          await batch.commit();
          return {
            reactors: seed.reactors,
            completed: seed.completed.sort((x, y) => y.completedAtMs - x.completedAtMs),
            alarms: seed.alarms.sort((x, y) => y.createdAtMs - x.createdAtMs),
            storageMode: 'firestore',
          };
        }

        return {
          reactors: rSnap.docs.map((d) => d.data()).sort((a, b) => a.reactorId.localeCompare(b.reactorId)),
          completed: cSnap.docs.map((d) => d.data()),
          alarms: aSnap.docs.map((d) => d.data()),
          storageMode: 'firestore',
        };
      } catch (err) {
        console.warn('Firestore unavailable, using local fallback:', err.message);
        if (!process.env.K_SERVICE) {
          firestoreEnabled = false;
        } else {
          throw err;
        }
      }
    }

    // Local dev fallback when ADC is absent
    if (!memoryReactors) {
      const seed = buildInitialSeed(nowMs);
      memoryReactors = seed.reactors;
      memoryCompleted = seed.completed.sort((x, y) => y.completedAtMs - x.completedAtMs);
      memoryAlarms = seed.alarms.sort((x, y) => y.createdAtMs - x.createdAtMs);
    }
    return {
      reactors: memoryReactors,
      completed: memoryCompleted,
      alarms: memoryAlarms,
      storageMode: 'memory',
    };
  }

  /**
   * Deterministic 24/7 wall-clock catch-up tick (1x real-world industrial cadence).
   * Advances finished batches into CIP/SIP -> next scheduled run and archives completions.
   */
  async function syncPlantState(forcePersist = false) {
    const nowMs = Date.now();
    const state = await readStateFromStore(nowMs);
    const shouldCheckpoint = forcePersist || nowMs - lastWriteCheckMs >= CHECKPOINT_INTERVAL_MS;

    const newCompleted = [];
    const newAlarms = [];
    const updatedReactors = [];
    let stateMutated = false;

    for (const r of state.reactors) {
      const lineCfg = REACTOR_LINES.find((l) => l.reactorId === r.reactorId) ?? REACTOR_LINES[0];
      let cur = { ...r };
      if (!cur.liveBatchId) {
        cur.liveBatchId = formatUniqueBatchId(cur.reactorId, cur.runNumber, cur.startedAtMs);
        stateMutated = true;
      }
      if (cur.nextBatchId === undefined) {
        cur.nextBatchId = '';
      }
      let safetyLoops = 0;

      while (safetyLoops < 10) {
        safetyLoops++;
        if (cur.lifecycleState === 'CIP_SIP') {
          const nextRunNum = (cur.runNumber || 100) + 1;
          const upcomingBatchId = formatUniqueBatchId(cur.reactorId, nextRunNum, cur.cipEndsAtMs || nowMs);
          if (nowMs >= cur.cipEndsAtMs) {
            // Start next scheduled batch seamlessly at cipEndsAtMs with a brand-new unique Batch ID
            const nextCode = lineCfg.pool[nextRunNum % lineCfg.pool.length];
            const nextMeta = batchesByCode.get(nextCode);
            cur = {
              ...cur,
              runNumber: nextRunNum,
              runId: `${cur.reactorId}-RUN-${nextRunNum}`,
              liveBatchId: upcomingBatchId,
              nextBatchId: '',
              batchCode: nextCode,
              lifecycleState: 'RUNNING',
              startedAtMs: cur.cipEndsAtMs,
              cipEndsAtMs: 0,
              durationH: nextMeta.durationH,
              activeFaultLabel: 'Nominal Operation',
            };
            stateMutated = true;
            continue;
          }
          // Still in CIP/SIP turnaround
          const remainingH = Math.max(0, (cur.cipEndsAtMs - nowMs) / HOUR_MS);
          const cipElapsedH = Math.max(0, CIP_DURATION_H - remainingH);
          cur = {
            ...cur,
            nextBatchId: upcomingBatchId,
            phase: 'CIP / SIP Turnaround',
            simHour: round(cipElapsedH, 2),
            progressPct: round(Math.min(100, (cipElapsedH / CIP_DURATION_H) * 100), 1),
            liveTiterGL: 0,
            liveTempC: 121.1, // Steam-in-Place sterilization temperature!
            livePh: 7.0,
            liveDoMgL: 0,
            liveVolumeL: 0,
            liveAeration: 0,
            liveSugarFeed: 0,
            liveT2: 0,
            liveSpe: 0,
            severity: 'normal',
            activeFaultLabel: `Sterilization & Turnaround · Next: ${upcomingBatchId} (${remainingH.toFixed(1)}h)`,
            lastSyncedAtMs: nowMs,
          };
          break;
        }

        // Running batch — check elapsed wall-clock hours at 1x real cadence
        const elapsedH = Math.max(0, (nowMs - cur.startedAtMs) / HOUR_MS);
        const batchMeta = batchesByCode.get(cur.batchCode);
        const batchDetail = loadBatch(cur.batchCode);

        if (elapsedH >= batchMeta.durationH) {
          // Batch completed while idle or running! Archive it into historian with its unique Batch ID
          const completedAtMs = Math.round(cur.startedAtMs + batchMeta.durationH * HOUR_MS);
          const archived = {
            runId: cur.runId,
            liveBatchId: cur.liveBatchId || formatUniqueBatchId(cur.reactorId, cur.runNumber, cur.startedAtMs),
            reactorId: cur.reactorId,
            batchCode: cur.batchCode,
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
          };
          newCompleted.push(archived);
          cur = {
            ...cur,
            lifecycleState: 'CIP_SIP',
            cipEndsAtMs: completedAtMs + CIP_DURATION_H * HOUR_MS,
            nextBatchId: formatUniqueBatchId(
              cur.reactorId,
              (cur.runNumber || 100) + 1,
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
        const alarmId = `ALM-${cur.runId}-LIVE`;
        const alreadyLogged = state.alarms.some((a) => a.alarmId === alarmId);

        if (tel.severity === 'alarm' && !alreadyLogged) {
          const topDriver = batchMeta.contributors[0]?.label ?? 'Process Parameter';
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
          nextBatchId: '',
          lifecycleState: nextLifecycle,
          phase: tel.phase,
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

    // Backfill liveBatchId on any pre-existing completed batches or alarms read from Firestore
    const backfilledCompleted = state.completed.map((c) => {
      if (c.liveBatchId) return c;
      const runNum = parseRunNumberFromRunId(c.runId, 102);
      return { ...c, liveBatchId: formatUniqueBatchId(c.reactorId, runNum, c.startedAtMs) };
    });
    const backfilledAlarms = state.alarms.map((a) => {
      if (a.liveBatchId) return a;
      const runNum = parseRunNumberFromRunId(a.runId, 104);
      return { ...a, liveBatchId: formatUniqueBatchId(a.reactorId, runNum, a.createdAtMs) };
    });
    const hadMissingIds =
      state.completed.some((c) => !c.liveBatchId) || state.alarms.some((a) => !a.liveBatchId);

    // Persist changes to Firestore (or local memory fallback) respecting write budget
    if (stateMutated || shouldCheckpoint || hadMissingIds) {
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
        if (hadMissingIds) {
          for (const c of backfilledCompleted) {
            wb.set(db.collection('completed_batches').doc(c.runId), c, { merge: true });
          }
          for (const a of backfilledAlarms) {
            wb.set(db.collection('plant_alarms').doc(a.alarmId), a, { merge: true });
          }
        }
        await wb.commit();
      } else {
        memoryReactors = updatedReactors;
        memoryCompleted = [...newCompleted, ...backfilledCompleted].slice(0, 30);
        memoryAlarms = [...newAlarms, ...backfilledAlarms].slice(0, 30);
      }
    }

    const mergedCompleted = [...newCompleted, ...backfilledCompleted]
      .sort((a, b) => b.completedAtMs - a.completedAtMs)
      .slice(0, 30);
    const mergedAlarms = [...newAlarms, ...backfilledAlarms]
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 30);

    // Enrich reactors with recent trajectory tail (last 48 sim hours) for live sparklines
    const enrichedReactors = updatedReactors.map((r) => {
      if (r.lifecycleState === 'CIP_SIP') {
        return { ...r, recentTrend: [] };
      }
      const detail = loadBatch(r.batchCode);
      const pts = detail.series
        .filter((p) => p.timeH <= r.simHour && p.timeH >= Math.max(0, r.simHour - 48))
        .map((p) => ({
          timeH: p.timeH,
          penicillin: p.penicillin,
          tempC: p.tempC,
          ph: p.ph,
          do2: p.do2,
          t2: p.t2,
        }));
      return { ...r, recentTrend: pts };
    });

    const totalYieldKg = mergedCompleted.reduce((acc, b) => acc + (b.totalPenicillinKg || 0), 0);
    const inSpecCount = mergedCompleted.filter((b) => b.finalTiterGL >= 20.0).length;
    const unackedAlarms = mergedAlarms.filter((a) => !a.acknowledged).length;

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
        rollingRftPct:
          mergedCompleted.length > 0 ? round((inSpecCount / mergedCompleted.length) * 100, 1) : 100,
        cumulativeYieldKg: Math.round(totalYieldKg),
      },
      reactors: enrichedReactors,
      completedBatches: mergedCompleted,
      alarms: mergedAlarms,
      faultScenarios: Object.entries(FAULT_SCENARIOS).map(([key, val]) => ({
        key,
        ...val,
      })),
    };
  }

  async function injectFault({ reactorId, scenarioKey, operator }) {
    const scenario = FAULT_SCENARIOS[scenarioKey];
    if (!scenario) throw new Error('Invalid fault scenario');
    if (!/^R-201[A-D]$/.test(reactorId)) throw new Error('Invalid reactor ID');

    const nowMs = Date.now();
    const state = await readStateFromStore(nowMs);
    const existing = state.reactors.find((r) => r.reactorId === reactorId);
    if (!existing) throw new Error('Reactor not found');

    const batchMeta = batchesByCode.get(scenario.batchCode);
    const batchDetail = loadBatch(scenario.batchCode);
    const nextRunNum = (existing.runNumber || 100) + 1;
    const runId = `${reactorId}-RUN-${nextRunNum}`;
    const startedAtMs = Math.round(nowMs - scenario.simHour * HOUR_MS);
    const liveBatchId = formatUniqueBatchId(reactorId, nextRunNum, startedAtMs);
    const tel = interpolateAtHour(batchDetail, scenario.simHour, reactorId, nowMs);

    const updatedReactor = {
      ...existing,
      runNumber: nextRunNum,
      runId,
      liveBatchId,
      nextBatchId: '',
      batchCode: scenario.batchCode,
      lifecycleState: 'ALARM',
      phase: tel.phase,
      startedAtMs,
      cipEndsAtMs: 0,
      durationH: batchMeta.durationH,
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
      severity: 'alarm',
      activeFaultLabel: scenario.label,
      lastSyncedAtMs: nowMs,
    };

    const alarmDoc = {
      alarmId: `ALM-${runId}-LIVE`,
      reactorId,
      runId,
      liveBatchId,
      batchCode: scenario.batchCode,
      simHour: tel.simHour,
      severity: 'alarm',
      message: `${scenario.label} (Simulated by ${operator.name}) — T²=${tel.liveT2}, SPE=${tel.liveSpe}`,
      primaryDriver: batchMeta.contributors[0]?.label ?? 'Process Sensor',
      createdAtMs: nowMs,
      acknowledged: false,
      acknowledgedByUid: '',
      acknowledgedByName: '',
      acknowledgedAtMs: 0,
      ackNote: '',
    };

    if (state.storageMode === 'firestore' && db) {
      const wb = db.batch();
      wb.set(db.collection('plant_reactors').doc(reactorId), updatedReactor);
      wb.set(db.collection('plant_alarms').doc(alarmDoc.alarmId), alarmDoc);
      await wb.commit();
    } else {
      memoryReactors = state.reactors.map((r) => (r.reactorId === reactorId ? updatedReactor : r));
      memoryAlarms = [alarmDoc, ...state.alarms].slice(0, 30);
    }

    return syncPlantState(false);
  }

  async function restoreReactor({ reactorId, mode }) {
    if (!/^R-201[A-D]$/.test(reactorId)) throw new Error('Invalid reactor ID');
    const nowMs = Date.now();
    const state = await readStateFromStore(nowMs);
    const existing = state.reactors.find((r) => r.reactorId === reactorId);
    if (!existing) throw new Error('Reactor not found');

    const nextRunNum = (existing.runNumber || 100) + 1;
    let updatedReactor;

    if (mode === 'cip') {
      const cipEnd = nowMs + CIP_DURATION_H * HOUR_MS;
      const upcomingBatchId = formatUniqueBatchId(reactorId, nextRunNum, cipEnd);
      updatedReactor = {
        ...existing,
        lifecycleState: 'CIP_SIP',
        phase: 'CIP / SIP Turnaround',
        cipEndsAtMs: cipEnd,
        nextBatchId: upcomingBatchId,
        severity: 'normal',
        activeFaultLabel: `Manual CIP/SIP Turnaround · Next: ${upcomingBatchId}`,
        lastSyncedAtMs: nowMs,
      };
    } else {
      const goldenCode = 'B075';
      const batchMeta = batchesByCode.get(goldenCode);
      const batchDetail = loadBatch(goldenCode);
      const simHour = 96.0;
      const startedAtMs = Math.round(nowMs - simHour * HOUR_MS);
      const liveBatchId = formatUniqueBatchId(reactorId, nextRunNum, startedAtMs);
      const tel = interpolateAtHour(batchDetail, simHour, reactorId, nowMs);
      updatedReactor = {
        ...existing,
        runNumber: nextRunNum,
        runId: `${reactorId}-RUN-${nextRunNum}`,
        liveBatchId,
        nextBatchId: '',
        batchCode: goldenCode,
        lifecycleState: 'RUNNING',
        phase: tel.phase,
        startedAtMs,
        cipEndsAtMs: 0,
        durationH: batchMeta.durationH,
        simHour: tel.simHour,
        progressPct: round((tel.simHour / batchMeta.durationH) * 100, 1),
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

    if (state.storageMode === 'firestore' && db) {
      await db.collection('plant_reactors').doc(reactorId).set(updatedReactor);
    } else {
      memoryReactors = state.reactors.map((r) => (r.reactorId === reactorId ? updatedReactor : r));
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
    injectFault,
    restoreReactor,
    acknowledgeAlarm,
  };
}
