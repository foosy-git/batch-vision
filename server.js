import express from 'express';
import compression from 'compression';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(compression());
app.use(express.json());

const DATA_DIR = path.join(__dirname, 'data', 'processed');
const BATCHES_DIR = path.join(DATA_DIR, 'batches');
const DIST_DIR = path.join(__dirname, 'dist');

// Load summary & envelope once into memory for instantaneous response times
const overviewPath = path.join(DATA_DIR, 'cpv_overview.json');
const envelopePath = path.join(DATA_DIR, 'golden_envelope.json');

const overviewData = JSON.parse(fs.readFileSync(overviewPath, 'utf-8'));
const envelopeData = JSON.parse(fs.readFileSync(envelopePath, 'utf-8'));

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

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    batchesLoaded: overviewData.batches.length,
    dataset: overviewData.dataset.name,
  });
});

app.get('/api/overview', (_req, res) => {
  res.json(overviewData);
});

app.get('/api/envelope', (_req, res) => {
  res.json(envelopeData);
});

app.get('/api/batches/:code', (req, res) => {
  const batch = loadBatch(req.params.code);
  if (!batch) {
    return res.status(404).json({ error: `Batch ${req.params.code} not found` });
  }
  return res.json(batch);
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
