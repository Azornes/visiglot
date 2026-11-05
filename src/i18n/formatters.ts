import type { SupportedLocale } from './types.ts';
import { getLocaleMetadata, DEFAULT_LOCALE } from './locales.ts';

/**
 * Resolve BCP 47 language tag for Intl APIs
 */
export function resolveBcp47(locale?: SupportedLocale | string): string {
  const meta = getLocaleMetadata(locale || DEFAULT_LOCALE);
  return meta.bcp47;
}

/**
 * Format number using native Intl.NumberFormat
 */
export function formatNumber(
  value: number,
  options?: Intl.NumberFormatOptions,
  locale?: SupportedLocale | string
): string {
  const bcp47 = resolveBcp47(locale);
  try {
    return new Intl.NumberFormat(bcp47, options).format(value);
  } catch {
    return value.toLocaleString();
  }
}

/**
 * Format timestamp / Date using native Intl.DateTimeFormat
 */
export function formatDate(
  date: Date | string | number,
  options?: Intl.DateTimeFormatOptions,
  locale?: SupportedLocale | string
): string {
  const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date;
  if (isNaN(d.getTime())) return '';

  const bcp47 = resolveBcp47(locale);
  try {
    return new Intl.DateTimeFormat(
      bcp47,
      options || {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }
    ).format(d);
  } catch {
    return d.toLocaleString();
  }
}

/**
 * Localized duration units for compact age displays
 */
const DURATION_UNITS: Record<SupportedLocale, { s: string; m: string; h: string; d: string }> = {
  en: { s: 's', m: 'm', h: 'h', d: 'd' },
  pl: { s: 's', m: 'm', h: 'h', d: 'd' },
  de: { s: 's', m: 'm', h: 'Std.', d: 'T' },
  ar: { s: 'ث', m: 'د', h: 'س', d: 'ي' },
};

/**
 * Formats a duration in seconds into human-readable compact format (e.g. 45s, 2m, 1h 2m, 2d 5h)
 */
export function formatAge(seconds: number, locale?: SupportedLocale | string): string {
  const lang = (locale && locale in DURATION_UNITS ? locale : 'en') as SupportedLocale;
  const units = DURATION_UNITS[lang] || DURATION_UNITS.en;

  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}${units.s}`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}${units.m}`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  if (h < 24) return remM > 0 ? `${h}${units.h} ${remM}${units.m}` : `${h}${units.h}`;
  const d = Math.floor(h / 24);
  const remH = h % 24;
  return remH > 0 ? `${d}${units.d} ${remH}${units.h}` : `${d}${units.d}`;
}
