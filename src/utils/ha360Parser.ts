import type { ResultFlag, Sex } from '../types/lab';

export interface Ha360ParameterDef {
  key: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  minF?: number;
  maxF?: number;
  aliases: string[];
}

/**
 * Standard 12-parameter 3-part differential CBC profile matching the
 * ACON Mission HA-360 hematology analyzer printout & HL7 OBX output.
 */
export const HA360_PARAMETERS: Ha360ParameterDef[] = [
  {
    key: 'WBC',
    label: 'WBC (10^9/L)',
    unit: '10^9/L',
    min: 4.0,
    max: 10.0,
    aliases: ['wbc', '6690-2', 'leukocytes']
  },
  {
    key: 'LYM%',
    label: 'LYM% (%)',
    unit: '%',
    min: 20.0,
    max: 40.0,
    aliases: ['lym%', 'lymph%', 'ly%', 'lym_pct', '736-9', 'lymph']
  },
  {
    key: 'MID%',
    label: 'MID% (%)',
    unit: '%',
    min: 3.0,
    max: 15.0,
    aliases: ['mid%', 'mx%', 'mon%', 'mid_pct', 'mono%']
  },
  {
    key: 'GRA%',
    label: 'GRA% (%)',
    unit: '%',
    min: 50.0,
    max: 70.0,
    aliases: ['gra%', 'gran%', 'gr%', 'neut%', 'neu%', 'gra_pct', '770-8']
  },
  {
    key: 'RBC',
    label: 'RBC (10^12/L)',
    unit: '10^12/L',
    min: 4.5,
    max: 5.9,
    minF: 3.8,
    maxF: 5.2,
    aliases: ['rbc', '789-8', 'erythrocytes']
  },
  {
    key: 'HGB',
    label: 'HGB (g/dL)',
    unit: 'g/dL',
    min: 13.0,
    max: 17.0,
    minF: 11.5,
    maxF: 15.5,
    aliases: ['hgb', 'hb', 'hemoglobin', '718-7']
  },
  {
    key: 'HCT',
    label: 'HCT (%)',
    unit: '%',
    min: 40.0,
    max: 50.0,
    minF: 36.0,
    maxF: 46.0,
    aliases: ['hct', 'pcv', 'hematocrit', '4544-3']
  },
  {
    key: 'MCV',
    label: 'MCV (fL)',
    unit: 'fL',
    min: 80.0,
    max: 100.0,
    aliases: ['mcv', '787-2']
  },
  {
    key: 'MCH',
    label: 'MCH (pg)',
    unit: 'pg',
    min: 27.0,
    max: 34.0,
    aliases: ['mch', '785-6']
  },
  {
    key: 'MCHC',
    label: 'MCHC (g/dL)',
    unit: 'g/dL',
    min: 32.0,
    max: 36.0,
    aliases: ['mchc', '786-4']
  },
  {
    key: 'RDW-CV',
    label: 'RDW-CV (%)',
    unit: '%',
    min: 11.5,
    max: 14.5,
    aliases: ['rdw-cv', 'rdwcv', 'rdw_cv', 'rdw', '788-0']
  },
  {
    key: 'PLT',
    label: 'PLT (10^9/L)',
    unit: '10^9/L',
    min: 150,
    max: 400,
    aliases: ['plt', 'platelets', '777-3']
  }
];

function normalizeToken(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, '')
    .trim();
}

export function findHa360ParameterForField(fieldLabel: string): Ha360ParameterDef | null {
  const norm = normalizeToken(fieldLabel);
  if (!norm) return null;
  for (const def of HA360_PARAMETERS) {
    if (normalizeToken(def.key) === norm || normalizeToken(def.label) === norm) {
      return def;
    }
    if (def.aliases.some((alias) => normalizeToken(alias) === norm)) {
      return def;
    }
  }
  return null;
}

export function isCbcHa360Panel(testId: string, subFields?: string[]): boolean {
  if (testId.toLowerCase() === 'cbc') return true;
  if (!subFields || subFields.length < 4) return false;
  let hits = 0;
  for (const field of subFields) {
    if (findHa360ParameterForField(field)) hits += 1;
  }
  return hits >= 4;
}

export function getHa360RangeText(fieldLabel: string, sex: Sex): string {
  const def = findHa360ParameterForField(fieldLabel);
  if (!def) return '';
  const lo = sex === 'F' && def.minF !== undefined ? def.minF : def.min;
  const hi = sex === 'F' && def.maxF !== undefined ? def.maxF : def.max;
  return `${lo}–${hi}`;
}

export function evaluateHa360FieldFlag(
  fieldLabel: string,
  rawValue: string,
  sex: Sex
): ResultFlag {
  const def = findHa360ParameterForField(fieldLabel);
  if (!def) return '';
  const num = Number(rawValue.replace(',', '.').trim());
  if (!rawValue.trim() || Number.isNaN(num)) return '';
  const lo = sex === 'F' && def.minF !== undefined ? def.minF : def.min;
  const hi = sex === 'F' && def.maxF !== undefined ? def.maxF : def.max;
  if (num < lo) return 'LOW';
  if (num > hi) return 'HIGH';
  return 'NORMAL';
}

