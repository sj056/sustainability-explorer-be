import { Router } from 'express';
import { badRequest } from '../utils/errors.js';

const csvCell = (v) => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function changesToCsv(r) {
  const head = ['country', 'from', 'to', 'series', 'start_twh', 'end_twh', 'change_twh', 'change_pct',
    'share_of_demand_start_pct', 'share_of_demand_end_pct', 'source', 'licence', 'dataset_version', 'downloaded'];
  const lines = [head.join(',')];
  for (const row of [...r.rows, ...r.memo]) {
    lines.push([r.country.code, r.from, r.to, row.label, row.start, row.end, row.change, row.change_pct,
      row.share_of_demand_start, row.share_of_demand_end, r.dataset.publisher, r.dataset.licence,
      r.dataset.version, r.dataset.downloaded].map(csvCell).join(','));
  }
  return `${lines.join('\n')}\n`;
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).then((body) => { if (body !== undefined) res.json(body); }).catch(next);

export function apiRouter(svc) {
  const r = Router();

  r.get('/meta', wrap(() => svc.describe()));

  r.get('/countries', wrap(async () => ({ countries: await svc.countries() })));

  r.get('/overview', wrap(async (req) => {
    const range = await svc.resolveRange(req.query);
    return svc.overview(range);
  }));

  r.get('/series', wrap(async (req) => {
    const range = await svc.resolveRange(req.query, { defaultFrom: 2000 });
    return svc.series({ country: req.query.country, ...range });
  }));

  r.get('/changes', wrap(async (req, res) => {
    const range = await svc.resolveRange(req.query);
    const result = await svc.changes({ country: req.query.country, ...range });
    if (req.query.format === 'csv') {
      res.type('text/csv').set('Content-Disposition', `attachment; filename="changes_${result.country.code}_${range.from}_${range.to}.csv"`);
      res.send(changesToCsv(result));
      return undefined;
    }
    if (req.query.format && req.query.format !== 'json') throw badRequest('format must be json or csv');
    return result;
  }));

  r.get('/mix', wrap(async (req) => {
    const year = await svc.resolveYear(req.query.year ?? (await svc.meta()).year_max, 'year');
    const compare = req.query.compare ? await svc.resolveYear(req.query.compare, 'compare') : undefined;
    return svc.mix({ country: req.query.country, year, compare });
  }));

  r.get('/capacity', wrap(async (req) => {
    const range = await svc.resolveRange(req.query);
    return svc.capacity({ country: req.query.country, ...range });
  }));

  r.get('/variability', wrap(async (req) => {
    const range = await svc.resolveRange(req.query);
    return svc.variability({ country: req.query.country, source: req.query.source || 'Hydro', ...range });
  }));

  return r;
}
