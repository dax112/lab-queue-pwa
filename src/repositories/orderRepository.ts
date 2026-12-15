import { db } from '../db/schema';
import {
  getContinuousNumbering,
  getNextLabNumberSeed,
  setNextLabNumberSeed
} from './settingsRepository';
import { syncAdapter } from '../sync/syncAdapter';
import type {
  CreatedOrderResult,
  CreateOrderInput,
  Order,
  OrderStatus,
  OrderTest,
  SaveOrderTestResultInput,
  SaveOrderTestResultOutcome,
  SectionId
} from '../types/lab';
import { generateUuid, getLocalWorkDate } from '../utils/format';

/**
 * Checks whether a receipt number was already used today (case-insensitive, trimmed).
 */
export async function findDuplicateReceiptToday(
  receiptNo: string,
  workDate: string = getLocalWorkDate()
): Promise<Order | undefined> {
  const normalized = receiptNo.trim().toLowerCase();
  if (!normalized) return undefined;

  const todaysOrders = await db.orders.where('work_date').equals(workDate).toArray();
  return todaysOrders.find(
    (order) => order.receipt_no && order.receipt_no.trim().toLowerCase() === normalized
  );
}

/**
 * Computes the suggested next Lab Number using the configured starting seed
 * and either continuous register numbering (across days) or daily numbering.
 */
export async function computeSuggestedNextLabNumber(
  workDate: string = getLocalWorkDate()
): Promise<number> {
  const [seed, continuous] = await Promise.all([
    getNextLabNumberSeed(),
    getContinuousNumbering()
  ]);
  const relevantOrders = continuous
    ? await db.orders.toArray()
    : await db.orders.where('work_date').equals(workDate).toArray();
  const maxLabNumber = relevantOrders.reduce(
    (max, order) => (order.lab_number > max ? order.lab_number : max),
    0
  );
  return Math.max(seed, maxLabNumber + 1);
}

/**
 * Atomically mints the chosen (or next sequential) Lab Number for today
 * and persists the parent order + clinic/doctor assignment + all paid child order_tests.
 */
export async function createPaidOrder(
  input: CreateOrderInput
): Promise<CreatedOrderResult> {
  const trimmedName = input.patient_name.trim();
  if (!trimmedName) {
    throw new Error('Patient name is required.');
  }
  if (input.tests.length === 0) {
    throw new Error('Select at least one test before assigning a lab number.');
  }

  const workDate = getLocalWorkDate();
  const nowIso = new Date().toISOString();
  const totalPaid = input.is_exempt
    ? 0
    : input.tests.reduce((sum, test) => sum + (Number(test.price_sdg) || 0), 0);

  const [seed, continuous] = await Promise.all([
    getNextLabNumberSeed(),
    getContinuousNumbering()
  ]);

  const result = await db.transaction('rw', db.orders, db.order_tests, async () => {
    const relevantOrders = continuous
      ? await db.orders.toArray()
      : await db.orders.where('work_date').equals(workDate).toArray();
    const maxLabNumber = relevantOrders.reduce(
      (max, order) => (order.lab_number > max ? order.lab_number : max),
      0
    );
    const autoNext = Math.max(seed, maxLabNumber + 1);
    const customNum =
      input.lab_number !== undefined &&
      Number.isInteger(input.lab_number) &&
      input.lab_number >= 1
        ? input.lab_number
        : null;
    const nextLabNumber = customNum ?? autoNext;

    const order: Order = {
      id: generateUuid(),
      work_date: workDate,
      lab_number: nextLabNumber,
      patient_name: trimmedName,
      age: input.age?.trim() || undefined,
      sex: input.sex,
      clinic_id: input.clinic_id?.trim() || 'outpatient',
      doctor_name: input.doctor_name?.trim() || undefined,
      receipt_no: input.is_exempt ? undefined : input.receipt_no?.trim() || undefined,
      total_paid: totalPaid,
      is_exempt: input.is_exempt,
      status: 'COLLECTED',
      created_at: nowIso,
      ready_at: null,
      called_in_at: null,
      delivered_at: null,
      synced: false
    };

    const orderTests: OrderTest[] = input.tests.map((test) => ({
      id: generateUuid(),
      order_id: order.id,
      test_id: test.id,
      section: test.section,
      result_value: '',
      flag: '',
      status: 'PENDING',
      completed_by: null,
      completed_at: null
    }));

    await db.orders.add(order);
    await db.order_tests.bulkAdd(orderTests);

    return { order, orderTests };
  });

  // Advance the saved counter so subsequent check-ins continue sequentially from the chosen number
  await setNextLabNumberSeed(result.order.lab_number + 1);
  await syncAdapter.onOrderCreated(result.order, result.orderTests);
  return result;
}

