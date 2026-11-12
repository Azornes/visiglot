import type { DynamicExtensionInfo } from '../types';
import { SUPPORTED_APP_LANGUAGES } from './languages.ts';

export interface TranslatorLanguageItem {
  code: string;
  name: string;
  flag: string;
}

export interface TranslatorEngineInfo {
  id: string;
  name: string;
  category: 'web_free' | 'api_key' | 'llm' | 'offline' | 'plugin' | 'disabled';
  categoryLabel: string;
  badge: string;
  badgeType: 'dll' | 'free' | 'api' | 'offline' | 'dynamic' | 'default';
  specializationBadge?: string;
  description: string;
  languagesCount: string;
  supportsAutoDetect: boolean;
  supportedLanguages: TranslatorLanguageItem[];
  extraLanguagesNote?: string;
  highlights: string[];
  requirements: string;
  requiresApiKey: boolean;
  proTip?: string;
}

// Helpers to get language items
const lang = (code: string, flag: string, name: string): TranslatorLanguageItem => ({ code, flag, name });

const PL = lang('pl', '🇵🇱', 'Polski');
const EN = lang('en', '🇬🇧', 'Angielski');
const ZH = lang('zh', '🇨🇳', 'Chiński');
const JA = lang('ja', '🇯🇵', 'Japoński');
const KO = lang('ko', '🇰🇷', 'Koreański');
const DE = lang('de', '🇩🇪', 'Niemiecki');
const FR = lang('fr', '🇫🇷', 'Francuski');
const ES = lang('es', '🇪🇸', 'Hiszpański');
const IT = lang('it', '🇮🇹', 'Włoski');
const RU = lang('ru', '🇷🇺', 'Rosyjski');
const UK = lang('uk', '🇺🇦', 'Ukraiński');
const PT = lang('pt', '🇵🇹', 'Portugalski');
const CS = lang('cs', '🇨🇿', 'Czeski');
const NL = lang('nl', '🇳🇱', 'Holenderski');
const TR = lang('tr', '🇹🇷', 'Turecki');
const SV = lang('sv', '🇸🇪', 'Szwedzki');
const AR = lang('ar', '🇸🇦', 'Arabski');
const HI = lang('hi', '🇮🇳', 'Hindi');

const STANDARD_GLOBAL_LANGS: TranslatorLanguageItem[] = [
  PL, EN, ZH, JA, KO, DE, FR, ES, IT, RU, UK, PT, CS, NL, TR, AR, HI, SV,
];

