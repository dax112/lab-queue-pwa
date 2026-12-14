import { db } from './schema';
import { SEED_TESTS_CATALOG } from './seedCatalog';

const SEED_VERSION_KEY = 'catalog_seeded_v1';

let initPromise: Promise<void> | null = null;

/**
 * Idempotently seeds the 39-test hospital menu into IndexedDB on first launch.
 */
export function initDatabase(): Promise<void> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    await db.open();
    const existingSeedFlag = await db.app_meta.get(SEED_VERSION_KEY);
    const catalogCount = await db.tests_catalog.count();

    if (!existingSeedFlag || catalogCount === 0) {
      await db.transaction('rw', db.tests_catalog, db.app_meta, async () => {
        if ((await db.tests_catalog.count()) === 0) {
          await db.tests_catalog.bulkPut(SEED_TESTS_CATALOG);
        }
        await db.app_meta.put({
          key: SEED_VERSION_KEY,
          value: new Date().toISOString()
        });
      });
    }
  })();

  return initPromise;
}
