import { readLocalStorageJson, writeLocalStorageJson } from './persistentStore.ts';

export interface AppLanguage {
  code: string;
  name: string;
  englishName: string;
  flagEmoji: string;
}

export const SUPPORTED_APP_LANGUAGES: AppLanguage[] = [
  { code: 'pl', name: 'Polski', englishName: 'Polish', flagEmoji: '🇵🇱' },
  { code: 'en', name: 'Angielski', englishName: 'English', flagEmoji: '🇬🇧' },
  { code: 'zh', name: 'Chiński (uproszczony)', englishName: 'Chinese (Simplified)', flagEmoji: '🇨🇳' },
  { code: 'ja', name: 'Japoński', englishName: 'Japanese', flagEmoji: '🇯🇵' },
  { code: 'ko', name: 'Koreański', englishName: 'Korean', flagEmoji: '🇰🇷' },
  { code: 'de', name: 'Niemiecki', englishName: 'German', flagEmoji: '🇩🇪' },
  { code: 'fr', name: 'Francuski', englishName: 'French', flagEmoji: '🇫🇷' },
  { code: 'es', name: 'Hiszpański', englishName: 'Spanish', flagEmoji: '🇪🇸' },
  { code: 'it', name: 'Włoski', englishName: 'Italian', flagEmoji: '🇮🇹' },
  { code: 'ru', name: 'Rosyjski', englishName: 'Russian', flagEmoji: '🇷🇺' },
  { code: 'uk', name: 'Ukraiński', englishName: 'Ukrainian', flagEmoji: '🇺🇦' },
  { code: 'pt', name: 'Portugalski', englishName: 'Portuguese', flagEmoji: '🇵🇹' },
  { code: 'cs', name: 'Czeski', englishName: 'Czech', flagEmoji: '🇨🇿' },
  { code: 'nl', name: 'Holenderski', englishName: 'Dutch', flagEmoji: '🇳🇱' },
  { code: 'tr', name: 'Turecki', englishName: 'Turkish', flagEmoji: '🇹🇷' },
  { code: 'sv', name: 'Szwedzki', englishName: 'Swedish', flagEmoji: '🇸🇪' },
  { code: 'ar', name: 'Arabski', englishName: 'Arabic', flagEmoji: '🇸🇦' },
  { code: 'hi', name: 'Hindi', englishName: 'Hindi', flagEmoji: '🇮🇳' },
];

export const SOURCE_LANGUAGES: AppLanguage[] = [
  { code: 'auto', name: 'Automatyczne wykrywanie', englishName: 'Auto Detect', flagEmoji: '🌐' },
  ...SUPPORTED_APP_LANGUAGES,
];

export const TARGET_LANGUAGES: AppLanguage[] = SUPPORTED_APP_LANGUAGES;

/**
 * Normalizes any language string (such as "Polish", "polski", "pl-PL", "POL")
 * into a canonical lowercase standard code ("pl", "en", "zh", etc.).
 */
export function normalizeLanguageCode(code?: string): string {
  if (!code) return 'pl';
  const clean = code.trim().toLowerCase();
  if (clean === 'auto' || clean === 'wykryj' || clean === 'automatyczny' || clean === 'auto detect') return 'auto';
  if (clean === 'pl' || clean === 'polski' || clean === 'polish' || clean === 'pol' || clean.startsWith('pl-')) return 'pl';
  if (clean === 'en' || clean === 'angielski' || clean === 'english' || clean === 'eng' || clean.startsWith('en-')) return 'en';
  if (clean === 'zh' || clean === 'chiński' || clean === 'chinese' || clean.startsWith('zh-') || clean === 'mandarin') return 'zh';
  if (clean === 'ja' || clean === 'japoński' || clean === 'japanese' || clean === 'jpn') return 'ja';
  if (clean === 'ko' || clean === 'koreański' || clean === 'korean' || clean === 'kor') return 'ko';
  if (clean === 'de' || clean === 'niemiecki' || clean === 'german' || clean === 'deutsch' || clean === 'deu' || clean === 'ger') return 'de';
  if (clean === 'fr' || clean === 'francuski' || clean === 'french' || clean === 'fra' || clean === 'fre') return 'fr';
  if (clean === 'es' || clean === 'hiszpański' || clean === 'spanish' || clean === 'spa') return 'es';
  if (clean === 'it' || clean === 'włoski' || clean === 'italian' || clean === 'ita') return 'it';
  if (clean === 'ru' || clean === 'rosyjski' || clean === 'russian' || clean === 'rus') return 'ru';
  if (clean === 'uk' || clean === 'ukraiński' || clean === 'ukrainian' || clean === 'ukr') return 'uk';
  if (clean === 'pt' || clean === 'portugalski' || clean === 'portuguese' || clean === 'por' || clean.startsWith('pt-')) return 'pt';
  if (clean === 'cs' || clean === 'czeski' || clean === 'czech' || clean === 'ces') return 'cs';
  if (clean === 'nl' || clean === 'holenderski' || clean === 'dutch' || clean === 'nld') return 'nl';
  if (clean === 'tr' || clean === 'turecki' || clean === 'turkish' || clean === 'tur') return 'tr';
  if (clean === 'sv' || clean === 'szwedzki' || clean === 'swedish' || clean === 'swe') return 'sv';
  if (clean === 'ar' || clean === 'arabski' || clean === 'arabic' || clean === 'ara') return 'ar';
  if (clean === 'hi' || clean === 'hindi' || clean === 'hin') return 'hi';
  return clean;
}

