import type { ClinicOption, Language, ShiftDefinition, ShiftId } from '../types/lab';

export const DEFAULT_SHIFTS: ShiftDefinition[] = [
  {
    id: 'morning',
    name_en: 'Morning Shift',
    name_ar: 'الوردية الصباحية',
    start_hour: 8,
    end_hour: 14
  },
  {
    id: 'evening',
    name_en: 'Evening Shift',
    name_ar: 'الوردية المسائية',
    start_hour: 14,
    end_hour: 20
  },
  {
    id: 'night',
    name_en: 'Night Shift',
    name_ar: 'الوردية الليلية',
    start_hour: 20,
    end_hour: 8
  }
];

export const DEFAULT_CLINICS: ClinicOption[] = [
  { id: 'er', name_en: 'Emergency (ER)', name_ar: 'الطوارئ' },
  { id: 'outpatient', name_en: 'Outpatient Clinic', name_ar: 'العيادة المحولة' },
  { id: 'medicine', name_en: 'Internal Medicine', name_ar: 'الباطنية' },
  { id: 'obgyn', name_en: 'OB / GYN', name_ar: 'النساء والتوليد' },
  { id: 'pediatrics', name_en: 'Pediatrics', name_ar: 'الأطفال' },
  { id: 'surgery', name_en: 'Surgery', name_ar: 'الجراحة' },
  { id: 'icu', name_en: 'ICU', name_ar: 'العناية المكثفة' }
];

function hourInShift(hour: number, shift: ShiftDefinition): boolean {
  const start = ((Math.floor(shift.start_hour) % 24) + 24) % 24;
  const end = ((Math.floor(shift.end_hour) % 24) + 24) % 24;
  if (start === end) return true;
  if (start < end) {
    return hour >= start && hour < end;
  }
  // Wraps across midnight (e.g. 20:00 -> 08:00)
  return hour >= start || hour < end;
}

/**
 * Resolves which of the 3 hospital shifts an ISO timestamp belongs to.
 */
export function getShiftForTimestamp(
  isoTimestamp: string | null | undefined,
  shifts: ShiftDefinition[] = DEFAULT_SHIFTS
): ShiftId {
  const date = isoTimestamp ? new Date(isoTimestamp) : new Date();
  const hour = Number.isNaN(date.getTime()) ? 8 : date.getHours();

  for (const shift of shifts) {
    if (hourInShift(hour, shift)) {
      return shift.id;
    }
  }
  return 'morning';
}

export function formatHour24(hour: number): string {
  const clean = ((Math.floor(hour) % 24) + 24) % 24;
  return `${String(clean).padStart(2, '0')}:00`;
}

export function formatShiftRange(shift: ShiftDefinition): string {
  return `${formatHour24(shift.start_hour)}–${formatHour24(shift.end_hour)}`;
}

export function getShiftLabel(
  shiftId: ShiftId,
  shifts: ShiftDefinition[],
  lang: Language
): string {
  const found =
    shifts.find((s) => s.id === shiftId) ??
    DEFAULT_SHIFTS.find((s) => s.id === shiftId);
  if (!found) return shiftId;
  return lang === 'ar' ? found.name_ar : found.name_en;
}

export function getClinicLabel(
  clinicId: string | undefined,
  clinics: ClinicOption[],
  lang: Language
): string {
  if (!clinicId) {
    return lang === 'ar' ? 'عيادة عامة' : 'General Clinic';
  }
  const found =
    clinics.find((c) => c.id === clinicId) ??
    DEFAULT_CLINICS.find((c) => c.id === clinicId);
  if (!found) return clinicId;
  return lang === 'ar' ? found.name_ar : found.name_en;
}

/**
 * Generates an inclusive list of YYYY-MM-DD dates from `fromDate` to `toDate`
 * (capped at 90 days to keep multi-day queries fast on hospital mobile data).
 */
export function getDatesBetween(fromDate: string, toDate: string): string[] {
  const start = new Date(`${fromDate}T00:00:00`);
  const end = new Date(`${toDate}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return [];
  }
  const [lo, hi] = start <= end ? [start, end] : [end, start];
  const out: string[] = [];
  const cursor = new Date(lo);
  while (cursor <= hi && out.length < 90) {
    const y = cursor.getFullYear();
    const m = String(cursor.getMonth() + 1).padStart(2, '0');
    const d = String(cursor.getDate()).padStart(2, '0');
    out.push(`${y}-${m}-${d}`);
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

/**
 * Returns YYYY-MM-DD offset by `deltaDays` relative to `baseDate`.
 */
export function shiftDateString(baseDate: string, deltaDays: number): string {
  const dt = new Date(`${baseDate}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return baseDate;
  dt.setDate(dt.getDate() + deltaDays);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function sanitizePhoneForWhatsApp(raw: string): string {
  return raw.replace(/[^\d]/g, '');
}