/**
 * Atomically saves a bench test result and runs the Wait-All multi-section trigger:
 * - If any sibling order_tests remain PENDING, keeps parent order COLLECTED and returns remainingSections.
 * - When 0 pending tests remain, flips parent order status from COLLECTED -> COMPLETE immediately.
 */
export async function saveOrderTestResult(
  input: SaveOrderTestResultInput
): Promise<SaveOrderTestResultOutcome> {
  const nowIso = new Date().toISOString();

  const outcome = await db.transaction('rw', db.orders, db.order_tests, async () => {
    const existingTest = await db.order_tests.get(input.orderTestId);
    if (!existingTest) {
      throw new Error('Order test record not found.');
    }

    const parentOrder = await db.orders.get(existingTest.order_id);
    if (!parentOrder) {
      throw new Error('Parent order not found.');
    }

    const updatedTest: OrderTest = {
      ...existingTest,
      result_value: input.resultValue,
      flag: input.flag,
      status: 'DONE',
      completed_by: input.completedBy?.trim() || existingTest.completed_by || null,
      completed_at: nowIso
    };

    await db.order_tests.put(updatedTest);

    const siblingTests = await db.order_tests
      .where('order_id')
      .equals(parentOrder.id)
      .toArray();

    const pendingSiblings = siblingTests.filter((t) => t.status === 'PENDING');
    const remainingPendingCount = pendingSiblings.length;
    const remainingSections = Array.from(
      new Set(pendingSiblings.map((t) => t.section))
    ) as SectionId[];

    let updatedOrder: Order = parentOrder;
    let justCompletedOrder = false;

    if (remainingPendingCount === 0 && parentOrder.status === 'COLLECTED') {
      updatedOrder = {
        ...parentOrder,
        status: 'COMPLETE',
        synced: false
      };
      await db.orders.put(updatedOrder);
      justCompletedOrder = true;
    } else if (parentOrder.synced) {
      updatedOrder = {
        ...parentOrder,
        synced: false
      };
      await db.orders.put(updatedOrder);
    }

    return {
      order: updatedOrder,
      orderTest: updatedTest,
      justCompletedOrder,
      isOrderComplete: remainingPendingCount === 0,
      remainingPendingCount,
      remainingSections
    };
  });

  await syncAdapter.onOrderTestSaved(outcome.order, outcome.orderTest);
  return outcome;
}

/**
 * Transitions an order's lifecycle status (e.g. COMPLETE -> READY -> DELIVERED).
 */
export async function updateOrderStatus(
  orderId: string,
  nextStatus: OrderStatus
): Promise<Order> {
  const nowIso = new Date().toISOString();

  const updated = await db.transaction('rw', db.orders, async () => {
    const existing = await db.orders.get(orderId);
    if (!existing) {
      throw new Error('Order not found.');
    }

    const nextOrder: Order = {
      ...existing,
      status: nextStatus,
      ready_at:
        nextStatus === 'READY' ? existing.ready_at ?? nowIso : existing.ready_at ?? null,
      delivered_at:
        nextStatus === 'DELIVERED' ? nowIso : existing.delivered_at ?? null,
      synced: false
    };

    await db.orders.put(nextOrder);
    return nextOrder;
  });

  await syncAdapter.onOrderStatusChanged(updated);
  return updated;
}

/**
 * Records that the doctor's clinic desk called the patient into the consultation room.
 */
export async function markOrderCalledIn(orderId: string): Promise<Order> {
  const nowIso = new Date().toISOString();

  const updated = await db.transaction('rw', db.orders, async () => {
    const existing = await db.orders.get(orderId);
    if (!existing) {
      throw new Error('Order not found.');
    }

    const nextOrder: Order = {
      ...existing,
      called_in_at: nowIso,
      synced: false
    };

    await db.orders.put(nextOrder);
    return nextOrder;
  });

  await syncAdapter.onOrderStatusChanged(updated);
  return updated;
}
