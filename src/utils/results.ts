import type { ResultFlag, Sex, TestCatalogItem } from '../types/lab';

export interface EffectiveReferenceRange {
  min: number | null;
  max: number | null;
  isFemaleSpecific: boolean;
}

/**
 * Resolves sex-aware reference bounds (uses ref_min_f / ref_max_f when sex === 'F' and provided).
 */
export function getEffectiveReferenceRange(
  test: TestCatalogItem,
  sex: Sex
): EffectiveReferenceRange {
  const hasFemaleBounds =
    sex === 'F' && (test.ref_min_f != null || test.ref_max_f != null);

  if (hasFemaleBounds) {
    return {
      min: test.ref_min_f ?? test.ref_min ?? null,
      max: test.ref_max_f ?? test.ref_max ?? null,
      isFemaleSpecific: true
    };
  }

  return {
    min: test.ref_min ?? null,
    max: test.ref_max ?? null,
    isFemaleSpecific: false
  };
}

/**
 * Formats reference range string for display (e.g., "2.6 – 6.0 mg/dL").
 */
export function formatReferenceRange(test: TestCatalogItem, sex: Sex): string {
  const { min, max } = getEffectiveReferenceRange(test, sex);
  const unit = test.unit ? ` ${test.unit}` : '';

  if (min != null && max != null) {
    return `${min} – ${max}${unit}`;
  }
  if (min != null) {
    return `≥ ${min}${unit}`;
  }
  if (max != null) {
    return `≤ ${max}${unit}`;
  }
  return test.unit ? test.unit : '';
}

/**
 * Evaluates a numeric entry against sex-aware reference ranges.
 */
export function evaluateNumericFlag(
  rawValue: string,
  test: TestCatalogItem,
  sex: Sex
): ResultFlag {
  const trimmed = rawValue.trim();
  if (!trimmed) return '';
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return '';

  const { min, max } = getEffectiveReferenceRange(test, sex);
  if (min == null && max == null) return '';

  if (min != null && num < min) return 'LOW';
  if (max != null && num > max) return 'HIGH';
  return 'NORMAL';
}

const BLOOD_GROUP_REGEX = /^(A|B|AB|O)[+-]$/i;

/**
 * Evaluates a qualitative single-tap option into a clinical flag.
 */
export function evaluateQualitativeFlag(
  option: string,
  test?: TestCatalogItem
): ResultFlag {
  const normalized = option.trim().toLowerCase();
  if (!normalized) return '';

  if (normalized.includes('invalid')) return 'INVALID';

  // Blood group is an identifier, not abnormal/normal
  if (test?.id === 'blood_group' || BLOOD_GROUP_REGEX.test(normalized)) {
    return '';
  }

  if (
    normalized === 'negative' ||
    normalized === 'non-reactive' ||
    normalized === 'non reactive' ||
    normalized.includes('no malaria parasite') ||
    normalized === 'nil' ||
    normalized === 'normal'
  ) {
    return 'NORMAL';
  }

  if (
    normalized.includes('reactive') ||
    normalized.includes('positive') ||
    normalized.includes('falciparum') ||
    normalized.includes('vivax') ||
    normalized.includes('plasmodium')
  ) {
    return 'REACTIVE';
  }

  return '';
}

/**
 * Evaluates a qualitative multi-field panel (e.g., Viral Screening, Dengue ICT).
 * Priority: INVALID > REACTIVE > NORMAL.
 */
export function evaluateQualitativePanelFlag(
  values: Record<string, string>,
  test: TestCatalogItem
): ResultFlag {
  const fields = test.sub_fields ?? Object.keys(values);
  if (fields.length === 0) return '';

  let hasInvalid = false;
  let hasReactive = false;
  let filledCount = 0;

  for (const field of fields) {
    const val = values[field];
    if (!val || !val.trim()) continue;
    filledCount += 1;
    const f = evaluateQualitativeFlag(val, test);
    if (f === 'INVALID') hasInvalid = true;
    else if (f === 'REACTIVE') hasReactive = true;
  }

  if (hasInvalid) return 'INVALID';
  if (hasReactive) return 'REACTIVE';
  if (filledCount === fields.length && filledCount > 0) return 'NORMAL';
  return '';
}

/**
 * Finds the routine negative / non-reactive option for the 1-tap panel shortcut.
 */
export function getQualitativePanelNegativeOption(test: TestCatalogItem): string | null {
  const options = test.options ?? [];
  if (options.length === 0) return null;

  const matched = options.find((opt) => {
    const lower = opt.toLowerCase();
    return lower === 'non-reactive' || lower === 'negative' || lower === 'non reactive';
  });

  return matched ?? options[0] ?? null;
}

/**
 * Safely parses serialized JSON map for panel results.
 */
export function parsePanelResult(rawValue: string): Record<string, string> {
  if (!rawValue || !rawValue.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(rawValue);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === 'string') out[k] = v;
        else if (v != null) out[k] = String(v);
      }
      return out;
    }
  } catch {
    // Fallback if stored value was plain text
  }
  return {};
}

/**
 * Serializes panel field map into compact JSON string (skipping empty keys).
 */
export function serializePanelResult(values: Record<string, string>): string {
  const cleaned: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) {
    const trimmed = v.trim();
    if (trimmed) cleaned[k] = trimmed;
  }
  return JSON.stringify(cleaned);
}

/**
 * Determines whether a `panel_mode === 'fields'` panel primarily uses numeric decimal keypad input.
 */
export function isNumericFieldPanel(test: TestCatalogItem): boolean {
  if (test.result_type !== 'panel' || test.panel_mode !== 'fields') return false;
  return test.section !== 'parasitology';
}

/**
 * Quick 1-tap clinical presets for microscopy / urinalysis / stool panel sub-fields.
 */
export function getFieldQuickPresets(fieldName: string): string[] {
  const lower = fieldName.toLowerCase();
  if (lower.includes('protein') || lower.includes('glucose')) {
    return ['Nil', 'Trace', '+', '++', '+++'];
  }
  if (lower.includes('pus') || lower.includes('rbc')) {
    return ['0-2', '2-4', '5-8', '10-15', 'Numerous'];
  }
  if (lower.includes('ova') || lower.includes('parasite')) {
    return ['Nil', 'E. histolytica', 'G. lamblia'];
  }
  if (lower.includes('crystal') || lower.includes('cast')) {
    return ['Nil', 'Ca Oxalate', 'Uric Acid'];
  }
  if (lower.includes('color')) {
    return ['Amber Clear', 'Yellow Clear', 'Turbid'];
  }
  if (lower.includes('appearance')) {
    return ['Formed', 'Soft', 'Loose', 'Watery'];
  }
  return [];
}
