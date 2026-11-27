import { MemoryStore } from './memoryStore.js';

export async function createStore(cfg) {
  let store;
  if (cfg.store === 'mongo') {
    const { MongoStore } = await import('./mongoStore.js');
    store = new MongoStore({ uri: cfg.mongoUri, db: cfg.mongoDb, collection: cfg.mongoCollection });
  } else {
    store = MemoryStore.fromFile(cfg.dataFile);
  }
  await store.init();
  return store;
}
