import { db } from '../db/schema';
import type {
  FirebaseSyncConfig,
  LocalHotspotSyncConfig,
  SupabaseSyncConfig,
  SyncConfig
} from '../types/lab';

const STAFF_PIN_KEY = 'staff_pin';
const LAB_NAME_KEY = 'lab_display_name';
const SYNC_CONFIG_KEY = 'sync_config';
const LEGACY_SUPABASE_SYNC_KEY = 'supabase_sync_config';

export async function getStaffPin(): Promise<string | null> {
  const row = await db.app_meta.get(STAFF_PIN_KEY);
  const val = row?.value?.trim() ?? '';
  return /^\d{4}$/.test(val) ? val : null;
}

export async function setStaffPin(pin: string | null): Promise<void> {
  if (!pin) {
    await db.app_meta.delete(STAFF_PIN_KEY);
    return;
  }
  const clean = pin.trim();
  if (!/^\d{4}$/.test(clean)) {
    throw new Error('PIN must be exactly 4 digits.');
  }
  await db.app_meta.put({ key: STAFF_PIN_KEY, value: clean });
}

export async function getLabDisplayName(): Promise<string> {
  const row = await db.app_meta.get(LAB_NAME_KEY);
  return row?.value?.trim() ?? '';
}

export async function setLabDisplayName(name: string): Promise<void> {
  const clean = name.trim();
  if (!clean) {
    await db.app_meta.delete(LAB_NAME_KEY);
    return;
  }
  await db.app_meta.put({ key: LAB_NAME_KEY, value: clean });
}

function getEnvSyncConfig(): SyncConfig | null {
  const labId =
    (import.meta.env.VITE_LAB_ID as string | undefined)?.trim() || 'default';

  const firebaseUrl =
    (import.meta.env.VITE_FIREBASE_DATABASE_URL as string | undefined)?.trim() ?? '';
  if (firebaseUrl) {
    return {
      provider: 'firebase',
      databaseUrl: firebaseUrl.replace(/\/+$/, ''),
      labId
    };
  }

  const localSyncUrl =
    (import.meta.env.VITE_LOCAL_SYNC_URL as string | undefined)?.trim() ?? '';
  if (localSyncUrl) {
    return {
      provider: 'hotspot',
      serverUrl: localSyncUrl.replace(/\/+$/, ''),
      labId
    };
  }

  const supabaseUrl =
    (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
  const supabaseAnonKey =
    (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';
  if (supabaseUrl && supabaseAnonKey) {
    return {
      provider: 'supabase',
      url: supabaseUrl.replace(/\/+$/, ''),
      anonKey: supabaseAnonKey,
      labId
    };
  }

  return null;
}

function normalizeSyncConfig(raw: Record<string, unknown>): SyncConfig | null {
  const labId =
    typeof raw.labId === 'string' && raw.labId.trim()
      ? raw.labId.trim()
      : 'default';

  if (raw.provider === 'firebase' && typeof raw.databaseUrl === 'string') {
    const databaseUrl = raw.databaseUrl.trim().replace(/\/+$/, '');
    if (!databaseUrl) return null;
    const cfg: FirebaseSyncConfig = { provider: 'firebase', databaseUrl, labId };
    return cfg;
  }

  if (raw.provider === 'hotspot' && typeof raw.serverUrl === 'string') {
    const serverUrl = raw.serverUrl.trim().replace(/\/+$/, '');
    if (!serverUrl) return null;
    const cfg: LocalHotspotSyncConfig = { provider: 'hotspot', serverUrl, labId };
    return cfg;
  }

  if (
    (raw.provider === 'supabase' || !raw.provider) &&
    typeof raw.url === 'string' &&
    typeof raw.anonKey === 'string'
  ) {
    const url = raw.url.trim().replace(/\/+$/, '');
    const anonKey = raw.anonKey.trim();
    if (!url || !anonKey) return null;
    const cfg: SupabaseSyncConfig = { provider: 'supabase', url, anonKey, labId };
    return cfg;
  }

  return null;
}

export async function getSyncConfig(): Promise<SyncConfig | null> {
  const row = await db.app_meta.get(SYNC_CONFIG_KEY);
  if (row?.value) {
    try {
      const parsed = JSON.parse(row.value) as Record<string, unknown>;
      if (parsed && parsed.provider === 'local') {
        return null;
      }
      const normalized = parsed ? normalizeSyncConfig(parsed) : null;
      if (normalized) return normalized;
    } catch {
      // Fall through to legacy / env config
    }
  }

  const legacyRow = await db.app_meta.get(LEGACY_SUPABASE_SYNC_KEY);
  if (legacyRow?.value) {
    try {
      const parsed = JSON.parse(legacyRow.value) as Record<string, unknown>;
      const normalized = parsed ? normalizeSyncConfig(parsed) : null;
      if (normalized) return normalized;
    } catch {
      // Fall through to env config
    }
  }

  return getEnvSyncConfig();
}

export async function setSyncConfig(config: SyncConfig | null): Promise<void> {
  await db.app_meta.delete(LEGACY_SUPABASE_SYNC_KEY);

  if (!config) {
    await db.app_meta.put({
      key: SYNC_CONFIG_KEY,
      value: JSON.stringify({ provider: 'local' })
    });
    return;
  }

  if (config.provider === 'firebase') {
    const normalized: FirebaseSyncConfig = {
      provider: 'firebase',
      databaseUrl: config.databaseUrl.trim().replace(/\/+$/, ''),
      labId: config.labId.trim() || 'default'
    };
    if (!normalized.databaseUrl) {
      throw new Error('Firebase Realtime Database URL is required.');
    }
    await db.app_meta.put({
      key: SYNC_CONFIG_KEY,
      value: JSON.stringify(normalized)
    });
    return;
  }

  if (config.provider === 'hotspot') {
    const normalized: LocalHotspotSyncConfig = {
      provider: 'hotspot',
      serverUrl: config.serverUrl.trim().replace(/\/+$/, ''),
      labId: config.labId.trim() || 'default'
    };
    if (!normalized.serverUrl) {
      throw new Error('Local Sync Server URL is required.');
    }
    await db.app_meta.put({
      key: SYNC_CONFIG_KEY,
      value: JSON.stringify(normalized)
    });
    return;
  }

  const normalized: SupabaseSyncConfig = {
    provider: 'supabase',
    url: config.url.trim().replace(/\/+$/, ''),
    anonKey: config.anonKey.trim(),
    labId: config.labId.trim() || 'default'
  };
  if (!normalized.url || !normalized.anonKey) {
    throw new Error('Supabase URL and Anon Key are required.');
  }
  await db.app_meta.put({
    key: SYNC_CONFIG_KEY,
    value: JSON.stringify(normalized)
  });
}
