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

export type AppScreen = 'collection' | 'bench' | 'doctors' | 'manager';

export type ShiftId = 'morning' | 'evening' | 'night';

export type UserRole =
  | 'admin'
  | 'collection'
  | 'bench'
  | 'doctor'
  | 'manager'
  | 'local'
  | 'unauthorized';

export interface ShiftDefinition {
  id: ShiftId;
  name_en: string;
  name_ar: string;
  start_hour: number; // 0..23
  end_hour: number; // 0..23 (may wrap past midnight when start_hour > end_hour)
}

export interface ClinicOption {
  id: string;
  name_en: string;
  name_ar: string;
}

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
  clinic_id?: string;
  doctor_name?: string;
  receipt_no?: string;
  total_paid: number;
  is_exempt: boolean;
  status: OrderStatus;
  created_at: string;
  ready_at?: string | null;
  called_in_at?: string | null;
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

export type SyncProvider = 'local' | 'firebase';

export interface FirebaseSyncConfig {
  provider: 'firebase';
  apiKey: string;
  authDomain?: string;
  databaseUrl: string;
  projectId?: string;
  appId?: string;
  labId: string;
}

export type SyncConfig = FirebaseSyncConfig;

export interface StaffAuthUser {
  uid: string;
  email: string;
}

export interface CreateOrderInput {
  lab_number?: number;
  patient_name: string;
  age?: string;
  sex: Sex;
  clinic_id?: string;
  doctor_name?: string;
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
