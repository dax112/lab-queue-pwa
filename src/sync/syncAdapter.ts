import { db } from '../db/schema';
import type {
  FirebaseSyncConfig,
  Order,
  OrderStatus,
  OrderTest,
  ReadyBoardItem,
  StaffAuthUser,
  SyncConfig,
  SyncOutboxEntity,
  SyncOutboxItem,
  SyncProvider,
  TestCatalogItem
} from '../types/lab';
import { formatLabNumber, getLocalWorkDate } from '../utils/format';
import {
  forceRefreshStaffIdToken,
  getCurrentStaffUser,
  getValidStaffIdToken,
  subscribeStaffAuth
} from './firebaseAuth';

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
  pendingOutboxCount: number;
  lastSyncedAt: string | null;
  realtimeConnected: boolean;
  lastError: string | null;
  authUser: StaffAuthUser | null;
  dataMinimization: boolean;
  remoteReadyBoard: ReadyBoardItem[];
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

function formatReadyBoardKey(labNumber: number): string {
  return String(Math.max(1, Math.floor(labNumber))).padStart(3, '0');
}

function parseReadyBoardKey(key: string): number | null {
  if (!/^\d{1,6}$/.test(key)) return null;
  const num = Number(key);
  return Number.isInteger(num) && num > 0 ? num : null;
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
    receipt_no: keepLocalIdentity
      ? existing.receipt_no
      : incoming.receipt_no ?? existing.receipt_no,
    status: keepLocalStatus ? existing.status : incoming.status,
    ready_at: incoming.ready_at ?? existing.ready_at ?? null,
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
      pendingOutboxCount: 0,
      lastSyncedAt: null,
      realtimeConnected: false,
      lastError: null,
      authUser: getCurrentStaffUser(),
      dataMinimization: this.dataMinimization,
      remoteReadyBoard: []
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
    receipt_no:
      typeof raw.receipt_no === 'string' && raw.receipt_no
        ? raw.receipt_no
        : undefined,
    total_paid: Number(raw.total_paid) || 0,
    is_exempt: Boolean(raw.is_exempt),
    status: isValidOrderStatus(raw.status) ? raw.status : 'COLLECTED',
    created_at: String(raw.created_at || new Date().toISOString()),
    ready_at: typeof raw.ready_at === 'string' ? raw.ready_at : null,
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
 * Locked-Down Offline-First Firebase Authentication + Realtime Database Sync Adapter.
 *
 * Security controls:
 * - Authenticates every REST & SSE request with a verified Firebase Auth ID token (`?auth=`).
 * - Expects server-side `/allowed_staff/$labId/$uid === true` enforcement in `database.rules.json`.
 * - Isolates Ready Board state in `/labs/$labId/ready_board/$labNumber` (`{ status: 'READY', updated_at }` ONLY).
 * - Supports Data Minimization (`Lab # + Age/Sex` only, keeping patient names local on the collection device).
 */
export class FirebaseSyncAdapter implements SyncAdapter {
  readonly mode = 'firebase' as const;

  private config: FirebaseSyncConfig;
  private databaseUrl: string;
  private labKey: string;
  private dataMinimization: boolean;

  private listeners = new Set<SyncStatusListener>();
  private status: SyncStatus = 'auth_required';
  private pendingOutboxCount = 0;
  private lastSyncedAt: string | null = null;
  private realtimeConnected = false;
  private lastError: string | null = null;
  private authUser: StaffAuthUser | null = getCurrentStaffUser();
  private readyBoardMap = new Map<number, ReadyBoardItem>();

  private activeWorkDate: string = getLocalWorkDate();
  private started = false;
  private flushing = false;
  private allowlistDenied = false;

  private ordersEs: EventSource | null = null;
  private testsEs: EventSource | null = null;
  private readyEs: EventSource | null = null;

  private reconnectTimer: number | null = null;
  private pollTimer: number | null = null;
  private tokenCycleTimer: number | null = null;
  private pullDebounceTimer: number | null = null;
  private reconnectAttempt = 0;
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

  setDataMinimization(enabled: boolean): void {
    this.dataMinimization = enabled;
    this.emit();
  }

  getStatus(): SyncStatus {
    return this.status;
  }

  private getFilteredReadyBoard(): ReadyBoardItem[] {
    const items: ReadyBoardItem[] = [];
    for (const entry of this.readyBoardMap.values()) {
      const entryDate = getLocalWorkDate(new Date(entry.updated_at));
      if (entryDate === this.activeWorkDate) {
        items.push(entry);
      }
    }
    items.sort((a, b) => {
      const diff =
        new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
      return diff !== 0 ? diff : b.lab_number - a.lab_number;
    });
    return items;
  }

  getSnapshot(): SyncSnapshot {
    return {
      mode: 'firebase',
      status: this.status,
      pendingOutboxCount: this.pendingOutboxCount,
      lastSyncedAt: this.lastSyncedAt,
      realtimeConnected: this.realtimeConnected,
      lastError: this.lastError,
      authUser: this.authUser,
      dataMinimization: this.dataMinimization,
      remoteReadyBoard: this.getFilteredReadyBoard()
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

  private labBaseUrl(): string {
    return `${this.databaseUrl}/labs/${encodeURIComponent(this.labKey)}`;
  }

  private ordersDayUrl(workDate: string): string {
    return `${this.labBaseUrl()}/orders/${encodeURIComponent(workDate)}`;
  }

  private orderTestsDayUrl(workDate: string): string {
    return `${this.labBaseUrl()}/order_tests/${encodeURIComponent(workDate)}`;
  }

  private readyBoardBaseUrl(): string {
    return `${this.labBaseUrl()}/ready_board`;
  }

  private withAuthParam(url: string, idToken: string): string {
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}auth=${encodeURIComponent(idToken)}`;
  }

  private allowlistErrorMessage(): string {
    const uid = this.authUser?.uid ?? 'unknown';
    return `Access denied (401): Staff UID "${uid}" is not listed under /allowed_staff/${this.labKey} in Firebase Console.`;
  }

  private async authedFetch(url: string, init?: RequestInit): Promise<Response> {
    const token = await getValidStaffIdToken(this.config.apiKey);
    if (!token) {
      this.authUser = getCurrentStaffUser();
      this.status = 'auth_required';
      this.disconnectRealtime();
      this.emit();
      throw new AuthRequiredError();
    }

    let res = await fetch(this.withAuthParam(url, token), init);
    if (res.status === 401) {
      const refreshed = await forceRefreshStaffIdToken(this.config.apiKey);
      if (!refreshed) {
        this.authUser = getCurrentStaffUser();
        this.status = 'auth_required';
        this.disconnectRealtime();
        this.emit();
        throw new AuthRequiredError();
      }
      res = await fetch(this.withAuthParam(url, refreshed), init);
    }

    if (res.status === 401 || res.status === 403) {
      this.allowlistDenied = true;
      this.disconnectRealtime();
      const msg = this.allowlistErrorMessage();
      this.lastError = msg;
      this.status = 'error';
      this.emit();
      throw new Error(msg);
    }

    this.allowlistDenied = false;
    return res;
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
    void this.connectRealtime();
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
        void this.connectRealtime();
      }
      void this.syncNow();
    }
  };

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;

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
        this.readyBoardMap.clear();
        this.disconnectRealtime();
        this.status = 'auth_required';
        this.emit();
        return;
      }

      if (prevUid !== nextUid) {
        this.allowlistDenied = false;
        this.lastError = null;
        if (isNavigatorOnline()) {
          void this.connectRealtime();
          void this.syncNow();
        } else {
          this.status = 'offline';
          this.emit();
        }
      }
    });

    this.pollTimer = window.setInterval(() => {
      if (!this.started || !isNavigatorOnline() || !this.authUser || this.allowlistDenied) {
        return;
      }
      if (!this.realtimeConnected || this.pendingOutboxCount > 0) {
        void this.syncNow();
      }
    }, 20_000);

    // Proactively cycle SSE streams with a refreshed ID token every 45 minutes
    this.tokenCycleTimer = window.setInterval(() => {
      if (!this.started || !isNavigatorOnline() || !this.authUser || this.allowlistDenied) {
        return;
      }
      void forceRefreshStaffIdToken(this.config.apiKey).then((token) => {
        if (token && this.started) {
          this.disconnectRealtime();
          void this.connectRealtime();
        }
      });
    }, 45 * 60 * 1000);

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

    await this.connectRealtime();
    await this.syncNow();
  }

  stop(): void {
    this.started = false;
    this.disconnectRealtime();

    if (this.unsubscribeAuth) {
      this.unsubscribeAuth();
      this.unsubscribeAuth = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.tokenCycleTimer !== null) {
      window.clearInterval(this.tokenCycleTimer);
      this.tokenCycleTimer = null;
    }
    if (this.pullDebounceTimer !== null) {
      window.clearTimeout(this.pullDebounceTimer);
      this.pullDebounceTimer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline);
      window.removeEventListener('offline', this.handleOffline);
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  async onOrderCreated(order: Order, orderTests: OrderTest[]): Promise<void> {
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
    await enqueueOutbox('order', order.id, order);
    await enqueueOutbox('order_test', orderTest.id, orderTest);
    await this.refreshOutboxCount();
    this.emit();
    if (isNavigatorOnline() && this.authUser && !this.allowlistDenied) {
      void this.flushOutbox();
    }
  }

  async onOrderStatusChanged(order: Order): Promise<void> {
    await enqueueOutbox('order', order.id, order);
    await this.refreshOutboxCount();
    this.emit();
    if (isNavigatorOnline() && this.authUser && !this.allowlistDenied) {
      void this.flushOutbox();
    }
  }

  async onCatalogUpdated(item: TestCatalogItem): Promise<void> {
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
      await this.flushOutbox();
      await this.pullLatest(workDate);
      await this.refreshOutboxCount();
      this.lastSyncedAt = new Date().toISOString();
      this.status = this.pendingOutboxCount > 0 ? 'error' : 'connected';
      if (!this.realtimeConnected) {
        void this.connectRealtime();
      }
      this.emit();
    } catch (err) {
      if (err instanceof AuthRequiredError) {
        this.status = 'auth_required';
        this.emit();
        return;
      }
      this.lastError = err instanceof Error ? err.message : 'Sync failed';
      this.status = isNavigatorOnline() ? 'error' : 'offline';
      this.emit();
    }
  }

  async flushOutbox(): Promise<void> {
    if (this.flushing || !isNavigatorOnline() || !this.authUser || this.allowlistDenied) {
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
      receipt_no: this.dataMinimization ? undefined : order.receipt_no || undefined,
      total_paid: Number(order.total_paid) || 0,
      is_exempt: Boolean(order.is_exempt),
      status: order.status,
      created_at: order.created_at,
      ready_at: order.ready_at ?? undefined,
      delivered_at: order.delivered_at ?? undefined
    });
  }

  private async syncReadyBoardNode(
    labNumber: number,
    effectiveStatus: OrderStatus,
    readyAt?: string | null
  ): Promise<void> {
    const key = formatReadyBoardKey(labNumber);
    const readyUrl = `${this.readyBoardBaseUrl()}/${encodeURIComponent(key)}.json`;

    if (effectiveStatus === 'READY') {
      const updatedAt = readyAt || new Date().toISOString();
      const body = {
        status: 'READY' as const,
        updated_at: updatedAt
      };
      const res = await this.authedFetch(readyUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => res.statusText);
        throw new Error(`Firebase ready_board put (${res.status}): ${txt}`);
      }
      this.readyBoardMap.set(labNumber, {
        lab_number: labNumber,
        status: 'READY',
        updated_at: updatedAt
      });
      return;
    }

    if (effectiveStatus === 'DELIVERED') {
      const res = await this.authedFetch(readyUrl, { method: 'DELETE' });
      if (!res.ok) {
        const txt = await res.text().catch(() => res.statusText);
        throw new Error(`Firebase ready_board delete (${res.status}): ${txt}`);
      }
      this.readyBoardMap.delete(labNumber);
    }
  }

  private async pushOutboxItem(item: SyncOutboxItem): Promise<void> {
    if (item.entity === 'order') {
      const order = JSON.parse(item.payload) as Order;
      const orderUrl = `${this.ordersDayUrl(order.work_date)}/${encodeURIComponent(
        order.id
      )}.json`;

      let effectiveStatus: OrderStatus = order.status;

      // Protect monotonic forward status progression on Firebase when pushing COLLECTED
      if (order.status === 'COLLECTED') {
        const statusRes = await this.authedFetch(
          `${this.ordersDayUrl(order.work_date)}/${encodeURIComponent(
            order.id
          )}/status.json`
        );
        if (statusRes.ok) {
          const remoteStatus = (await statusRes.json()) as unknown;
          if (
            isValidOrderStatus(remoteStatus) &&
            ORDER_STATUS_RANK[remoteStatus] > ORDER_STATUS_RANK[order.status]
          ) {
            effectiveStatus = remoteStatus;
            if (remoteStatus !== 'DELIVERED') {
              const fullPayload = this.buildOutboundOrderPayload({
                ...order,
                status: remoteStatus
              });
              delete fullPayload.status;
              const patchRes = await this.authedFetch(orderUrl, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(fullPayload)
              });
              if (!patchRes.ok) {
                const txt = await patchRes.text().catch(() => patchRes.statusText);
                throw new Error(`Firebase order patch (${patchRes.status}): ${txt}`);
              }
            }
            const localOrder = await db.orders.get(order.id);
            if (
              localOrder &&
              ORDER_STATUS_RANK[remoteStatus] > ORDER_STATUS_RANK[localOrder.status]
            ) {
              await db.orders.update(order.id, { status: remoteStatus });
            }
            await this.syncReadyBoardNode(
              order.lab_number,
              effectiveStatus,
              order.ready_at
            );
            return;
          }
        }
      }

      const payload = this.buildOutboundOrderPayload(order);
      const res = await this.authedFetch(orderUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => res.statusText);
        throw new Error(`Firebase order put (${res.status}): ${txt}`);
      }

      await this.syncReadyBoardNode(
        order.lab_number,
        effectiveStatus,
        order.ready_at
      );
      return;
    }

    if (item.entity === 'order_test') {
      const ot = JSON.parse(item.payload) as OrderTest;
      const parentOrder = await db.orders.get(ot.order_id);
      const workDate =
        parentOrder?.work_date || this.activeWorkDate || getLocalWorkDate();
      const testUrl = `${this.orderTestsDayUrl(workDate)}/${encodeURIComponent(
        ot.id
      )}.json`;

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

      const res = await this.authedFetch(testUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => res.statusText);
        throw new Error(`Firebase order_test put (${res.status}): ${txt}`);
      }
      return;
    }

    if (item.entity === 'catalog') {
      const cat = JSON.parse(item.payload) as TestCatalogItem;
      const catUrl = `${this.labBaseUrl()}/tests_catalog/${encodeURIComponent(
        cat.id
      )}.json`;
      const res = await this.authedFetch(catUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(stripUndefined({ ...cat }))
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => res.statusText);
        throw new Error(`Firebase catalog put (${res.status}): ${txt}`);
      }
    }
  }

  private async pushRemoteOrderComplete(order: Order): Promise<void> {
    try {
      await this.authedFetch(
        `${this.ordersDayUrl(order.work_date)}/${encodeURIComponent(order.id)}.json`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'COMPLETE' })
        }
      );
    } catch {
      // Non-fatal: outbox / next sync will converge
    }
  }

  async pullLatest(workDate: string = getLocalWorkDate()): Promise<void> {
    if (!isNavigatorOnline() || !this.authUser) return;

    if (workDate !== this.activeWorkDate) {
      this.activeWorkDate = workDate;
      if (this.started) {
        this.disconnectRealtime();
        void this.connectRealtime();
      }
    }

    const [ordersRes, testsRes, catalogRes, readyRes] = await Promise.all([
      this.authedFetch(`${this.ordersDayUrl(workDate)}.json`),
      this.authedFetch(`${this.orderTestsDayUrl(workDate)}.json`),
      this.authedFetch(`${this.labBaseUrl()}/tests_catalog.json`),
      this.authedFetch(`${this.readyBoardBaseUrl()}.json`)
    ]);

    if (!ordersRes.ok) {
      throw new Error(`Firebase orders pull failed (${ordersRes.status})`);
    }
    if (!testsRes.ok) {
      throw new Error(`Firebase order_tests pull failed (${testsRes.status})`);
    }

    const ordersData = (await ordersRes.json()) as Record<
      string,
      Record<string, unknown>
    > | null;
    const testsData = (await testsRes.json()) as Record<
      string,
      Record<string, unknown>
    > | null;
    const catalogData = catalogRes.ok
      ? ((await catalogRes.json()) as Record<string, Record<string, unknown>> | null)
      : null;
    const readyData = readyRes.ok
      ? ((await readyRes.json()) as Record<
          string,
          { status?: unknown; updated_at?: unknown }
        > | null)
      : null;

    this.applyFullReadyBoardSnapshot(readyData);

    const remoteOrders = ordersData ? Object.values(ordersData) : [];
    const remoteOrderTests = testsData ? Object.values(testsData) : [];
    const remoteCatalog = catalogData ? Object.values(catalogData) : [];

    const outboxItems = await db.sync_outbox.toArray();
    const pendingOutboxIds = new Set(outboxItems.map((i) => i.id));
    const newlyCompletedOrders: Order[] = [];

    await db.transaction(
      'rw',
      db.orders,
      db.order_tests,
      db.tests_catalog,
      async () => {
        for (const rawCat of remoteCatalog) {
          if (!rawCat || typeof rawCat !== 'object' || !rawCat.id) continue;
          const cat = normalizeFirebaseCatalog(rawCat);
          if (pendingOutboxIds.has(`catalog:${cat.id}`)) continue;
          await db.tests_catalog.put(cat);
        }

        for (const rawOrder of remoteOrders) {
          if (!rawOrder || typeof rawOrder !== 'object' || !rawOrder.id) continue;
          await mergeLocalOrder(normalizeFirebaseOrder(rawOrder), pendingOutboxIds);
        }

        const touchedOrderIds = new Set<string>();
        for (const rawTest of remoteOrderTests) {
          if (!rawTest || typeof rawTest !== 'object' || !rawTest.id) continue;
          const ot = normalizeFirebaseOrderTest(rawTest);
          await mergeLocalOrderTest(ot, pendingOutboxIds);
          touchedOrderIds.add(ot.order_id);
        }

        for (const orderId of touchedOrderIds) {
          const completed = await reconcileOrderCompletion(orderId);
          if (completed) newlyCompletedOrders.push(completed);
        }
      }
    );

    for (const completed of newlyCompletedOrders) {
      await this.pushRemoteOrderComplete(completed);
    }
  }

  private applyFullReadyBoardSnapshot(
    readyData: Record<string, { status?: unknown; updated_at?: unknown }> | null
  ): void {
    this.readyBoardMap.clear();
    if (!readyData || typeof readyData !== 'object') return;
    for (const [key, val] of Object.entries(readyData)) {
      const labNum = parseReadyBoardKey(key);
      if (
        labNum !== null &&
        val &&
        typeof val === 'object' &&
        val.status === 'READY' &&
        typeof val.updated_at === 'string'
      ) {
        this.readyBoardMap.set(labNum, {
          lab_number: labNum,
          status: 'READY',
          updated_at: val.updated_at
        });
      }
    }
  }

  private scheduleReconnect(): void {
    if (
      !this.started ||
      !this.authUser ||
      this.allowlistDenied ||
      this.reconnectTimer !== null
    ) {
      return;
    }
    const delayMs = Math.min(30_000, 2000 * Math.pow(2, this.reconnectAttempt));
    this.reconnectAttempt = Math.min(this.reconnectAttempt + 1, 5);

    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      void this.connectRealtime();
    }, delayMs);
  }

  private async connectRealtime(): Promise<void> {
    if (
      !this.started ||
      !isNavigatorOnline() ||
      !this.authUser ||
      this.allowlistDenied ||
      typeof EventSource === 'undefined'
    ) {
      return;
    }
    if (
      this.ordersEs &&
      (this.ordersEs.readyState === EventSource.OPEN ||
        this.ordersEs.readyState === EventSource.CONNECTING)
    ) {
      return;
    }

    const token = await getValidStaffIdToken(this.config.apiKey);
    if (!token || !this.started) {
      this.authUser = getCurrentStaffUser();
      this.status = 'auth_required';
      this.emit();
      return;
    }

    this.disconnectRealtime();

    try {
      const ordersStream = new EventSource(
        this.withAuthParam(`${this.ordersDayUrl(this.activeWorkDate)}.json`, token)
      );
      const testsStream = new EventSource(
        this.withAuthParam(`${this.orderTestsDayUrl(this.activeWorkDate)}.json`, token)
      );
      const readyStream = new EventSource(
        this.withAuthParam(`${this.readyBoardBaseUrl()}.json`, token)
      );

      this.ordersEs = ordersStream;
      this.testsEs = testsStream;
      this.readyEs = readyStream;

      const bindCommonLifecycle = (stream: EventSource) => {
        stream.addEventListener('open', () => {
          if (!this.started) {
            stream.close();
            return;
          }
          this.reconnectAttempt = 0;
          this.realtimeConnected = true;
          if (this.pendingOutboxCount === 0 && !this.allowlistDenied) {
            this.status = 'connected';
          }
          this.emit();
        });

        stream.addEventListener('keep-alive', () => {
          if (!this.realtimeConnected && !this.allowlistDenied) {
            this.realtimeConnected = true;
            this.emit();
          }
        });

        stream.addEventListener('cancel', () => {
          this.allowlistDenied = true;
          this.lastError = this.allowlistErrorMessage();
          this.disconnectRealtime();
          this.status = 'error';
          this.emit();
        });

        stream.addEventListener('auth_revoked', () => {
          this.disconnectRealtime();
          void forceRefreshStaffIdToken(this.config.apiKey).then((fresh) => {
            if (fresh && this.started) {
              void this.connectRealtime();
            } else if (this.started) {
              this.authUser = getCurrentStaffUser();
              this.status = 'auth_required';
              this.emit();
            }
          });
        });

        stream.onerror = () => {
          this.realtimeConnected = false;
          this.disconnectRealtime();
          this.emit();
          if (this.started && isNavigatorOnline() && !this.allowlistDenied) {
            this.scheduleReconnect();
          }
        };
      };

      bindCommonLifecycle(ordersStream);
      bindCommonLifecycle(testsStream);
      bindCommonLifecycle(readyStream);

      ordersStream.addEventListener('put', (evt) => {
        void this.handleOrdersSse('put', (evt as MessageEvent).data);
      });
      ordersStream.addEventListener('patch', (evt) => {
        void this.handleOrdersSse('patch', (evt as MessageEvent).data);
      });

      testsStream.addEventListener('put', (evt) => {
        void this.handleOrderTestsSse('put', (evt as MessageEvent).data);
      });
      testsStream.addEventListener('patch', (evt) => {
        void this.handleOrderTestsSse('patch', (evt as MessageEvent).data);
      });

      readyStream.addEventListener('put', (evt) => {
        this.handleReadyBoardSse('put', (evt as MessageEvent).data);
      });
      readyStream.addEventListener('patch', (evt) => {
        this.handleReadyBoardSse('patch', (evt as MessageEvent).data);
      });
    } catch {
      this.realtimeConnected = false;
      this.scheduleReconnect();
    }
  }

  private disconnectRealtime(): void {
    for (const stream of [this.ordersEs, this.testsEs, this.readyEs]) {
      if (stream) {
        try {
          stream.close();
        } catch {
          // Ignore close errors
        }
      }
    }
    this.ordersEs = null;
    this.testsEs = null;
    this.readyEs = null;
    this.realtimeConnected = false;
  }

  private scheduleDebouncedPull(): void {
    if (this.pullDebounceTimer !== null) return;
    this.pullDebounceTimer = window.setTimeout(() => {
      this.pullDebounceTimer = null;
      if (this.started && isNavigatorOnline() && this.authUser && !this.allowlistDenied) {
        void this.pullLatest(this.activeWorkDate).then(() => {
          this.lastSyncedAt = new Date().toISOString();
          this.emit();
        }).catch(() => undefined);
      }
    }, 250);
  }

  private async handleOrdersSse(
    eventType: 'put' | 'patch',
    rawPayload: string
  ): Promise<void> {
    if (!this.started) return;

    let parsed: { path?: string; data?: unknown };
    try {
      parsed = JSON.parse(rawPayload) as { path?: string; data?: unknown };
    } catch {
      return;
    }

    this.realtimeConnected = true;
    if (this.pendingOutboxCount === 0 && this.status !== 'syncing') {
      this.status = 'connected';
    }

    const path = parsed.path ?? '/';
    const data = parsed.data;
    if (data === null || data === undefined) {
      this.emit();
      return;
    }

    const outboxItems = await db.sync_outbox.toArray();
    const pendingOutboxIds = new Set(outboxItems.map((i) => i.id));

    if (path === '/' && typeof data === 'object') {
      const map = data as Record<string, Record<string, unknown>>;
      if (Object.keys(map).some((k) => k.includes('/'))) {
        this.scheduleDebouncedPull();
        return;
      }
      for (const rawOrder of Object.values(map)) {
        if (!rawOrder || typeof rawOrder !== 'object' || !rawOrder.id) continue;
        await mergeLocalOrder(normalizeFirebaseOrder(rawOrder), pendingOutboxIds);
      }
      this.lastSyncedAt = new Date().toISOString();
      this.emit();
      return;
    }

    const itemMatch = path.match(/^\/([^/]+)$/);
    if (itemMatch && typeof data === 'object') {
      const orderId = decodeURIComponent(itemMatch[1]);
      const raw = data as Record<string, unknown>;
      if (eventType === 'put' && raw.id) {
        await mergeLocalOrder(normalizeFirebaseOrder(raw), pendingOutboxIds);
      } else {
        const existing = await db.orders.get(orderId);
        if (existing) {
          await mergeLocalOrder(
            normalizeFirebaseOrder({ ...existing, ...raw, id: orderId }),
            pendingOutboxIds
          );
        } else {
          this.scheduleDebouncedPull();
        }
      }
      this.lastSyncedAt = new Date().toISOString();
      this.emit();
      return;
    }

    this.scheduleDebouncedPull();
  }

  private async handleOrderTestsSse(
    eventType: 'put' | 'patch',
    rawPayload: string
  ): Promise<void> {
    if (!this.started) return;

    let parsed: { path?: string; data?: unknown };
    try {
      parsed = JSON.parse(rawPayload) as { path?: string; data?: unknown };
    } catch {
      return;
    }

    this.realtimeConnected = true;
    const path = parsed.path ?? '/';
    const data = parsed.data;
    if (data === null || data === undefined) {
      this.emit();
      return;
    }

    const outboxItems = await db.sync_outbox.toArray();
    const pendingOutboxIds = new Set(outboxItems.map((i) => i.id));

    if (path === '/' && typeof data === 'object') {
      const map = data as Record<string, Record<string, unknown>>;
      if (Object.keys(map).some((k) => k.includes('/'))) {
        this.scheduleDebouncedPull();
        return;
      }
      const touchedOrderIds = new Set<string>();
      for (const rawTest of Object.values(map)) {
        if (!rawTest || typeof rawTest !== 'object' || !rawTest.id) continue;
        const ot = normalizeFirebaseOrderTest(rawTest);
        await mergeLocalOrderTest(ot, pendingOutboxIds);
        touchedOrderIds.add(ot.order_id);
      }
      for (const orderId of touchedOrderIds) {
        const completed = await reconcileOrderCompletion(orderId);
        if (completed) await this.pushRemoteOrderComplete(completed);
      }
      this.lastSyncedAt = new Date().toISOString();
      this.emit();
      return;
    }

    const itemMatch = path.match(/^\/([^/]+)$/);
    if (itemMatch && typeof data === 'object') {
      const testId = decodeURIComponent(itemMatch[1]);
      const raw = data as Record<string, unknown>;
      let orderId: string | null = null;

      if (eventType === 'put' && raw.id) {
        const ot = normalizeFirebaseOrderTest(raw);
        await mergeLocalOrderTest(ot, pendingOutboxIds);
        orderId = ot.order_id;
      } else {
        const existing = await db.order_tests.get(testId);
        if (existing) {
          const ot = normalizeFirebaseOrderTest({ ...existing, ...raw, id: testId });
          await mergeLocalOrderTest(ot, pendingOutboxIds);
          orderId = ot.order_id;
        } else {
          this.scheduleDebouncedPull();
        }
      }

      if (orderId) {
        const completed = await reconcileOrderCompletion(orderId);
        if (completed) await this.pushRemoteOrderComplete(completed);
      }
      this.lastSyncedAt = new Date().toISOString();
      this.emit();
      return;
    }

    this.scheduleDebouncedPull();
  }

  private handleReadyBoardSse(
    eventType: 'put' | 'patch',
    rawPayload: string
  ): void {
    if (!this.started) return;

    let parsed: { path?: string; data?: unknown };
    try {
      parsed = JSON.parse(rawPayload) as { path?: string; data?: unknown };
    } catch {
      return;
    }

    const path = parsed.path ?? '/';
    const data = parsed.data;

    if (path === '/') {
      if (eventType === 'put') {
        this.applyFullReadyBoardSnapshot(
          (data as Record<string, { status?: unknown; updated_at?: unknown }> | null) ??
            null
        );
      } else if (data && typeof data === 'object') {
        for (const [key, val] of Object.entries(data as Record<string, unknown>)) {
          const labNum = parseReadyBoardKey(key);
          if (labNum === null) continue;
          if (!val) {
            this.readyBoardMap.delete(labNum);
          } else if (
            typeof val === 'object' &&
            (val as { status?: unknown }).status === 'READY' &&
            typeof (val as { updated_at?: unknown }).updated_at === 'string'
          ) {
            this.readyBoardMap.set(labNum, {
              lab_number: labNum,
              status: 'READY',
              updated_at: (val as { updated_at: string }).updated_at
            });
          }
        }
      }
      this.lastSyncedAt = new Date().toISOString();
      this.emit();
      return;
    }

    const keyMatch = path.match(/^\/([^/]+)$/);
    if (keyMatch) {
      const labNum = parseReadyBoardKey(decodeURIComponent(keyMatch[1]));
      if (labNum === null) return;
      if (data === null) {
        this.readyBoardMap.delete(labNum);
      } else if (
        data &&
        typeof data === 'object' &&
        (data as { status?: unknown }).status === 'READY' &&
        typeof (data as { updated_at?: unknown }).updated_at === 'string'
      ) {
        this.readyBoardMap.set(labNum, {
          lab_number: labNum,
          status: 'READY',
          updated_at: (data as { updated_at: string }).updated_at
        });
      }
      this.lastSyncedAt = new Date().toISOString();
      this.emit();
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
    const token = await getValidStaffIdToken(cleanKey);
    if (!token) {
      // Verify endpoint is reachable and properly locked down (401 expected without auth)
      const anonRes = await fetch(
        `${cleanUrl}/labs/${encodeURIComponent(labKey)}/ready_board.json?shallow=true`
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

    const authedRes = await fetch(
      `${cleanUrl}/labs/${encodeURIComponent(
        labKey
      )}/ready_board.json?shallow=true&auth=${encodeURIComponent(token)}`
    );
    if (authedRes.ok) {
      return { ok: true };
    }
    if (authedRes.status === 401 || authedRes.status === 403) {
      const uid = getCurrentStaffUser()?.uid ?? 'unknown';
      return {
        ok: false,
        error: `Access denied (401): Signed-in UID "${uid}" is not listed under /allowed_staff/${labKey} in Firebase Console.`
      };
    }
    if (authedRes.status === 404) {
      return {
        ok: false,
        error: 'HTTP 404: Database URL not found. Check your Firebase Realtime Database URL.'
      };
    }
    const txt = await authedRes.text().catch(() => authedRes.statusText);
    return {
      ok: false,
      error: `HTTP ${authedRes.status}: ${txt.slice(0, 120)}`
    };
  } catch (err) {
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

  syncNow(workDate?: string): Promise<void> {
    return this.active.syncNow(workDate);
  }
}

export const syncManager = new DynamicSyncManager();
export const syncAdapter: SyncAdapter = syncManager;
