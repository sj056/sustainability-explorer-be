// All configuration comes from environment variables, so the same build runs
// locally, in Docker and on any hosting platform without code changes.

const int = (v, d) => (v === undefined || v === '' ? d : Number.parseInt(v, 10));

export function loadConfig(env = process.env) {
  const store = (env.STORE || 'memory').toLowerCase();
  if (!['memory', 'mongo'].includes(store)) {
    throw new Error(`STORE must be "memory" or "mongo", got "${env.STORE}"`);
  }
  const cfg = {
    env: env.NODE_ENV || 'development',
    port: int(env.PORT, 3000),
    store,
    // memory store: reads the normalised JSON produced by `npm run normalize`
    dataFile: env.DATA_FILE || 'data/ember_eu27.normalized.json',
    // mongo store
    mongoUri: env.MONGODB_URI || 'mongodb://localhost:27017',
    mongoDb: env.MONGODB_DB || 'sde',
    mongoCollection: env.MONGODB_COLLECTION || 'observations',
    // the app only serves this range; the Ember file starts in 1985
    minYear: int(env.MIN_YEAR, 2000),
    corsOrigin: env.CORS_ORIGIN || '*', // comma separated list, or *
    logRequests: (env.LOG_REQUESTS ?? 'true') !== 'false',
    cacheSeconds: int(env.CACHE_SECONDS, 3600),
  };
  if (store === 'mongo' && !env.MONGODB_URI && cfg.env === 'production') {
    throw new Error('MONGODB_URI is required when STORE=mongo in production');
  }
  return cfg;
}
