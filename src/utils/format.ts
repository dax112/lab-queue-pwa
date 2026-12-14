import type { Language } from '../types/lab';

/**
 * Generates a RFC-4122 v4 UUID safely on both secure contexts and local HTTP mobile testing.
 */
export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Returns local calendar date (YYYY-MM-DD) so daily lab numbers reset at local midnight, not UTC.
 */
export function getLocalWorkDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Formats integer lab number as #001, #047, #125.
 */
export function formatLabNumber(labNumber: number): string {
  return `#${String(labNumber).padStart(3, '0')}`;
}

/**
 * Formats SDG price cleanly with thousands separators (Western numerals for fast clinical reading).
 */
export function formatSdg(amount: number, lang: Language = 'en', includeUnit = true): string {
  const formatted = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 0
  }).format(Math.max(0, Math.round(amount)));
  if (!includeUnit) return formatted;
  return lang === 'ar' ? `${formatted} ج.س` : `${formatted} SDG`;
}

/**
 * Formats an ISO timestamp to compact local HH:MM.
 */
export function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}