export function evaluateHa360PanelFlag(
  panelValues: Record<string, string>,
  sex: Sex
): ResultFlag {
  let sawNumeric = false;
  let sawHigh = false;
  let sawLow = false;

  for (const [field, rawVal] of Object.entries(panelValues)) {
    const flag = evaluateHa360FieldFlag(field, rawVal, sex);
    if (!flag) continue;
    sawNumeric = true;
    if (flag === 'HIGH') sawHigh = true;
    if (flag === 'LOW') sawLow = true;
  }

  if (sawHigh) return 'HIGH';
  if (sawLow) return 'LOW';
  return sawNumeric ? 'NORMAL' : '';
}

function cleanNumericString(raw: string): string | null {
  const match = raw.replace(',', '.').match(/-?\d+(?:\.\d+)?/);
  return match ? match[0] : null;
}

function matchKeyToTargetField(
  codeCandidate: string,
  targetSubFields: string[]
): string | null {
  const def = findHa360ParameterForField(codeCandidate);
  if (!def) return null;

  for (const field of targetSubFields) {
    const fieldDef = findHa360ParameterForField(field);
    if (fieldDef && fieldDef.key === def.key) {
      return field;
    }
  }
  return null;
}

export interface Ha360ParseResult {
  values: Record<string, string>;
  matchedCount: number;
  format: 'hl7' | 'csv' | 'text';
}

/**
 * Parses ACON Mission HA-360 CBC exports in any of 3 common formats:
 * 1. HL7 v2.x `OBX` messages (`OBX|1|NM|WBC^WBC||7.4|10^9/L|...`)
 * 2. CSV files (header + value row, or 2-column `Param,Value` rows)
 * 3. Plain-text / thermal slip copy-paste (`WBC 7.4`, `HGB: 13.5`, `PLT=240`)
 */
export function parseHa360ImportText(
  rawText: string,
  targetSubFields: string[]
): Ha360ParseResult {
  const values: Record<string, string> = {};
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // 1. HL7 OBX detection
  const obxLines = lines.filter((l) => l.startsWith('OBX|'));
  if (obxLines.length > 0) {
    for (const line of obxLines) {
      const parts = line.split('|');
      const idField = parts[3] ?? '';
      const rawVal = parts[5] ?? '';
      const numVal = cleanNumericString(rawVal);
      if (!numVal) continue;

      const idTokens = idField.split('^').filter(Boolean);
      for (const token of idTokens) {
        const target = matchKeyToTargetField(token, targetSubFields);
        if (target) {
          values[target] = numVal;
          break;
        }
      }
    }
    return {
      values,
      matchedCount: Object.keys(values).length,
      format: 'hl7'
    };
  }

  // 2. CSV detection (comma or semicolon separated)
  const looksCsv = lines.some((l) => l.includes(',') || l.includes(';'));
  if (looksCsv) {
    const splitCsvLine = (line: string) =>
      line
        .split(/[,;]/)
        .map((c) => c.trim().replace(/^"|"$/g, ''));

    // Try horizontal header + last data row first
    if (lines.length >= 2) {
      const headerCols = splitCsvLine(lines[0]);
      const dataCols = splitCsvLine(lines[lines.length - 1]);
      let headerMatches = 0;
      for (let i = 0; i < Math.min(headerCols.length, dataCols.length); i += 1) {
        const target = matchKeyToTargetField(headerCols[i], targetSubFields);
        const numVal = cleanNumericString(dataCols[i]);
        if (target && numVal) {
          values[target] = numVal;
          headerMatches += 1;
        }
      }
      if (headerMatches > 0) {
        return { values, matchedCount: headerMatches, format: 'csv' };
      }
    }

    // Try vertical `Param,Value` rows
    for (const line of lines) {
      const cols = splitCsvLine(line);
      if (cols.length < 2) continue;
      const target = matchKeyToTargetField(cols[0], targetSubFields);
      const numVal = cleanNumericString(cols[1]);
      if (target && numVal) {
        values[target] = numVal;
      }
    }
    if (Object.keys(values).length > 0) {
      return {
        values,
        matchedCount: Object.keys(values).length,
        format: 'csv'
      };
    }
  }

  // 3. Free-form key-value text (e.g. "WBC: 7.4", "HGB 13.8 g/dL", "PLT=250")
  for (const line of lines) {
    const kv = line.match(/^([A-Za-z][A-Za-z0-9%#/_-]{1,14})\s*[:=\s]\s*(-?\d+(?:[.,]\d+)?)/);
    if (!kv) continue;
    const target = matchKeyToTargetField(kv[1], targetSubFields);
    const numVal = cleanNumericString(kv[2]);
    if (target && numVal) {
      values[target] = numVal;
    }
  }

  return {
    values,
    matchedCount: Object.keys(values).length,
    format: 'text'
  };
}
