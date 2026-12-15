import type {
  Language,
  Order,
  OrderTest,
  SectionId,
  ShiftDefinition,
  ShiftId,
  TestCatalogItem
} from '../types/lab';
import { escapeCsvCell } from './exportAndPrint';
import { formatSdg } from './format';
import { SECTION_MAP, SECTIONS } from './sections';
import {
  formatShiftRange,
  getShiftForTimestamp,
  getShiftLabel
} from './shiftsAndClinics';

export interface ShiftSummaryRow {
  shiftId: ShiftId;
  orders: number;
  paidOrders: number;
  exemptOrders: number;
  testsTotal: number;
  testsDone: number;
  revenueSdg: number;
}

export interface DaySummaryRow {
  workDate: string;
  orders: number;
  testsTotal: number;
  testsDone: number;
  morningTests: number;
  eveningTests: number;
  nightTests: number;
  revenueSdg: number;
  exemptOrders: number;
}

export interface TestVolumeRow {
  testId: string;
  nameEn: string;
  nameAr: string;
  section: SectionId;
  morning: number;
  evening: number;
  night: number;
  total: number;
  done: number;
  revenueSdg: number;
}

export interface SectionSummaryRow {
  section: SectionId;
  testsTotal: number;
  testsDone: number;
  revenueSdg: number;
}

export interface ManagerActivityReport {
  fromDate: string;
  toDate: string;
  shiftFilter: ShiftId | 'all';
  totalOrders: number;
  paidOrders: number;
  exemptOrders: number;
  totalTestsOrdered: number;
  totalTestsDone: number;
  totalTestsPending: number;
  totalRevenueSdg: number;
  byShift: ShiftSummaryRow[];
  byDate: DaySummaryRow[];
  byTest: TestVolumeRow[];
  bySection: SectionSummaryRow[];
}

