export type SectionId =
  | 'serology'
  | 'hematology'
  | 'chemistry'
  | 'hormones'
  | 'parasitology';

export type ResultType = 'qualitative' | 'numeric' | 'panel';

export type PanelMode = 'qualitative' | 'fields';

export type Sex = 'M' | 'F' | '';

export type OrderStatus = 'COLLECTED' | 'COMPLETE' | 'READY' | 'DELIVERED';

export type ResultFlag = 'NORMAL' | 'HIGH' | 'LOW' | 'REACTIVE' | 'INVALID' | '';

export type OrderTestStatus = 'PENDING' | 'DONE';

export type Language = 'en' | 'ar';

export type AppScreen = 'collection' | 'bench' | 'ready_board';

export interface TestCatalogItem {
  id: string;
  name_en: string;
  name_ar: string;
  section: SectionId;
  price_sdg: number;
  active: boolean;
  result_type: ResultType;
  panel_mode?: PanelMode;
  sub_fields?: string[];
  options?: string[];
  ref_min?: number | null;
  ref_max?: number | null;
  ref_min_f?: number | null;
  ref_max_f?: number | null;
  unit?: string;
}

export interface Order {
  id: string;
  work_date: string; // YYYY-MM-DD (local timezone)
  lab_number: number; // Sequential integer per work_date
  patient_name: string;
  age?: string;
  sex: Sex;
  receipt_no?: string;
  total_paid: number;
  is_exempt: boolean;
  status: OrderStatus;
  created_at: string;
  ready_at?: string | null;
  delivered_at?: string | null;
  synced: boolean;
}

export interface OrderTest {
  id: string;
  order_id: string;
  test_id: string;
  section: SectionId;
  result_value: string;
  flag: ResultFlag;
  status: OrderTestStatus;
  completed_by?: string | null;
  completed_at?: string | null;
}

export interface AppMetaEntry {
  key: string;
  value: string;
}

export type SyncOutboxEntity = 'order' | 'order_test' | 'catalog';

export interface SyncOutboxItem {
  id: string; // Deterministic key: `${entity}:${recordId}` for deduplicated upserts
  entity: SyncOutboxEntity;
  record_id: string;
  payload: string; // JSON-serialized Order | OrderTest | TestCatalogItem
  created_at: string;
  attempts: number;
  last_error?: string;
}

export type SyncProvider = 'local' | 'firebase' | 'hotspot' | 'supabase';

export interface FirebaseSyncConfig {
  provider: 'firebase';
  databaseUrl: string;
  labId: string;
}

export interface LocalHotspotSyncConfig {
  provider: 'hotspot';
  serverUrl: string;
  labId: string;
}

export interface SupabaseSyncConfig {
  provider?: 'supabase';
  url: string;
  anonKey: string;
  labId: string;
}

export type SyncConfig =
  | FirebaseSyncConfig
  | LocalHotspotSyncConfig
  | SupabaseSyncConfig;

export interface CreateOrderInput {
  patient_name: string;
  age?: string;
  sex: Sex;
  receipt_no?: string;
  is_exempt: boolean;
  tests: TestCatalogItem[];
}

export interface CreatedOrderResult {
  order: Order;
  orderTests: OrderTest[];
}

export interface SaveOrderTestResultInput {
  orderTestId: string;
  resultValue: string;
  flag: ResultFlag;
  completedBy?: string | null;
}

export interface SaveOrderTestResultOutcome {
  order: Order;
  orderTest: OrderTest;
  justCompletedOrder: boolean;
  isOrderComplete: boolean;
  remainingPendingCount: number;
  remainingSections: SectionId[];
}
