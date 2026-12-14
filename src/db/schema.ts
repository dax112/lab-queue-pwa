import Dexie, { type EntityTable } from 'dexie';
import type {
  AppMetaEntry,
  Order,
  OrderTest,
  SyncOutboxItem,
  TestCatalogItem
} from '../types/lab';

export class LabFlowDatabase extends Dexie {
  tests_catalog!: EntityTable<TestCatalogItem, 'id'>;
  orders!: EntityTable<Order, 'id'>;
  order_tests!: EntityTable<OrderTest, 'id'>;
  app_meta!: EntityTable<AppMetaEntry, 'key'>;
  sync_outbox!: EntityTable<SyncOutboxItem, 'id'>;

  constructor() {
    super('labflow_hospital_db');

    this.version(1).stores({
      tests_catalog: 'id, section, active, result_type',
      orders: 'id, work_date, [work_date+lab_number], [work_date+receipt_no], status, synced',
      order_tests: 'id, order_id, test_id, section, status, [order_id+status]',
      app_meta: 'key'
    });

    // Milestone 4: Persistent offline sync outbox (FIFO retry across reloads)
    this.version(2).stores({
      tests_catalog: 'id, section, active, result_type',
      orders: 'id, work_date, [work_date+lab_number], [work_date+receipt_no], status, synced',
      order_tests: 'id, order_id, test_id, section, status, [order_id+status]',
      app_meta: 'key',
      sync_outbox: 'id, entity, created_at'
    });
  }
}

export const db = new LabFlowDatabase();