export function buildManagerActivityReport(params: {
  fromDate: string;
  toDate: string;
  shiftFilter: ShiftId | 'all';
  orders: Order[];
  orderTests: OrderTest[];
  catalogById: Map<string, TestCatalogItem>;
  shifts: ShiftDefinition[];
}): ManagerActivityReport {
  const { fromDate, toDate, shiftFilter, orders, orderTests, catalogById, shifts } =
    params;

  const orderById = new Map<string, Order>();
  const orderShiftById = new Map<string, ShiftId>();
  for (const order of orders) {
    orderById.set(order.id, order);
    orderShiftById.set(order.id, getShiftForTimestamp(order.created_at, shifts));
  }

  const shiftOrder: ShiftId[] = ['morning', 'evening', 'night'];
  const shiftMap = new Map<ShiftId, ShiftSummaryRow>();
  for (const sid of shiftOrder) {
    shiftMap.set(sid, {
      shiftId: sid,
      orders: 0,
      paidOrders: 0,
      exemptOrders: 0,
      testsTotal: 0,
      testsDone: 0,
      revenueSdg: 0
    });
  }

  const dayMap = new Map<string, DaySummaryRow>();
  const testMap = new Map<string, TestVolumeRow>();
  const sectionMap = new Map<SectionId, SectionSummaryRow>();
  for (const sec of SECTIONS) {
    sectionMap.set(sec.id, {
      section: sec.id,
      testsTotal: 0,
      testsDone: 0,
      revenueSdg: 0
    });
  }

  let totalOrders = 0;
  let paidOrders = 0;
  let exemptOrders = 0;
  let totalRevenueSdg = 0;

  for (const order of orders) {
    const sid = orderShiftById.get(order.id) ?? 'morning';
    const shiftRow = shiftMap.get(sid)!;
    shiftRow.orders += 1;
    if (order.is_exempt) {
      shiftRow.exemptOrders += 1;
    } else {
      shiftRow.paidOrders += 1;
      shiftRow.revenueSdg += Number(order.total_paid) || 0;
    }

    if (shiftFilter !== 'all' && sid !== shiftFilter) continue;

    totalOrders += 1;
    if (order.is_exempt) {
      exemptOrders += 1;
    } else {
      paidOrders += 1;
      totalRevenueSdg += Number(order.total_paid) || 0;
    }

    let dayRow = dayMap.get(order.work_date);
    if (!dayRow) {
      dayRow = {
        workDate: order.work_date,
        orders: 0,
        testsTotal: 0,
        testsDone: 0,
        morningTests: 0,
        eveningTests: 0,
        nightTests: 0,
        revenueSdg: 0,
        exemptOrders: 0
      };
      dayMap.set(order.work_date, dayRow);
    }
    dayRow.orders += 1;
    if (order.is_exempt) {
      dayRow.exemptOrders += 1;
    } else {
      dayRow.revenueSdg += Number(order.total_paid) || 0;
    }
  }

  let totalTestsOrdered = 0;
  let totalTestsDone = 0;

  for (const ot of orderTests) {
    const parent = orderById.get(ot.order_id);
    if (!parent) continue;

    // Attribute completed tests to the shift when completed (fallback to order check-in shift)
    const testShift = ot.completed_at
      ? getShiftForTimestamp(ot.completed_at, shifts)
      : orderShiftById.get(parent.id) ?? 'morning';

    const shiftRow = shiftMap.get(testShift)!;
    shiftRow.testsTotal += 1;
    if (ot.status === 'DONE') {
      shiftRow.testsDone += 1;
    }

    if (shiftFilter !== 'all' && testShift !== shiftFilter) continue;

    totalTestsOrdered += 1;
    if (ot.status === 'DONE') totalTestsDone += 1;

    let dayRow = dayMap.get(parent.work_date);
    if (!dayRow) {
      dayRow = {
        workDate: parent.work_date,
        orders: 0,
        testsTotal: 0,
        testsDone: 0,
        morningTests: 0,
        eveningTests: 0,
        nightTests: 0,
        revenueSdg: 0,
        exemptOrders: 0
      };
      dayMap.set(parent.work_date, dayRow);
    }
    dayRow.testsTotal += 1;
    if (ot.status === 'DONE') {
      dayRow.testsDone += 1;
    }
    if (testShift === 'morning') dayRow.morningTests += 1;
    else if (testShift === 'evening') dayRow.eveningTests += 1;
    else dayRow.nightTests += 1;

    const cat = catalogById.get(ot.test_id);
    const unitPrice = parent.is_exempt ? 0 : Number(cat?.price_sdg) || 0;

    let testRow = testMap.get(ot.test_id);
    if (!testRow) {
      testRow = {
        testId: ot.test_id,
        nameEn: cat?.name_en ?? ot.test_id,
        nameAr: cat?.name_ar ?? cat?.name_en ?? ot.test_id,
        section: ot.section,
        morning: 0,
        evening: 0,
        night: 0,
        total: 0,
        done: 0,
        revenueSdg: 0
      };
      testMap.set(ot.test_id, testRow);
    }
    if (testShift === 'morning') testRow.morning += 1;
    else if (testShift === 'evening') testRow.evening += 1;
    else testRow.night += 1;
    testRow.total += 1;
    if (ot.status === 'DONE') testRow.done += 1;
    testRow.revenueSdg += unitPrice;

    const secRow = sectionMap.get(ot.section);
    if (secRow) {
      secRow.testsTotal += 1;
      if (ot.status === 'DONE') secRow.testsDone += 1;
      secRow.revenueSdg += unitPrice;
    }
  }

  return {
    fromDate,
    toDate,
    shiftFilter,
    totalOrders,
    paidOrders,
    exemptOrders,
    totalTestsOrdered,
    totalTestsDone,
    totalTestsPending: Math.max(0, totalTestsOrdered - totalTestsDone),
    totalRevenueSdg,
    byShift: shiftOrder.map((id) => shiftMap.get(id)!),
    byDate: Array.from(dayMap.values()).sort((a, b) =>
      b.workDate.localeCompare(a.workDate)
    ),
    byTest: Array.from(testMap.values()).sort(
      (a, b) => b.total - a.total || a.nameEn.localeCompare(b.nameEn)
    ),
    bySection: SECTIONS.map((sec) => sectionMap.get(sec.id)!).filter(
      (row) => row.testsTotal > 0
    )
  };
}

/**
 * Formats an aggregated, privacy-safe (zero patient names) summary for WhatsApp / clipboard
 * to send directly to the Lab Manager.
 */
