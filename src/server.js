import { loadConfig } from './config.js';
import { createStore } from './store/index.js';
import { createApp } from './app.js';

let cfg; let store;
try {
  cfg = loadConfig();
  store = await createStore(cfg);
} catch (e) {
  // Fail fast with one clear line; the platform restarts the container and shows this in the logs
  console.error(JSON.stringify({ msg: 'startup failed', error: e.message }));
  process.exit(1);
}
const app = createApp(store, cfg);
const server = app.listen(cfg.port, () => {
  console.log(JSON.stringify({ msg: 'listening', port: cfg.port, store: store.name, env: cfg.env }));
});

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(JSON.stringify({ msg: 'shutting down', signal }));
  server.close(async () => {
    try { await store.close(); } finally { process.exit(0); }
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
