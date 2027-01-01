import express from 'express';
import compression from 'compression';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, applicationDefault, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { createPlantEngine } from './plantEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(compression());
app.use(express.json({ limit: '100kb' }));

const DATA_DIR = path.join(__dirname, 'data', 'processed');
const BATCHES_DIR = path.join(DATA_DIR, 'batches');
const DIST_DIR = path.join(__dirname, 'dist');
const FIREBASE_CFG_PATH = path.join(__dirname, 'firebase-applet-config.json');

// Load summary & envelope once into memory
const overviewData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'cpv_overview.json'), 'utf-8'));
const envelopeData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'golden_envelope.json'), 'utf-8'));
const firebaseConfig = fs.existsSync(FIREBASE_CFG_PATH)
  ? JSON.parse(fs.readFileSync(FIREBASE_CFG_PATH, 'utf-8'))
  : null;

// Initialize Firebase Admin SDK (uses native Cloud Run ADC; verifies ID tokens cryptographically)
let adminDb = null;
let adminAuth = null;

if (firebaseConfig?.projectId && firebaseConfig?.firestoreDatabaseId) {
  try {
    const adminApp =
      getApps().length > 0
        ? getApps()[0]
        : initializeApp({
            credential: applicationDefault(),
            projectId: firebaseConfig.projectId,
          });
    adminDb = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);
    adminAuth = getAuth(adminApp);
  } catch (err) {
    console.warn('Firebase Admin init warning:', err.message);
  }
}

// Cache individual batch telemetry files on demand
const batchCache = new Map();

function loadBatch(code) {
  const normalized = String(code || '').toUpperCase().trim();
  if (!/^B(0\d\d|100)$/.test(normalized)) {
    return null;
  }
  if (batchCache.has(normalized)) {
    return batchCache.get(normalized);
  }
  const fpath = path.join(BATCHES_DIR, `${normalized}.json`);
  if (!fs.existsSync(fpath)) {
    return null;
  }
  const parsed = JSON.parse(fs.readFileSync(fpath, 'utf-8'));
  batchCache.set(normalized, parsed);
  return parsed;
}

const plantEngine = createPlantEngine({
  db: adminDb,
  loadBatch,
  overviewData,
  envelopeData,
});

// Middleware: cryptographically verify Firebase ID token on operator mutating endpoints
async function requireOperatorAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Sign in with Google first.' });
  }
  if (!adminAuth) {
    return res.status(503).json({ error: 'Authentication verification service unavailable.' });
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const displayName =
      typeof decoded.name === 'string' && decoded.name.trim()
        ? decoded.name.trim().slice(0, 60)
        : 'Authorized Operator';
    req.operator = {
      uid: decoded.uid,
      name: displayName,
    };
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired sign-in token. Please sign in again.' });
  }
}

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    batchesLoaded: overviewData.batches.length,
    dataset: overviewData.dataset.name,
    firestoreDatabaseId: firebaseConfig?.firestoreDatabaseId ?? null,
  });
});

app.get('/api/overview', async (_req, res) => {
  try {
    const extended = await plantEngine.getExtendedOverview();
    return res.json(extended);
  } catch (err) {
    console.error('Error building extended overview:', err);
    return res.json(overviewData);
  }
});

app.get('/api/envelope', (_req, res) => {
  res.json(envelopeData);
});

app.get('/api/batches/:code', async (req, res) => {
  try {
    const batch = await plantEngine.getBatchDetail(req.params.code);
    if (!batch) {
      return res.status(404).json({ error: `Batch ${req.params.code} not found` });
    }
    return res.json(batch);
  } catch (err) {
    console.error('Error fetching batch detail:', err);
    return res.status(500).json({ error: 'Unable to load batch telemetry' });
  }
});

// 24/7 Live Plant Control Room API (public read-only telemetry synced with Cloud Firestore)
app.get('/api/plant/live', async (_req, res) => {
  try {
    const live = await plantEngine.syncPlantState(false);
    return res.json(live);
  } catch (err) {
    console.error('Error syncing live plant state:', err);
    return res.status(500).json({ error: 'Failed to sync live plant telemetry' });
  }
});

// Upcoming 4-Bioreactor Manufacturing Schedule & Process Step Analysis API
app.get('/api/plant/schedule', async (_req, res) => {
  try {
    const sched = await plantEngine.getScheduleSnapshot();
    return res.json(sched);
  } catch (err) {
    console.error('Error loading manufacturing schedule:', err);
    return res.status(500).json({ error: 'Failed to load manufacturing schedule' });
  }
});

// Authenticated Operator Action: Customize Simulated Process Inputs for an Upcoming Scheduled Batch
app.post('/api/plant/schedule/:slotId', requireOperatorAuth, async (req, res) => {
  try {
    const updated = await plantEngine.updateScheduleSlot({
      slotId: req.params.slotId,
      reactorId: req.body?.reactorId,
      overrides: req.body?.processInputs ?? req.body ?? {},
      operator: req.operator,
    });
    return res.json(updated);
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Unable to update scheduled batch inputs' });
  }
});

// Authenticated Operator Action: Archive Current Run & Initiate Next Scheduled Back-to-Back Batch
app.post('/api/plant/reactors/:reactorId/start-next', requireOperatorAuth, async (req, res) => {
  try {
    const updated = await plantEngine.startNextScheduledBatch({
      reactorId: req.params.reactorId,
    });
    return res.json(updated);
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Unable to initiate next scheduled batch' });
  }
});

// Authenticated Operator Action: Acknowledge Alarm
app.post('/api/plant/alarms/:alarmId/acknowledge', requireOperatorAuth, async (req, res) => {
  try {
    const updated = await plantEngine.acknowledgeAlarm({
      alarmId: req.params.alarmId,
      note: req.body?.note,
      operator: req.operator,
    });
    return res.json(updated);
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Unable to acknowledge alarm' });
  }
});

// Authenticated Operator Action: Inject Live Fault Scenario (Portfolio Demo Control)
app.post('/api/plant/reactors/:reactorId/inject-fault', requireOperatorAuth, async (req, res) => {
  try {
    const updated = await plantEngine.injectFault({
      reactorId: req.params.reactorId,
      scenarioKey: req.body?.scenarioKey,
      operator: req.operator,
    });
    return res.json(updated);
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Unable to inject fault scenario' });
  }
});

// Authenticated Operator Action: Restore Golden Run or Trigger CIP/SIP Turnaround
app.post('/api/plant/reactors/:reactorId/restore', requireOperatorAuth, async (req, res) => {
  try {
    const mode = req.body?.mode === 'cip' ? 'cip' : 'golden';
    const updated = await plantEngine.restoreReactor({
      reactorId: req.params.reactorId,
      mode,
    });
    return res.json(updated);
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Unable to update reactor state' });
  }
});

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(PORT, HOST, () => {
  console.log(`Batch Vision listening on http://localhost:${PORT}`);
});
