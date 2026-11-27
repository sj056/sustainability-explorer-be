import {
  FOSSIL_SOURCES, RENEWABLE_SOURCES, NUCLEAR, NET_IMPORTS, DEMAND, GENERATION_SOURCES,
  DATASET, DEFINITIONS, LIMITS, GROUP_OF,
} from '../domain/definitions.js';
import {
  round, orZero, change, pctChange, shareOf, averageCapacity, capacityFactor, outputPerGw, addsUp, summaryStats,
} from '../domain/calc.js';
import { badRequest, notFound } from '../utils/errors.js';

// Lookup over the rows of one country: g(series, year), c(series, year)
function lookup(rows) {
  const gen = new Map(); const cap = new Map();
  for (const r of rows) (r.indicator === 'generation' ? gen : cap).set(`${r.sub_sector}|${r.year}`, r.value);
  return {
    g: (s, y) => (gen.has(`${s}|${y}`) ? gen.get(`${s}|${y}`) : null),
    c: (s, y) => (cap.has(`${s}|${y}`) ? cap.get(`${s}|${y}`) : null),
    hasGen: (s, y) => gen.has(`${s}|${y}`),
  };
}

// Group totals for one year. Missing values count as 0.
function totals(L, y) {
  const sum = (list) => list.reduce((s, k) => s + orZero(L.g(k, y)), 0);
  const fossil = sum(FOSSIL_SOURCES);
  const nuclear = orZero(L.g(NUCLEAR, y));
  const renewables = sum(RENEWABLE_SOURCES);
  return {
    demand: orZero(L.g(DEMAND, y)),
    fossil,
    nuclear,
    renewables,
    net_imports: orZero(L.g(NET_IMPORTS, y)),
    clean: renewables + nuclear,
  };
}

const ROWS = [
  ['demand', 'Demand'],
  ['fossil', 'Fossil'],
  ['nuclear', 'Nuclear'],
  ['renewables', 'Renewables'],
  ['net_imports', 'Net imports'],
];

function changeRow(key, label, a, b, demandA, demandB) {
  return {
    key,
    label,
    start: round(a),
    end: round(b),
    change: round(change(a, b)),
    change_pct: round(pctChange(a, b), 1),
    share_of_demand_start: round(shareOf(a, demandA), 1),
    share_of_demand_end: round(shareOf(b, demandB), 1),
  };
}