/**
 * Normalizes an optional language tag (e.g. for glossary filters or draft fields).
 * Wildcards and empty values ("", "auto", "any", "*") return "" instead of defaulting to "pl".
 * Also strips regional BCP-47/POSIX subtags (e.g. "de-DE", "en_US" -> "de", "en").
 */
export function normalizeOptionalLanguageCode(code?: string): string {
  if (!code) return '';
  const clean = code.trim().toLowerCase();
  if (!clean || clean === 'auto' || clean === 'any' || clean === '*') {
    return '';
  }
  const normalized = normalizeLanguageCode(clean);
  if (normalized === 'auto') return '';
  if (normalized !== clean) return normalized;
  const primary = clean.split(/[-_]/)[0];
  if (primary && primary !== clean) {
    const normalizedPrimary = normalizeLanguageCode(primary);
    return normalizedPrimary === 'auto' ? '' : normalizedPrimary;
  }
  return normalized;
}

export function getLanguageDisplayName(code?: string, locale?: string): string {
  const norm = normalizeLanguageCode(code);
  if (norm === 'auto') {
    if (!locale) return 'Auto Detect';
    const base = locale.toLowerCase().split(/[-_]/)[0];
    if (base === 'pl') return 'Wykryj automatycznie';
    if (base === 'de') return 'Automatisch';
    if (base === 'ar') return 'اكتشاف تلقائي';
    return 'Auto Detect';
  }
  if (locale && !locale.toLowerCase().startsWith('pl')) {
    try {
      const display = new Intl.DisplayNames([locale], { type: 'language' }).of(norm);
      if (display) {
        return display.charAt(0).toUpperCase() + display.slice(1);
      }
    } catch {
      // fall through to static metadata
    }
    const foundEn = SUPPORTED_APP_LANGUAGES.find((l) => l.code === norm);
    return foundEn ? foundEn.englishName : code || '';
  }
  const found = SUPPORTED_APP_LANGUAGES.find((l) => l.code === norm);
  return found ? found.name : code || '';
}

export interface LanguagePreset {
  id: string;
  label: string;
  from: string;
  to: string;
}

export const DEFAULT_LANGUAGE_PRESETS: LanguagePreset[] = [
  { id: 'zh-pl', label: 'ZH → PL', from: 'zh', to: 'pl' },
  { id: 'en-pl', label: 'EN → PL', from: 'en', to: 'pl' },
  { id: 'ja-pl', label: 'JA → PL', from: 'ja', to: 'pl' },
  { id: 'ko-pl', label: 'KO → PL', from: 'ko', to: 'pl' },
];

const PRESETS_STORAGE_KEY = 'ocr_custom_language_presets';

export function formatLanguagePairLabel(from: string, to: string): string {
  const getShortName = (code: string) => {
    if (code === 'auto') return 'Auto';
    const found = SUPPORTED_APP_LANGUAGES.find((l) => l.code === code);
    if (!found) return code.toUpperCase();
    return found.name.split(' ')[0];
  };
  return `${getShortName(from)} → ${to.toUpperCase()}`;
}

export function loadLanguagePresets(): LanguagePreset[] {
  const parsed = readLocalStorageJson<unknown>(PRESETS_STORAGE_KEY);
  if (Array.isArray(parsed) && parsed.length > 0) {
    return parsed as LanguagePreset[];
  }
  return DEFAULT_LANGUAGE_PRESETS;
}

export function saveLanguagePresets(presets: LanguagePreset[]): void {
  if (writeLocalStorageJson(PRESETS_STORAGE_KEY, presets) && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('language-presets-updated', { detail: presets }));
  }
}

const BCP47_LANG_MAP: Record<string, string> = {
  pl: 'pl-PL',
  en: 'en-US',
  zh: 'zh-CN',
  ja: 'ja-JP',
  ko: 'ko-KR',
  de: 'de-DE',
  fr: 'fr-FR',
  es: 'es-ES',
  it: 'it-IT',
  ru: 'ru-RU',
  uk: 'uk-UA',
  pt: 'pt-PT',
  cs: 'cs-CZ',
  nl: 'nl-NL',
  tr: 'tr-TR',
  sv: 'sv-SE',
  ar: 'ar-SA',
  hi: 'hi-IN',
};

/**
 * Converts a language code/name into a BCP-47 locale tag (e.g. "pl" -> "pl-PL").
 * Preserves existing regional tags like "en-GB" and maps "auto" to `autoFallback`.
 */
export function toBcp47LanguageTag(code?: string, autoFallback = 'auto'): string {
  const raw = (code || '').trim();
  if (!raw || raw.toLowerCase() === 'auto') {
    return autoFallback;
  }
  if (/^[a-z]{2,3}[-_][a-z]{2,4}$/i.test(raw)) {
    const [langPart, regionPart] = raw.split(/[-_]/);
    return `${langPart.toLowerCase()}-${regionPart.toUpperCase()}`;
  }
  const norm = normalizeLanguageCode(raw);
  if (norm === 'auto') return autoFallback;
  return BCP47_LANG_MAP[norm] || norm;
}
