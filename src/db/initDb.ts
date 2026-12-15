import { db } from './schema';
import { SEED_TESTS_CATALOG } from './seedCatalog';

const SEED_VERSION_KEY = 'catalog_seeded_v1';
const CBC_HA360_MIGRATION_KEY = 'cbc_ha360_migrated_v1';

let initPromise: Promise<void> | null = null;

/**
 * Idempotently seeds the 39-test hospital menu into IndexedDB on first launch,
 * and non-destructively upgrades the legacy 7-field CBC template to the exact
 * ACON Mission HA-360 12-parameter 3-part CBC template while preserving prices.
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

    const ha360Flag = await db.app_meta.get(CBC_HA360_MIGRATION_KEY);
    if (!ha360Flag) {
      const seedCbc = SEED_TESTS_CATALOG.find((item) => item.id === 'cbc');
      const currentCbc = await db.tests_catalog.get('cbc');
      await db.transaction('rw', db.tests_catalog, db.app_meta, async () => {
        if (
          seedCbc &&
          currentCbc &&
          Array.isArray(currentCbc.sub_fields) &&
          currentCbc.sub_fields.length === 7 &&
          currentCbc.sub_fields[0] === 'WBC'
        ) {
          await db.tests_catalog.put({
            ...currentCbc,
            name_en: seedCbc.name_en,
            name_ar: seedCbc.name_ar,
            sub_fields: seedCbc.sub_fields
          });
        }
        await db.app_meta.put({
          key: CBC_HA360_MIGRATION_KEY,
          value: new Date().toISOString()
        });
      });
    }
  })();

  return initPromise;
}
