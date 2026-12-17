import { db } from '../db/schema';
import type {
  ClinicOption,
  FirebaseSyncConfig,
  ShiftDefinition,
  SyncConfig
} from '../types/lab';
import { DEFAULT_CLINICS, DEFAULT_SHIFTS } from '../utils/shiftsAndClinics';

const STAFF_PIN_KEY = 'staff_pin';
const LAB_NAME_KEY = 'lab_display_name';
const SYNC_CONFIG_KEY = 'sync_config';
const DATA_MINIMIZATION_KEY = 'sync_data_minimization';
const SHIFTS_CONFIG_KEY = 'hospital_shifts_v1';
const CLINICS_CONFIG_KEY = 'hospital_clinics_v1';
const MANAGER_PHONE_KEY = 'manager_whatsapp_phone';
const NEXT_LAB_NUMBER_KEY = 'next_lab_number_seed';
const CONTINUOUS_NUMBERING_KEY = 'continuous_lab_numbering';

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

export async function getDataMinimization(): Promise<boolean> {
  const row = await db.app_meta.get(DATA_MINIMIZATION_KEY);
  return row?.value === 'true';
}

export async function setDataMinimization(enabled: boolean): Promise<void> {
  await db.app_meta.put({
    key: DATA_MINIMIZATION_KEY,
    value: enabled ? 'true' : 'false'
  });
}

export async function getShiftSchedule(): Promise<ShiftDefinition[]> {
  const row = await db.app_meta.get(SHIFTS_CONFIG_KEY);
  if (!row?.value) return DEFAULT_SHIFTS;
  try {
    const parsed = JSON.parse(row.value) as ShiftDefinition[];
    if (Array.isArray(parsed) && parsed.length === 3) {
      return parsed;
    }
  } catch {
    // Fallback to defaults
  }
  return DEFAULT_SHIFTS;
}

export async function setShiftSchedule(shifts: ShiftDefinition[]): Promise<void> {
  await db.app_meta.put({
    key: SHIFTS_CONFIG_KEY,
    value: JSON.stringify(shifts)
  });
}

