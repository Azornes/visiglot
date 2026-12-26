import i18n from '../i18n/index.ts';

/**
 * Resolves a benchmark localization key against the active i18n language.
 * Safe to invoke from both React runtime and Node unit tests.
 */
export function bt(key: string, params?: Record<string, string | number>): string {
  return String(params ? i18n.t(key, params) : i18n.t(key));
}
