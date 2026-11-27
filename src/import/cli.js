#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { normalizeCsv, summarise } from './normalize.js';
import { MongoStore } from '../store/mongoStore.js';
import { DATASET } from '../domain/definitions.js';
import { loadConfig } from '../config.js';

// Usage
//   node src/import/cli.js normalize <ember.csv> [--out data/ember_eu27.normalized.json]
//                                 [--version "2026-xx"] [--downloaded 2026-11-27] [--min-year 2000]
//   node src/import/cli.js import-mongo [<normalized.json>]      (uses MONGODB_URI, MONGODB_DB)

function parseArgs(argv) {
  const pos = []; const opt = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i].startsWith('--')) { opt[argv[i].slice(2)] = argv[i + 1]; i += 1; } else pos.push(argv[i]);
  }
  return { pos, opt };
}

async function normalize({ pos, opt }) {
  const csv = pos[0];
  if (!csv) throw new Error('Usage: normalize <ember.csv> [--out file] [--version v] [--downloaded YYYY-MM-DD]');
  const cfg = loadConfig();
  const minYear = opt['min-year'] ? Number(opt['min-year']) : cfg.minYear;
  const out = opt.out || cfg.dataFile;
  const { docs, rowsRead } = await normalizeCsv(csv, { minYear });
  const meta = {
    dataset: DATASET,
    dataset_version: opt.version || 'unspecified',
    downloaded: opt.downloaded || new Date().toISOString().slice(0, 10),
    input_file: path.basename(csv),
    normalized_at: new Date().toISOString(),
    ...summarise(docs),
  };
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ meta, observations: docs }));
  console.log(`read ${rowsRead} CSV rows -> ${docs.length} observations`);
  console.log(`countries ${meta.countries}, years ${meta.year_min}-${meta.year_max}, null values ${meta.null_values}`);
  console.log(`wrote ${out}`);
}

async function importMongo({ pos }) {
  const cfg = loadConfig({ ...process.env, STORE: 'mongo' });
  const file = pos[0] || cfg.dataFile;
  const { meta, observations } = JSON.parse(fs.readFileSync(file, 'utf8'));
  const store = new MongoStore({ uri: cfg.mongoUri, db: cfg.mongoDb, collection: cfg.mongoCollection });
  await store.init();
  try {
    const res = await store.bulkUpsert(observations);
    await store.setMeta(meta);
    console.log(`upserted ${res.upserted}, modified ${res.modified}, unchanged ${res.matched - res.modified}`);
  } finally {
    await store.close();
  }
}

const [cmd, ...rest] = process.argv.slice(2);
const args = parseArgs(rest);
try {
  if (cmd === 'normalize') await normalize(args);
  else if (cmd === 'import-mongo') await importMongo(args);
  else { console.error('Commands: normalize | import-mongo'); process.exit(2); }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
