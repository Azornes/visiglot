import i18n from 'i18next';
import {
  buildMergedLocaleResources,
  createSharedI18n,
  deepMergeTranslations,
  sharedLocales,
  changeLanguage as sharedChangeLanguage,
  getCurrentLocale,
  getCurrentDirection,
  applyHtmlAttributes,
  detectInitialLocale,
  normalizeLocale,
} from '../shared-ui/i18n/index.ts';
import type { SupportedLocale, TranslationDictionary } from '../shared-ui/i18n/index.ts';
import enAppTranslations from './locales/en.json' with { type: 'json' };

type LazyLocale = Exclude<SupportedLocale, 'en'>;

const APP_LOCALE_LOADERS: Record<LazyLocale, () => Promise<TranslationDictionary>> = {
  pl: () => import('./locales/pl.ts').then((m) => m.default),
  de: () => import('./locales/de.ts').then((m) => m.default),
  ar: () => import('./locales/ar.ts').then((m) => m.default),
};

const loadedAppLocales = new Set<SupportedLocale>(['en']);
const inflightLocaleLoads = new Map<LazyLocale, Promise<void>>();

const initialAppLocales: Partial<Record<SupportedLocale, TranslationDictionary>> = {
  en: enAppTranslations as TranslationDictionary,
};

export const resources = buildMergedLocaleResources(sharedLocales, initialAppLocales);

/**
 * Dynamically loads and merges the app-specific dictionary for non-English locales.
 * Deduplicates concurrent requests and emits a store refresh so active React components re-render.
 */
export async function ensureAppLocaleLoaded(locale: string): Promise<void> {
  const norm = normalizeLocale(locale);
  if (loadedAppLocales.has(norm) || norm === 'en') {
    return;
  }

  const existingPromise = inflightLocaleLoads.get(norm);
  if (existingPromise) {
    return existingPromise;
  }

  const loadPromise = APP_LOCALE_LOADERS[norm]()
    .then((appDict) => {
      const merged = deepMergeTranslations(sharedLocales[norm] || {}, appDict);
      i18n.addResourceBundle(norm, 'translation', merged, true, true);
      loadedAppLocales.add(norm);
      if (normalizeLocale(i18n.language) === norm) {
        // Notify react-i18next subscribers so active components re-render with the newly loaded bundle
        i18n.emit('loaded', { [norm]: { translation: true } });
        void i18n.changeLanguage(norm);
      }
    })
    .finally(() => {
      inflightLocaleLoads.delete(norm);
    });

  inflightLocaleLoads.set(norm, loadPromise);
  return loadPromise;
}

export function isAppLocaleLoaded(locale: string): boolean {
  return loadedAppLocales.has(normalizeLocale(locale));
}

createSharedI18n({
  sharedDictionaries: sharedLocales,
  appDictionaries: initialAppLocales,
  localeStorageKeys: ['visiglot_locale', 'ocr_translator_locale', 'agent_monitor_locale'],
  settingsStorageKeys: ['visiglot_settings', 'ocr_translator_settings'],
  persistLocaleKey: 'visiglot_locale',
});

// Automatically hydrate lazy app bundles and keep HTML dir/lang synced whenever any component triggers a language switch
i18n.on('languageChanged', (lng: string) => {
  const norm = normalizeLocale(lng);
  applyHtmlAttributes(norm);
  if (!loadedAppLocales.has(norm)) {
    void ensureAppLocaleLoaded(norm);
  }
});

// Immediately hydrate non-English initial locale on boot
const bootLocale = getCurrentLocale();
if (bootLocale !== 'en') {
  void ensureAppLocaleLoaded(bootLocale);
}

export async function changeLanguage(locale: string): Promise<void> {
  const norm = normalizeLocale(locale);
  try {
    await ensureAppLocaleLoaded(norm);
  } catch (err) {
    console.error(`[i18n] Failed to load lazy app locale "${norm}":`, err);
  }
  await sharedChangeLanguage(norm);
}

export {
  getCurrentLocale,
  getCurrentDirection,
  applyHtmlAttributes,
  detectInitialLocale,
};

export default i18n;
export { useTranslation, Trans } from '../shared-ui/i18n/index.ts';
export type { SupportedLocale, TextDirection, LocaleMetadata, TranslationDictionary } from '../shared-ui/i18n/index.ts';
export {
  SUPPORTED_LOCALES,
  DEFAULT_LOCALE,
  isSupportedLocale,
  normalizeLocale,
  getLocaleMetadata,
  resolveBcp47,
  formatNumber,
  parseFlexibleDate,
  formatDate,
  formatRelativeTime,
  formatAge,
  pluralizePolish,
} from '../shared-ui/i18n/index.ts';
