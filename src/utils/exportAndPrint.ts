import type { Language, Order, OrderTest, TestCatalogItem } from '../types/lab';
import { formatLabNumber, formatShortTime } from './format';
import { formatReferenceRange, parsePanelResult } from './results';
import { SECTION_MAP } from './sections';

/**
 * Formats a single order's consolidated results into clean plain text
 * for clipboard copy (WhatsApp / paper transcription).
 */
export function buildPlainTextReport(
  order: Order,
  orderTests: OrderTest[],
  catalogById: Map<string, TestCatalogItem>,
  lang: Language,
  labTitle?: string
): string {
  const lines: string[] = [];
  const header = labTitle?.trim() || (lang === 'ar' ? 'تقرير معمل المستشفى' : 'Hospital Laboratory Report');

  lines.push(header);
  lines.push('--------------------------------');
  lines.push(
    `${lang === 'ar' ? 'رقم المعمل' : 'Lab #'}: ${formatLabNumber(order.lab_number)} | ${order.work_date} ${formatShortTime(order.created_at)}`
  );
  const demo = [order.age ? `${order.age}y` : '', order.sex].filter(Boolean).join('/');
  lines.push(
    `${lang === 'ar' ? 'المريض' : 'Patient'}: ${order.patient_name}${demo ? ` (${demo})` : ''}`
  );
  if (order.clinic_id || order.doctor_name) {
    const clinicPart = [order.clinic_id, order.doctor_name].filter(Boolean).join(' • ');
    lines.push(`${lang === 'ar' ? 'العيادة / الطبيب' : 'Clinic / Doctor'}: ${clinicPart}`);
  }
  if (order.receipt_no) {
    lines.push(`${lang === 'ar' ? 'الإيصال' : 'Receipt #'}: ${order.receipt_no}`);
  }
  lines.push('--------------------------------');

  const sorted = [...orderTests].sort((a, b) => a.section.localeCompare(b.section));
  let currentSection = '';

  for (const ot of sorted) {
    const cat = catalogById.get(ot.test_id);
    if (!cat) continue;

    if (ot.section !== currentSection) {
      currentSection = ot.section;
      const sec = SECTION_MAP[ot.section];
      lines.push(`[${lang === 'ar' ? sec.name_ar : sec.name_en}]`);
    }

    const testLabel = lang === 'ar' ? cat.name_ar : cat.name_en;
    const flagTag = ot.flag && ot.flag !== 'NORMAL' ? ` [${ot.flag}]` : '';

    if (cat.result_type === 'panel') {
      const parsed = parsePanelResult(ot.result_value);
      const pairs = Object.entries(parsed).map(([k, v]) => `${k}: ${v}`);
      lines.push(`• ${testLabel}${flagTag}`);
      for (const p of pairs) {
        lines.push(`   - ${p}`);
      }
    } else {
      const unitStr = cat.unit ? ` ${cat.unit}` : '';
      const refStr =
        cat.result_type === 'numeric' ? formatReferenceRange(cat, order.sex) : '';
      const refPart = refStr ? ` (Ref: ${refStr})` : '';
      lines.push(`• ${testLabel}: ${ot.result_value || '-'}${unitStr}${flagTag}${refPart}`);
    }
  }

  lines.push('--------------------------------');
  return lines.join('\n');
}

/**
 * Escapes CSV values and neutralizes Spreadsheet Formula Injection (CWE-1236)
 * by prefixing any string cell starting with `=`, `+`, `-`, `@`, `\t`, or `\r`
 * (including after leading whitespace/control chars) with a literal single quote `'`.
 */
export function escapeCsvCell(
  value: string | number | boolean | null | undefined
): string {
  if (value == null) return '';
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  let str = String(value);
  if (/^[\s\u0000-\u001F]*[=+\-@]/.test(str) || /^[\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Formats a compact inline summary of all tests & results for a single CSV register row.
 */
function formatOrderTestsForCsv(
  orderTests: OrderTest[],
  catalogById: Map<string, TestCatalogItem>
): string {
  return orderTests
    .map((ot) => {
      const cat = catalogById.get(ot.test_id);
      const name = cat ? cat.name_en : ot.test_id;
      if (ot.status !== 'DONE') return `${name}: PENDING`;

      if (cat?.result_type === 'panel') {
        const parsed = parsePanelResult(ot.result_value);
        const inner = Object.entries(parsed)
          .map(([k, v]) => `${k}=${v}`)
          .join(', ');
        return `${name}: {${inner}}${ot.flag ? ` [${ot.flag}]` : ''}`;
      }

      const unit = cat?.unit ? ` ${cat.unit}` : '';
      return `${name}: ${ot.result_value}${unit}${ot.flag ? ` [${ot.flag}]` : ''}`;
    })
    .join(' | ');
}

/**
 * Builds a UTF-8 BOM CSV string for the daily hospital lab register.
 * BOM (\uFEFF) ensures Arabic patient names render properly when opened in Excel.
 */
export function buildDailyRegisterCsv(
  workDate: string,
  orders: Order[],
  orderTests: OrderTest[],
  catalogById: Map<string, TestCatalogItem>
): string {
  const testsByOrder = new Map<string, OrderTest[]>();
  for (const ot of orderTests) {
    const arr = testsByOrder.get(ot.order_id);
    if (arr) arr.push(ot);
    else testsByOrder.set(ot.order_id, [ot]);
  }

  const headers = [
    'Work Date',
    'Lab #',
    'Patient Name',
    'Age',
    'Sex',
    'Receipt #',
    'Exempt',
    'Total SDG',
    'Status',
    'Test Count',
    'Sections',
    'Tests & Results',
    'Tech',
    'Created At',
    'Ready At',
    'Delivered At'
  ];

  const sortedOrders = [...orders].sort((a, b) => a.lab_number - b.lab_number);
  const rows: string[] = [headers.map(escapeCsvCell).join(',')];

  for (const order of sortedOrders) {
    const ots = testsByOrder.get(order.id) ?? [];
    const sections = Array.from(new Set(ots.map((t) => SECTION_MAP[t.section].short_en))).join(
      ' / '
    );
    const techs = Array.from(
      new Set(ots.map((t) => t.completed_by).filter((v): v is string => Boolean(v)))
    ).join(', ');

    const row = [
      workDate,
      formatLabNumber(order.lab_number),
      order.patient_name,
      order.age ?? '',
      order.sex,
      order.receipt_no ?? '',
      order.is_exempt ? 'YES' : 'NO',
      order.total_paid,
      order.status,
      ots.length,
      sections,
      formatOrderTestsForCsv(ots, catalogById),
      techs,
      order.created_at,
      order.ready_at ?? '',
      order.delivered_at ?? ''
    ];

    rows.push(row.map(escapeCsvCell).join(','));
  }

  return `\uFEFF${rows.join('\r\n')}\r\n`;
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Copies text to clipboard with fallback for non-HTTPS local LAN testing.
 */
export async function copyTextOfflineSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to textarea fallback
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
