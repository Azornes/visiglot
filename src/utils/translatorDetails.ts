import type { DynamicExtensionInfo } from '../types';
import { SUPPORTED_APP_LANGUAGES } from './languages.ts';
import { stripPluginPrefixes } from './pluginSchemas.ts';
import i18n from '../i18n/index.ts';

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

const t = (key: string, params?: Record<string, string | number>): string =>
  String(params ? i18n.t(key, params) : i18n.t(key));

const LANG_FLAGS: Record<string, string> = {
  pl: '🇵🇱',
  en: '🇬🇧',
  zh: '🇨🇳',
  ja: '🇯🇵',
  ko: '🇰🇷',
  de: '🇩🇪',
  fr: '🇫🇷',
  es: '🇪🇸',
  it: '🇮🇹',
  ru: '🇷🇺',
  uk: '🇺🇦',
  pt: '🇵🇹',
  cs: '🇨🇿',
  nl: '🇳🇱',
  tr: '🇹🇷',
  sv: '🇸🇪',
  ar: '🇸🇦',
  hi: '🇮🇳',
};

const STANDARD_GLOBAL_LANG_CODES = [
  'pl', 'en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'it',
  'ru', 'uk', 'pt', 'cs', 'nl', 'tr', 'ar', 'hi', 'sv',
] as const;

const DEEPL_LANG_CODES = [
  'pl', 'en', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'ru',
  'uk', 'cs', 'sv', 'zh', 'ja', 'ko', 'ar', 'tr',
] as const;

function getLocalizedLanguageItem(code: string): TranslatorLanguageItem {
  const norm = code.toLowerCase();
  const flag = LANG_FLAGS[norm];
  if (flag) {
    return {
      code: norm,
      flag,
      name: t(`translatorDetails.lang.${norm}`),
    };
  }
  const found = SUPPORTED_APP_LANGUAGES.find((l) => l.code.toLowerCase() === norm);
  if (found) {
    return { code: found.code, flag: found.flagEmoji, name: found.englishName };
  }
  return { code: code.toUpperCase(), flag: '', name: code.toUpperCase() };
}

function getStandardGlobalLangs(): TranslatorLanguageItem[] {
  return STANDARD_GLOBAL_LANG_CODES.map(getLocalizedLanguageItem);
}

