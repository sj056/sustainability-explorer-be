import { MongoClient } from 'mongodb';
import { KEY_FIELDS } from '../import/normalize.js';

// MongoDB store. One collection ("observations"), one document per number.
// Same interface as MemoryStore, so the rest of the app does not know which one it uses.

export class MongoStore {
  /**
   * @param {{uri: string, db: string, collection: string, client?: object}} opts
   *  `client` can be injected (tests use a fake).
   */
  constructor({ uri, db, collection, client }) {
    this.name = 'mongo';
    this.client = client || new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
    this.dbName = db;
    this.collectionName = collection;
  }

  get col() { return this.client.db(this.dbName).collection(this.collectionName); }
  get metaCol() { return this.client.db(this.dbName).collection('meta'); }

  async init() {
    await this.client.connect();
    // Unique key = the upsert key, so re-running the import never duplicates rows
    await this.col.createIndex(Object.fromEntries(KEY_FIELDS.map((f) => [f, 1])), { unique: true, name: 'upsert_key' });
    // Query paths used by the API
    await this.col.createIndex({ country: 1, year: 1 }, { name: 'country_year' });
    await this.col.createIndex({ year: 1, sub_sector: 1, indicator: 1 }, { name: 'year_series' });
  }

  async close() { await this.client.close(); }

  async ping() {
    await this.client.db(this.dbName).command({ ping: 1 });
    return true;
  }

  /** Upsert in batches. Safe to run repeatedly. Returns counts. */
  async bulkUpsert(docs, { batchSize = 5000 } = {}) {
    let upserted = 0; let modified = 0; let matched = 0;
    for (let i = 0; i < docs.length; i += batchSize) {
      const ops = docs.slice(i, i + batchSize).map((d) => ({
        updateOne: {
          filter: Object.fromEntries(KEY_FIELDS.map((f) => [f, d[f]])),
          update: { $set: d },
          upsert: true,
        },
      }));
      const r = await this.col.bulkWrite(ops, { ordered: false });
      upserted += r.upsertedCount ?? 0;
      modified += r.modifiedCount ?? 0;
      matched += r.matchedCount ?? 0;
    }
    return { upserted, modified, matched };
  }

  async setMeta(meta) {
    await this.metaCol.replaceOne({ _id: 'dataset' }, { _id: 'dataset', ...meta }, { upsert: true });
  }

  async getMeta() {
    const m = await this.metaCol.findOne({ _id: 'dataset' });
    if (!m) return {};
    const { _id, ...rest } = m;
    return rest;
  }

  async listCountries() {
    const rows = await this.col.aggregate([
      { $group: { _id: '$country', name: { $first: '$country_name' } } },
    ]).toArray();
    return rows.map((r) => ({ code: r._id, name: r.name })).sort((a, b) => a.name.localeCompare(b.name));
  }

  async findRows(q = {}) {
    const f = {};
    if (q.country) f.country = q.country;
    if (q.years) f.year = { $in: q.years };
    else if (q.from !== undefined || q.to !== undefined) {
      f.year = {};
      if (q.from !== undefined) f.year.$gte = q.from;
      if (q.to !== undefined) f.year.$lte = q.to;
    }
    if (q.subSectors) f.sub_sector = { $in: q.subSectors };
    if (q.indicator) f.indicator = q.indicator;
    return this.col.find(f, { projection: { _id: 0 } }).toArray();
  }
}
