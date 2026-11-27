import fs from 'node:fs';
import { parse } from 'csv-parse';
import { KEEP_SERIES, NO_CAPACITY, AGGREGATES } from '../domain/definitions.js';

// Common row format ("observation"). One document is one number:
//   { source, scope, country, country_name, year, month, sector, sub_sector,
//     indicator, value, unit, is_aggregate }
// A blank cell in the file means "not applicable" and is stored as value: null.
// It is never turned into 0 here; the calculation layer decides how to treat it.

export const SOURCE = 'ember';
export const SCOPE = 'country';
export const SECTOR = 'energy_supply';

// The fields that make a row unique (used as the upsert key)
export const KEY_FIELDS = ['source', 'scope', 'country', 'year', 'month', 'sector', 'sub_sector', 'indicator'];

const toNumber = (cell) => {
  if (cell === undefined || cell === null) return null;
  const s = String(cell).trim();
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

const isTrue = (cell) => String(cell).trim().toUpperCase() === 'TRUE';

/**
 * Turn one raw CSV record into 0, 1 or 2 observations.
 * Returns [] for rows we do not keep (other regions, non-EU, other series, out of range).
 */
export function normalizeRecord(rec, { minYear = 2000, maxYear = 9999 } = {}) {
  if (rec['Area type'] !== 'Country or economy') return [];
  if (!isTrue(rec['EU member'])) return [];
  const series = rec['Electricity source'];
  if (!KEEP_SERIES.has(series)) return [];
  const year = Number.parseInt(rec['Year'], 10);
  if (!Number.isInteger(year) || year < minYear || year > maxYear) return [];
  const country = (rec['ISO 3 code'] || '').trim();
  if (!/^[A-Z]{3}$/.test(country)) return [];

  const base = {
    source: SOURCE,
    scope: SCOPE,
    country,
    country_name: rec['Area'],
    year,
    month: null, // yearly data
    sector: SECTOR,
    sub_sector: series,
    is_aggregate: isTrue(rec['Is aggregated source']),
  };

  const out = [{ ...base, indicator: 'generation', value: toNumber(rec['Generation (TWh)']), unit: 'TWh' }];
  // Demand, Net imports and the aggregates have no installed capacity by definition
  if (!NO_CAPACITY.has(series)) {
    out.push({ ...base, indicator: 'capacity', value: toNumber(rec['Capacity (GW)']), unit: 'GW' });
  }
  return out;
}

/** Read the Ember CSV as a stream and return normalised observations. */
export async function normalizeCsv(csvPath, options = {}) {
  const docs = [];
  const parser = fs.createReadStream(csvPath).pipe(parse({ columns: true, skip_empty_lines: true, bom: true }));
  let rowsRead = 0;
  for await (const rec of parser) {
    rowsRead += 1;
    for (const d of normalizeRecord(rec, options)) docs.push(d);
  }
  // Stable order: makes the output file diff-friendly
  docs.sort((a, b) =>
    a.country.localeCompare(b.country) || a.year - b.year ||
    a.sub_sector.localeCompare(b.sub_sector) || a.indicator.localeCompare(b.indicator));
  return { docs, rowsRead };
}

export function summarise(docs) {
  const countries = new Set(docs.map((d) => d.country));
  const years = docs.map((d) => d.year);
  const nulls = docs.filter((d) => d.value === null).length;
  return {
    observations: docs.length,
    countries: countries.size,
    year_min: Math.min(...years),
    year_max: Math.max(...years),
    null_values: nulls,
    aggregates: AGGREGATES,
  };
}

/** Deterministic string key for a document (used by the in-memory store and tests). */
export const keyOf = (d) => KEY_FIELDS.map((f) => d[f]).join('|');