function buildCatalogEntry(normId: string): Partial<TranslatorEngineInfo> | undefined {
  switch (normId) {
    case 'googlefree':
    case 'google':
      return {
        id: 'GoogleFree',
        name: 'Google Translate',
        category: 'web_free',
        categoryLabel: t('translatorDetails.googlefree.categoryLabel'),
        badge: t('translatorDetails.googlefree.badge'),
        badgeType: 'dll',
        specializationBadge: t('translatorDetails.googlefree.specialization'),
        description: t('translatorDetails.googlefree.description'),
        languagesCount: t('translatorDetails.googlefree.languagesCount'),
        supportsAutoDetect: true,
        supportedLanguages: getStandardGlobalLangs(),
        extraLanguagesNote: t('translatorDetails.googlefree.extraLanguagesNote'),
        highlights: [
          t('translatorDetails.googlefree.h0'),
          t('translatorDetails.googlefree.h1'),
          t('translatorDetails.googlefree.h2'),
          t('translatorDetails.googlefree.h3'),
        ],
        requirements: t('translatorDetails.googlefree.requirements'),
        requiresApiKey: false,
        proTip: t('translatorDetails.googlefree.proTip'),
      };

    case 'deepl':
      return {
        id: 'DeepL',
        name: 'DeepL API',
        category: 'api_key',
        categoryLabel: t('translatorDetails.deepl.categoryLabel'),
        badge: t('translatorDetails.deepl.badge'),
        badgeType: 'api',
        specializationBadge: t('translatorDetails.deepl.specialization'),
        description: t('translatorDetails.deepl.description'),
        languagesCount: t('translatorDetails.deepl.languagesCount'),
        supportsAutoDetect: true,
        supportedLanguages: DEEPL_LANG_CODES.map(getLocalizedLanguageItem),
        extraLanguagesNote: t('translatorDetails.deepl.extraLanguagesNote'),
        highlights: [
          t('translatorDetails.deepl.h0'),
          t('translatorDetails.deepl.h1'),
          t('translatorDetails.deepl.h2'),
          t('translatorDetails.deepl.h3'),
        ],
        requirements: t('translatorDetails.deepl.requirements'),
        requiresApiKey: true,
        proTip: t('translatorDetails.deepl.proTip'),
      };

    case 'grok':
      return {
        id: 'Grok',
        name: 'Grok API (x.ai)',
        category: 'api_key',
        categoryLabel: t('translatorDetails.grok.categoryLabel'),
        badge: t('translatorDetails.grok.badge'),
        badgeType: 'api',
        specializationBadge: t('translatorDetails.grok.specialization'),
        description: t('translatorDetails.grok.description'),
        languagesCount: t('translatorDetails.grok.languagesCount'),
        supportsAutoDetect: true,
        supportedLanguages: getStandardGlobalLangs(),
        extraLanguagesNote: t('translatorDetails.grok.extraLanguagesNote'),
        highlights: [
          t('translatorDetails.grok.h0'),
          t('translatorDetails.grok.h1'),
          t('translatorDetails.grok.h2'),
        ],
        requirements: t('translatorDetails.grok.requirements'),
        requiresApiKey: true,
        proTip: t('translatorDetails.grok.proTip'),
      };

    case 'grokweb':
      return {
        id: 'GrokWeb',
        name: t('translatorDetails.grokweb.name'),
        category: 'llm',
        categoryLabel: t('translatorDetails.grokweb.categoryLabel'),
        badge: t('translatorDetails.grokweb.badge'),
        badgeType: 'dynamic',
        specializationBadge: t('translatorDetails.grokweb.specialization'),
        description: t('translatorDetails.grokweb.description'),
        languagesCount: t('translatorDetails.grokweb.languagesCount'),
        supportsAutoDetect: true,
        supportedLanguages: getStandardGlobalLangs(),
        extraLanguagesNote: t('translatorDetails.grokweb.extraLanguagesNote'),
        highlights: [
          t('translatorDetails.grokweb.h0'),
          t('translatorDetails.grokweb.h1'),
          t('translatorDetails.grokweb.h2'),
        ],
        requirements: t('translatorDetails.grokweb.requirements'),
        requiresApiKey: false,
        proTip: t('translatorDetails.grokweb.proTip'),
      };

    case 'customllm':
    case 'custom_llm':
      return {
        id: 'CustomLLM',
        name: 'OpenAI & Custom LLM',
        category: 'llm',
        categoryLabel: t('translatorDetails.customllm.categoryLabel'),
        badge: t('translatorDetails.customllm.badge'),
        badgeType: 'offline',
        specializationBadge: t('translatorDetails.customllm.specialization'),
        description: t('translatorDetails.customllm.description'),
        languagesCount: t('translatorDetails.customllm.languagesCount'),
        supportsAutoDetect: true,
        supportedLanguages: getStandardGlobalLangs(),
        extraLanguagesNote: t('translatorDetails.customllm.extraLanguagesNote'),
        highlights: [
          t('translatorDetails.customllm.h0'),
          t('translatorDetails.customllm.h1'),
          t('translatorDetails.customllm.h2'),
          t('translatorDetails.customllm.h3'),
        ],
        requirements: t('translatorDetails.customllm.requirements'),
        requiresApiKey: false,
        proTip: t('translatorDetails.customllm.proTip'),
      };

    case 'multi':
      return {
        id: 'Multi',
        name: 'Multi-Translators Pool',
        category: 'llm',
        categoryLabel: t('translatorDetails.multi.categoryLabel'),
        badge: t('translatorDetails.multi.badge'),
        badgeType: 'default',
        specializationBadge: t('translatorDetails.multi.specialization'),
        description: t('translatorDetails.multi.description'),
        languagesCount: t('translatorDetails.multi.languagesCount'),
        supportsAutoDetect: true,
        supportedLanguages: getStandardGlobalLangs(),
        extraLanguagesNote: t('translatorDetails.multi.extraLanguagesNote'),
        highlights: [
          t('translatorDetails.multi.h0'),
          t('translatorDetails.multi.h1'),
          t('translatorDetails.multi.h2'),
        ],
        requirements: t('translatorDetails.multi.requirements'),
        requiresApiKey: false,
        proTip: t('translatorDetails.multi.proTip'),
      };

    case 'disabled':
      return {
        id: 'Disabled',
        name: t('translatorDetails.disabled.name'),
        category: 'disabled',
        categoryLabel: t('translatorDetails.disabled.categoryLabel'),
        badge: t('translatorDetails.disabled.badge'),
        badgeType: 'default',
        specializationBadge: t('translatorDetails.disabled.specialization'),
        description: t('translatorDetails.disabled.description'),
        languagesCount: t('translatorDetails.disabled.languagesCount'),
        supportsAutoDetect: false,
        supportedLanguages: [],
        highlights: [
          t('translatorDetails.disabled.h0'),
          t('translatorDetails.disabled.h1'),
        ],
        requirements: t('translatorDetails.disabled.requirements'),
        requiresApiKey: false,
        proTip: t('translatorDetails.disabled.proTip'),
      };

    default:
      return undefined;
  }
}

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
 * Normalizes any translator ID (stripping dynamic:, plugin:, and builtin: prefixes)
 */
