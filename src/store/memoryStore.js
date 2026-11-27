import fs from 'node:fs';
import { keyOf } from '../import/normalize.js';

// In-memory store. Reads the normalised JSON file at start-up (about 10k rows) and
// serves queries from arrays. Good for tests, local work and small deployments
// without a database. It has the same interface as the Mongo store.

export class MemoryStore {
  constructor({ docs = [], meta = {} } = {}) {
    this.name = 'memory';
    this.meta = meta;
    this.map = new Map();
    for (const d of docs) this.map.set(keyOf(d), d);
    this._byCountry = null;
  }

  static fromFile(file) {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return new MemoryStore({ docs: raw.observations, meta: raw.meta });
  }

  async init() {}
  async close() {}
  async ping() { return this.map.size > 0; }

  _index() {
    if (!this._byCountry) {
      this._byCountry = new Map();
      for (const d of this.map.values()) {
        if (!this._byCountry.has(d.country)) this._byCountry.set(d.country, []);
        this._byCountry.get(d.country).push(d);
      }
    }
    return this._byCountry;
  }

  async getMeta() { return this.meta; }

  async listCountries() {
    const seen = new Map();
    for (const d of this.map.values()) seen.set(d.country, d.country_name);
    return [...seen].map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * @param {{country?: string, years?: number[], from?: number, to?: number, subSectors?: string[], indicator?: string}} q
   */
  async findRows(q = {}) {
    const pool = q.country ? (this._index().get(q.country) || []) : [...this.map.values()];
    return pool.filter((d) =>
      (!q.years || q.years.includes(d.year)) &&
      (q.from === undefined || d.year >= q.from) &&
      (q.to === undefined || d.year <= q.to) &&
      (!q.subSectors || q.subSectors.includes(d.sub_sector)) &&
      (!q.indicator || d.indicator === q.indicator));
  }
}