export async function getClinicsList(): Promise<ClinicOption[]> {
  const row = await db.app_meta.get(CLINICS_CONFIG_KEY);
  if (!row?.value) return DEFAULT_CLINICS;
  try {
    const parsed = JSON.parse(row.value) as ClinicOption[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // Fallback to defaults
  }
  return DEFAULT_CLINICS;
}

export async function setClinicsList(clinics: ClinicOption[]): Promise<void> {
  await db.app_meta.put({
    key: CLINICS_CONFIG_KEY,
    value: JSON.stringify(clinics)
  });
}

export async function getManagerPhone(): Promise<string> {
  const row = await db.app_meta.get(MANAGER_PHONE_KEY);
  return row?.value?.trim() ?? '';
}

export async function setManagerPhone(phone: string): Promise<void> {
  const clean = phone.trim();
  if (!clean) {
    await db.app_meta.delete(MANAGER_PHONE_KEY);
    return;
  }
  await db.app_meta.put({ key: MANAGER_PHONE_KEY, value: clean });
}

export async function getNextLabNumberSeed(): Promise<number> {
  const row = await db.app_meta.get(NEXT_LAB_NUMBER_KEY);
  const parsed = Number(row?.value);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
}

export async function setNextLabNumberSeed(nextNumber: number): Promise<void> {
  const clean = Math.max(1, Math.floor(Number(nextNumber) || 1));
  await db.app_meta.put({ key: NEXT_LAB_NUMBER_KEY, value: String(clean) });
}

export async function getContinuousNumbering(): Promise<boolean> {
  const row = await db.app_meta.get(CONTINUOUS_NUMBERING_KEY);
  // Default true so mid-week register numbers (e.g. #1000) continue smoothly across days
  return row ? row.value === 'true' : true;
}

export async function setContinuousNumbering(enabled: boolean): Promise<void> {
  await db.app_meta.put({
    key: CONTINUOUS_NUMBERING_KEY,
    value: enabled ? 'true' : 'false'
  });
}

export function getEnvFirebaseDefaults(): Partial<FirebaseSyncConfig> {
  const apiKey =
    (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined)?.trim() ?? '';
  const authDomain =
    (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim() ||
    undefined;
  const databaseUrl = (
    (import.meta.env.VITE_FIREBASE_DATABASE_URL as string | undefined)?.trim() ?? ''
  ).replace(/\/+$/, '');
  const projectId =
    (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined)?.trim() ||
    undefined;
  const appId =
    (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined)?.trim() ||
    undefined;
  const labId =
    (import.meta.env.VITE_LAB_ID as string | undefined)?.trim() || 'default';

  return {
    apiKey,
    authDomain,
    databaseUrl,
    projectId,
    appId,
    labId
  };
}

function getEnvSyncConfig(): SyncConfig | null {
  const env = getEnvFirebaseDefaults();
  if (!env.apiKey || !env.databaseUrl) {
    return null;
  }
  return {
    provider: 'firebase',
    apiKey: env.apiKey,
    authDomain: env.authDomain,
    databaseUrl: env.databaseUrl,
    projectId: env.projectId,
    appId: env.appId,
    labId: env.labId || 'default'
  };
}

function normalizeSyncConfig(raw: Record<string, unknown>): SyncConfig | null {
  if (raw.provider !== 'firebase') return null;

  const env = getEnvFirebaseDefaults();
  const apiKey =
    typeof raw.apiKey === 'string' && raw.apiKey.trim()
      ? raw.apiKey.trim()
      : env.apiKey ?? '';
  const databaseUrl =
    typeof raw.databaseUrl === 'string' && raw.databaseUrl.trim()
      ? raw.databaseUrl.trim().replace(/\/+$/, '')
      : env.databaseUrl ?? '';
  const labId =
    typeof raw.labId === 'string' && raw.labId.trim()
      ? raw.labId.trim()
      : env.labId || 'default';

  if (!apiKey || !databaseUrl) return null;

  return {
    provider: 'firebase',
    apiKey,
    authDomain:
      typeof raw.authDomain === 'string' && raw.authDomain.trim()
        ? raw.authDomain.trim()
        : env.authDomain,
    databaseUrl,
    projectId:
      typeof raw.projectId === 'string' && raw.projectId.trim()
        ? raw.projectId.trim()
        : env.projectId,
    appId:
      typeof raw.appId === 'string' && raw.appId.trim()
        ? raw.appId.trim()
        : env.appId,
    labId
  };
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
      // Fall back to offline local-only mode
    }
  }

  // Start offline-first on local IndexedDB by default; Firebase sync is opt-in via Settings
  return null;
}

export async function clearStoredSyncConfigOverride(): Promise<SyncConfig | null> {
  await db.app_meta.delete(SYNC_CONFIG_KEY);
  return getEnvSyncConfig();
}

export async function setSyncConfig(config: SyncConfig | null): Promise<void> {
  if (!config) {
    await db.app_meta.put({
      key: SYNC_CONFIG_KEY,
      value: JSON.stringify({ provider: 'local' })
    });
    return;
  }

  const normalized: FirebaseSyncConfig = {
    provider: 'firebase',
    apiKey: config.apiKey.trim(),
    authDomain: config.authDomain?.trim() || undefined,
    databaseUrl: config.databaseUrl.trim().replace(/\/+$/, ''),
    projectId: config.projectId?.trim() || undefined,
    appId: config.appId?.trim() || undefined,
    labId: config.labId.trim() || 'default'
  };

  if (!normalized.apiKey || !normalized.databaseUrl) {
    throw new Error('Firebase Web API Key and Realtime Database URL are required.');
  }

  await db.app_meta.put({
    key: SYNC_CONFIG_KEY,
    value: JSON.stringify(normalized)
  });
}
