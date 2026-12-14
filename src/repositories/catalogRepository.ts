import { db } from '../db/schema';
import { SEED_TESTS_CATALOG } from '../db/seedCatalog';
import { syncAdapter } from '../sync/syncAdapter';
import type { TestCatalogItem } from '../types/lab';

export async function getAllCatalogTests(): Promise<TestCatalogItem[]> {
  return db.tests_catalog.toArray();
}

export async function upsertCatalogTest(item: TestCatalogItem): Promise<void> {
  await db.tests_catalog.put(item);
  await syncAdapter.onCatalogUpdated(item);
}

export async function toggleTestActive(id: string, active: boolean): Promise<void> {
  const existing = await db.tests_catalog.get(id);
  if (!existing) return;
  const updated: TestCatalogItem = { ...existing, active };
  await db.tests_catalog.put(updated);
  await syncAdapter.onCatalogUpdated(updated);
}

export async function deleteCatalogTest(id: string): Promise<void> {
  await db.tests_catalog.delete(id);
}

export async function resetCatalogToHospitalDefaults(): Promise<void> {
  await db.transaction('rw', db.tests_catalog, async () => {
    await db.tests_catalog.clear();
    await db.tests_catalog.bulkPut(SEED_TESTS_CATALOG);
  });
}
