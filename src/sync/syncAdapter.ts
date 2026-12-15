import {
  equalTo,
  get,
  getDatabase,
  goOffline,
  goOnline,
  onValue,
  orderByChild,
  query,
  ref,
  set,
  update,
  type Database,
  type Unsubscribe
} from 'firebase/database';
import { db } from '../db/schema';
import type {
  FirebaseSyncConfig,
  Order,
  OrderStatus,
  OrderTest,
  StaffAuthUser,
  SyncConfig,
  SyncOutboxEntity,
  SyncOutboxItem,
  SyncProvider,
  TestCatalogItem,
  UserRole
} from '../types/lab';
import { formatLabNumber, getLocalWorkDate } from '../utils/format';
import {
  ensureFirebaseApp,
  getCurrentStaffUser,
  subscribeStaffAuth
} from './firebaseAuth';
import { inferStationRoleFromVerifiedEmail } from './stationAccounts';

export type SyncStatus =
  | 'local_only'
  | 'auth_required'
  | 'connected'
  | 'syncing'
  | 'offline'
  | 'error';

export interface SyncSnapshot {
  mode: SyncProvider;
  status: SyncStatus;
  userRole: UserRole;
  doctorClinicScope: string | null;
  pendingOutboxCount: number;
  lastSyncedAt: string | null;
  realtimeConnected: boolean;
  lastError: string | null;
  authUser: StaffAuthUser | null;
  dataMinimization: boolean;
}

export type SyncStatusListener = (snapshot: SyncSnapshot) => void;

export interface SyncAdapter {
  readonly mode: SyncProvider;
  getStatus(): SyncStatus;
  getSnapshot(): SyncSnapshot;
  subscribe(listener: SyncStatusListener): () => void;
  setDataMinimization(enabled: boolean): void;
  start(): Promise<void>;
  stop(): void;
  onOrderCreated(order: Order, orderTests: OrderTest[]): Promise<void>;
  onOrderTestSaved(order: Order, orderTest: OrderTest): Promise<void>;
  onOrderStatusChanged(order: Order): Promise<void>;
  onCatalogUpdated(item: TestCatalogItem): Promise<void>;
  pullLatest(workDate?: string): Promise<void>;
  pullDateRange(workDates: string[]): Promise<void>;
  syncNow(workDate?: string): Promise<void>;
}

const ORDER_STATUS_RANK: Record<OrderStatus, number> = {
  COLLECTED: 1,
  COMPLETE: 2,
  READY: 3,
  DELIVERED: 4
};

class AuthRequiredError extends Error {
  constructor() {
    super('Staff sign-in required for cloud sync.');
    this.name = 'AuthRequiredError';
  }
}

const ROLE_CACHE_KEY = 'labflow_verified_role_v1';

interface CachedRoleEntry {
  uid: string;
  labKey: string;
  role: UserRole;
  doctorClinicScope: string | null;
}

