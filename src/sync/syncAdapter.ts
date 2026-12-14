import { db } from '../db/schema';
import type {
  FirebaseSyncConfig,
  LocalHotspotSyncConfig,
  Order,
  OrderStatus,
  OrderTest,
  SupabaseSyncConfig,
  SyncConfig,
  SyncOutboxEntity,
  SyncOutboxItem,
  SyncProvider,
  TestCatalogItem
} from '../types/lab';
import { getLocalWorkDate } from '../utils/format';

export type SyncStatus =
  | 'local_only'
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
}

export type SyncStatusListener = (snapshot: SyncSnapshot) => void;

/**
 * Pluggable sync adapter interface.
 * Works 100% offline-first via IndexedDB + durable `sync_outbox` FIFO queue,
 * supporting Firebase Realtime Database, Local Wi-Fi Hotspot relay, or Supabase Realtime.
 */
export interface SyncAdapter {
  readonly mode: SyncProvider;
  getStatus(): SyncStatus;
  getSnapshot(): SyncSnapshot;
  subscribe(listener: SyncStatusListener): () => void;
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

export function sanitizeFirebaseKey(raw: string): string {
  const cleaned = raw.trim().replace(/[.#$\[\]/\s]+/g, '_').replace(/^_+|_+$/g, '');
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

  await db.orders.put({
    ...incoming,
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
      lastError: null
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

/**
 * Shared outbox-backed offline-first sync base for remote adapters.
 */
abstract class OutboxSyncAdapterBase implements SyncAdapter {
  abstract readonly mode: SyncProvider;

  protected listeners = new Set<SyncStatusListener>();
  protected status: SyncStatus = isNavigatorOnline() ? 'syncing' : 'offline';
  protected pendingOutboxCount = 0;
  protected lastSyncedAt: string | null = null;
  protected realtimeConnected = false;
  protected lastError: string | null = null;

  protected started = false;
  protected flushing = false;
  protected reconnectTimer: number | null = null;
  protected pollTimer: number | null = null;
  protected reconnectAttempt = 0;

  protected abstract connectRealtime(): void;
  protected abstract disconnectRealtime(): void;
  protected abstract pushOutboxItem(item: SyncOutboxItem): Promise<void>;
  abstract pullLatest(workDate?: string): Promise<void>;

  protected get pollIntervalMs(): number {
    return 20_000;
  }

  getStatus(): SyncStatus {
    return this.status;
  }

  getSnapshot(): SyncSnapshot {
    return {
      mode: this.mode,
      status: this.status,
      pendingOutboxCount: this.pendingOutboxCount,
      lastSyncedAt: this.lastSyncedAt,
      realtimeConnected: this.realtimeConnected,
      lastError: this.lastError
    };
  }

  subscribe(listener: SyncStatusListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  protected emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  protected async refreshOutboxCount(): Promise<number> {
    const count = await db.sync_outbox.count();
    this.pendingOutboxCount = count;
    return count;
  }

  private handleOnline = (): void => {
    if (!this.started) return;
    this.lastError = null;
    this.connectRealtime();
    void this.syncNow();
  };

  private handleOffline = (): void => {
    if (!this.started) return;
    this.status = 'offline';
    this.realtimeConnected = false;
    this.disconnectRealtime();
    this.emit();
  };

  private handleVisibilityChange = (): void => {
    if (!this.started || document.visibilityState !== 'visible') return;
    if (isNavigatorOnline()) {
      if (!this.realtimeConnected) {
        this.connectRealtime();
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

    if (!isNavigatorOnline()) {
      this.status = 'offline';
      this.emit();
      return;
    }

    this.connectRealtime();
    await this.syncNow();

    this.pollTimer = window.setInterval(() => {
      if (!this.started || !isNavigatorOnline()) return;
      if (!this.realtimeConnected || this.pendingOutboxCount > 0) {
        void this.syncNow();
      }
    }, this.pollIntervalMs);
  }

  stop(): void {
    this.started = false;
    this.disconnectRealtime();

    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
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

  protected scheduleReconnect(): void {
    if (!this.started || this.reconnectTimer !== null) return;
    const delayMs = Math.min(30_000, 2000 * Math.pow(2, this.reconnectAttempt));
    this.reconnectAttempt = Math.min(this.reconnectAttempt + 1, 5);

    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connectRealtime();
    }, delayMs);
  }

  async onOrderCreated(order: Order, orderTests: OrderTest[]): Promise<void> {
    await enqueueOutbox('order', order.id, order);
    for (const ot of orderTests) {
      await enqueueOutbox('order_test', ot.id, ot);
    }
    await this.refreshOutboxCount();
    this.emit();
    if (isNavigatorOnline()) {
      void this.flushOutbox();
    }
  }

  async onOrderTestSaved(order: Order, orderTest: OrderTest): Promise<void> {
    await enqueueOutbox('order', order.id, order);
    await enqueueOutbox('order_test', orderTest.id, orderTest);
    await this.refreshOutboxCount();
    this.emit();
    if (isNavigatorOnline()) {
      void this.flushOutbox();
    }
  }

  async onOrderStatusChanged(order: Order): Promise<void> {
    await enqueueOutbox('order', order.id, order);
    await this.refreshOutboxCount();
    this.emit();
    if (isNavigatorOnline()) {
      void this.flushOutbox();
    }
  }

  async onCatalogUpdated(item: TestCatalogItem): Promise<void> {
    await enqueueOutbox('catalog', item.id, item);
    await this.refreshOutboxCount();
    this.emit();
    if (isNavigatorOnline()) {
      void this.flushOutbox();
    }
  }

  async syncNow(workDate: string = getLocalWorkDate()): Promise<void> {
    if (!isNavigatorOnline()) {
      this.status = 'offline';
      this.emit();
      return;
    }

    this.status = 'syncing';
    this.lastError = null;
    this.emit();

    try {
      await this.flushOutbox();
      await this.pullLatest(workDate);
      await this.refreshOutboxCount();
      this.lastSyncedAt = new Date().toISOString();
      this.status = this.pendingOutboxCount > 0 ? 'error' : 'connected';
      this.emit();
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Sync failed';
      this.status = isNavigatorOnline() ? 'error' : 'offline';
      this.emit();
    }
  }

  /**
   * Flushes queued local mutations in strict dependency order:
   * 1) catalog, 2) orders (parent rows), 3) order_tests (child rows).
   */
  async flushOutbox(): Promise<void> {
    if (this.flushing || !isNavigatorOnline()) return;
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
          const msg = err instanceof Error ? err.message : 'Push failed';
          await db.sync_outbox.update(item.id, {
            attempts: item.attempts + 1,
            last_error: msg
          });
          this.lastError = msg;
          if (!isNavigatorOnline() || item.entity === 'order') {
            break;
          }
        }
      }

      await this.refreshOutboxCount();
      if (this.pendingOutboxCount === 0) {
        this.lastSyncedAt = new Date().toISOString();
        this.lastError = null;
        this.status = 'connected';
      } else {
        this.status = isNavigatorOnline() ? 'error' : 'offline';
      }
      this.emit();
    } finally {
      this.flushing = false;
    }
  }
}

// ==================== FIREBASE REALTIME DATABASE ADAPTER ====================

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
 * Zero-dependency Firebase Realtime Database REST + Server-Sent Events (EventSource) adapter.
 * Works directly over HTTPS from Sudan without Cloudflare WAF blocks.
 */
export class FirebaseRealtimeSyncAdapter extends OutboxSyncAdapterBase {
  readonly mode = 'firebase' as const;

  private databaseUrl: string;
  private labKey: string;
  private activeWorkDate: string = getLocalWorkDate();
  private es: EventSource | null = null;
  private pullDebounceTimer: number | null = null;

  constructor(config: FirebaseSyncConfig) {
    super();
    this.databaseUrl = config.databaseUrl.trim().replace(/\/+$/, '');
    this.labKey = sanitizeFirebaseKey(config.labId || 'default');
  }

  private labBaseUrl(): string {
    return `${this.databaseUrl}/labs/${encodeURIComponent(this.labKey)}`;
  }

  private dayPath(workDate: string): string {
    return `${this.labBaseUrl()}/days/${encodeURIComponent(workDate)}`;
  }

  override stop(): void {
    if (this.pullDebounceTimer !== null) {
      window.clearTimeout(this.pullDebounceTimer);
      this.pullDebounceTimer = null;
    }
    super.stop();
  }

  protected async pushOutboxItem(item: SyncOutboxItem): Promise<void> {
    if (item.entity === 'order') {
      const order = JSON.parse(item.payload) as Order;
      const orderUrl = `${this.dayPath(order.work_date)}/orders/${encodeURIComponent(
        order.id
      )}.json`;

      // Protect monotonic forward status progression on Firebase when pushing COLLECTED
      if (order.status === 'COLLECTED') {
        const statusRes = await fetch(
          `${this.dayPath(order.work_date)}/orders/${encodeURIComponent(
            order.id
          )}/status.json`
        );
        if (statusRes.ok) {
          const remoteStatus = (await statusRes.json()) as unknown;
          if (
            isValidOrderStatus(remoteStatus) &&
            ORDER_STATUS_RANK[remoteStatus] > ORDER_STATUS_RANK[order.status]
          ) {
            const { status: _omitStatus, synced: _omitSynced, ...rest } = order;
            const patchBody = stripUndefined({
              ...rest,
              ready_at: order.ready_at ?? undefined,
              delivered_at: order.delivered_at ?? undefined
            });
            const patchRes = await fetch(orderUrl, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(patchBody)
            });
            if (!patchRes.ok) {
              const txt = await patchRes.text().catch(() => patchRes.statusText);
              throw new Error(`Firebase order patch (${patchRes.status}): ${txt}`);
            }
            const localOrder = await db.orders.get(order.id);
            if (
              localOrder &&
              ORDER_STATUS_RANK[remoteStatus] > ORDER_STATUS_RANK[localOrder.status]
            ) {
              await db.orders.update(order.id, { status: remoteStatus });
            }
            return;
          }
        }
      }

      const { synced: _omitSynced, ...cleanOrder } = order;
      const res = await fetch(orderUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(stripUndefined(cleanOrder))
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => res.statusText);
        throw new Error(`Firebase order put (${res.status}): ${txt}`);
      }
      return;
    }

    if (item.entity === 'order_test') {
      const ot = JSON.parse(item.payload) as OrderTest;
      const parentOrder = await db.orders.get(ot.order_id);
      const workDate = parentOrder?.work_date || this.activeWorkDate || getLocalWorkDate();
      const testUrl = `${this.dayPath(workDate)}/order_tests/${encodeURIComponent(
        ot.id
      )}.json`;

      const res = await fetch(testUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(stripUndefined({ ...ot }))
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
      const res = await fetch(catUrl, {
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
      await fetch(
        `${this.dayPath(order.work_date)}/orders/${encodeURIComponent(order.id)}.json`,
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
    if (!isNavigatorOnline()) return;

    if (workDate !== this.activeWorkDate) {
      this.activeWorkDate = workDate;
      if (this.started) {
        this.disconnectRealtime();
        this.connectRealtime();
      }
    }

    const [dayRes, catalogRes] = await Promise.all([
      fetch(`${this.dayPath(workDate)}.json`),
      fetch(`${this.labBaseUrl()}/tests_catalog.json`)
    ]);

    if (!dayRes.ok) {
      throw new Error(`Firebase pull failed (${dayRes.status})`);
    }

    const dayData = (await dayRes.json()) as {
      orders?: Record<string, Record<string, unknown>> | null;
      order_tests?: Record<string, Record<string, unknown>> | null;
    } | null;

    const catalogData = catalogRes.ok
      ? ((await catalogRes.json()) as Record<string, Record<string, unknown>> | null)
      : null;

    const remoteOrders = dayData?.orders ? Object.values(dayData.orders) : [];
    const remoteOrderTests = dayData?.order_tests
      ? Object.values(dayData.order_tests)
      : [];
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

  protected connectRealtime(): void {
    if (!this.started || !isNavigatorOnline() || typeof EventSource === 'undefined') {
      return;
    }
    if (
      this.es &&
      (this.es.readyState === EventSource.OPEN ||
        this.es.readyState === EventSource.CONNECTING)
    ) {
      return;
    }

    try {
      const sseUrl = `${this.dayPath(this.activeWorkDate)}.json`;
      const es = new EventSource(sseUrl);
      this.es = es;

      es.addEventListener('open', () => {
        if (!this.started) {
          es.close();
          return;
        }
        this.reconnectAttempt = 0;
        this.realtimeConnected = true;
        if (this.pendingOutboxCount === 0) {
          this.status = 'connected';
        }
        this.emit();
      });

      // Firebase RTDB uses named SSE events ('put', 'patch', 'keep-alive', 'cancel', 'auth_revoked')
      es.addEventListener('put', (evt) => {
        void this.handleFirebaseSse('put', (evt as MessageEvent).data);
      });

      es.addEventListener('patch', (evt) => {
        void this.handleFirebaseSse('patch', (evt as MessageEvent).data);
      });

      es.addEventListener('keep-alive', () => {
        if (!this.realtimeConnected) {
          this.realtimeConnected = true;
          this.emit();
        }
      });

      es.addEventListener('cancel', () => {
        this.lastError = 'Firebase Realtime permission denied or cancelled.';
        this.disconnectRealtime();
        this.status = 'error';
        this.emit();
      });

      es.addEventListener('auth_revoked', () => {
        this.disconnectRealtime();
        this.scheduleReconnect();
      });

      es.onerror = () => {
        this.realtimeConnected = false;
        this.disconnectRealtime();
        this.emit();
        if (this.started && isNavigatorOnline()) {
          this.scheduleReconnect();
        }
      };
    } catch {
      this.realtimeConnected = false;
      this.scheduleReconnect();
    }
  }

  protected disconnectRealtime(): void {
    if (this.es) {
      try {
        this.es.close();
      } catch {
        // Ignore close errors
      }
      this.es = null;
    }
    this.realtimeConnected = false;
  }

  private scheduleDebouncedPull(): void {
    if (this.pullDebounceTimer !== null) return;
    this.pullDebounceTimer = window.setTimeout(() => {
      this.pullDebounceTimer = null;
      if (this.started && isNavigatorOnline()) {
        void this.pullLatest(this.activeWorkDate);
      }
    }, 250);
  }

  private async handleFirebaseSse(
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

    this.reconnectAttempt = 0;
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
    const newlyCompletedOrders: Order[] = [];

    if (path === '/') {
      if (typeof data !== 'object') return;
      const obj = data as Record<string, unknown>;
      if (Object.keys(obj).some((k) => k.includes('/'))) {
        this.scheduleDebouncedPull();
        return;
      }

      const ordersMap = obj.orders as Record<string, Record<string, unknown>> | undefined;
      const testsMap = obj.order_tests as
        | Record<string, Record<string, unknown>>
        | undefined;
      const touchedOrderIds = new Set<string>();

      await db.transaction('rw', db.orders, db.order_tests, async () => {
        if (ordersMap && typeof ordersMap === 'object') {
          for (const rawOrder of Object.values(ordersMap)) {
            if (!rawOrder || typeof rawOrder !== 'object' || !rawOrder.id) continue;
            await mergeLocalOrder(normalizeFirebaseOrder(rawOrder), pendingOutboxIds);
          }
        }
        if (testsMap && typeof testsMap === 'object') {
          for (const rawTest of Object.values(testsMap)) {
            if (!rawTest || typeof rawTest !== 'object' || !rawTest.id) continue;
            const ot = normalizeFirebaseOrderTest(rawTest);
            await mergeLocalOrderTest(ot, pendingOutboxIds);
            touchedOrderIds.add(ot.order_id);
          }
        }
        for (const orderId of touchedOrderIds) {
          const completed = await reconcileOrderCompletion(orderId);
          if (completed) newlyCompletedOrders.push(completed);
        }
      });

      for (const completed of newlyCompletedOrders) {
        await this.pushRemoteOrderComplete(completed);
      }
      this.lastSyncedAt = new Date().toISOString();
      this.emit();
      return;
    }

    if (path === '/orders' && typeof data === 'object') {
      const ordersMap = data as Record<string, Record<string, unknown>>;
      for (const rawOrder of Object.values(ordersMap)) {
        if (!rawOrder || typeof rawOrder !== 'object' || !rawOrder.id) continue;
        await mergeLocalOrder(normalizeFirebaseOrder(rawOrder), pendingOutboxIds);
      }
      this.lastSyncedAt = new Date().toISOString();
      this.emit();
      return;
    }

    const orderMatch = path.match(/^\/orders\/([^/]+)$/);
    if (orderMatch && typeof data === 'object') {
      const orderId = decodeURIComponent(orderMatch[1]);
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

    if (path === '/order_tests' && typeof data === 'object') {
      const testsMap = data as Record<string, Record<string, unknown>>;
      const touchedOrderIds = new Set<string>();
      for (const rawTest of Object.values(testsMap)) {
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

    const testMatch = path.match(/^\/order_tests\/([^/]+)$/);
    if (testMatch && typeof data === 'object') {
      const testId = decodeURIComponent(testMatch[1]);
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

    // Deeper field updates (e.g. /orders/<id>/status)
    this.scheduleDebouncedPull();
  }
}

export async function testFirebaseConnection(
  config: FirebaseSyncConfig
): Promise<{ ok: boolean; error?: string }> {
  const cleanUrl = config.databaseUrl.trim().replace(/\/+$/, '');
  const labKey = sanitizeFirebaseKey(config.labId || 'default');

  if (!cleanUrl) {
    return { ok: false, error: 'Firebase Database URL is required.' };
  }
  if (
    !/^https:\/\//i.test(cleanUrl) &&
    !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(cleanUrl)
  ) {
    return {
      ok: false,
      error: 'Firebase Database URL must start with https:// (e.g. https://your-project-default-rtdb.firebaseio.com).'
    };
  }

  try {
    const checkUrl = `${cleanUrl}/labs/${encodeURIComponent(labKey)}/_meta/last_check.json`;
    const res = await fetch(checkUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(new Date().toISOString())
    });

    if (res.ok) {
      return { ok: true };
    }
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        error: `HTTP ${res.status}: Permission denied. Paste firebase/database.rules.json into Firebase Console -> Realtime Database -> Rules.`
      };
    }
    if (res.status === 404) {
      return {
        ok: false,
        error: 'HTTP 404: Database URL not found. Check your Firebase Realtime Database URL.'
      };
    }
    const txt = await res.text().catch(() => res.statusText);
    return {
      ok: false,
      error: `HTTP ${res.status}: ${txt.slice(0, 120)}`
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error'
    };
  }
}

// ==================== LOCAL WI-FI HOTSPOT SYNC ADAPTER ====================

/**
 * Zero-internet Local Wi-Fi Hotspot sync adapter backed by `server/local-sync-server.mjs`.
 */
export class LocalHotspotSyncAdapter extends OutboxSyncAdapterBase {
  readonly mode = 'hotspot' as const;

  private serverUrl: string;
  private labId: string;
  private es: EventSource | null = null;

  constructor(config: LocalHotspotSyncConfig) {
    super();
    this.serverUrl = config.serverUrl.trim().replace(/\/+$/, '');
    this.labId = config.labId.trim() || 'default';
  }

  protected override get pollIntervalMs(): number {
    return 15_000;
  }

  protected async pushOutboxItem(item: SyncOutboxItem): Promise<void> {
    const record = JSON.parse(item.payload) as Record<string, unknown>;
    const res = await fetch(`${this.serverUrl}/api/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        labId: this.labId,
        entity: item.entity,
        record
      })
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => res.statusText);
      throw new Error(`Hotspot push (${res.status}): ${txt}`);
    }

    const body = (await res.json().catch(() => null)) as {
      completedOrder?: Order;
    } | null;
    if (body?.completedOrder) {
      await mergeLocalOrder(body.completedOrder);
    }
  }

  async pullLatest(workDate: string = getLocalWorkDate()): Promise<void> {
    if (!isNavigatorOnline()) return;

    const url = `${this.serverUrl}/api/sync/pull?labId=${encodeURIComponent(
      this.labId
    )}&workDate=${encodeURIComponent(workDate)}`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Hotspot pull failed (${res.status})`);
    }

    const data = (await res.json()) as {
      orders?: Order[];
      order_tests?: OrderTest[];
      tests_catalog?: TestCatalogItem[];
    };

    const outboxItems = await db.sync_outbox.toArray();
    const pendingOutboxIds = new Set(outboxItems.map((i) => i.id));

    await db.transaction(
      'rw',
      db.orders,
      db.order_tests,
      db.tests_catalog,
      async () => {
        for (const cat of data.tests_catalog ?? []) {
          if (pendingOutboxIds.has(`catalog:${cat.id}`)) continue;
          await db.tests_catalog.put(cat);
        }

        for (const order of data.orders ?? []) {
          await mergeLocalOrder(order, pendingOutboxIds);
        }

        const touchedOrderIds = new Set<string>();
        for (const ot of data.order_tests ?? []) {
          await mergeLocalOrderTest(ot, pendingOutboxIds);
          touchedOrderIds.add(ot.order_id);
        }

        for (const orderId of touchedOrderIds) {
          await reconcileOrderCompletion(orderId);
        }
      }
    );
  }

  protected connectRealtime(): void {
    if (!this.started || !isNavigatorOnline() || typeof EventSource === 'undefined') {
      return;
    }
    if (
      this.es &&
      (this.es.readyState === EventSource.OPEN ||
        this.es.readyState === EventSource.CONNECTING)
    ) {
      return;
    }

    try {
      const sseUrl = `${this.serverUrl}/api/sync/events?labId=${encodeURIComponent(
        this.labId
      )}`;
      const es = new EventSource(sseUrl);
      this.es = es;

      es.addEventListener('ready', () => {
        if (!this.started) {
          es.close();
          return;
        }
        this.reconnectAttempt = 0;
        this.realtimeConnected = true;
        if (this.pendingOutboxCount === 0) {
          this.status = 'connected';
        }
        this.emit();
      });

      es.addEventListener('upsert', (evt) => {
        void this.handleUpsertEvent((evt as MessageEvent).data);
      });

      es.onerror = () => {
        this.realtimeConnected = false;
        this.disconnectRealtime();
        this.emit();
        if (this.started && isNavigatorOnline()) {
          this.scheduleReconnect();
        }
      };
    } catch {
      this.realtimeConnected = false;
      this.scheduleReconnect();
    }
  }

  protected disconnectRealtime(): void {
    if (this.es) {
      try {
        this.es.close();
      } catch {
        // Ignore close errors
      }
      this.es = null;
    }
    this.realtimeConnected = false;
  }

  private async handleUpsertEvent(rawData: string): Promise<void> {
    let msg: {
      entity?: SyncOutboxEntity;
      record?: Order | OrderTest | TestCatalogItem;
      completedOrder?: Order;
    };
    try {
      msg = JSON.parse(rawData);
    } catch {
      return;
    }

    const outboxItems = await db.sync_outbox.toArray();
    const pendingOutboxIds = new Set(outboxItems.map((i) => i.id));

    if (msg.entity === 'order' && msg.record) {
      await mergeLocalOrder(msg.record as Order, pendingOutboxIds);
    } else if (msg.entity === 'order_test' && msg.record) {
      const ot = msg.record as OrderTest;
      await mergeLocalOrderTest(ot, pendingOutboxIds);
      await reconcileOrderCompletion(ot.order_id);
    } else if (msg.entity === 'catalog' && msg.record) {
      const cat = msg.record as TestCatalogItem;
      if (!pendingOutboxIds.has(`catalog:${cat.id}`)) {
        await db.tests_catalog.put(cat);
      }
    }

    if (msg.completedOrder) {
      await mergeLocalOrder(msg.completedOrder, pendingOutboxIds);
    }

    this.lastSyncedAt = new Date().toISOString();
    this.emit();
  }
}

export async function testLocalHotspotConnection(
  config: LocalHotspotSyncConfig
): Promise<{ ok: boolean; error?: string }> {
  const cleanUrl = config.serverUrl.trim().replace(/\/+$/, '');
  if (!cleanUrl) {
    return { ok: false, error: 'Local Sync Server URL is required.' };
  }

  const isHttpsPage =
    typeof window !== 'undefined' && window.location.protocol === 'https:';
  const isPlainHttpRemote =
    /^http:\/\//i.test(cleanUrl) &&
    !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(cleanUrl);

  if (isHttpsPage && isPlainHttpRemote) {
    return {
      ok: false,
      error: `Browsers block HTTPS sites from calling plain HTTP LAN servers (${cleanUrl}). Open ${cleanUrl} directly on your phones over the Wi-Fi hotspot instead.`
    };
  }

  try {
    const res = await fetch(`${cleanUrl}/api/sync/health`);
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}: ${res.statusText}` };
    }
    const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;
    if (!data?.ok) {
      return { ok: false, error: 'Unexpected response from local sync server.' };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Cannot reach local sync server'
    };
  }
}

// ==================== SUPABASE REALTIME ADAPTER ====================

interface RemoteOrderRow {
  id: string;
  lab_id: string;
  work_date: string;
  lab_number: number;
  patient_name: string;
  age?: string | null;
  sex?: string | null;
  receipt_no?: string | null;
  total_paid: number;
  is_exempt: boolean;
  status: OrderStatus;
  created_at: string;
  ready_at?: string | null;
  delivered_at?: string | null;
}

interface RemoteOrderTestRow {
  id: string;
  lab_id: string;
  order_id: string;
  test_id: string;
  section: OrderTest['section'];
  result_value: string;
  flag: OrderTest['flag'];
  status: OrderTest['status'];
  completed_by?: string | null;
  completed_at?: string | null;
}

interface RemoteCatalogRow {
  id: string;
  lab_id: string;
  name_en: string;
  name_ar: string;
  section: TestCatalogItem['section'];
  price_sdg: number;
  active: boolean;
  result_type: TestCatalogItem['result_type'];
  panel_mode?: TestCatalogItem['panel_mode'] | null;
  sub_fields?: string[] | null;
  options?: string[] | null;
  ref_min?: number | null;
  ref_max?: number | null;
  ref_min_f?: number | null;
  ref_max_f?: number | null;
  unit?: string | null;
}

function mapRemoteOrderToLocal(row: RemoteOrderRow): Order {
  return {
    id: row.id,
    work_date: row.work_date,
    lab_number: Number(row.lab_number),
    patient_name: row.patient_name,
    age: row.age ?? undefined,
    sex: (row.sex === 'M' || row.sex === 'F' ? row.sex : '') as Order['sex'],
    receipt_no: row.receipt_no ?? undefined,
    total_paid: Number(row.total_paid) || 0,
    is_exempt: Boolean(row.is_exempt),
    status: row.status,
    created_at: row.created_at,
    ready_at: row.ready_at ?? null,
    delivered_at: row.delivered_at ?? null,
    synced: true
  };
}

function mapRemoteOrderTestToLocal(row: RemoteOrderTestRow): OrderTest {
  return {
    id: row.id,
    order_id: row.order_id,
    test_id: row.test_id,
    section: row.section,
    result_value: row.result_value ?? '',
    flag: row.flag ?? '',
    status: row.status,
    completed_by: row.completed_by ?? null,
    completed_at: row.completed_at ?? null
  };
}

function mapRemoteCatalogToLocal(row: RemoteCatalogRow): TestCatalogItem {
  return {
    id: row.id,
    name_en: row.name_en,
    name_ar: row.name_ar,
    section: row.section,
    price_sdg: Number(row.price_sdg) || 0,
    active: Boolean(row.active),
    result_type: row.result_type,
    panel_mode: row.panel_mode ?? undefined,
    sub_fields: Array.isArray(row.sub_fields) ? row.sub_fields : undefined,
    options: Array.isArray(row.options) ? row.options : undefined,
    ref_min: row.ref_min ?? undefined,
    ref_max: row.ref_max ?? undefined,
    ref_min_f: row.ref_min_f ?? undefined,
    ref_max_f: row.ref_max_f ?? undefined,
    unit: row.unit ?? undefined
  };
}

/**
 * Offline-First Supabase PostgREST + Realtime WebSocket Sync Adapter.
 * Zero external SDK dependencies: uses native fetch + WebSocket (Phoenix v1 protocol).
 */
export class SupabaseRealtimeSyncAdapter extends OutboxSyncAdapterBase {
  readonly mode = 'supabase' as const;

  private config: SupabaseSyncConfig;
  private ws: WebSocket | null = null;
  private wsRefCounter = 1;
  private heartbeatTimer: number | null = null;

  constructor(config: SupabaseSyncConfig) {
    super();
    this.config = {
      provider: 'supabase',
      url: config.url.trim().replace(/\/+$/, ''),
      anonKey: config.anonKey.trim(),
      labId: config.labId.trim() || 'default'
    };
  }

  private restHeaders(extra?: Record<string, string>): HeadersInit {
    return {
      apikey: this.config.anonKey,
      Authorization: `Bearer ${this.config.anonKey}`,
      'Content-Type': 'application/json',
      ...extra
    };
  }

  protected async pushOutboxItem(item: SyncOutboxItem): Promise<void> {
    if (item.entity === 'order') {
      const order = JSON.parse(item.payload) as Order;
      const body = {
        id: order.id,
        lab_id: this.config.labId,
        work_date: order.work_date,
        lab_number: order.lab_number,
        patient_name: order.patient_name,
        age: order.age ?? null,
        sex: order.sex,
        receipt_no: order.receipt_no ?? null,
        total_paid: order.total_paid,
        is_exempt: order.is_exempt,
        status: order.status,
        created_at: order.created_at,
        ready_at: order.ready_at ?? null,
        delivered_at: order.delivered_at ?? null
      };
      await this.postgrestUpsert('orders', 'id', body);
      return;
    }

    if (item.entity === 'order_test') {
      const ot = JSON.parse(item.payload) as OrderTest;
      const body = {
        id: ot.id,
        lab_id: this.config.labId,
        order_id: ot.order_id,
        test_id: ot.test_id,
        section: ot.section,
        result_value: ot.result_value,
        flag: ot.flag,
        status: ot.status,
        completed_by: ot.completed_by ?? null,
        completed_at: ot.completed_at ?? null
      };
      await this.postgrestUpsert('order_tests', 'id', body);
      return;
    }

    if (item.entity === 'catalog') {
      const cat = JSON.parse(item.payload) as TestCatalogItem;
      const body = {
        lab_id: this.config.labId,
        id: cat.id,
        name_en: cat.name_en,
        name_ar: cat.name_ar,
        section: cat.section,
        price_sdg: cat.price_sdg,
        active: cat.active,
        result_type: cat.result_type,
        panel_mode: cat.panel_mode ?? null,
        sub_fields: cat.sub_fields ?? null,
        options: cat.options ?? null,
        ref_min: cat.ref_min ?? null,
        ref_max: cat.ref_max ?? null,
        ref_min_f: cat.ref_min_f ?? null,
        ref_max_f: cat.ref_max_f ?? null,
        unit: cat.unit ?? null
      };
      await this.postgrestUpsert('tests_catalog', 'lab_id,id', body);
    }
  }

  private async postgrestUpsert(
    table: string,
    onConflict: string,
    payload: Record<string, unknown>
  ): Promise<void> {
    const endpoint = `${this.config.url}/rest/v1/${table}?on_conflict=${encodeURIComponent(
      onConflict
    )}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: this.restHeaders({
        Prefer: 'resolution=merge-duplicates,return=minimal'
      }),
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Supabase ${table} upsert (${res.status}): ${errText}`);
    }
  }

  async pullLatest(workDate: string = getLocalWorkDate()): Promise<void> {
    if (!isNavigatorOnline()) return;

    const labFilter = encodeURIComponent(this.config.labId);
    const dateFilter = encodeURIComponent(workDate);

    const [ordersRes, catalogRes] = await Promise.all([
      fetch(
        `${this.config.url}/rest/v1/orders?lab_id=eq.${labFilter}&work_date=eq.${dateFilter}&order=lab_number.asc`,
        { headers: this.restHeaders() }
      ),
      fetch(
        `${this.config.url}/rest/v1/tests_catalog?lab_id=eq.${labFilter}`,
        { headers: this.restHeaders() }
      )
    ]);

    if (!ordersRes.ok) {
      throw new Error(`Failed to pull orders (${ordersRes.status})`);
    }

    const remoteOrders = (await ordersRes.json()) as RemoteOrderRow[];

    let remoteOrderTests: RemoteOrderTestRow[] = [];
    if (remoteOrders.length > 0) {
      const orderIds = remoteOrders.map((o) => o.id).join(',');
      const testsRes = await fetch(
        `${this.config.url}/rest/v1/order_tests?lab_id=eq.${labFilter}&order_id=in.(${orderIds})`,
        { headers: this.restHeaders() }
      );
      if (testsRes.ok) {
        remoteOrderTests = (await testsRes.json()) as RemoteOrderTestRow[];
      }
    }

    const remoteCatalog = catalogRes.ok
      ? ((await catalogRes.json()) as RemoteCatalogRow[])
      : [];

    const outboxItems = await db.sync_outbox.toArray();
    const pendingOutboxIds = new Set(outboxItems.map((i) => i.id));

    await db.transaction(
      'rw',
      db.orders,
      db.order_tests,
      db.tests_catalog,
      async () => {
        for (const row of remoteCatalog) {
          if (pendingOutboxIds.has(`catalog:${row.id}`)) continue;
          await db.tests_catalog.put(mapRemoteCatalogToLocal(row));
        }

        for (const row of remoteOrders) {
          await mergeLocalOrder(mapRemoteOrderToLocal(row), pendingOutboxIds);
        }

        for (const row of remoteOrderTests) {
          await mergeLocalOrderTest(mapRemoteOrderTestToLocal(row), pendingOutboxIds);
        }

        const touchedOrderIds = Array.from(
          new Set(remoteOrderTests.map((t) => t.order_id))
        );
        for (const orderId of touchedOrderIds) {
          await reconcileOrderCompletion(orderId);
        }
      }
    );
  }

  protected connectRealtime(): void {
    if (!this.started || !isNavigatorOnline()) return;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    try {
      const wsBase = this.config.url
        .replace(/^https:\/\//i, 'wss://')
        .replace(/^http:\/\//i, 'ws://');
      const wsUrl = `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(
        this.config.anonKey
      )}&vsn=1.0.0`;

      const socket = new WebSocket(wsUrl);
      this.ws = socket;

      socket.onopen = () => {
        if (!this.started) {
          socket.close();
          return;
        }
        this.reconnectAttempt = 0;
        this.joinRealtimeChannel(socket);
        this.startHeartbeat(socket);
      };

      socket.onmessage = (event) => {
        void this.handleRealtimeMessage(String(event.data));
      };

      socket.onerror = () => {
        this.realtimeConnected = false;
        this.emit();
      };

      socket.onclose = () => {
        this.realtimeConnected = false;
        this.stopHeartbeat();
        this.ws = null;
        this.emit();
        if (this.started && isNavigatorOnline()) {
          this.scheduleReconnect();
        }
      };
    } catch {
      this.realtimeConnected = false;
      this.scheduleReconnect();
    }
  }

  private joinRealtimeChannel(socket: WebSocket): void {
    const topic = `realtime:labflow_${this.config.labId}`;
    const labFilter = `lab_id=eq.${this.config.labId}`;

    const joinPayload = {
      topic,
      event: 'phx_join',
      payload: {
        config: {
          broadcast: { self: false },
          presence: { key: '' },
          postgres_changes: [
            { event: '*', schema: 'public', table: 'orders', filter: labFilter },
            { event: '*', schema: 'public', table: 'order_tests', filter: labFilter },
            { event: '*', schema: 'public', table: 'tests_catalog', filter: labFilter }
          ]
        },
        access_token: this.config.anonKey
      },
      ref: String(this.wsRefCounter++)
    };

    socket.send(JSON.stringify(joinPayload));
  }

  private startHeartbeat(socket: WebSocket): void {
    this.stopHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      if (socket.readyState !== WebSocket.OPEN) return;
      socket.send(
        JSON.stringify({
          topic: 'phoenix',
          event: 'heartbeat',
          payload: {},
          ref: String(this.wsRefCounter++)
        })
      );
    }, 25_000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  protected disconnectRealtime(): void {
    this.stopHeartbeat();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
    this.realtimeConnected = false;
  }

  private async handleRealtimeMessage(raw: string): Promise<void> {
    let msg: {
      event?: string;
      payload?: {
        status?: string;
        data?: {
          table?: string;
          type?: string;
          record?: Record<string, unknown>;
        };
      };
    };

    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    if (msg.event === 'phx_reply' && msg.payload?.status === 'ok') {
      if (!this.realtimeConnected) {
        this.realtimeConnected = true;
        if (this.pendingOutboxCount === 0) {
          this.status = 'connected';
        }
        this.emit();
      }
      return;
    }

    if (msg.event !== 'postgres_changes' || !msg.payload?.data) return;

    const { table, type, record } = msg.payload.data;
    if (!record || (type !== 'INSERT' && type !== 'UPDATE')) return;

    const outboxItems = await db.sync_outbox.toArray();
    const pendingOutboxIds = new Set(outboxItems.map((i) => i.id));

    if (table === 'orders') {
      const remoteOrder = record as unknown as RemoteOrderRow;
      if (remoteOrder.lab_id !== this.config.labId) return;
      await mergeLocalOrder(mapRemoteOrderToLocal(remoteOrder), pendingOutboxIds);
      this.lastSyncedAt = new Date().toISOString();
      this.emit();
      return;
    }

    if (table === 'order_tests') {
      const remoteTest = record as unknown as RemoteOrderTestRow;
      if (remoteTest.lab_id !== this.config.labId) return;
      await mergeLocalOrderTest(mapRemoteOrderTestToLocal(remoteTest), pendingOutboxIds);
      await reconcileOrderCompletion(remoteTest.order_id);
      this.lastSyncedAt = new Date().toISOString();
      this.emit();
      return;
    }

    if (table === 'tests_catalog') {
      const remoteCat = record as unknown as RemoteCatalogRow;
      if (remoteCat.lab_id !== this.config.labId) return;
      if (!pendingOutboxIds.has(`catalog:${remoteCat.id}`)) {
        await db.tests_catalog.put(mapRemoteCatalogToLocal(remoteCat));
      }
      this.lastSyncedAt = new Date().toISOString();
      this.emit();
    }
  }
}

/**
 * Verifies Supabase URL + Anon Key + schema availability before saving config.
 */
export async function testSupabaseConnection(
  config: SupabaseSyncConfig
): Promise<{ ok: boolean; error?: string }> {
  const cleanUrl = config.url.trim().replace(/\/+$/, '');
  const cleanKey = config.anonKey.trim();
  if (!cleanUrl || !cleanKey) {
    return { ok: false, error: 'URL and Anon Key are required.' };
  }

  try {
    const res = await fetch(`${cleanUrl}/rest/v1/orders?select=id&limit=1`, {
      headers: {
        apikey: cleanKey,
        Authorization: `Bearer ${cleanKey}`
      }
    });
    if (res.ok) {
      return { ok: true };
    }
    const text = await res.text().catch(() => res.statusText);
    return {
      ok: false,
      error: `HTTP ${res.status}: ${text.slice(0, 120)}`
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error'
    };
  }
}

function createAdapter(config: SyncConfig | null): SyncAdapter {
  if (!config) return new LocalOnlySyncAdapter();
  if (config.provider === 'firebase') return new FirebaseRealtimeSyncAdapter(config);
  if (config.provider === 'hotspot') return new LocalHotspotSyncAdapter(config);
  return new SupabaseRealtimeSyncAdapter(config);
}

/**
 * Runtime-switchable proxy so repositories always import `syncAdapter` directly
 * while Settings can connect/disconnect Firebase, Local Hotspot, or Supabase at any time.
 */
class DynamicSyncManager implements SyncAdapter {
  private active: SyncAdapter = new LocalOnlySyncAdapter();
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

  async configure(config: SyncConfig | null): Promise<void> {
    if (this.unsubscribeActive) {
      this.unsubscribeActive();
      this.unsubscribeActive = null;
    }
    this.active.stop();

    this.active = createAdapter(config);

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
