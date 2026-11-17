import i18n from 'i18next';
import {
  buildMergedLocaleResources,
  createSharedI18n,
  sharedLocales,
  changeLanguage,
  getCurrentLocale,
  getCurrentDirection,
  applyHtmlAttributes,
  detectInitialLocale,
} from '../shared-ui/i18n/index.ts';
import type { TranslationDictionary } from '../shared-ui/i18n/index.ts';
import enAppTranslations from './locales/en.json' with { type: 'json' };
import plAppTranslations from './locales/pl.json' with { type: 'json' };
import deAppTranslations from './locales/de.json' with { type: 'json' };
import arAppTranslations from './locales/ar.json' with { type: 'json' };

const appLocales = {
  en: enAppTranslations as TranslationDictionary,
  pl: plAppTranslations as TranslationDictionary,
  de: deAppTranslations as TranslationDictionary,
  ar: arAppTranslations as TranslationDictionary,
};

export const resources = buildMergedLocaleResources(sharedLocales, appLocales);

createSharedI18n({
  sharedDictionaries: sharedLocales,
  appDictionaries: appLocales,
  localeStorageKeys: ['visiglot_locale', 'ocr_translator_locale', 'agent_monitor_locale'],
  settingsStorageKeys: ['visiglot_settings', 'ocr_translator_settings'],
  persistLocaleKey: 'visiglot_locale',
});

export {
  changeLanguage,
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
