import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { SupportedLocale, TextDirection } from './types.ts';
import { DEFAULT_LOCALE, getLocaleMetadata, normalizeLocale } from './locales.ts';
import enTranslations from './locales/en.json' with { type: 'json' };
import plTranslations from './locales/pl.json' with { type: 'json' };
import deTranslations from './locales/de.json' with { type: 'json' };
import arTranslations from './locales/ar.json' with { type: 'json' };

export const resources = {
  en: { translation: enTranslations },
  pl: { translation: plTranslations },
  de: { translation: deTranslations },
  ar: { translation: arTranslations },
} as const;

/**
 * Apply layout direction and document lang attribute on language switch
 */
export function applyHtmlAttributes(locale: string) {
  const meta = getLocaleMetadata(locale);
  if (typeof document !== 'undefined') {
    document.documentElement.lang = meta.bcp47;
    document.documentElement.dir = meta.dir;
    document.documentElement.setAttribute('data-locale', meta.code);
  }
}

/**
 * Detect initial language preference from storage or browser
 */
export function detectInitialLocale(): SupportedLocale {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const stored =
        window.localStorage.getItem('visiglot_locale') ||
        window.localStorage.getItem('ocr_translator_locale') ||
        window.localStorage.getItem('agent_monitor_locale');
      if (stored) {
        const norm = normalizeLocale(stored);
        if (norm) return norm;
      }

      // Also check settings if present in localStorage
      const appSettingsRaw =
        window.localStorage.getItem('visiglot_settings') ||
        window.localStorage.getItem('ocr_translator_settings');
      if (appSettingsRaw) {
        const parsed = JSON.parse(appSettingsRaw);
        if (parsed.ui?.language) {
          const norm = normalizeLocale(parsed.ui.language);
          if (norm) return norm;
        }
      }
    } catch {
      // ignore
    }

    // Check navigator.language
    if (typeof navigator !== 'undefined' && navigator.language) {
      return normalizeLocale(navigator.language);
    }
  }

  return DEFAULT_LOCALE;
}

const initialLocale = detectInitialLocale();

i18n
  .use(initReactI18next)
  .init({
    resources,
    lng: initialLocale,
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false, // React already escapes values
    },
    react: {
      useSuspense: false,
    },
  });

// Apply document attributes initially
applyHtmlAttributes(initialLocale);

// Listen to language changes
i18n.on('languageChanged', (lng: string) => {
  const norm = normalizeLocale(lng);
  applyHtmlAttributes(norm);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem('visiglot_locale', norm);
    } catch {
      // ignore
    }
  }
});

/**
 * Safe programmatic language changer
 */
export async function changeLanguage(locale: string): Promise<void> {
  const norm = normalizeLocale(locale);
  await i18n.changeLanguage(norm);
  applyHtmlAttributes(norm);
}

export function getCurrentLocale(): SupportedLocale {
  return normalizeLocale(i18n.language);
}

export function getCurrentDirection(): TextDirection {
  return getLocaleMetadata(getCurrentLocale()).dir;
}

export default i18n;
export { useTranslation, Trans } from 'react-i18next';
export type * from './types.ts';
export * from './locales.ts';
export * from './formatters.ts';
