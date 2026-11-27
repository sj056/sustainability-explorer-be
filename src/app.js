import { createRequire } from 'node:module';
import helmet from 'helmet';
import cors from 'cors';
import { apiRouter } from './routes/api.js';
import { createService } from './services/analysis.js';
import { HttpError } from './utils/errors.js';

const require = createRequire(import.meta.url);
const express = require('express');
const compression = require('compression');

/**
 * Build the Express app. The store is injected, so tests and deployments can
 * use the in-memory store or MongoDB without changing any route.
 */
export function createApp(store, cfg) {
  const app = express();
  const svc = createService(store, cfg);

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind a platform load balancer
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } })); // API is read by a separate front-end origin
  app.use(compression());
  const origins = cfg.corsOrigin === '*' ? '*' : cfg.corsOrigin.split(',').map((s) => s.trim());
  app.use(cors({ origin: origins, methods: ['GET'] }));

  if (cfg.logRequests) {
    app.use((req, res, next) => {
      const t0 = process.hrtime.bigint();
      res.on('finish', () => {
        const ms = Number(process.hrtime.bigint() - t0) / 1e6;
        console.log(JSON.stringify({ t: new Date().toISOString(), method: req.method, url: req.originalUrl, status: res.statusCode, ms: Math.round(ms) }));
      });
      next();
    });
  }

  // Liveness: the process is up. Readiness: the store answers.
  app.get('/healthz', (req, res) => res.json({ status: 'ok' }));
  app.get('/readyz', async (req, res) => {
    try { await store.ping(); res.json({ status: 'ready', store: store.name }); } catch { res.status(503).json({ status: 'unavailable', store: store.name }); }
  });

  // Data never changes between imports, so let clients and CDNs cache it.
  app.use('/api', (req, res, next) => { res.set('Cache-Control', `public, max-age=${cfg.cacheSeconds}`); next(); });
  app.use('/api', apiRouter(svc));

  app.get('/', (req, res) => res.json({
    name: 'sde-backend',
    endpoints: ['/api/meta', '/api/countries', '/api/overview', '/api/series', '/api/changes', '/api/mix', '/api/capacity', '/api/variability', '/healthz', '/readyz'],
  }));

  app.use((req, res) => res.status(404).json({ error: { code: 'not_found', message: `No route for ${req.method} ${req.path}` } }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: { code: err.code, message: err.message } });
    console.error(err);
    return res.status(500).json({ error: { code: 'internal_error', message: 'Something went wrong' } });
  });

  return app;
}