export function normalizeTranslatorId(id: string): string {
  return stripPluginPrefixes(id).toLowerCase();
}

/**
 * Returns comprehensive localized info for a translator by ID.
 * Supports built-in engines, known dynamic scrapers, and dynamic plugins.
 */
export function getTranslatorInfo(id: string, extInfo?: DynamicExtensionInfo): TranslatorEngineInfo {
  const normId = normalizeTranslatorId(id);
  const resolvedExt = extInfo || registeredDynamicTranslatorsMap.get(normId);
  const catalogEntry = buildCatalogEntry(normId);

  if (catalogEntry) {
    return {
      id,
      name: resolvedExt?.name || catalogEntry.name || id,
      category: catalogEntry.category || 'web_free',
      categoryLabel: resolvedExt?.categoryLabel || catalogEntry.categoryLabel || t('translatorDetails.fallback.webFreeCategory'),
      badge: catalogEntry.badge || t('translatorDetails.fallback.freeBadge'),
      badgeType: catalogEntry.badgeType || 'free',
      specializationBadge: resolvedExt?.specialization || catalogEntry.specializationBadge,
      description: resolvedExt?.description || catalogEntry.description || t('translatorDetails.fallback.neuralDesc'),
      languagesCount: catalogEntry.languagesCount || t('translatorDetails.fallback.multilingual'),
      supportsAutoDetect: catalogEntry.supportsAutoDetect ?? true,
      supportedLanguages: catalogEntry.supportedLanguages || getStandardGlobalLangs(),
      extraLanguagesNote: catalogEntry.extraLanguagesNote,
      highlights: resolvedExt?.highlights || catalogEntry.highlights || [
        t('translatorDetails.fallback.autoTranslateHighlight'),
        t('translatorDetails.fallback.stabilityHighlight'),
      ],
      requirements: catalogEntry.requirements || t('translatorDetails.fallback.freeReq'),
      requiresApiKey: catalogEntry.requiresApiKey ?? false,
      proTip: resolvedExt?.proTip || catalogEntry.proTip,
    };
  }

  // Dynamic extension from manifest (resolved or registered)
  if (resolvedExt) {
    const rawLangs = resolvedExt.supportedLanguages || [];
    const mappedLangs: TranslatorLanguageItem[] = rawLangs.length > 0
      ? rawLangs.map(getLocalizedLanguageItem)
      : getStandardGlobalLangs().slice(0, 8);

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
      categoryLabel:
        resolvedExt.categoryLabel ||
        (isApi ? t('translatorDetails.fallback.apiCategory') : t('translatorDetails.fallback.dynamicCategory')),
      badge: `JS v${resolvedExt.version || '1.0'}`,
      badgeType: isApi ? 'api' : 'dynamic',
      specializationBadge: resolvedExt.specialization || t('translatorDetails.fallback.communityPlugin'),
      description: resolvedExt.description || t('translatorDetails.fallback.quickjsDesc'),
      languagesCount:
        rawLangs.length > 0
          ? t('translatorDetails.fallback.langCountMany', { count: rawLangs.length })
          : t('translatorDetails.fallback.multilingual'),
      supportsAutoDetect: true,
      supportedLanguages: mappedLangs,
      highlights:
        resolvedExt.highlights && resolvedExt.highlights.length > 0
          ? resolvedExt.highlights
          : [
              t('translatorDetails.fallback.pluginVersion', { version: resolvedExt.version || '1.0.0' }),
              resolvedExt.author
                ? t('translatorDetails.fallback.pluginAuthor', { author: resolvedExt.author })
                : t('translatorDetails.fallback.openQuickjs'),
              t('translatorDetails.fallback.sandboxHighlight'),
            ],
      requirements: isApi
        ? t('translatorDetails.fallback.reqApiKey')
        : t('translatorDetails.fallback.reqQuickjs'),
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
    categoryLabel: isPlugin
      ? t('translatorDetails.fallback.externalCAbiCategory')
      : t('translatorDetails.fallback.translationEngineCategory'),
    badge: isPlugin ? '.DLL' : t('translatorDetails.fallback.moduleBadge'),
    badgeType: isPlugin ? 'dll' : 'default',
    specializationBadge: t('translatorDetails.fallback.externalModuleSpec'),
    description: t('translatorDetails.fallback.externalDesc'),
    languagesCount: t('translatorDetails.fallback.multilingual'),
    supportsAutoDetect: true,
    supportedLanguages: getStandardGlobalLangs().slice(0, 10),
    highlights: [
      t('translatorDetails.fallback.multilingualHighlight'),
      t('translatorDetails.fallback.nativeCAbiHighlight'),
    ],
    requirements: t('translatorDetails.fallback.dependsOnPlugin'),
    requiresApiKey: false,
  };
}