function loadCachedRole(
  uid: string,
  labKey: string
): { role: UserRole; doctorClinicScope: string | null } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(ROLE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedRoleEntry>;
    if (
      parsed.uid === uid &&
      parsed.labKey === labKey &&
      parsed.role &&
      parsed.role !== 'unauthorized'
    ) {
      return {
        role: parsed.role,
        doctorClinicScope: parsed.doctorClinicScope ?? null
      };
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function saveCachedRole(entry: CachedRoleEntry | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!entry) {
      window.sessionStorage.removeItem(ROLE_CACHE_KEY);
      return;
    }
    window.sessionStorage.setItem(ROLE_CACHE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage errors
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function isNavigatorOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

function isValidOrderStatus(val: unknown): val is OrderStatus {
  return (
    val === 'COLLECTED' ||
    val === 'COMPLETE' ||
    val === 'READY' ||
    val === 'DELIVERED'
  );
}

function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code ?? '') : '';
  const msg = 'message' in err ? String((err as { message?: unknown }).message ?? '') : '';
  return (
    code.toUpperCase() === 'PERMISSION_DENIED' ||
    /permission[_ ]denied/i.test(msg)
  );
}

function isMinimizedPatientPlaceholder(name: string | undefined | null): boolean {
  if (!name) return true;
  return /^#\d+$/.test(name.trim());
}

export function sanitizeFirebaseKey(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[.#$[\]/\s]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'default';
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

async function enqueueOutbox(
  entity: SyncOutboxEntity,
  recordId: string,
  payloadObj: Order | OrderTest | TestCatalogItem
): Promise<void> {
  const item: SyncOutboxItem = {
    id: `${entity}:${recordId}`,
    entity,
    record_id: recordId,
    payload: JSON.stringify(payloadObj),
    created_at: new Date().toISOString(),
    attempts: 0
  };
  await db.sync_outbox.put(item);
}

async function seedUnsyncedLocalOrdersToOutbox(): Promise<void> {
  const today = getLocalWorkDate();
  const todaysOrders = await db.orders.where('work_date').equals(today).toArray();
  const unsyncedOrders = todaysOrders.filter((o) => !o.synced);

  for (const order of unsyncedOrders) {
    await enqueueOutbox('order', order.id, order);
    const ots = await db.order_tests.where('order_id').equals(order.id).toArray();
    for (const ot of ots) {
      await enqueueOutbox('order_test', ot.id, ot);
    }
  }
}

async function clearSyncedLocalClinicalCache(): Promise<void> {
  const pendingCount = await db.sync_outbox.count();
  if (pendingCount > 0) return;
  await db.transaction('rw', db.orders, db.order_tests, async () => {
    await db.orders.clear();
    await db.order_tests.clear();
  });
}

async function mergeLocalOrder(
  incoming: Order,
  pendingOutboxIds?: Set<string>
): Promise<void> {
  if (pendingOutboxIds?.has(`order:${incoming.id}`)) return;

  const existing = await db.orders.get(incoming.id);
  if (!existing) {
    await db.orders.put({ ...incoming, synced: true });
    return;
  }

  // Protect monotonic forward status progression (COLLECTED -> COMPLETE -> READY -> DELIVERED)
  const keepLocalStatus =
    ORDER_STATUS_RANK[existing.status] > ORDER_STATUS_RANK[incoming.status];

  // Protect local patient_name & receipt_no when Data Minimization is active
  const keepLocalIdentity =
    !isMinimizedPatientPlaceholder(existing.patient_name) &&
    isMinimizedPatientPlaceholder(incoming.patient_name);

  await db.orders.put({
    ...incoming,
    patient_name: keepLocalIdentity ? existing.patient_name : incoming.patient_name,
    clinic_id: incoming.clinic_id ?? existing.clinic_id,
    doctor_name: incoming.doctor_name ?? existing.doctor_name,
    receipt_no: keepLocalIdentity
      ? existing.receipt_no
      : incoming.receipt_no ?? existing.receipt_no,
    status: keepLocalStatus ? existing.status : incoming.status,
    ready_at: incoming.ready_at ?? existing.ready_at ?? null,
    called_in_at: incoming.called_in_at ?? existing.called_in_at ?? null,
    delivered_at: incoming.delivered_at ?? existing.delivered_at ?? null,
    synced: true
  });
}

async function mergeLocalOrderTest(
  incoming: OrderTest,
  pendingOutboxIds?: Set<string>
): Promise<void> {
  if (pendingOutboxIds?.has(`order_test:${incoming.id}`)) return;

  const existing = await db.order_tests.get(incoming.id);
  if (!existing) {
    await db.order_tests.put(incoming);
    return;
  }

  // Never regress a DONE test back to PENDING from a stale snapshot
  if (existing.status === 'DONE' && incoming.status === 'PENDING') {
    return;
  }

  await db.order_tests.put(incoming);
}

async function reconcileOrderCompletion(orderId: string): Promise<Order | null> {
  const order = await db.orders.get(orderId);
  if (!order || order.status !== 'COLLECTED') return null;

  const siblings = await db.order_tests.where('order_id').equals(orderId).toArray();
  if (siblings.length > 0 && siblings.every((t) => t.status === 'DONE')) {
    const completedOrder: Order = {
      ...order,
      status: 'COMPLETE',
      synced: true
    };
    await db.orders.put(completedOrder);
    return completedOrder;
  }
  return null;
}

/**
 * Local-Only adapter (zero network calls; records stay in IndexedDB).
 */
export class LocalOnlySyncAdapter implements SyncAdapter {
  readonly mode = 'local' as const;
  private listeners = new Set<SyncStatusListener>();
  private dataMinimization = false;

  constructor(dataMinimization = false) {
    this.dataMinimization = dataMinimization;
  }

  setDataMinimization(enabled: boolean): void {
    this.dataMinimization = enabled;
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  getStatus(): SyncStatus {
    return 'local_only';
  }

  getSnapshot(): SyncSnapshot {
    return {
      mode: 'local',
      status: 'local_only',
      userRole: 'local',
      doctorClinicScope: null,
      pendingOutboxCount: 0,
      lastSyncedAt: null,
      realtimeConnected: false,
      lastError: null,
      authUser: getCurrentStaffUser(),
      dataMinimization: this.dataMinimization
    };
  }

  subscribe(listener: SyncStatusListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  async start(): Promise<void> {
    // No-op in local-only mode.
  }

  stop(): void {
    // No-op in local-only mode.
  }

  async onOrderCreated(_order: Order, _orderTests: OrderTest[]): Promise<void> {
    // IndexedDB is already written atomically.
  }

  async onOrderTestSaved(_order: Order, _orderTest: OrderTest): Promise<void> {
    // IndexedDB is already written atomically.
  }

  async onOrderStatusChanged(_order: Order): Promise<void> {
    // IndexedDB is already written atomically.
  }

  async onCatalogUpdated(_item: TestCatalogItem): Promise<void> {
    // IndexedDB is already written atomically.
  }

  async pullLatest(): Promise<void> {
    // No-op in local-only mode.
  }

  async pullDateRange(): Promise<void> {
    // No-op in local-only mode.
  }

  async syncNow(): Promise<void> {
    // No-op in local-only mode.
  }
}

function normalizeFirebaseOrder(raw: Record<string, unknown>): Order {
  return {
    id: String(raw.id),
    work_date: String(raw.work_date || getLocalWorkDate()),
    lab_number: Number(raw.lab_number) || 0,
    patient_name: String(raw.patient_name || ''),
    age: typeof raw.age === 'string' && raw.age ? raw.age : undefined,
    sex: (raw.sex === 'M' || raw.sex === 'F' ? raw.sex : '') as Order['sex'],
    clinic_id:
      typeof raw.clinic_id === 'string' && raw.clinic_id ? raw.clinic_id : undefined,
    doctor_name:
      typeof raw.doctor_name === 'string' && raw.doctor_name
        ? raw.doctor_name
        : undefined,
    receipt_no:
      typeof raw.receipt_no === 'string' && raw.receipt_no
        ? raw.receipt_no
        : undefined,
    total_paid: Number(raw.total_paid) || 0,
    is_exempt: Boolean(raw.is_exempt),
    status: isValidOrderStatus(raw.status) ? raw.status : 'COLLECTED',
    created_at: String(raw.created_at || new Date().toISOString()),
    ready_at: typeof raw.ready_at === 'string' ? raw.ready_at : null,
    called_in_at: typeof raw.called_in_at === 'string' ? raw.called_in_at : null,
    delivered_at: typeof raw.delivered_at === 'string' ? raw.delivered_at : null,
    synced: true
  };
}

function normalizeFirebaseOrderTest(raw: Record<string, unknown>): OrderTest {
  return {
    id: String(raw.id),
    order_id: String(raw.order_id),
    test_id: String(raw.test_id),
    section: raw.section as OrderTest['section'],
    result_value: typeof raw.result_value === 'string' ? raw.result_value : '',
    flag: (typeof raw.flag === 'string' ? raw.flag : '') as OrderTest['flag'],
    status: raw.status === 'DONE' ? 'DONE' : 'PENDING',
    completed_by: typeof raw.completed_by === 'string' ? raw.completed_by : null,
    completed_at: typeof raw.completed_at === 'string' ? raw.completed_at : null
  };
}

function normalizeFirebaseCatalog(raw: Record<string, unknown>): TestCatalogItem {
  return {
    id: String(raw.id),
    name_en: String(raw.name_en || ''),
    name_ar: String(raw.name_ar || raw.name_en || ''),
    section: raw.section as TestCatalogItem['section'],
    price_sdg: Number(raw.price_sdg) || 0,
    active: raw.active !== false,
    result_type: raw.result_type as TestCatalogItem['result_type'],
    panel_mode:
      raw.panel_mode === 'qualitative' || raw.panel_mode === 'fields'
        ? raw.panel_mode
        : undefined,
    sub_fields: Array.isArray(raw.sub_fields)
      ? (raw.sub_fields as string[])
      : undefined,
    options: Array.isArray(raw.options) ? (raw.options as string[]) : undefined,
    ref_min: typeof raw.ref_min === 'number' ? raw.ref_min : undefined,
    ref_max: typeof raw.ref_max === 'number' ? raw.ref_max : undefined,
    ref_min_f: typeof raw.ref_min_f === 'number' ? raw.ref_min_f : undefined,
    ref_max_f: typeof raw.ref_max_f === 'number' ? raw.ref_max_f : undefined,
    unit: typeof raw.unit === 'string' && raw.unit ? raw.unit : undefined
  };
}

/**
 * Locked-Down Offline-First Firebase Authentication + Realtime Database Sync Adapter
 * with Strict 5-Role Separation of Duties:
 * - `/allowed_admin/$labId/$uid: true` -> Full access + Catalog/Prices/Settings
 * - `/allowed_collection/$labId/$uid: true` -> Collection check-in ONLY (create-only)
 * - `/allowed_bench/$labId/$uid: true` -> Lab Bench ONLY (update existing tests & order status)
 * - `/allowed_doctors/$labId/$uid: true | "<clinicId>"` -> Doctor Inbox ONLY (clinic-scoped if string)
 * - `/allowed_managers/$labId/$uid: true` -> Lab Manager Reports ONLY (100% read-only)
 */
export class FirebaseSyncAdapter implements SyncAdapter {
  readonly mode = 'firebase' as const;

  private config: FirebaseSyncConfig;
  private databaseUrl: string;
  private labKey: string;
  private dataMinimization: boolean;
  private rtdb: Database | null = null;

  private listeners = new Set<SyncStatusListener>();
  private status: SyncStatus = 'auth_required';
  private userRole: UserRole = 'unauthorized';
  private doctorClinicScope: string | null = null;
  private pendingOutboxCount = 0;
  private lastSyncedAt: string | null = null;
  private realtimeConnected = false;
  private lastError: string | null = null;
  private authUser: StaffAuthUser | null = getCurrentStaffUser();

  private activeWorkDate: string = getLocalWorkDate();
  private started = false;
  private flushing = false;
  private allowlistDenied = false;

  private realtimeUnsubs: Unsubscribe[] = [];
  private pollTimer: number | null = null;
  private unsubscribeAuth: (() => void) | null = null;

  constructor(config: FirebaseSyncConfig, dataMinimization = false) {
    this.config = config;
    this.databaseUrl = config.databaseUrl.trim().replace(/\/+$/, '');
    this.labKey = sanitizeFirebaseKey(config.labId || 'default');
    this.dataMinimization = dataMinimization;
    this.status = !this.authUser
      ? 'auth_required'
      : isNavigatorOnline()
        ? 'syncing'
        : 'offline';
  }

  private getDatabaseInstance(): Database {
    if (this.rtdb) return this.rtdb;
    const { app } = ensureFirebaseApp(this.config);
    this.rtdb = getDatabase(app, this.databaseUrl);
    return this.rtdb;
  }

  setDataMinimization(enabled: boolean): void {
    this.dataMinimization = enabled;
    this.emit();
  }

  getStatus(): SyncStatus {
    return this.status;
  }

  getSnapshot(): SyncSnapshot {
    return {
      mode: 'firebase',
      status: this.status,
      userRole: this.userRole,
      doctorClinicScope: this.doctorClinicScope,
      pendingOutboxCount: this.pendingOutboxCount,
      lastSyncedAt: this.lastSyncedAt,
      realtimeConnected: this.realtimeConnected,
      lastError: this.lastError,
      authUser: this.authUser,
      dataMinimization: this.dataMinimization
    };
  }

  subscribe(listener: SyncStatusListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  private async refreshOutboxCount(): Promise<number> {
    const count = await db.sync_outbox.count();
    this.pendingOutboxCount = count;
    return count;
  }

  private labBasePath(): string {
    return `labs/${this.labKey}`;
  }

  private ordersDayPath(workDate: string): string {
    return `${this.labBasePath()}/orders/${sanitizeFirebaseKey(workDate)}`;
  }

  private orderTestsDayPath(workDate: string): string {
    return `${this.labBasePath()}/order_tests/${sanitizeFirebaseKey(workDate)}`;
  }

  private catalogPath(): string {
    return `${this.labBasePath()}/tests_catalog`;
  }

  private allowlistErrorMessage(): string {
    const uid = this.authUser?.uid ?? 'unknown';
    return `Access denied (PERMISSION_DENIED): UID "${uid}" is not assigned a role under /allowed_admin, /allowed_collection, /allowed_bench, /allowed_doctors, or /allowed_managers for lab "${this.labKey}".`;
  }

  private markAllowlistDenied(): void {
    this.allowlistDenied = true;
    this.userRole = 'unauthorized';
    this.doctorClinicScope = null;
    this.disconnectRealtime();
    this.lastError = this.allowlistErrorMessage();
    this.status = 'error';
    this.emit();
  }

  private async detectUserRole(): Promise<UserRole> {
    if (!this.authUser) {
      this.userRole = 'unauthorized';
      this.doctorClinicScope = null;
      saveCachedRole(null);
      return this.userRole;
    }

    const uid = this.authUser.uid;
    const cached = loadCachedRole(uid, this.labKey);
    if (cached && this.userRole === 'unauthorized') {
      this.userRole = cached.role;
      this.doctorClinicScope = cached.doctorClinicScope;
      this.emit();
    }

    const { auth } = ensureFirebaseApp(this.config);
    const rtdb = this.getDatabaseInstance();
    goOnline(rtdb);

    // Use the already-fresh sign-in token (with short timeout so slow mobile never hangs)
    if (auth.currentUser) {
      await withTimeout(auth.currentUser.getIdToken(false), 4000, 'Auth token').catch(
        () => undefined
      );
    }

    const rolePaths = [
      `allowed_admin/${this.labKey}/${uid}`,
      `allowed_collection/${this.labKey}/${uid}`,
      `allowed_bench/${this.labKey}/${uid}`,
      `allowed_managers/${this.labKey}/${uid}`,
      `allowed_doctors/${this.labKey}/${uid}`
    ] as const;

    // Fast bounded check (max 2 attempts, 4s timeout each — never hangs for minutes)
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let hadTransportError = false;
      let serverRespondedCount = 0;

      const results = await Promise.all(
        rolePaths.map((path) =>
          withTimeout(get(ref(rtdb, path)), 4000, 'Role check')
            .then((snap) => {
              serverRespondedCount += 1;
              return snap;
            })
            .catch(() => {
              hadTransportError = true;
              return null;
            })
        )
      );

      const [adminSnap, collectionSnap, benchSnap, managerSnap, doctorSnap] = results;
      const doctorVal = doctorSnap?.val() as unknown;

      let resolvedRole: UserRole | null = null;
      let resolvedClinic: string | null = null;

      if (adminSnap?.val() === true) {
        resolvedRole = 'admin';
      } else if (collectionSnap?.val() === true) {
        resolvedRole = 'collection';
      } else if (benchSnap?.val() === true) {
        resolvedRole = 'bench';
      } else if (managerSnap?.val() === true) {
        resolvedRole = 'manager';
      } else if (doctorVal === true) {
        resolvedRole = 'doctor';
      } else if (typeof doctorVal === 'string' && doctorVal.trim().length > 0) {
        resolvedRole = 'doctor';
        resolvedClinic = doctorVal.trim();
      }

      if (resolvedRole) {
        this.userRole = resolvedRole;
        this.doctorClinicScope = resolvedClinic;
        saveCachedRole({
          uid,
          labKey: this.labKey,
          role: resolvedRole,
          doctorClinicScope: resolvedClinic
        });
        this.emit();
        return this.userRole;
      }

      // If all 5 probes cleanly responded `null` from the server, account is genuinely unassigned
      if (!hadTransportError && serverRespondedCount === rolePaths.length) {
        if (attempt === 0) {
          await new Promise((resolve) => window.setTimeout(resolve, 400));
          continue;
        }
        this.userRole = 'unauthorized';
        this.doctorClinicScope = null;
        saveCachedRole(null);
        this.emit();
        return this.userRole;
      }

      // Transport/WebSocket timed out or errored — wait briefly once, then fall back offline-first
      if (attempt === 0) {
        goOnline(rtdb);
        await new Promise((resolve) => window.setTimeout(resolve, 600));
        continue;
      }

      // Mobile network couldn't reach RTDB within timeout: keep cached role or infer from
      // Firebase-verified hospital station email so staff can work offline immediately
      // (all RTDB reads/writes remain strictly enforced server-side once connected).
      if (cached) {
        this.userRole = cached.role;
        this.doctorClinicScope = cached.doctorClinicScope;
        this.emit();
        return this.userRole;
      }

      const inferred = inferStationRoleFromVerifiedEmail(this.authUser.email);
      if (inferred) {
        this.userRole = inferred.role;
        this.doctorClinicScope = inferred.doctorClinicScope;
        this.lastError =
          'Slow connection to Firebase Realtime Database — opened in offline-first mode and retrying in background.';
        this.emit();
        return this.userRole;
      }
    }

    this.userRole = 'unauthorized';
    this.doctorClinicScope = null;
    this.emit();
    return this.userRole;
  }

  private handleOnline = (): void => {
    if (!this.started) return;
    if (!this.authUser) {
      this.status = 'auth_required';
      this.emit();
      return;
    }
    this.lastError = null;
    this.allowlistDenied = false;
    void this.syncNow();
  };

  private handleOffline = (): void => {
    if (!this.started) return;
    this.status = 'offline';
    this.disconnectRealtime();
    this.emit();
  };

  private handleVisibilityChange = (): void => {
    if (!this.started || document.visibilityState !== 'visible') return;
    if (!this.authUser) return;
    if (isNavigatorOnline() && !this.allowlistDenied) {
      if (!this.realtimeConnected) {
        this.connectRealtime();
      }
      void this.syncNow();
    }
  };

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;

    const { auth } = ensureFirebaseApp(this.config);
    await auth.authStateReady();
    this.authUser = getCurrentStaffUser();

    await seedUnsyncedLocalOrdersToOutbox();
    await this.refreshOutboxCount();

    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
      window.addEventListener('offline', this.handleOffline);
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }

    this.unsubscribeAuth = subscribeStaffAuth((user) => {
      const prevUid = this.authUser?.uid ?? null;
      const nextUid = user?.uid ?? null;
      this.authUser = user;

      if (!this.started) return;

      if (!user) {
        this.allowlistDenied = false;
        this.lastError = null;
        this.userRole = 'unauthorized';
        this.doctorClinicScope = null;
        saveCachedRole(null);
        this.disconnectRealtime();
        void clearSyncedLocalClinicalCache();
        this.status = 'auth_required';
        this.emit();
        return;
      }

      if (prevUid !== nextUid) {
        this.allowlistDenied = false;
        this.lastError = null;
        this.userRole = 'unauthorized';
        this.doctorClinicScope = null;
        this.disconnectRealtime();
        this.status = isNavigatorOnline() ? 'syncing' : 'offline';
        this.emit();
        void clearSyncedLocalClinicalCache().then(() => {
          if (isNavigatorOnline()) {
            void this.syncNow();
          } else {
            this.status = 'offline';
            this.emit();
          }
        });
      }
    });

    this.pollTimer = window.setInterval(() => {
      if (
        !this.started ||
        !isNavigatorOnline() ||
        !this.authUser ||
        this.allowlistDenied ||
        this.userRole === 'unauthorized'
      ) {
        return;
      }
      if (!this.realtimeConnected || this.pendingOutboxCount > 0) {
        void this.syncNow();
      }
    }, 20_000);

    if (!this.authUser) {
      this.status = 'auth_required';
      this.emit();
      return;
    }

    if (!isNavigatorOnline()) {
      this.status = 'offline';
      this.emit();
      return;
    }

    await this.syncNow();
  }

  stop(): void {
    this.started = false;
    this.disconnectRealtime();

    if (this.unsubscribeAuth) {
      this.unsubscribeAuth();
      this.unsubscribeAuth = null;
    }
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline);
      window.removeEventListener('offline', this.handleOffline);
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  async onOrderCreated(order: Order, orderTests: OrderTest[]): Promise<void> {
    if (this.userRole !== 'admin' && this.userRole !== 'collection') return;
    await enqueueOutbox('order', order.id, order);
    for (const ot of orderTests) {
      await enqueueOutbox('order_test', ot.id, ot);
    }
    await this.refreshOutboxCount();
    this.emit();
    if (isNavigatorOnline() && this.authUser && !this.allowlistDenied) {
      void this.flushOutbox();
    }
  }

  async onOrderTestSaved(order: Order, orderTest: OrderTest): Promise<void> {
    if (this.userRole !== 'admin' && this.userRole !== 'bench') return;
    await enqueueOutbox('order', order.id, order);
    await enqueueOutbox('order_test', orderTest.id, orderTest);
    await this.refreshOutboxCount();
    this.emit();
    if (isNavigatorOnline() && this.authUser && !this.allowlistDenied) {
      void this.flushOutbox();
    }
  }

  async onOrderStatusChanged(order: Order): Promise<void> {
    if (
      this.userRole !== 'admin' &&
      this.userRole !== 'bench' &&
      this.userRole !== 'doctor'
    ) {
      return;
    }
    await enqueueOutbox('order', order.id, order);
    await this.refreshOutboxCount();
    this.emit();
    if (isNavigatorOnline() && this.authUser && !this.allowlistDenied) {
      void this.flushOutbox();
    }
  }

  async onCatalogUpdated(item: TestCatalogItem): Promise<void> {
    if (this.userRole !== 'admin') return;
    await enqueueOutbox('catalog', item.id, item);
    await this.refreshOutboxCount();
    this.emit();
    if (isNavigatorOnline() && this.authUser && !this.allowlistDenied) {
      void this.flushOutbox();
    }
  }

  async syncNow(workDate: string = getLocalWorkDate()): Promise<void> {
    if (!this.authUser) {
      this.status = 'auth_required';
      this.emit();
      return;
    }
    if (!isNavigatorOnline()) {
      this.status = 'offline';
      this.emit();
      return;
    }

    this.allowlistDenied = false;
    this.status = 'syncing';
    this.lastError = null;
    this.emit();

    try {
      const role = await this.detectUserRole();
      if (role === 'unauthorized') {
        this.markAllowlistDenied();
        return;
      }

      if (role !== 'manager') {
        await withTimeout(this.flushOutbox(), 10_000, 'Upload outbox').catch(
          () => undefined
        );
      }
      await withTimeout(this.pullLatest(workDate), 10_000, 'Sync pull');
      await this.refreshOutboxCount();
      this.lastSyncedAt = new Date().toISOString();
      this.status = this.pendingOutboxCount > 0 ? 'error' : 'connected';
      if (!this.realtimeConnected) {
        this.connectRealtime();
      }
      this.emit();
    } catch (err) {
      if (err instanceof AuthRequiredError) {
        this.status = 'auth_required';
        this.emit();
        return;
      }
      if (isPermissionDeniedError(err)) {
        this.markAllowlistDenied();
        return;
      }
      this.lastError = err instanceof Error ? err.message : 'Sync failed';
      this.status = isNavigatorOnline() ? 'error' : 'offline';
      this.emit();
    }
  }

  async flushOutbox(): Promise<void> {
    if (
      this.flushing ||
      this.userRole === 'manager' ||
      this.userRole === 'unauthorized' ||
      !isNavigatorOnline() ||
      !this.authUser ||
      this.allowlistDenied
    ) {
      return;
    }
    this.flushing = true;

    try {
      const items = await db.sync_outbox.orderBy('created_at').toArray();
      if (items.length === 0) return;

      const entityOrder: Record<SyncOutboxEntity, number> = {
        catalog: 0,
        order: 1,
        order_test: 2
      };
      items.sort((a, b) => {
        const diff = entityOrder[a.entity] - entityOrder[b.entity];
        return diff !== 0 ? diff : a.created_at.localeCompare(b.created_at);
      });

      for (const item of items) {
        try {
          await this.pushOutboxItem(item);
          await db.sync_outbox.delete(item.id);

          if (item.entity === 'order') {
            await db.orders.update(item.record_id, { synced: true });
          }
        } catch (err) {
          if (err instanceof AuthRequiredError) {
            this.status = 'auth_required';
            this.emit();
            return;
          }
          const msg = err instanceof Error ? err.message : 'Push failed';
          await db.sync_outbox.update(item.id, {
            attempts: item.attempts + 1,
            last_error: msg
          });
          this.lastError = msg;
          if (!isNavigatorOnline() || this.allowlistDenied || item.entity === 'order') {
            break;
          }
        }
      }

      await this.refreshOutboxCount();
      if (this.pendingOutboxCount === 0 && !this.allowlistDenied) {
        this.lastSyncedAt = new Date().toISOString();
        this.lastError = null;
        this.status = 'connected';
      } else if (!this.authUser) {
        this.status = 'auth_required';
      } else {
        this.status = isNavigatorOnline() ? 'error' : 'offline';
      }
      this.emit();
    } finally {
      this.flushing = false;
    }
  }

  private buildOutboundOrderPayload(order: Order): Record<string, unknown> {
    const minimizedName = formatLabNumber(order.lab_number);
    return stripUndefined({
      id: order.id,
      work_date: order.work_date,
      lab_number: Number(order.lab_number),
      patient_name: this.dataMinimization
        ? minimizedName
        : order.patient_name || minimizedName,
      age: order.age || undefined,
      sex: order.sex || '',
      clinic_id: order.clinic_id || undefined,
      doctor_name: order.doctor_name || undefined,
      receipt_no: this.dataMinimization ? undefined : order.receipt_no || undefined,
      total_paid: Number(order.total_paid) || 0,
      is_exempt: Boolean(order.is_exempt),
      status: order.status,
      created_at: order.created_at,
      ready_at: order.ready_at ?? undefined,
      called_in_at: order.called_in_at ?? undefined,
      delivered_at: order.delivered_at ?? undefined
    });
  }

  private async pushOutboxItem(item: SyncOutboxItem): Promise<void> {
    if (!this.authUser) {
      throw new AuthRequiredError();
    }
    const rtdb = this.getDatabaseInstance();

    if (item.entity === 'order') {
      const order = JSON.parse(item.payload) as Order;
      const orderPath = `${this.ordersDayPath(order.work_date)}/${order.id}`;
      const orderRef = ref(rtdb, orderPath);

      const statusSnap = await get(ref(rtdb, `${orderPath}/status`));
      const remoteStatus = statusSnap.exists() ? (statusSnap.val() as unknown) : null;

      if (remoteStatus === 'DELIVERED') {
        const localOrder = await db.orders.get(order.id);
        if (localOrder && localOrder.status !== 'DELIVERED') {
          await db.orders.update(order.id, { status: 'DELIVERED' });
        }
        return;
      }

      // DOCTOR: child-level patches ONLY (called_in_at, COMPLETE/READY -> DELIVERED)
      if (this.userRole === 'doctor') {
        const doctorPatch: Record<string, unknown> = {};
        if (order.called_in_at) {
          doctorPatch.called_in_at = order.called_in_at;
        }
        if (
          order.status === 'DELIVERED' &&
          (remoteStatus === 'COMPLETE' || remoteStatus === 'READY')
        ) {
          doctorPatch.status = 'DELIVERED';
          doctorPatch.delivered_at = order.delivered_at || new Date().toISOString();
        }
        if (Object.keys(doctorPatch).length > 0) {
          await update(orderRef, doctorPatch);
        }
        return;
      }

      // BENCH: child-level patches ONLY on existing orders (status, ready_at, delivered_at)
      if (this.userRole === 'bench') {
        if (!isValidOrderStatus(remoteStatus)) return; // Bench never creates new orders
        const benchPatch: Record<string, unknown> = {};
        if (ORDER_STATUS_RANK[order.status] > ORDER_STATUS_RANK[remoteStatus]) {
          benchPatch.status = order.status;
        }
        if (order.ready_at && (order.status === 'READY' || order.status === 'DELIVERED')) {
          benchPatch.ready_at = order.ready_at;
        }
        if (order.status === 'DELIVERED' && (remoteStatus === 'COMPLETE' || remoteStatus === 'READY')) {
          benchPatch.status = 'DELIVERED';
          benchPatch.delivered_at = order.delivered_at || new Date().toISOString();
        }
        if (Object.keys(benchPatch).length > 0) {
          await update(orderRef, benchPatch);
        }
        return;
      }

      // COLLECTION: create-only (`!data.exists()` with `status === 'COLLECTED'`)
      if (this.userRole === 'collection') {
        if (remoteStatus !== null) return; // Already created on server
        const payload = this.buildOutboundOrderPayload({
          ...order,
          status: 'COLLECTED'
        });
        await set(orderRef, payload);
        return;
      }

      // ADMIN: full non-delivered upsert with monotonic status protection
      if (this.userRole === 'admin') {
        if (
          isValidOrderStatus(remoteStatus) &&
          ORDER_STATUS_RANK[remoteStatus] > ORDER_STATUS_RANK[order.status]
        ) {
          const fullPayload = this.buildOutboundOrderPayload({
            ...order,
            status: remoteStatus
          });
          delete fullPayload.status;
          await update(orderRef, fullPayload);
          return;
        }
        const payload = this.buildOutboundOrderPayload(order);
        await set(orderRef, payload);
      }
      return;
    }

    if (item.entity === 'order_test') {
      if (
        this.userRole !== 'admin' &&
        this.userRole !== 'collection' &&
        this.userRole !== 'bench'
      ) {
        return;
      }
      const ot = JSON.parse(item.payload) as OrderTest;
      const parentOrder = await db.orders.get(ot.order_id);
      const workDate =
        parentOrder?.work_date || this.activeWorkDate || getLocalWorkDate();

      const parentStatusSnap = await get(
        ref(rtdb, `${this.ordersDayPath(workDate)}/${ot.order_id}/status`)
      );
      if (parentStatusSnap.exists() && parentStatusSnap.val() === 'DELIVERED') {
        return;
      }

      const testRef = ref(rtdb, `${this.orderTestsDayPath(workDate)}/${ot.id}`);

      // Collection creates initial PENDING shells ONLY
      if (this.userRole === 'collection') {
        const existingSnap = await get(testRef);
        if (existingSnap.exists()) return;
        await set(testRef, {
          id: ot.id,
          order_id: ot.order_id,
          test_id: ot.test_id,
          section: ot.section,
          result_value: '',
          flag: '',
          status: 'PENDING'
        });
        return;
      }

      const payload = stripUndefined({
        id: ot.id,
        order_id: ot.order_id,
        test_id: ot.test_id,
        section: ot.section,
        result_value: ot.result_value ?? '',
        flag: ot.flag ?? '',
        status: ot.status,
        completed_by: ot.completed_by ?? undefined,
        completed_at: ot.completed_at ?? undefined
      });

      await set(testRef, payload);
      return;
    }

    if (item.entity === 'catalog') {
      if (this.userRole !== 'admin') return;
      const cat = JSON.parse(item.payload) as TestCatalogItem;
      const catRef = ref(rtdb, `${this.catalogPath()}/${cat.id}`);
      await set(catRef, stripUndefined({ ...cat }));
    }
  }

  private async pushRemoteOrderComplete(order: Order): Promise<void> {
    if (this.userRole !== 'admin' && this.userRole !== 'bench') return;
    try {
      const rtdb = this.getDatabaseInstance();
      await update(
        ref(rtdb, `${this.ordersDayPath(order.work_date)}/${order.id}`),
        { status: 'COMPLETE' }
      );
    } catch {
      // Non-fatal: outbox / next sync will converge
    }
  }

  private async mergeRemoteOrdersMap(
    ordersData: Record<string, Record<string, unknown>> | null
  ): Promise<string[]> {
    if (!ordersData || typeof ordersData !== 'object') return [];
    const outboxItems = await db.sync_outbox.toArray();
    const pendingOutboxIds = new Set(outboxItems.map((i) => i.id));
    const mergedOrderIds: string[] = [];

    await db.transaction('rw', db.orders, async () => {
      for (const rawOrder of Object.values(ordersData)) {
        if (!rawOrder || typeof rawOrder !== 'object' || !rawOrder.id) continue;
        const normalized = normalizeFirebaseOrder(rawOrder);
        await mergeLocalOrder(normalized, pendingOutboxIds);
        mergedOrderIds.push(normalized.id);
      }
    });

    return mergedOrderIds;
  }

  private async mergeRemoteOrderTestsMap(
    testsData: Record<string, Record<string, unknown>> | null
  ): Promise<void> {
    if (!testsData || typeof testsData !== 'object') return;
    const outboxItems = await db.sync_outbox.toArray();
    const pendingOutboxIds = new Set(outboxItems.map((i) => i.id));
    const newlyCompletedOrders: Order[] = [];

    await db.transaction('rw', db.orders, db.order_tests, async () => {
      const touchedOrderIds = new Set<string>();
      for (const rawTest of Object.values(testsData)) {
        if (!rawTest || typeof rawTest !== 'object' || !rawTest.id) continue;
        const ot = normalizeFirebaseOrderTest(rawTest);
        await mergeLocalOrderTest(ot, pendingOutboxIds);
        touchedOrderIds.add(ot.order_id);
      }

      for (const orderId of touchedOrderIds) {
        const completed = await reconcileOrderCompletion(orderId);
        if (completed) newlyCompletedOrders.push(completed);
      }
    });

    for (const completed of newlyCompletedOrders) {
      await this.pushRemoteOrderComplete(completed);
    }
  }

  private async pullClinicScopedTests(workDate: string, orderIds: string[]): Promise<void> {
    if (orderIds.length === 0) return;
    const rtdb = this.getDatabaseInstance();
    const testsRef = ref(rtdb, this.orderTestsDayPath(workDate));

    for (let i = 0; i < orderIds.length; i += 6) {
      const batch = orderIds.slice(i, i + 6);
      await Promise.all(
        batch.map(async (orderId) => {
          const snap = await get(query(testsRef, orderByChild('order_id'), equalTo(orderId)));
          const val = (snap.val() as Record<string, Record<string, unknown>> | null) ?? null;
          await this.mergeRemoteOrderTestsMap(val);
        })
      );
    }
  }

  async pullLatest(workDate: string = getLocalWorkDate()): Promise<void> {
    if (!isNavigatorOnline() || !this.authUser || this.userRole === 'unauthorized') return;

    if (workDate !== this.activeWorkDate) {
      this.activeWorkDate = workDate;
      if (this.started) {
        this.disconnectRealtime();
        this.connectRealtime();
      }
    }

    const rtdb = this.getDatabaseInstance();

    // Clinic-scoped Doctor queries ONLY their single clinic_id from Firebase
    if (this.userRole === 'doctor' && this.doctorClinicScope) {
      const [ordersSnap, catalogSnap] = await Promise.all([
        get(
          query(
            ref(rtdb, this.ordersDayPath(workDate)),
            orderByChild('clinic_id'),
            equalTo(this.doctorClinicScope)
          )
        ),
        get(ref(rtdb, this.catalogPath()))
      ]);

      const catalogData = (catalogSnap.val() as Record<
        string,
        Record<string, unknown>
      > | null) ?? null;
      if (catalogData) {
        await db.transaction('rw', db.tests_catalog, async () => {
          for (const rawCat of Object.values(catalogData)) {
            if (!rawCat || typeof rawCat !== 'object' || !rawCat.id) continue;
            await db.tests_catalog.put(normalizeFirebaseCatalog(rawCat));
          }
        });
      }

      const ordersData = (ordersSnap.val() as Record<
        string,
        Record<string, unknown>
      > | null) ?? null;
      const clinicOrderIds = await this.mergeRemoteOrdersMap(ordersData);
      await this.pullClinicScopedTests(workDate, clinicOrderIds);
      return;
    }

    const [ordersSnap, testsSnap, catalogSnap] = await Promise.all([
      get(ref(rtdb, this.ordersDayPath(workDate))),
      get(ref(rtdb, this.orderTestsDayPath(workDate))),
      get(ref(rtdb, this.catalogPath()))
    ]);

    const ordersData = (ordersSnap.val() as Record<
      string,
      Record<string, unknown>
    > | null) ?? null;
    const testsData = (testsSnap.val() as Record<
      string,
      Record<string, unknown>
    > | null) ?? null;
    const catalogData = (catalogSnap.val() as Record<
      string,
      Record<string, unknown>
    > | null) ?? null;

    const remoteCatalog = catalogData ? Object.values(catalogData) : [];
    const outboxItems = await db.sync_outbox.toArray();
    const pendingOutboxIds = new Set(outboxItems.map((i) => i.id));

    await db.transaction('rw', db.tests_catalog, async () => {
      for (const rawCat of remoteCatalog) {
        if (!rawCat || typeof rawCat !== 'object' || !rawCat.id) continue;
        const cat = normalizeFirebaseCatalog(rawCat);
        if (pendingOutboxIds.has(`catalog:${cat.id}`)) continue;
        await db.tests_catalog.put(cat);
      }
    });

    await this.mergeRemoteOrdersMap(ordersData);
    await this.mergeRemoteOrderTestsMap(testsData);
  }

  async pullDateRange(workDates: string[]): Promise<void> {
    if (
      !isNavigatorOnline() ||
      !this.authUser ||
      (this.userRole !== 'admin' && this.userRole !== 'manager') ||
      workDates.length === 0
    ) {
      return;
    }
    const rtdb = this.getDatabaseInstance();
    goOnline(rtdb);

    for (let i = 0; i < workDates.length; i += 5) {
      const batch = workDates.slice(i, i + 5);
      await Promise.all(
        batch.map(async (d) => {
          const [ordersSnap, testsSnap] = await Promise.all([
            get(ref(rtdb, this.ordersDayPath(d))),
            get(ref(rtdb, this.orderTestsDayPath(d)))
          ]);
          const ordersData = (ordersSnap.val() as Record<
            string,
            Record<string, unknown>
          > | null) ?? null;
          const testsData = (testsSnap.val() as Record<
            string,
            Record<string, unknown>
          > | null) ?? null;
          await this.mergeRemoteOrdersMap(ordersData);
          await this.mergeRemoteOrderTestsMap(testsData);
        })
      );
    }
  }

  private connectRealtime(): void {
    if (
      !this.started ||
      !isNavigatorOnline() ||
      !this.authUser ||
      this.allowlistDenied ||
      this.userRole === 'unauthorized'
    ) {
      return;
    }
    if (this.realtimeUnsubs.length > 0) {
      return;
    }

    const rtdb = this.getDatabaseInstance();
    goOnline(rtdb);

    const handleReadError = (err: Error) => {
      if (!this.started) return;
      if (isPermissionDeniedError(err)) {
        this.markAllowlistDenied();
        return;
      }
      this.lastError = err.message || 'Realtime sync error';
      this.realtimeConnected = false;
      this.emit();
    };

    const unsubConnected = onValue(ref(rtdb, '.info/connected'), (snap) => {
      if (!this.started) return;
      const connected = snap.val() === true;
      this.realtimeConnected = connected;
      if (connected && this.pendingOutboxCount === 0 && !this.allowlistDenied) {
        this.status = 'connected';
      }
      this.emit();
    });

    if (this.userRole === 'doctor' && this.doctorClinicScope) {
      const scopedOrdersQuery = query(
        ref(rtdb, this.ordersDayPath(this.activeWorkDate)),
        orderByChild('clinic_id'),
        equalTo(this.doctorClinicScope)
      );
      const unsubScopedOrders = onValue(
        scopedOrdersQuery,
        (snap) => {
          if (!this.started) return;
          const val = (snap.val() as Record<string, Record<string, unknown>> | null) ?? null;
          void this.mergeRemoteOrdersMap(val).then((orderIds) =>
            this.pullClinicScopedTests(this.activeWorkDate, orderIds).then(() => {
              this.lastSyncedAt = new Date().toISOString();
              if (this.pendingOutboxCount === 0 && !this.allowlistDenied) {
                this.status = 'connected';
              }
              this.emit();
            })
          );
        },
        handleReadError
      );
      this.realtimeUnsubs = [unsubConnected, unsubScopedOrders];
      return;
    }

    const unsubOrders = onValue(
      ref(rtdb, this.ordersDayPath(this.activeWorkDate)),
      (snap) => {
        if (!this.started) return;
        const val = (snap.val() as Record<string, Record<string, unknown>> | null) ?? null;
        void this.mergeRemoteOrdersMap(val).then(() => {
          this.lastSyncedAt = new Date().toISOString();
          if (this.pendingOutboxCount === 0 && !this.allowlistDenied) {
            this.status = 'connected';
          }
          this.emit();
        });
      },
      handleReadError
    );

    const unsubTests = onValue(
      ref(rtdb, this.orderTestsDayPath(this.activeWorkDate)),
      (snap) => {
        if (!this.started) return;
        const val = (snap.val() as Record<string, Record<string, unknown>> | null) ?? null;
        void this.mergeRemoteOrderTestsMap(val).then(() => {
          this.lastSyncedAt = new Date().toISOString();
          this.emit();
        });
      },
      handleReadError
    );

    this.realtimeUnsubs = [unsubConnected, unsubOrders, unsubTests];
  }

  private disconnectRealtime(): void {
    for (const unsub of this.realtimeUnsubs) {
      try {
        unsub();
      } catch {
        // Ignore unsubscribe errors
      }
    }
    this.realtimeUnsubs = [];
    this.realtimeConnected = false;
    if (this.rtdb) {
      try {
        goOffline(this.rtdb);
      } catch {
        // Ignore offline errors
      }
    }
  }
}

export async function testFirebaseConnection(
  config: FirebaseSyncConfig
): Promise<{ ok: boolean; error?: string }> {
  const cleanUrl = config.databaseUrl.trim().replace(/\/+$/, '');
  const cleanKey = config.apiKey.trim();
  const labKey = sanitizeFirebaseKey(config.labId || 'default');

  if (!cleanKey || !cleanUrl) {
    return {
      ok: false,
      error: 'Firebase Web API Key and Realtime Database URL are required.'
    };
  }
  if (
    !/^https:\/\//i.test(cleanUrl) &&
    !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(cleanUrl)
  ) {
    return {
      ok: false,
      error:
        'Firebase Database URL must start with https:// (e.g. https://your-project-default-rtdb.europe-west1.firebasedatabase.app).'
    };
  }

  try {
    const { app, auth } = ensureFirebaseApp({
      ...config,
      apiKey: cleanKey,
      databaseUrl: cleanUrl
    });
    await auth.authStateReady();

    if (!auth.currentUser) {
      const anonRes = await fetch(
        `${cleanUrl}/labs/${encodeURIComponent(labKey)}/tests_catalog.json?shallow=true`
      );
      if (anonRes.status === 401 || anonRes.status === 403) {
        return { ok: true };
      }
      if (anonRes.status === 404) {
        return {
          ok: false,
          error: 'HTTP 404: Database URL not found. Check your Firebase Realtime Database URL.'
        };
      }
      if (anonRes.ok) {
        return {
          ok: false,
          error:
            'Security warning: Database accepted an unauthenticated request! Publish firebase/database.rules.json immediately.'
        };
      }
      return { ok: false, error: `HTTP ${anonRes.status}: ${anonRes.statusText}` };
    }

    const rtdb = getDatabase(app, cleanUrl);
    goOnline(rtdb);
    await get(ref(rtdb, `labs/${labKey}/tests_catalog`));
    return { ok: true };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      const uid = getCurrentStaffUser()?.uid ?? 'unknown';
      return {
        ok: false,
        error: `Access denied (PERMISSION_DENIED): Signed-in UID "${uid}" has no assigned role under /allowed_admin, /allowed_collection, /allowed_bench, /allowed_doctors, or /allowed_managers for "${labKey}".`
      };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error'
    };
  }
}

class DynamicSyncManager implements SyncAdapter {
  private dataMinimization = false;
  private active: SyncAdapter = new LocalOnlySyncAdapter(false);
  private unsubscribeActive: (() => void) | null = null;
  private listeners = new Set<SyncStatusListener>();

  get mode(): SyncProvider {
    return this.active.mode;
  }

  getStatus(): SyncStatus {
    return this.active.getStatus();
  }

  getSnapshot(): SyncSnapshot {
    return this.active.getSnapshot();
  }

  subscribe(listener: SyncStatusListener): () => void {
    this.listeners.add(listener);
    listener(this.active.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners(snap: SyncSnapshot): void {
    this.listeners.forEach((fn) => fn(snap));
  }

  setDataMinimization(enabled: boolean): void {
    this.dataMinimization = enabled;
    this.active.setDataMinimization(enabled);
  }

  async configure(
    config: SyncConfig | null,
    dataMinimization: boolean = this.dataMinimization
  ): Promise<void> {
    this.dataMinimization = dataMinimization;
    if (this.unsubscribeActive) {
      this.unsubscribeActive();
      this.unsubscribeActive = null;
    }
    this.active.stop();

    this.active = config
      ? new FirebaseSyncAdapter(config, this.dataMinimization)
      : new LocalOnlySyncAdapter(this.dataMinimization);

    this.unsubscribeActive = this.active.subscribe((snap) => {
      this.notifyListeners(snap);
    });

    await this.active.start();
  }

  async start(): Promise<void> {
    await this.active.start();
  }

  stop(): void {
    this.active.stop();
  }

  onOrderCreated(order: Order, orderTests: OrderTest[]): Promise<void> {
    return this.active.onOrderCreated(order, orderTests);
  }

  onOrderTestSaved(order: Order, orderTest: OrderTest): Promise<void> {
    return this.active.onOrderTestSaved(order, orderTest);
  }

  onOrderStatusChanged(order: Order): Promise<void> {
    return this.active.onOrderStatusChanged(order);
  }

  onCatalogUpdated(item: TestCatalogItem): Promise<void> {
    return this.active.onCatalogUpdated(item);
  }

  pullLatest(workDate?: string): Promise<void> {
    return this.active.pullLatest(workDate);
  }

  pullDateRange(workDates: string[]): Promise<void> {
    return this.active.pullDateRange(workDates);
  }

  syncNow(workDate?: string): Promise<void> {
    return this.active.syncNow(workDate);
  }
}

export const syncManager = new DynamicSyncManager();
export const syncAdapter: SyncAdapter = syncManager;