export function buildManagerWhatsAppSummary(
  report: ManagerActivityReport,
  shifts: ShiftDefinition[],
  lang: Language,
  labTitle: string
): string {
  const lines: string[] = [];
  const isAr = lang === 'ar';
  const period =
    report.fromDate === report.toDate
      ? report.fromDate
      : `${report.fromDate} → ${report.toDate}`;

  lines.push(`*${labTitle}*`);
  lines.push(
    isAr
      ? `تقرير نشاط المعمل (${period})`
      : `Laboratory Activity Report (${period})`
  );
  if (report.shiftFilter !== 'all') {
    lines.push(
      `${isAr ? 'الوردية' : 'Shift'}: ${getShiftLabel(report.shiftFilter, shifts, lang)}`
    );
  }
  lines.push('------------------------');
  lines.push(
    isAr
      ? `• إجمالي الطلبات: ${report.totalOrders} (مدفوع: ${report.paidOrders} | معفى: ${report.exemptOrders})`
      : `• Total Orders: ${report.totalOrders} (Paid: ${report.paidOrders} | Exempt: ${report.exemptOrders})`
  );
  lines.push(
    isAr
      ? `• إجمالي الفحوصات: ${report.totalTestsDone}/${report.totalTestsOrdered} مكتمل`
      : `• Total Tests: ${report.totalTestsDone}/${report.totalTestsOrdered} completed`
  );
  lines.push(
    isAr
      ? `• إجمالي الإيراد: ${formatSdg(report.totalRevenueSdg, lang)}`
      : `• Total Revenue: ${formatSdg(report.totalRevenueSdg, lang)}`
  );

  lines.push('');
  lines.push(isAr ? '*ملخص الورديات الثلاث:*' : '*3-Shift Breakdown:*');
  for (const row of report.byShift) {
    const shiftDef = shifts.find((s) => s.id === row.shiftId);
    const label = getShiftLabel(row.shiftId, shifts, lang);
    const range = shiftDef ? ` (${formatShiftRange(shiftDef)})` : '';
    lines.push(
      isAr
        ? `- ${label}${range}: ${row.testsDone} فحص | ${row.orders} طلب | ${formatSdg(row.revenueSdg, lang)}`
        : `- ${label}${range}: ${row.testsDone} tests | ${row.orders} orders | ${formatSdg(row.revenueSdg, lang)}`
    );
  }

  if (report.byTest.length > 0) {
    lines.push('');
    lines.push(isAr ? '*تفصيل الفحوصات المنفذة:*' : '*Tests Performed:*');
    for (const row of report.byTest.slice(0, 30)) {
      const name = isAr ? row.nameAr : row.nameEn;
      lines.push(
        `- ${name}: ${row.total} (${isAr ? 'ص' : 'M'}:${row.morning} / ${isAr ? 'م' : 'E'}:${row.evening} / ${isAr ? 'ل' : 'N'}:${row.night})`
      );
    }
    if (report.byTest.length > 30) {
      lines.push(
        isAr
          ? `... و${report.byTest.length - 30} فحص آخر`
          : `... and ${report.byTest.length - 30} more tests`
      );
    }
  }

  if (report.byDate.length > 1) {
    lines.push('');
    lines.push(isAr ? '*التوزيع اليومي:*' : '*Day-by-Day Totals:*');
    for (const day of report.byDate.slice(0, 14)) {
      lines.push(
        `- ${day.workDate}: ${day.testsDone} ${isAr ? 'فحص' : 'tests'} | ${day.orders} ${isAr ? 'طلب' : 'orders'} | ${formatSdg(day.revenueSdg, lang)}`
      );
    }
  }

  return lines.join('\n');
}

/**
 * Exports the Lab Manager's shift + test-volume summary as UTF-8 BOM CSV
 * with CWE-1236 formula-injection protection.
 */
export function buildManagerReportCsv(
  report: ManagerActivityReport,
  shifts: ShiftDefinition[]
): string {
  const rows: string[] = [];

  rows.push(
    [
      'Report Section',
      'Period / Date / Test',
      'Category',
      `${shifts[0]?.name_en ?? 'Morning'} (${shifts[0] ? formatShiftRange(shifts[0]) : '08:00-14:00'})`,
      `${shifts[1]?.name_en ?? 'Evening'} (${shifts[1] ? formatShiftRange(shifts[1]) : '14:00-20:00'})`,
      `${shifts[2]?.name_en ?? 'Night'} (${shifts[2] ? formatShiftRange(shifts[2]) : '20:00-08:00'})`,
      'Total Count',
      'Done Count',
      'Revenue SDG'
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  rows.push(
    [
      'SUMMARY',
      `${report.fromDate} to ${report.toDate}`,
      `Orders=${report.totalOrders} (Paid=${report.paidOrders}, Exempt=${report.exemptOrders})`,
      report.byShift[0]?.testsTotal ?? 0,
      report.byShift[1]?.testsTotal ?? 0,
      report.byShift[2]?.testsTotal ?? 0,
      report.totalTestsOrdered,
      report.totalTestsDone,
      report.totalRevenueSdg
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  for (const day of report.byDate) {
    rows.push(
      [
        'BY_DAY',
        day.workDate,
        `Orders=${day.orders} (Exempt=${day.exemptOrders})`,
        day.morningTests,
        day.eveningTests,
        day.nightTests,
        day.testsTotal,
        day.testsDone,
        day.revenueSdg
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  for (const test of report.byTest) {
    rows.push(
      [
        'BY_TEST',
        `${test.nameEn} (${test.nameAr})`,
        SECTION_MAP[test.section].name_en,
        test.morning,
        test.evening,
        test.night,
        test.total,
        test.done,
        test.revenueSdg
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return `\uFEFF${rows.join('\r\n')}\r\n`;
}
