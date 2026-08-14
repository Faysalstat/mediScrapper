import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { searchMedicines } from './medicineQuery.js';
import { getDashboardStats } from './statsQuery.js';
import { config } from '../config/index.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(dirname, '../../public');

const app = express();
app.use(express.static(publicDir));

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/**
 * The one API exposed by this test server: search the canonical catalog by name, generic,
 * drug class ("group"), and/or manufacturer. Read-only, testing purposes only — this is a
 * stand-in for how a real POS would eventually consume the dataset (NFR7: reads the DB
 * independently, never touches MedEx).
 */
app.get('/api/medicines', async (req, res) => {
  try {
    const results = await searchMedicines({
      name: asString(req.query.name),
      generic: asString(req.query.generic),
      group: asString(req.query.group),
      manufacturer: asString(req.query.manufacturer),
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    });
    res.json({ count: results.length, results });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/** Data-checking dashboard: counts, completeness, duplicate sanity checks, recent crawl runs. */
app.get('/api/stats', async (_req, res) => {
  try {
    const stats = await getDashboardStats();
    res.json(stats);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.listen(config.API_PORT, () => {
  console.log(`Medicine test API listening on http://localhost:${config.API_PORT}`);
});