// Curated dictionary of translator engine metadata
const TRANSLATOR_CATALOG: Record<string, Partial<TranslatorEngineInfo>> = {
  // Built-in & DLL engines
  googlefree: {
    id: 'GoogleFree',
    name: 'Google Translate',
    category: 'web_free',
    categoryLabel: 'Darmowy Web (Bez Klucza API)',
    badge: 'DARMOWY .DLL',
    badgeType: 'dll',
    specializationBadge: 'Ultra-szybki',
    description: 'Darmowy oficjalny endpoint webowy Google Translate. Najpopularniejszy tłumacz świata o błyskawicznym czasie odpowiedzi.',
    languagesCount: '130+ języków',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    extraLanguagesNote: '+ ponad 110 kolejnych języków świata z pełną automatyczną detekcją',
    highlights: [
      'Błyskawiczny czas odpowiedzi (często < 80 ms) — idealny do tłumaczeń na żywo',
      'Zero opłat, brak limitów konta i brak konieczności rejestracji',
      'Precyzyjne automatyczne wykrywanie języka źródłowego (Auto)',
      'Najszersza baza słownictwa i uniwersalność dla dowolnego tekstu',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Najlepszy uniwersalny wybór do natychmiastowego tłumaczenia tekstu z gier, komiksów i stron.',
  },
  google: {
    id: 'google',
    name: 'Google Translate',
    category: 'web_free',
    categoryLabel: 'Darmowy Web (Bez Klucza API)',
    badge: 'DARMOWY .DLL',
    badgeType: 'dll',
    specializationBadge: 'Ultra-szybki',
    description: 'Darmowy oficjalny endpoint webowy Google Translate. Najpopularniejszy tłumacz świata o błyskawicznym czasie odpowiedzi.',
    languagesCount: '130+ języków',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    extraLanguagesNote: '+ ponad 110 kolejnych języków świata z pełną automatyczną detekcją',
    highlights: [
      'Błyskawiczny czas odpowiedzi (często < 80 ms) — idealny do tłumaczeń na żywo',
      'Zero opłat, brak limitów konta i brak konieczności rejestracji',
      'Precyzyjne automatyczne wykrywanie języka źródłowego (Auto)',
      'Najszersza baza słownictwa i uniwersalność dla dowolnego tekstu',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Najlepszy uniwersalny wybór do natychmiastowego tłumaczenia tekstu z gier, komiksów i stron.',
  },
  deepl: {
    id: 'DeepL',
    name: 'DeepL API',
    category: 'api_key',
    categoryLabel: 'Oficjalne API (Wymaga Klucza)',
    badge: 'OFICJALNE API .DLL',
    badgeType: 'api',
    specializationBadge: 'Najwyższa Jakość',
    description: 'Wiodący na świecie neuronowy silnik translacji DeepL. Zapewnia naturalnie brzmiące tłumaczenia zachowujące kontekst i styl.',
    languagesCount: '32 języki',
    supportsAutoDetect: true,
    supportedLanguages: [PL, EN, DE, FR, ES, IT, PT, NL, RU, UK, CS, SV, ZH, JA, KO, AR, TR],
    extraLanguagesNote: '+ pozostałe języki europejskie, w tym odmiany regionalne (EN-US/GB, PT-PT/BR)',
    highlights: [
      'Bezkonkurencyjna jakość gramatyczna i stylistyczna dla języków europejskich',
      'Naturalnie brzmiące idiomy, związki frazeologiczne i metafory',
      'Obsługa tonu formalnego i nieformalnego wypowiedzi',
      'Oficjalne stabilne API REST o wysokiej niezawodności',
    ],
    requirements: 'Wymaga darmowego klucza DeepL API Free (500 tys. znaków/miesiąc) lub Pro',
    requiresApiKey: true,
    proTip: 'Niezastąpiony do dialogów fabularnych, napisów filmowych i literatury.',
  },
  grok: {
    id: 'Grok',
    name: 'Grok API (x.ai)',
    category: 'api_key',
    categoryLabel: 'Oficjalne API (Wymaga Klucza)',
    badge: 'API KEY .DLL',
    badgeType: 'api',
    specializationBadge: 'Inteligentny LLM',
    description: 'Zaawansowany model językowy xAI. Znakomicie rozumie skomplikowany kontekst kulturowy, gry słowne i slang.',
    languagesCount: 'Wielojęzyczny (Dowolny)',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    extraLanguagesNote: 'Wspiera dowolne języki świata rozumiane przez model Grok',
    highlights: [
      'Wysoka inteligencja językowa nowoczesnego modelu LLM od xAI',
      'Świetne radzenie sobie ze slangiem, sarkazmem i humorem dialogowym',
      'Precyzyjne zachowywanie formatowania, znaczników i linii',
    ],
    requirements: 'Wymaga skonfigurowanego klucza API w x.ai Console',
    requiresApiKey: true,
    proTip: 'Świetny do gier RPG, żargonu internetowego i trudnych dialogów komediowych.',
  },
  grokweb: {
    id: 'GrokWeb',
    name: 'Grok Web (Darmowy CDP)',
    category: 'llm',
    categoryLabel: 'Sztuczna Inteligencja (LLM)',
    badge: 'WEB CDP',
    badgeType: 'dynamic',
    specializationBadge: 'Darmowy AI',
    description: 'Darmowa automatyzacja Grok.com przez przeglądarkę bez opłat za tokeny i bez klucza API.',
    languagesCount: 'Wielojęzyczny (Dowolny)',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    extraLanguagesNote: 'Wspiera dowolny język obsługiwany przez interfejs Grok.com',
    highlights: [
      '100% bezpłatny dostęp do modeli Grok bez opłat za tokeny API',
      'Nie wymaga karty płatniczej ani subskrypcji deweloperskiej',
      'Łączy się automatycznie z Twoją przeglądarką przez protokół CDP',
    ],
    requirements: 'Wymaga uruchomionej przeglądarki z aktywną sesją na grok.com',
    requiresApiKey: false,
    proTip: 'Idealny, gdy chcesz mieć potęgę AI bez ponoszenia kosztów za API.',
  },
  customllm: {
    id: 'CustomLLM',
    name: 'OpenAI & Custom LLM',
    category: 'llm',
    categoryLabel: 'Sztuczna Inteligencja (LLM & Offline)',
    badge: 'AI / LLM .DLL',
    badgeType: 'offline',
    specializationBadge: '100% Offline / Cloud',
    description: 'Wspiera lokalne modele Ollama i LM Studio (100% prywatności offline) oraz chmurę OpenAI (GPT-4o), Anthropic Claude i OpenRouter.',
    languagesCount: 'Uniwersalny (Wszystkie)',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    extraLanguagesNote: 'Dowolne języki świata obsługiwane przez załadowany model LLM',
    highlights: [
      '100% prywatności przy lokalnym Ollama / LM Studio (zero danych wychodzi w sieć)',
      'Możliwość użycia dedykowanych promptów (Anime, Donghua, Literal, General)',
      'Obsługa glosariusza pojęć i stałych nazw własnych postaci',
      'Wsparcie dla najpotężniejszych modeli chmurowych (GPT-4o, Claude 3.5 Sonnet)',
    ],
    requirements: 'Lokalny serwer Ollama/LM Studio lub klucz OpenAI/OpenRouter',
    requiresApiKey: false,
    proTip: 'Najlepszy wybór do czytania japońskich nowel, chińskich manhua oraz pełnej prywatności offline.',
  },
  custom_llm: {
    id: 'CustomLLM',
    name: 'OpenAI & Custom LLM',
    category: 'llm',
    categoryLabel: 'Sztuczna Inteligencja (LLM & Offline)',
    badge: 'AI / LLM .DLL',
    badgeType: 'offline',
    specializationBadge: '100% Offline / Cloud',
    description: 'Wspiera lokalne modele Ollama i LM Studio (100% prywatności offline) oraz chmurę OpenAI (GPT-4o), Anthropic Claude i OpenRouter.',
    languagesCount: 'Uniwersalny (Wszystkie)',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    extraLanguagesNote: 'Dowolne języki świata obsługiwane przez załadowany model LLM',
    highlights: [
      '100% prywatności przy lokalnym Ollama / LM Studio (zero danych wychodzi w sieć)',
      'Możliwość użycia dedykowanych promptów (Anime, Donghua, Literal, General)',
      'Obsługa glosariusza pojęć i stałych nazw własnych postaci',
      'Wsparcie dla najpotężniejszych modeli chmurowych (GPT-4o, Claude 3.5 Sonnet)',
    ],
    requirements: 'Lokalny serwer Ollama/LM Studio lub klucz OpenAI/OpenRouter',
    requiresApiKey: false,
    proTip: 'Najlepszy wybór do czytania japońskich nowel, chińskich manhua oraz pełnej prywatności offline.',
  },
  multi: {
    id: 'Multi',
    name: 'Multi-Translators Pool',
    category: 'llm',
    categoryLabel: 'Sztuczna Inteligencja (LLM & Offline)',
    badge: 'PULA AGREGATOR',
    badgeType: 'default',
    specializationBadge: 'Niezawodny Fallback',
    description: 'Agregator kaskadowy. Automatycznie przełącza na kolejny silnik w razie błędu sieci lub limitu zapytań.',
    languagesCount: 'Wielojęzyczny',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    extraLanguagesNote: 'Języki zależne od aktywnych silników w puli',
    highlights: [
      'Maksymalna stabilność — tłumacz nigdy nie zatrzyma pracy przy błędzie jednego serwera',
      'Równoległe lub sekwencyjne odpytywanie wielu źródeł',
      'Świetne do maratonów czytania i długich sesji',
    ],
    requirements: 'Korzysta z aktywnych darmowych i skonfigurowanych translatorów',
    requiresApiKey: false,
    proTip: 'Wybierz, gdy zależy Ci na 100% stabilności bez przerw na błędy sieci.',
  },

  disabled: {
    id: 'Disabled',
    name: 'Wyłączone (Tylko OCR)',
    category: 'disabled',
    categoryLabel: 'Wyłączone',
    badge: 'OCR ONLY',
    badgeType: 'default',
    specializationBadge: 'Tylko Rozpoznawanie',
    description: 'Wyłącza automatyczne tłumaczenie tekstu. Aplikacja rozpoznaje tekst z ekranu lub schowka bez zmiany języka.',
    languagesCount: 'Brak tłumaczenia',
    supportsAutoDetect: false,
    supportedLanguages: [],
    highlights: [
      'Pobiera oryginalny tekst bezpośrednio do edytora i schowka',
      'Zerowe zużycie transferu sieciowego i zasobów procesora',
    ],
    requirements: 'Brak wymagań',
    requiresApiKey: false,
    proTip: 'Wybierz, gdy chcesz wyłącznie skopiować japoński, chiński lub angielski tekst z ekranu.',
  },
};

const registeredDynamicTranslatorsMap = new Map<string, DynamicExtensionInfo>();
const registeredDynamicOcrMap = new Map<string, DynamicExtensionInfo>();

/**
 * Registers dynamic extensions so getTranslatorInfo can resolve them
 * dynamically by ID without any hardcoded dictionary entries.
 */
export function registerDynamicTranslatorDetails(exts: DynamicExtensionInfo[]): void {
  for (const ext of exts) {
    if (ext && ext.id) {
      registeredDynamicTranslatorsMap.set(normalizeTranslatorId(ext.id), ext);
    }
  }
}

/**
 * Returns a registered dynamic translator extension info if available.
 */
export function getRegisteredDynamicTranslator(id: string): DynamicExtensionInfo | undefined {
  return registeredDynamicTranslatorsMap.get(normalizeTranslatorId(id));
}

/**
 * Registers dynamic OCR extensions so getOcrDisplayName and execution methods
 * can resolve them dynamically by ID without any hardcoded switch cases.
 */
export function registerDynamicOcrDetails(exts: DynamicExtensionInfo[]): void {
  for (const ext of exts) {
    if (ext && ext.id) {
      registeredDynamicOcrMap.set(normalizeTranslatorId(ext.id), ext);
    }
  }
}

/**
 * Returns a registered dynamic OCR extension info if available.
 */
export function getRegisteredDynamicOcr(id: string): DynamicExtensionInfo | undefined {
  return registeredDynamicOcrMap.get(normalizeTranslatorId(id));
}

/**
 * Normalizes any translator ID (stripping dynamic: and plugin: prefixes)
 */
export function normalizeTranslatorId(id: string): string {
  return id.trim().toLowerCase().replace(/^dynamic:/, '').replace(/^plugin:/, '');
}

/**
 * Returns comprehensive structured info for a translator by ID.
 * Supports built-in engines, known dynamic scrapers, and dynamic plugins.
 */
export function getTranslatorInfo(id: string, extInfo?: DynamicExtensionInfo): TranslatorEngineInfo {
  const normId = normalizeTranslatorId(id);
  const resolvedExt = extInfo || registeredDynamicTranslatorsMap.get(normId);
  const catalogEntry = TRANSLATOR_CATALOG[normId];

  if (catalogEntry) {
    return {
      id,
      name: resolvedExt?.name || catalogEntry.name || id,
      category: catalogEntry.category || 'web_free',
      categoryLabel: resolvedExt?.categoryLabel || catalogEntry.categoryLabel || 'Darmowy Silnik Web',
      badge: catalogEntry.badge || 'DARMOWY',
      badgeType: catalogEntry.badgeType || 'free',
      specializationBadge: resolvedExt?.specialization || catalogEntry.specializationBadge,
      description: resolvedExt?.description || catalogEntry.description || 'Silnik translacji neuronowej',
      languagesCount: catalogEntry.languagesCount || 'Wielojęzyczny',
      supportsAutoDetect: catalogEntry.supportsAutoDetect ?? true,
      supportedLanguages: catalogEntry.supportedLanguages || STANDARD_GLOBAL_LANGS,
      extraLanguagesNote: catalogEntry.extraLanguagesNote,
      highlights: resolvedExt?.highlights || catalogEntry.highlights || [
        'Automatyczna translacja tekstu',
        'Wysoka stabilność i szybkość',
      ],
      requirements: catalogEntry.requirements || 'Darmowy',
      requiresApiKey: catalogEntry.requiresApiKey ?? false,
      proTip: resolvedExt?.proTip || catalogEntry.proTip,
    };
  }

  // Dynamic extension from manifest (resolved or registered)
  if (resolvedExt) {
    const rawLangs = resolvedExt.supportedLanguages || [];
    const mappedLangs: TranslatorLanguageItem[] = rawLangs.length > 0
      ? rawLangs.map((c) => {
          const found = SUPPORTED_APP_LANGUAGES.find((l) => l.code.toLowerCase() === c.toLowerCase());
          return found
            ? { code: found.code, name: found.name, flag: found.flagEmoji }
            : { code: c.toUpperCase(), name: c.toUpperCase(), flag: '' };
        })
      : STANDARD_GLOBAL_LANGS.slice(0, 8);

    const hasSecretKey = Boolean(
      resolvedExt.configSchema?.some(
        (f) => f.type === 'secret' || f.id.toLowerCase().includes('key') || f.id.toLowerCase().includes('token')
      )
    );
    const isApi = resolvedExt.executionType === 'api' || hasSecretKey;

    return {
      id,
      name: resolvedExt.name || id,
      category: isApi ? 'api_key' : 'web_free',
      categoryLabel: resolvedExt.categoryLabel || (isApi ? 'Oficjalne API (Wymaga Klucza)' : 'Dynamiczny Skrypt Web'),
      badge: `JS v${resolvedExt.version || '1.0'}`,
      badgeType: isApi ? 'api' : 'dynamic',
      specializationBadge: resolvedExt.specialization || 'Wtyczka Społeczności',
      description: resolvedExt.description || 'Dynamiczna wtyczka tłumaczeniowa QuickJS ładowana w czasie rzeczywistym.',
      languagesCount: rawLangs.length > 0 ? `${rawLangs.length} języków` : 'Wielojęzyczny',
      supportsAutoDetect: true,
      supportedLanguages: mappedLangs,
      highlights: resolvedExt.highlights && resolvedExt.highlights.length > 0
        ? resolvedExt.highlights
        : [
            `Wersja wtyczki: v${resolvedExt.version || '1.0.0'}`,
            resolvedExt.author ? `Autor: ${resolvedExt.author}` : 'Otwarta wtyczka QuickJS',
            'Działa w bezpiecznym środowisku sandbox bez rekompilacji aplikacji',
          ],
      requirements: isApi ? 'Wymaga konfiguracji klucza API' : 'Darmowy skrypt QuickJS',
      requiresApiKey: isApi,
      proTip: resolvedExt.proTip,
    };
  }

  // Generic fallback for unknown external plugins
  const isPlugin = id.startsWith('plugin:');
  return {
    id,
    name: id.replace(/^plugin:/, ''),
    category: isPlugin ? 'plugin' : 'web_free',
    categoryLabel: isPlugin ? 'Zewnętrzna Wtyczka C-ABI' : 'Silnik Tłumaczenia',
    badge: isPlugin ? '.DLL' : 'MODUŁ',
    badgeType: isPlugin ? 'dll' : 'default',
    specializationBadge: 'Zewnętrzny Moduł',
    description: 'Zewnętrzny moduł tłumaczący Visiglot.',
    languagesCount: 'Wielojęzyczny',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS.slice(0, 10),
    highlights: [
      'Wielojęzyczna translacja tekstu',
      'Natywny moduł C-ABI ładowany dynamicznie z folderu plugins/',
    ],
    requirements: 'Zależne od wtyczki',
    requiresApiKey: false,
  };
}