export function createService(store, cfg) {
  let countriesCache = null;
  let metaCache = null;

  async function countries() {
    if (!countriesCache) countriesCache = await store.listCountries();
    return countriesCache;
  }

  async function meta() {
    if (!metaCache) {
      const m = await store.getMeta();
      metaCache = {
        ...m,
        year_min: Math.max(m.year_min ?? cfg.minYear, cfg.minYear),
        year_max: m.year_max ?? 2025,
      };
    }
    return metaCache;
  }

  async function resolveCountry(raw) {
    if (!raw) throw badRequest('country is required, for example country=AUT');
    const code = String(raw).toUpperCase();
    const found = (await countries()).find((c) => c.code === code);
    if (!found) throw notFound(`Unknown country "${raw}". Use an ISO 3 code from /api/countries.`);
    return found;
  }

  async function resolveYear(raw, name) {
    const y = Number(raw);
    const m = await meta();
    if (!Number.isInteger(y)) throw badRequest(`${name} must be a whole year, for example ${name}=2015`);
    if (y < m.year_min || y > m.year_max) throw badRequest(`${name} must be between ${m.year_min} and ${m.year_max}`);
    return y;
  }

  async function resolveRange(q, { defaultFrom, defaultTo } = {}) {
    const m = await meta();
    const from = await resolveYear(q.from ?? defaultFrom ?? 2015, 'from');
    const to = await resolveYear(q.to ?? defaultTo ?? m.year_max, 'to');
    if (from >= to) throw badRequest('from must be earlier than to');
    return { from, to };
  }

  const notes = (...extra) => [...extra];
  const datasetInfo = async () => {
    const m = await meta();
    return {
      name: DATASET.name, publisher: DATASET.publisher, licence: DATASET.licence,
      version: m.dataset_version, downloaded: m.downloaded,
    };
  };

  return {
    countries,
    meta,
    resolveCountry,
    resolveRange,
    resolveYear,

    async describe() {
      const m = await meta();
      return {
        dataset: { ...DATASET, version: m.dataset_version, downloaded: m.downloaded, input_file: m.input_file },
        coverage: { countries: (await countries()).length, year_min: m.year_min, year_max: m.year_max },
        definitions: DEFINITIONS,
        conventions: [
          'A blank cell in the Ember file means "not applicable" and is stored as null.',
          'Missing generation counts as 0 when adding up; missing capacity stays missing.',
          'Relative change is null (n/a) when the start value is below 0.05 TWh.',
        ],
        limits: LIMITS,
      };
    },

    /** Change between two years: demand, fossil, nuclear, renewables, net imports, plus clean as a memo row. */
    async changes({ country, from, to }) {
      const c = await resolveCountry(country);
      const rows = await store.findRows({ country: c.code, years: [from, to] });
      const L = lookup(rows);
      const a = totals(L, from); const b = totals(L, to);
      const table = ROWS.map(([k, label]) => changeRow(k, label, a[k], b[k], a.demand, b.demand));
      const memo = [changeRow('clean', 'Clean (renewables + nuclear)', a.clean, b.clean, a.demand, b.demand)];
      return {
        country: c, from, to, unit: 'TWh',
        rows: table,
        memo,
        adds_up: addsUp({
          demand: b.demand - a.demand,
          fossil: b.fossil - a.fossil,
          nuclear: b.nuclear - a.nuclear,
          renewables: b.renewables - a.renewables,
          netImports: b.net_imports - a.net_imports,
        }),
        notes: notes('Describes what changed together. It does not show cause and effect.'),
        dataset: await datasetInfo(),
      };
    },

    /** Supply mix of one year (and optionally a comparison year) for Sankey or stacked views. */
    async mix({ country, year, compare }) {
      const c = await resolveCountry(country);
      const years = compare ? [year, compare] : [year];
      const rows = await store.findRows({ country: c.code, years });
      const L = lookup(rows);
      const build = (y) => {
        const t = totals(L, y);
        return {
          year: y,
          demand: round(t.demand),
          groups: { fossil: round(t.fossil), nuclear: round(t.nuclear), renewables: round(t.renewables), net_imports: round(t.net_imports) },
          sources: [...GENERATION_SOURCES, NET_IMPORTS].map((s) => ({
            source: s, group: GROUP_OF[s], twh: round(orZero(L.g(s, y))), available: L.hasGen(s, y) && L.g(s, y) !== null,
          })),
        };
      };
      const current = build(year);
      const out = { country: c, unit: 'TWh', current };
      if (compare) {
        out.compare = build(compare);
        out.change = current.sources.map((s, i) => ({ source: s.source, change: round(s.twh - out.compare.sources[i].twh) }));
      }
      out.notes = notes('Supply mix of one year. It is not a flow of one source replacing another.');
      out.dataset = await datasetInfo();
      return out;
    },

    /** Time series of generation per source, aggregates and capacity. */
    async series({ country, from, to }) {
      const c = await resolveCountry(country);
      const rows = await store.findRows({ country: c.code, from, to });
      const L = lookup(rows);
      const years = []; for (let y = from; y <= to; y += 1) years.push(y);
      const gen = {}; const cap = {};
      for (const s of [...GENERATION_SOURCES, NET_IMPORTS, DEMAND]) gen[s] = years.map((y) => (L.g(s, y) === null ? null : round(L.g(s, y))));
      for (const s of GENERATION_SOURCES) cap[s] = years.map((y) => (L.c(s, y) === null ? null : round(L.c(s, y))));
      const groups = {
        fossil: years.map((y) => round(totals(L, y).fossil)),
        nuclear: years.map((y) => round(totals(L, y).nuclear)),
        renewables: years.map((y) => round(totals(L, y).renewables)),
        clean: years.map((y) => round(totals(L, y).clean)),
        net_imports: years.map((y) => round(totals(L, y).net_imports)),
        demand: years.map((y) => round(totals(L, y).demand)),
      };
      return { country: c, years, units: { generation: 'TWh', capacity: 'GW' }, generation: gen, capacity: cap, groups, dataset: await datasetInfo() };
    },

    /** Capacity against generation for each source, with averaged-capacity factor. */
    async capacity({ country, from, to }) {
      const c = await resolveCountry(country);
      const rows = await store.findRows({ country: c.code, from: Math.max(from - 1, cfg.minYear), to });
      const L = lookup(rows);
      const cf = (s, y) => {
        const avg = averageCapacity(L.c(s, y - 1), L.c(s, y));
        return { cf: capacityFactor(L.g(s, y), avg.value), approx: avg.approx };
      };
      const table = GENERATION_SOURCES.map((s) => {
        const a = cf(s, from); const b = cf(s, to);
        const capA = L.c(s, from); const capB = L.c(s, to);
        return {
          source: s,
          group: GROUP_OF[s],
          capacity_start_gw: round(capA), capacity_end_gw: round(capB),
          capacity_change_gw: capA === null || capB === null ? null : round(capB - capA),
          generation_start_twh: round(orZero(L.g(s, from))), generation_end_twh: round(orZero(L.g(s, to))),
          generation_change_twh: round(change(L.g(s, from), L.g(s, to))),
          capacity_factor_start: round(a.cf, 3), capacity_factor_end: round(b.cf, 3),
          capacity_factor_approx: a.approx || b.approx,
          has_capacity_data: capA !== null || capB !== null,
        };
      });
      return {
        country: c, from, to, table,
        notes: notes(
          'Capacity factor = generation / (average capacity x 8.76). Approximate: Ember does not say whether capacity is a year-end or an average value.',
          'A source with no capacity data shows capacity as null (no data), not 0.',
        ),
        dataset: await datasetInfo(),
      };
    },

    /** Output per GW over time, against the country's own average: a descriptive view of variability, not a weather adjustment. */
    async variability({ country, source, from, to }) {
      const c = await resolveCountry(country);
      if (!GENERATION_SOURCES.includes(source)) throw badRequest(`source must be one of: ${GENERATION_SOURCES.join(', ')}`);
      const rows = await store.findRows({ country: c.code, from, to, subSectors: [source] });
      const L = lookup(rows);
      const years = []; for (let y = from; y <= to; y += 1) years.push(y);
      const values = years.map((y) => outputPerGw(L.g(source, y), L.c(source, y)));
      const stats = summaryStats(values);
      return {
        country: c, source, from, to, unit: 'TWh per GW',
        points: years.map((y, i) => ({
          year: y,
          output_per_gw: round(values[i], 3),
          index_vs_average: values[i] === null || !stats.mean ? null : round((values[i] / stats.mean) * 100, 1),
        })),
        average: round(stats.mean, 3), min: round(stats.min, 3), max: round(stats.max, 3),
        notes: notes(
          'Output per GW moves with weather but also with maintenance, reservoir operation, prices and curtailment. The data cannot say how much of a change is weather.',
        ),
        dataset: await datasetInfo(),
      };
    },

    /** One row per country for the tile map and rankings. */
    async overview({ from, to }) {
      const list = await countries();
      const rows = await store.findRows({ years: [from, to] });
      const byCountry = new Map();
      for (const r of rows) { if (!byCountry.has(r.country)) byCountry.set(r.country, []); byCountry.get(r.country).push(r); }
      const items = list.map((c) => {
        const L = lookup(byCountry.get(c.code) || []);
        const a = totals(L, from); const b = totals(L, to);
        const metrics = {};
        for (const k of ['demand', 'fossil', 'nuclear', 'renewables', 'clean', 'net_imports']) {
          metrics[k] = { start: round(a[k]), end: round(b[k]), change: round(change(a[k], b[k])), change_pct: round(pctChange(a[k], b[k]), 1) };
        }
        return { ...c, metrics };
      });
      return { from, to, unit: 'TWh', countries: items, dataset: await datasetInfo() };
    },
  };
}
