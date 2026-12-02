import type { DynamicExtensionInfo, NativePluginInfo } from '../types';
import type { SearchableSelectGroup, SearchableSelectOption } from '../components/common/SearchableSelect';
import { getTranslatorInfo, getRegisteredDynamicTranslator, getRegisteredDynamicOcr } from './translatorDetails.ts';
import { stripPluginPrefixes, normalizePluginId } from './pluginSchemas.ts';
import i18n from '../i18n/index.ts';
import sharedCatalog from '../../catalog.json' with { type: 'json' };

const t = (key: string, opts?: Record<string, unknown>): string => String(i18n.t(key, opts));

export const cleanPluginName = (name: string): string =>
  name.replace(/\s*\(\.(dll|rs)\)\s*/gi, '').trim();

export type PluginDomainKind = 'ocr' | 'translator' | 'speech' | 'tts';

export function createPluginDisabledChecker(
  disabledPlugins: readonly string[],
  domainSuffix: PluginDomainKind
): (id: string) => boolean {
  return (id: string) =>
    disabledPlugins.includes(id) || disabledPlugins.includes(`${id}_${domainSuffix}`);
}

export function hasNativePlugin(
  nativePlugins: readonly NativePluginInfo[],
  candidateIds: string | readonly string[],
  prefixMatch = false
): boolean {
  const candidates = Array.isArray(candidateIds) ? candidateIds : [candidateIds];
  return nativePlugins.some((p) =>
    prefixMatch
      ? candidates.some((prefix) => p.id.startsWith(prefix))
      : candidates.includes(p.id)
  );
}

export function filterExternalNativePlugins(
  nativePlugins: readonly NativePluginInfo[],
  capabilityFlag: 'has_ocr' | 'has_translator' | 'has_speech' | 'has_tts',
  builtinIds: ReadonlySet<string>,
  isDisabled: (id: string) => boolean
): NativePluginInfo[] {
  return nativePlugins.filter(
    (p) => Boolean(p[capabilityFlag]) && !builtinIds.has(p.id) && !isDisabled(p.id)
  );
}

export interface BuildExternalPluginOptionConfig {
  usePluginPrefix?: boolean;
  getDescription: (plugin: NativePluginInfo) => string;
  roleKeyword?: string;
  includeInfoData?: boolean;
}

export function buildExternalNativePluginOption(
  plugin: NativePluginInfo,
  opts: BuildExternalPluginOptionConfig
): SearchableSelectOption {
  const value = opts.usePluginPrefix ? `plugin:${plugin.id}` : plugin.id;
  const cleanName = cleanPluginName(plugin.name);
  return {
    value,
    label: cleanName,
    description: opts.getDescription(plugin),
    badge: '.DLL',
    badgeType: 'dll' as const,
    iconId: value,
    keywords: opts.roleKeyword
      ? [plugin.id, plugin.name, opts.roleKeyword, 'plugin', 'dll']
      : ['plugin', 'dll', plugin.id, plugin.name],
    ...(opts.includeInfoData ? { infoData: getTranslatorInfo(value) } : {}),
    readiness: createReadiness('ready', t('engineMeta.readiness.nativeDll', { name: cleanName })),
  };
}

export function buildExternalNativePluginOptions(
  plugins: readonly NativePluginInfo[],
  opts: BuildExternalPluginOptionConfig
): SearchableSelectOption[] {
  return plugins.map((plugin) => buildExternalNativePluginOption(plugin, opts));
}

export const BUILTIN_TRANSLATOR_IDS = new Set([
  'google_free_translator',
  'deepl_translator',
  'custom_llm_translator',
  'grok_translator',
  'grok_translator_plugin',
]);

export type ReadinessStatus = 'ready' | 'needs_config' | 'needs_model' | 'disabled';

export interface EngineReadiness {
  status: ReadinessStatus;
  dotColor: string;
  title?: string;
}

export function createReadiness(
  status: ReadinessStatus,
  title?: string
): EngineReadiness {
  switch (status) {
    case 'ready':
      return { status, dotColor: 'bg-emerald-500', title: title || t('engineMeta.readiness.readyDefault') };
    case 'needs_config':
      return { status, dotColor: 'bg-amber-400', title: title || t('engineMeta.readiness.needsConfigDefault') };
    case 'needs_model':
      return { status, dotColor: 'bg-sky-400', title: title || t('engineMeta.readiness.needsModelDefault') };
    case 'disabled':
      return { status, dotColor: 'bg-zinc-500', title: title || t('engineMeta.readiness.disabledDefault') };
  }
}

export interface TranslationReadinessOptions {
  disabledPlugins?: string[];
  deeplApiKey?: string;
  openaiApiKey?: string;
  llmApiKey?: string;
  openaiApiUrl?: string;
  hideUnready?: boolean;
}

/**
 * Returns true if the given OpenAI-compatible URL targets a local inference server
 * (localhost, loopback, 0.0.0.0, or default Ollama/LM Studio ports).
 */
export function isLocalLlmEndpoint(url?: string | null): boolean {
  const normalized = (url || '').trim().toLowerCase();
  if (!normalized) return false;
  return (
    normalized.includes('localhost') ||
    normalized.includes('127.0.0.1') ||
    normalized.includes('0.0.0.0') ||
    normalized.includes('11434') ||
    normalized.includes('1234')
  );
}

/**
 * Checks whether a translation provider is enabled and has required credentials/endpoints ready.
 */
export function isTranslationProviderReady(
  providerId: string,
  options: TranslationReadinessOptions = {}
): boolean {
  const {
    disabledPlugins = [],
    deeplApiKey = '',
    openaiApiKey = '',
    llmApiKey = '',
    openaiApiUrl = '',
    hideUnready = false,
  } = options;

  const raw = providerId.trim();
  const stripped = stripPluginPrefixes(raw);
  const lower = stripped.toLowerCase();
  const canonical = normalizePluginId(raw, 'translator');

  const isDisabled = disabledPlugins.some((disabledId) => {
    const disabledLower = stripPluginPrefixes(disabledId).toLowerCase();
    return (
      raw === disabledId ||
      raw === `plugin:${disabledId}` ||
      raw === `dynamic:${disabledId}` ||
      disabledLower === lower ||
      disabledLower === `${lower}_translator` ||
      normalizePluginId(disabledId, 'translator').toLowerCase() === canonical.toLowerCase()
    );
  });

  if (isDisabled) return false;
  if (lower === 'disabled') return true;
  if (lower === 'grokweb') return true;
  if (canonical === 'deepl_translator') {
    return !hideUnready || Boolean(deeplApiKey.trim());
  }
  if (canonical === 'custom_llm_translator') {
    return (
      !hideUnready ||
      isLocalLlmEndpoint(openaiApiUrl) ||
      Boolean(openaiApiKey.trim() || llmApiKey.trim())
    );
  }
  if (canonical === 'grok_translator') {
    return !hideUnready;
  }
  return true;
}

export interface QuickTranslatorOption {
  id: string;
  label: string;
}

export interface BuildQuickTranslatorOptionsConfig {
  openAiLabel?: string;
}

/**
 * Builds built-in and enabled non-template dynamic translator options for quick selectors and chip bars.
 */
export function buildQuickTranslatorOptions(
  dynamicTranslators: readonly DynamicExtensionInfo[] = [],
  config: BuildQuickTranslatorOptionsConfig = {}
): { builtIn: QuickTranslatorOption[]; dynamic: QuickTranslatorOption[] } {
  const { openAiLabel = 'OpenAI' } = config;
  return {
    builtIn: [
      { id: 'GoogleFree', label: 'Google Free' },
      { id: 'DeepL', label: 'DeepL' },
      { id: 'OpenAI', label: openAiLabel },
    ],
    dynamic: dynamicTranslators
      .filter((d) => d.enabled && !d.id.toLowerCase().includes('template'))
      .map((d) => ({ id: `dynamic:${d.id}`, label: d.name })),
  };
}

export interface BuildTranslationGroupsOptions {
  dynamicTranslators?: DynamicExtensionInfo[];
  nativePlugins?: NativePluginInfo[];
  includeDisabledOption?: boolean;
  disabledPlugins?: string[];
  deeplApiKey?: string;
  openaiApiKey?: string;
  openaiApiUrl?: string;
  hideUnready?: boolean;
  locale?: string;
}

export function buildTranslationSelectGroups(
  options: BuildTranslationGroupsOptions = {}
): SearchableSelectGroup[] {
  const {
    dynamicTranslators = [],
    nativePlugins = [],
    includeDisabledOption = true,
    disabledPlugins = [],
    deeplApiKey = '',
    openaiApiKey = '',
    openaiApiUrl = '',
    hideUnready = false,
  } = options;

  const isPluginDisabled = createPluginDisabledChecker(disabledPlugins, 'translator');

  const isGoogleDll = hasNativePlugin(nativePlugins, 'google_free_translator');
  const isDeeplDll = hasNativePlugin(nativePlugins, 'deepl_translator');
  const isCustomLlmDll = hasNativePlugin(nativePlugins, 'custom_llm_translator');
  const isGrokDll = hasNativePlugin(nativePlugins, 'grok_translator', true);

  const externalPlugins = filterExternalNativePlugins(
    nativePlugins,
    'has_translator',
    BUILTIN_TRANSLATOR_IDS,
    isPluginDisabled
  );

  const { webFreeDynamic, apiKeyDynamic, llmDynamic } = groupTranslators(
    dynamicTranslators.filter((d) => d.enabled && !isPluginDisabled(d.id))
  );

  const readinessOpts: TranslationReadinessOptions = {
    disabledPlugins,
    deeplApiKey,
    openaiApiKey,
    openaiApiUrl,
    hideUnready,
  };
  const isDeeplReady = isTranslationProviderReady('deepl_translator', readinessOpts);
  const isGrokReady = isTranslationProviderReady('grok_translator', readinessOpts);
  const isLocalLlm = isLocalLlmEndpoint(openaiApiUrl);
  const isCustomLlmReady = isTranslationProviderReady('custom_llm_translator', readinessOpts);
  const isGrokWebReady = isTranslationProviderReady('GrokWeb', readinessOpts);
  const isGoogleFreeReady = isTranslationProviderReady('google_free_translator', readinessOpts);

  const groups: SearchableSelectGroup[] = [];

  if (includeDisabledOption) {
    groups.push({
      label: t('engineLabels.otherOptions'),
      iconId: 'disabled',
      options: [
        {
          value: 'Disabled',
          label: t('engineLabels.disabledOcrOnly'),
          description: t('engineDescriptions.disabledAutoTranslate'),
          badge: t('engineBadges.disabled'),
          badgeType: 'default' as const,
          iconId: 'disabled',
          keywords: ['disabled', 'wylaczone', 'ocr only', 'brak', 'none', 'off', 'tylko ocr'],
          infoData: getTranslatorInfo('Disabled'),
          readiness: createReadiness('disabled', t('engineMeta.readiness.translationDisabled')),
        },
      ],
    });
  }

  groups.push(
    {
      label: t('engineLabels.freeWebEngines'),
      iconId: 'google',
      options: [
        ...(isGoogleFreeReady
          ? [
              {
                value: 'GoogleFree',
                label: 'Google Translate',
                description: t('engineDescriptions.googleTranslateFree'),
                badge: isGoogleDll ? '.DLL' : t('engineBadges.free'),
                badgeType: isGoogleDll ? ('dll' as const) : ('free' as const),
                badges: [
                  { text: isGoogleDll ? '.DLL' : 'WEB FREE', type: isGoogleDll ? 'dll' : 'free' },
                  { text: t('engineBadges.readyInstant'), type: 'free' },
                ],
                iconId: 'google',
                keywords: ['google', 'translate', 'free', 'szybki', 'darmowy'],
                infoData: getTranslatorInfo('GoogleFree'),
                readiness: createReadiness('ready', t('engineMeta.readiness.googleInstant')),
              },
            ]
          : []),
        ...webFreeDynamic.map((item) => ({
          value: item.id,
          label: item.name,
          description: t('engineMeta.options.quickjsDesc', { version: item.version }),
          badge: `JS v${item.version}`,
          badgeType: 'dynamic' as const,
          badges: [
            { text: `JS v${item.version}`, type: 'dynamic' as const },
            { text: 'WEB SCRAPER', type: 'free' as const },
          ],
          iconId: item.id,
          keywords: ['js', 'quickjs', item.id, item.name],
          infoData: getTranslatorInfo(item.id, item),
          readiness: createReadiness('ready', t('engineMeta.readiness.quickjsReady', { version: item.version })),
        })),
      ],
    },
    {
      label: t('engineLabels.officialApiOwnKey'),
      iconId: 'deepl',
      options: [
        ...(isDeeplReady
          ? [
              {
                value: 'DeepL',
                label: 'DeepL API',
                description: t('engineDescriptions.deeplContextual'),
                badge: isDeeplDll ? '.DLL' : 'API KEY',
                badgeType: isDeeplDll ? ('dll' as const) : ('api' as const),
                badges: [
                  { text: isDeeplDll ? '.DLL' : 'API KEY', type: isDeeplDll ? 'dll' : 'api' },
                  { text: t('engineBadges.needsApiKey'), type: 'api' },
                ],
                iconId: 'deepl',
                keywords: ['deepl', 'api', 'tlumacz', 'pro'],
                infoData: getTranslatorInfo('DeepL'),
                readiness: deeplApiKey?.trim()
                  ? createReadiness('ready', t('engineMeta.readiness.deeplConfigured'))
                  : createReadiness('needs_config', t('engineMeta.readiness.deeplRequired')),
              },
            ]
          : []),
        ...(isGrokReady
          ? [
              {
                value: 'Grok',
                label: 'Grok API (x.ai)',
                description: t('engineDescriptions.grokXai'),
                badge: isGrokDll ? '.DLL' : 'API KEY',
                badgeType: isGrokDll ? ('dll' as const) : ('api' as const),
                badges: [
                  { text: isGrokDll ? '.DLL' : 'API KEY', type: isGrokDll ? 'dll' : 'api' },
                  { text: 'AI / LLM', type: 'ai' },
                ],
                iconId: 'grok',
                keywords: ['grok', 'xai', 'api', 'llm', 'ai'],
                infoData: getTranslatorInfo('Grok'),
                readiness: createReadiness('needs_config', t('engineMeta.readiness.grokRequired')),
              },
            ]
          : []),
        ...apiKeyDynamic
          .filter(() => !hideUnready)
          .map((item) => ({
            value: item.id,
            label: item.name,
            description: t('engineMeta.options.externalApiDesc', { version: item.version }),
            badge: 'API KEY',
            badgeType: 'api' as const,
            badges: [
              { text: 'API KEY', type: 'api' as const },
            ],
            iconId: item.id,
            keywords: ['api', item.id, item.name],
            infoData: getTranslatorInfo(item.id, item),
            readiness: createReadiness('needs_config', t('engineMeta.readiness.apiKeyRequiredFor', { name: item.name })),
          })),
      ],
    },
    {
      label: t('engineMeta.categories.llmCategory') + ' & Offline',
      iconId: 'custom_llm',
      options: [
        ...(isGrokWebReady
          ? [
              {
                value: 'GrokWeb',
                label: t('engineMeta.options.grokWebLabel'),
                description: t('engineDescriptions.grokWebFree'),
                badge: 'WEB CDP',
                badgeType: 'dynamic' as const,
                badges: [
                  { text: 'WEB CDP', type: 'free' },
                  { text: 'AI / LLM', type: 'ai' },
                ],
                iconId: 'grok',
                keywords: ['grok', 'web', 'browser', 'darmowy', 'free', 'cdp', 'chrome', 'edge', 'ai', 'llm'],
                infoData: getTranslatorInfo('GrokWeb'),
                readiness: createReadiness('ready', t('engineMeta.readiness.grokWebCdp')),
              },
            ]
          : []),
        ...(isCustomLlmReady
          ? [
              {
                value: 'CustomLLM',
                label: 'OpenAI & Custom LLM',
                description: t('engineDescriptions.customLlmAll'),
                badge: isCustomLlmDll ? '.DLL' : 'AI / LLM',
                badgeType: isCustomLlmDll ? ('dll' as const) : ('offline' as const),
                badges: [
                  { text: isCustomLlmDll ? '.DLL' : t('engineMeta.badges.localOrApi'), type: isCustomLlmDll ? 'dll' : 'offline' },
                  { text: t('engineBadges.needsModel'), type: 'ai' },
                ],
                iconId: 'custom_llm',
                keywords: ['ollama', 'openai', 'llm', 'chatgpt', 'offline', 'lm studio', 'ai'],
                infoData: getTranslatorInfo('CustomLLM'),
                readiness: isLocalLlm || Boolean(openaiApiKey?.trim())
                  ? createReadiness('ready', isLocalLlm ? t('engineMeta.readiness.localLlmActive') : t('engineMeta.readiness.openaiConfigured'))
                  : createReadiness('needs_config', t('engineMeta.readiness.openaiOrOllamaRequired')),
              },
            ]
          : []),
        {
          value: 'Multi',
          label: 'Multi-Translators Pool',
          description: t('engineDescriptions.poolFallback'),
          badge: t('engineBadges.pool'),
          badgeType: 'default' as const,
          badges: [
            { text: t('engineBadges.pool'), type: 'default' },
            { text: t('engineMeta.badges.fallback'), type: 'default' },
          ],
          iconId: 'multi',
          keywords: ['multi', 'pool', 'fallback', 'agregator'],
          infoData: getTranslatorInfo('Multi'),
          readiness: createReadiness('ready', t('engineMeta.readiness.poolFallback')),
        },
        ...llmDynamic.map((item) => ({
          value: item.id,
          label: item.name,
          description: t('engineMeta.options.llmModelDesc', { version: item.version }),
          badge: `AI v${item.version}`,
          badgeType: 'dynamic' as const,
          iconId: item.id,
          keywords: ['llm', 'ai', item.id, item.name],
          infoData: getTranslatorInfo(item.id, item),
          readiness: createReadiness('needs_model', t('engineMeta.readiness.llmModelVersion', { version: item.version })),
        })),
      ],
    }
  );

  if (externalPlugins.length > 0) {
    groups.push({
      label: t('engineLabels.externalCAbiPlugins'),
      iconId: 'plugin',
      options: buildExternalNativePluginOptions(externalPlugins, {
        usePluginPrefix: true,
        getDescription: () => t('engineDescriptions.externalCAbi'),
        includeInfoData: true,
      }),
    });
  }

  return groups.filter((g) => g.options.length > 0);
}

export type EngineKind = 'offline' | 'web_free' | 'api_key' | 'llm' | 'disabled';

export interface EngineCategoryMeta {
  category: EngineKind;
  categoryLabel: string;
  badgeLabel: string;
  badgeClass: string;
  description: string;
}

// ---------------------------------------------------------------------------
// Translator Engines Categorization
// ---------------------------------------------------------------------------

const API_KEY_TRANSLATORS = new Set([
  'deepl',
  'grok',
]);

const LLM_TRANSLATORS = new Set([
  'customllm',
  'custom_llm',
  'multi',
]);

export function getTranslatorMeta(id: string, extensionInfo?: DynamicExtensionInfo): EngineCategoryMeta {
  const cleanId = stripPluginPrefixes(id).toLowerCase();
  const ext = extensionInfo || getRegisteredDynamicTranslator(cleanId);

  if (cleanId === 'disabled') {
    return {
      category: 'disabled',
      categoryLabel: t('engineMeta.categories.disabled'),
      badgeLabel: t('engineMeta.categories.disabled'),
      badgeClass: 'calm',
      description: t('engineMeta.categories.disabledDesc'),
    };
  }

  if (cleanId.includes('opus') || cleanId.includes('marian')) {
    return {
      category: 'offline',
      categoryLabel: t('engineMeta.categories.opusCategory'),
      badgeLabel: t('engineMeta.badges.offline100'),
      badgeClass: 'new',
      description: t('engineMeta.categories.opusDesc'),
    };
  }

  if (ext) {
    if (ext.executionType === 'llm') {
      const isFree = !ext.configSchema?.some((f) => f.type === 'secret');
      return {
        category: 'llm',
        categoryLabel: t('engineMeta.categories.llmCategory'),
        badgeLabel: isFree ? t('engineMeta.badges.freeAi') : t('engineMeta.badges.aiLlm'),
        badgeClass: 'working',
        description: ext.description || t('engineMeta.categories.llmDesc'),
      };
    }
    if (ext.executionType === 'api' || ext.configSchema?.some((f) => f.type === 'secret')) {
      return {
        category: 'api_key',
        categoryLabel: t('engineMeta.categories.apiCategory'),
        badgeLabel: t('engineMeta.badges.apiKey'),
        badgeClass: 'awaiting_permission',
        description: ext.description || t('engineMeta.categories.apiDesc'),
      };
    }
  }

  if (LLM_TRANSLATORS.has(cleanId)) {
    if (cleanId === 'multi') {
      return {
        category: 'llm',
        categoryLabel: t('engineMeta.categories.llmCategory'),
        badgeLabel: t('engineMeta.badges.poolAggregator'),
        badgeClass: 'working',
        description: t('engineMeta.categories.multiDesc'),
      };
    }

    return {
      category: 'llm',
      categoryLabel: t('engineMeta.categories.llmCategory'),
      badgeLabel: t('engineMeta.badges.aiLlmHybrid'),
      badgeClass: 'working',
      description: t('engineMeta.categories.customLlmDesc'),
    };
  }

  if (API_KEY_TRANSLATORS.has(cleanId)) {
    return {
      category: 'api_key',
      categoryLabel: t('engineMeta.categories.apiCategory'),
      badgeLabel: t('engineMeta.badges.apiKey'),
      badgeClass: 'awaiting_permission',
      description: t('engineMeta.categories.apiDesc'),
    };
  }

  // All other built-in and dynamic scrapers are Web Free
  return {
    category: 'web_free',
    categoryLabel: t('engineMeta.categories.webFreeCategory'),
    badgeLabel: 'Web Free',
    badgeClass: 'new',
    description: t('engineMeta.categories.webFreeDesc'),
  };
}

export function getTranslatorDisplayName(id: string, extensionInfo?: DynamicExtensionInfo): string {
  const cleanId = stripPluginPrefixes(id).toLowerCase();
  const ext = extensionInfo || getRegisteredDynamicTranslator(cleanId);
  if (ext?.name) return ext.name;

  switch (cleanId) {
    case 'google_free':
    case 'google':
      return 'Google Translate';
    case 'deepl':
      return 'DeepL';
    case 'opus_mt':
    case 'opus_mt_translator':
    case 'opus':
      return 'OPUS-MT (Marian Offline)';
    case 'custom_llm':
    case 'customllm':
      return 'OpenAI & Custom LLM';
    case 'grok':
      return 'Grok';
    case 'multi':
      return 'Multi-Translators Pool';
    case 'disabled':
      return t('engineMeta.displayNames.disabled');
    default:
      return id;
  }
}

// ---------------------------------------------------------------------------
// OCR Engines Categorization
// ---------------------------------------------------------------------------

const ocrAliasRules = sharedCatalog.rules.ocrAliases;
const ocrAliasToCanonical = new Map<string, string>();
for (const [canonical, aliases] of Object.entries(ocrAliasRules.aliases)) {
  ocrAliasToCanonical.set(canonical, canonical);
  for (const alias of aliases) {
    ocrAliasToCanonical.set(alias, canonical);
  }
}

export function canonicalizeOcrId(id: string): string {
  const cleanId = stripPluginPrefixes(id).toLowerCase();
  if (ocrAliasRules.ppocrv6Prefixes.some((prefix) => cleanId.startsWith(prefix))) {
    const tier = cleanId.split(':')[1] || '';
    const norm =
      (ocrAliasRules.ppocrv6Tiers as Record<string, string | undefined>)[tier] ||
      ocrAliasRules.defaultPpocrv6Tier;
    return `pp_ocrv6:${norm}`;
  }
  return ocrAliasToCanonical.get(cleanId) ?? cleanId;
}

export function areOcrIdsEquivalent(idA: string, idB: string): boolean {
  return canonicalizeOcrId(idA) === canonicalizeOcrId(idB);
}

export function getOcrDisplayName(id: string): string {
  const canonical = canonicalizeOcrId(id);
  const ext = getRegisteredDynamicOcr(canonical) || getRegisteredDynamicOcr(id);
  if (ext?.name) {
    return ext.name;
  }
  switch (canonical) {
    case 'windows_ocr':
      return 'Windows OCR';
    case 'one_ocr':
      return 'Windows OneOCR';
    case 'google_free':
      return 'Google Vision Free';
    case 'tesseract':
      return 'Tesseract';
    case 'rapid_ocr':
      return 'RapidOCR';
    case 'pp_ocrv6':
      return 'PP-OCRv6 Small (PaddlePaddle 2026)';
    case 'pp_ocrv6:tiny':
      return t('engineMeta.displayNames.ppOcrv6Tiny');
    case 'pp_ocrv6:small':
      return t('engineMeta.displayNames.ppOcrv6Small');
    case 'pp_ocrv6:medium':
      return t('engineMeta.displayNames.ppOcrv6Medium');
    case 'pp_doclayout':
      return t('engineMeta.displayNames.ppDocLayout');
    case 'baidu':
      return 'Baidu AIP';
    case 'capture2text':
      return 'Capture2Text';
    case 'google_vision_ocr':
      return 'Google Cloud Vision';
    case 'mirage_ocr':
      return 'Mirage OCR (Cactus)';
    default:
      return id;
  }
}

export function getOcrMeta(id: string): EngineCategoryMeta {
  const cleanId = id.trim().toLowerCase();

  if (
    cleanId.includes('windows') ||
    cleanId.includes('one_ocr') ||
    cleanId.includes('oneocr') ||
    cleanId.includes('tesseract') ||
    cleanId.includes('rapid') ||
    cleanId.includes('pp_ocr') ||
    cleanId.includes('ppocr') ||
    cleanId.includes('doclayout') ||
    cleanId.includes('capture2text') ||
    cleanId.includes('mirage') ||
    cleanId.includes('cactus')
  ) {
    return {
      category: 'offline',
      categoryLabel: t('engineMeta.categories.ocrLocalCategory'),
      badgeLabel: t('engineMeta.badges.local'),
      badgeClass: 'new',
      description: t('engineMeta.categories.ocrLocalDesc'),
    };
  }

  if (cleanId.includes('baidu') || cleanId === 'google_vision' || cleanId === 'googlevision') {
    return {
      category: 'api_key',
      categoryLabel: t('engineMeta.categories.ocrApiCategory'),
      badgeLabel: t('engineMeta.badges.apiKey'),
      badgeClass: 'awaiting_permission',
      description: t('engineMeta.categories.ocrApiDesc'),
    };
  }

  return {
    category: 'web_free',
    categoryLabel: t('engineMeta.categories.ocrWebCategory'),
    badgeLabel: 'Web Free',
    badgeClass: 'working',
    description: t('engineMeta.categories.ocrWebDesc'),
  };
}

export const BUILTIN_OCR_IDS = new Set([
  'windows_ocr',
  'one_ocr',
  'oneocr',
  'google_free',
  'google_vision_free',
  'rapid_ocr',
  'pp_ocrv6',
  'pp_doclayout',
  'mirage_ocr',
  'tesseract',
  'tesseract_ocr',
  'capture2text',
  'capture2text_ocr',
  'baidu',
  'baidu_ocr',
  'google_vision',
  'google_vision_ocr',
  'captcha_resolver',
]);

export interface BuildOcrGroupsOptions {
  dynamicOcrEngines?: DynamicExtensionInfo[];
  nativePlugins?: NativePluginInfo[];
  disabledPlugins?: string[];
  tesseractExePath?: string;
  capture2textExePath?: string;
  baiduApiKey?: string;
  baiduSecretKey?: string;
  googleVisionCredsPath?: string;
  ocrAvailability?: Record<string, boolean>;
  hideUnready?: boolean;
  locale?: string;
}

export function buildOcrSelectGroups(
  options: BuildOcrGroupsOptions = {}
): SearchableSelectGroup[] {
  const {
    dynamicOcrEngines = [],
    nativePlugins = [],
    disabledPlugins = [],
    tesseractExePath = '',
    capture2textExePath = '',
    baiduApiKey = '',
    baiduSecretKey = '',
    googleVisionCredsPath = '',
    ocrAvailability = {},
    hideUnready = false,
  } = options;

  const isPluginDisabled = createPluginDisabledChecker(disabledPlugins, 'ocr');

  const isProbeUnavailable = (id: string) =>
    ocrAvailability[id] === false || ocrAvailability[`${id}_ocr`] === false;

  const isWindowsDll = hasNativePlugin(nativePlugins, 'windows_ocr');
  const isOneOcrDll = hasNativePlugin(nativePlugins, 'one_ocr');
  const isRapidDll = hasNativePlugin(nativePlugins, 'rapid_ocr');
  const isTessDll = hasNativePlugin(nativePlugins, ['tesseract_ocr', 'tesseract']);
  const isC2tDll = hasNativePlugin(nativePlugins, ['capture2text_ocr', 'capture2text']);
  const isGoogleDll = hasNativePlugin(nativePlugins, ['google_free', 'google_vision_free']);
  const isBaiduDll = hasNativePlugin(nativePlugins, ['baidu_ocr', 'baidu']);
  const isGVisionDll = hasNativePlugin(nativePlugins, ['google_vision_ocr', 'google_vision']);

  const externalOcrPlugins = filterExternalNativePlugins(
    nativePlugins,
    'has_ocr',
    BUILTIN_OCR_IDS,
    isPluginDisabled
  );

  const localOptions: SearchableSelectOption[] = [];

  // 1. Windows OCR
  const isWindowsReady = !isPluginDisabled('windows_ocr') && !isProbeUnavailable('windows_ocr');
  if (isWindowsReady || !hideUnready) {
    if (!isPluginDisabled('windows_ocr')) {
      localOptions.push({
        value: 'windows_ocr',
        label: 'Windows Media OCR',
        description: t('engineDescriptions.winrtOcr'),
        badge: isWindowsDll ? '.DLL' : t('engineBadges.builtin'),
        badgeType: isWindowsDll ? 'dll' : 'offline',
        badges: [
          { text: isWindowsDll ? '.DLL' : t('engineBadges.builtin'), type: isWindowsDll ? 'dll' : 'offline' },
          { text: t('engineBadges.readyInstant'), type: 'free' },
        ],
        iconId: 'windows_ocr',
        keywords: ['windows', 'winrt', 'offline', 'lokalny', 'systemowy', 'wbudowany', 'inplace'],
        readiness: isProbeUnavailable('windows_ocr')
          ? createReadiness('disabled', t('engineMeta.readiness.unavailableSystem'))
          : createReadiness('ready', t('engineMeta.readiness.builtinWinrt')),
      });
    }
  }

  // 1b. Windows OneOCR (Snipping Tool / Photos AI)
  const isOneOcrReady = !isPluginDisabled('one_ocr') && !isProbeUnavailable('one_ocr');
  if (isOneOcrReady || !hideUnready) {
    if (!isPluginDisabled('one_ocr')) {
      localOptions.push({
        value: 'one_ocr',
        label: 'Windows OneOCR (AI)',
        description: t('engineDescriptions.oneOcr'),
        badge: isOneOcrDll ? '.DLL' : t('engineBadges.local'),
        badgeType: isOneOcrDll ? 'dll' : 'offline',
        badges: [
          { text: isOneOcrDll ? '.DLL' : t('engineBadges.local'), type: isOneOcrDll ? 'dll' : 'offline' },
          { text: 'WINDOWS 11 AI', type: 'neural' },
        ],
        iconId: 'one_ocr',
        keywords: ['windows', 'oneocr', 'one_ocr', 'snipping', 'photos', 'paint', 'offline', 'lokalny', 'inplace', 'ai', 'neural'],
        readiness: isProbeUnavailable('one_ocr')
          ? createReadiness('needs_model', t('engineMeta.readiness.needsOneOcr'))
          : createReadiness('ready', t('engineMeta.readiness.oneOcrReady')),
      });
    }
  }

  // 2. PP-OCRv6 (PaddlePaddle)
  const isPpOcrReady = !isPluginDisabled('pp_ocrv6');
  if (isPpOcrReady || !hideUnready) {
    if (!isPluginDisabled('pp_ocrv6')) {
      localOptions.push({
        value: 'pp_ocrv6',
        label: 'PP-OCRv6 (PaddlePaddle 2026)',
        description: t('engineDescriptions.paddleOcr'),
        badge: t('engineBadges.local'),
        badgeType: 'offline',
        badges: [
          { text: t('engineBadges.local'), type: 'offline' },
          { text: 'NEURAL ONNX', type: 'neural' },
        ],
        iconId: 'pp_ocrv6',
        keywords: ['paddle', 'ppocr', 'pp_ocrv6', 'lokalny', 'offline', 'inplace', 'onnx', 'rust', 'neural', 'ai'],
        readiness: ocrAvailability['pp_ocrv6'] === false
          ? createReadiness('needs_model', t('engineMeta.readiness.needsOnnxModel'))
          : createReadiness('ready', t('engineMeta.readiness.rustOnnxReady')),
      });
    }
  }

  // 3. PP-DocLayout-S
  const isPpDocReady = !isPluginDisabled('pp_doclayout');
  if (isPpDocReady || !hideUnready) {
    if (!isPluginDisabled('pp_doclayout')) {
      localOptions.push({
        value: 'pp_doclayout',
        label: t('engineLabels.ppDocLayoutBubbles'),
        description: t('engineDescriptions.docLayout'),
        badge: t('engineBadges.local'),
        badgeType: 'offline',
        badges: [
          { text: t('engineBadges.local'), type: 'offline' },
          { text: t('engineBadges.aiLayout'), type: 'neural' },
        ],
        iconId: 'pp_doclayout',
        keywords: ['doclayout', 'layout', 'struktura', 'tabele', 'dymki', 'lokalny', 'inplace', 'ai', 'neural'],
        readiness: ocrAvailability['pp_doclayout'] === false
          ? createReadiness('needs_model', t('engineMeta.readiness.needsDocLayout'))
          : createReadiness('ready', t('engineMeta.readiness.docLayoutReady')),
      });
    }
  }

  // 4. Mirage OCR (Cactus VLM)
  const isMirageReady = !isPluginDisabled('mirage_ocr');
  if (isMirageReady || !hideUnready) {
    if (!isPluginDisabled('mirage_ocr')) {
      localOptions.push({
        value: 'mirage_ocr',
        label: 'Mirage OCR (Cactus VLM)',
        description: t('engineDescriptions.cactusVlm'),
        badge: 'AI / VLM',
        badgeType: 'ai',
        badges: [
          { text: t('engineBadges.local'), type: 'offline' },
          { text: 'AI / VLM', type: 'ai' },
        ],
        iconId: 'mirage_ocr',
        keywords: ['mirage', 'cactus', 'vlm', 'llm', 'ai', 'model', 'lokalny', 'offline', 'inplace', 'sztuczna inteligencja'],
        readiness: ocrAvailability['mirage_ocr'] === false
          ? createReadiness('needs_model', t('engineMeta.readiness.needsMirage'))
          : createReadiness('ready', t('engineMeta.readiness.mirageReady')),
      });
    }
  }

  // 5. RapidOCR
  const isRapidReady = !isPluginDisabled('rapid_ocr') && !isProbeUnavailable('rapid_ocr');
  if (isRapidReady || !hideUnready) {
    if (!isPluginDisabled('rapid_ocr')) {
      localOptions.push({
        value: 'rapid_ocr',
        label: 'RapidOCR (ONNX)',
        description: t('engineDescriptions.nativeOnnxOcr'),
        badge: isRapidDll ? '.DLL' : t('engineBadges.local'),
        badgeType: isRapidDll ? 'dll' : 'offline',
        badges: [
          { text: isRapidDll ? '.DLL' : t('engineBadges.local'), type: isRapidDll ? 'dll' : 'offline' },
          { text: 'NEURAL ONNX', type: 'neural' },
        ],
        iconId: 'rapid_ocr',
        keywords: ['rapid', 'rapidocr', 'onnx', 'rust', 'offline', 'lokalny', 'inplace', 'neural', 'ai'],
        readiness: ocrAvailability['rapid_ocr'] === false
          ? createReadiness('needs_model', t('engineMeta.readiness.needsRapidOcr'))
          : createReadiness('ready', t('engineMeta.readiness.nativeOnnxReady')),
      });
    }
  }

  // 6. Tesseract OCR
  const tessConfigured = Boolean(tesseractExePath?.trim()) && !isProbeUnavailable('tesseract');
  if (tessConfigured || !hideUnready) {
    if (!isPluginDisabled('tesseract_ocr') && !isPluginDisabled('tesseract')) {
      localOptions.push({
        value: 'tesseract',
        label: t('engineMeta.options.tesseractLabel'),
        description: tessConfigured
          ? t('engineMeta.options.tesseractReadyDesc')
          : t('engineMeta.options.tesseractNeedsDesc'),
        badge: tessConfigured ? (isTessDll ? '.DLL' : t('engineBadges.exeFile')) : t('engineBadges.noFile'),
        badgeType: tessConfigured ? (isTessDll ? 'dll' : 'offline') : 'api',
        badges: [
          { text: tessConfigured ? (isTessDll ? '.DLL' : t('engineBadges.exeFile')) : t('engineBadges.noFile'), type: tessConfigured ? (isTessDll ? 'dll' : 'offline') : 'api' },
          { text: 'OFFLINE', type: 'default' },
        ],
        iconId: 'tesseract',
        keywords: ['tesseract', 'tess', 'offline', 'lokalny', 'dymek', 'exe'],
        readiness: tessConfigured
          ? createReadiness('ready', t('engineMeta.readiness.tesseractConfigured'))
          : createReadiness('needs_config', t('engineMeta.readiness.tesseractRequired')),
      });
    }
  }

  // 7. Capture2Text
  const c2tConfigured = Boolean(capture2textExePath?.trim()) && !isProbeUnavailable('capture2text');
  if (c2tConfigured || !hideUnready) {
    if (!isPluginDisabled('capture2text_ocr') && !isPluginDisabled('capture2text')) {
      localOptions.push({
        value: 'capture2text',
        label: t('engineMeta.options.c2tLabel'),
        description: c2tConfigured
          ? t('engineMeta.options.c2tReadyDesc')
          : t('engineMeta.options.c2tNeedsDesc'),
        badge: c2tConfigured ? (isC2tDll ? '.DLL' : t('engineBadges.exeFile')) : t('engineBadges.noFile'),
        badgeType: c2tConfigured ? (isC2tDll ? 'dll' : 'offline') : 'api',
        badges: [
          { text: c2tConfigured ? (isC2tDll ? '.DLL' : t('engineBadges.exeFile')) : t('engineBadges.noFile'), type: c2tConfigured ? (isC2tDll ? 'dll' : 'offline') : 'api' },
          { text: 'OFFLINE', type: 'default' },
        ],
        iconId: 'capture2text',
        keywords: ['capture2text', 'cli', 'offline', 'lokalny', 'dymek', 'exe'],
        readiness: c2tConfigured
          ? createReadiness('ready', t('engineMeta.readiness.c2tConfigured'))
          : createReadiness('needs_config', t('engineMeta.readiness.c2tRequired')),
      });
    }
  }

  // Web Free options
  const webFreeOptions: SearchableSelectOption[] = [];

  const isGoogleFreeReady = !isPluginDisabled('google_free') && !isPluginDisabled('google_vision_free');
  if (isGoogleFreeReady || !hideUnready) {
    if (!isPluginDisabled('google_free') && !isPluginDisabled('google_vision_free')) {
      webFreeOptions.push({
        value: 'google_free',
        label: 'Google Vision Free Proxy',
        description: t('engineDescriptions.googleVisionFree'),
        badge: isGoogleDll ? '.DLL' : 'WEB FREE',
        badgeType: isGoogleDll ? 'dll' : 'free',
        badges: [
          { text: isGoogleDll ? '.DLL' : 'WEB FREE', type: isGoogleDll ? 'dll' : 'free' },
          { text: t('engineBadges.readyInstant'), type: 'free' },
        ],
        iconId: 'google_free',
        keywords: ['google', 'vision', 'free', 'darmowy', 'web', 'inplace', 'captcha', 'proxy'],
        readiness: createReadiness('ready', t('engineMeta.readiness.freeWebEndpoint')),
      });
    }
  }

  const validDynamic = dynamicOcrEngines.filter(
    (d) =>
      (!hideUnready || (d.enabled && !d.id.toLowerCase().includes('template') && !d.id.toLowerCase().includes('example'))) &&
      !isPluginDisabled(d.id) &&
      d.id !== 'google_vision_free'
  );

  for (const d of validDynamic) {
    webFreeOptions.push({
      value: d.id,
      label: d.name,
      description: d.description || t('engineMeta.options.quickjsDesc', { version: d.version }),
      badge: d.enabled ? `JS v${d.version}` : t('engineBadges.disabled'),
      badgeType: d.enabled ? 'dynamic' : 'api',
      badges: [
        { text: d.enabled ? `JS v${d.version}` : t('engineBadges.disabled'), type: d.enabled ? 'dynamic' : 'api' },
        { text: 'WEB OCR', type: 'default' },
      ],
      iconId: d.id,
      keywords: ['js', 'quickjs', d.id, d.name, 'dynamiczny'],
      readiness: createReadiness(
        d.enabled ? 'ready' : 'disabled',
        d.enabled
          ? t('engineMeta.readiness.quickjsReady', { version: d.version })
          : t('engineMeta.readiness.disabledDefault')
      ),
    });
  }

  // Cloud API Key options
  const apiKeyOptions: SearchableSelectOption[] = [];

  const baiduConfigured = Boolean(baiduApiKey?.trim() && baiduSecretKey?.trim()) && !isProbeUnavailable('baidu');
  if (baiduConfigured || !hideUnready) {
    if (!isPluginDisabled('baidu_ocr') && !isPluginDisabled('baidu')) {
      apiKeyOptions.push({
        value: 'baidu',
        label: t('engineMeta.options.baiduLabel'),
        description: baiduConfigured
          ? t('engineMeta.options.baiduReadyDesc')
          : t('engineMeta.options.baiduNeedsDesc'),
        badge: baiduConfigured ? (isBaiduDll ? '.DLL' : t('engineBadges.cloudApi')) : t('engineBadges.noKey'),
        badgeType: 'api',
        badges: [
          { text: baiduConfigured ? (isBaiduDll ? '.DLL' : t('engineBadges.cloudApi')) : t('engineBadges.noKey'), type: 'api' },
        ],
        iconId: 'baidu',
        keywords: ['baidu', 'api', 'chmura', 'cloud', 'chinese', 'dymek'],
        readiness: baiduConfigured
          ? createReadiness('ready', t('engineMeta.readiness.baiduConfigured'))
          : createReadiness('needs_config', t('engineMeta.readiness.baiduRequired')),
      });
    }
  }

  const gVisionConfigured = Boolean(googleVisionCredsPath?.trim()) && !isProbeUnavailable('google_vision');
  if (gVisionConfigured || !hideUnready) {
    if (!isPluginDisabled('google_vision_ocr') && !isPluginDisabled('google_vision')) {
      apiKeyOptions.push({
        value: 'google_vision_ocr',
        label: t('engineMeta.options.gvisionLabel'),
        description: gVisionConfigured
          ? t('engineMeta.options.gvisionReadyDesc')
          : t('engineMeta.options.gvisionNeedsDesc'),
        badge: gVisionConfigured ? (isGVisionDll ? '.DLL' : t('engineBadges.cloudApi')) : t('engineBadges.noKey'),
        badgeType: 'api',
        badges: [
          { text: gVisionConfigured ? (isGVisionDll ? '.DLL' : t('engineBadges.cloudApi')) : t('engineBadges.noKey'), type: 'api' },
          { text: 'AI VISION', type: 'ai' },
        ],
        iconId: 'google_vision_ocr',
        keywords: ['google', 'vision', 'cloud', 'api', 'service_account', 'inplace', 'ai'],
        readiness: gVisionConfigured
          ? createReadiness('ready', t('engineMeta.readiness.gvisionConfigured'))
          : createReadiness('needs_config', t('engineMeta.readiness.gvisionRequired')),
      });
    }
  }

  // Native plugin DLLs (.DLL)
  const pluginOptions: SearchableSelectOption[] = buildExternalNativePluginOptions(
    externalOcrPlugins,
    {
      getDescription: (p) => t('engineMeta.options.nativeDllDesc', { fileName: p.file_name }),
      roleKeyword: 'ocr',
    }
  );

  const groups: SearchableSelectGroup[] = [];

  if (localOptions.length > 0) {
    groups.push({
      label: t('engineLabels.localOcrEngines'),
      iconId: 'windows_ocr',
      options: localOptions,
    });
  }

  if (webFreeOptions.length > 0) {
    groups.push({
      label: t('engineLabels.freeWebEngines'),
      iconId: 'google_free',
      options: webFreeOptions,
    });
  }

  if (apiKeyOptions.length > 0) {
    groups.push({
      label: t('engineLabels.officialCloudApi'),
      iconId: 'baidu',
      options: apiKeyOptions,
    });
  }

  if (pluginOptions.length > 0) {
    groups.push({
      label: t('engineMeta.groups.nativeOcrPlugins'),
      iconId: 'plugin',
      options: pluginOptions,
    });
  }

  return groups;
}

// ---------------------------------------------------------------------------
// Speech / STT Engines Categorization
// ---------------------------------------------------------------------------

export interface BuildSpeechGroupsOptions {
  nativePlugins?: NativePluginInfo[];
  disabledPlugins?: string[];
  groqApiKey?: string;
  openaiApiKey?: string;
  hideUnready?: boolean;
  locale?: string;
}

export function buildSpeechSelectGroups(
  options: BuildSpeechGroupsOptions = {}
): SearchableSelectGroup[] {
  const {
    nativePlugins = [],
    disabledPlugins = [],
    groqApiKey = '',
    openaiApiKey = '',
    hideUnready = false,
  } = options;

  const isPluginDisabled = createPluginDisabledChecker(disabledPlugins, 'speech');

  const isGroqDll = hasNativePlugin(nativePlugins, 'groq_whisper');
  const isOpenAiDll = hasNativePlugin(nativePlugins, 'openai_whisper');
  const isCustomWhisperDll = hasNativePlugin(nativePlugins, 'custom_whisper');

  const isGroqReady = !isPluginDisabled('groq_whisper') && (!hideUnready || Boolean(groqApiKey?.trim()));
  const isOpenAiReady = !isPluginDisabled('openai_whisper') && (!hideUnready || Boolean(openaiApiKey?.trim()));
  const isCustomWhisperReady = !isPluginDisabled('custom_whisper');

  const builtinSpeechIds = new Set(['groq_whisper', 'openai_whisper', 'custom_whisper', 'chrome_speech']);
  const externalSpeechPlugins = filterExternalNativePlugins(
    nativePlugins,
    'has_speech',
    builtinSpeechIds,
    isPluginDisabled
  );

  const cloudOptions: SearchableSelectOption[] = [];

  if (isGroqReady) {
    cloudOptions.push({
      value: 'groq_whisper',
      label: t('engineMeta.options.groqWhisperLabel'),
      description: t('engineDescriptions.groqWhisper'),
      badge: isGroqDll ? '.DLL' : t('engineBadges.ultraFast'),
      badgeType: isGroqDll ? ('dll' as const) : ('api' as const),
      badges: [
        { text: isGroqDll ? '.DLL' : t('engineBadges.cloudApi'), type: isGroqDll ? 'dll' : 'api' },
        { text: t('engineBadges.needsApiKey'), type: 'api' },
      ],
      iconId: 'groq_whisper',
      keywords: ['groq', 'whisper', 'cloud', 'stt', 'szybki', 'chmura', 'lpu', 'ai'],
      readiness: groqApiKey?.trim()
        ? createReadiness('ready', t('engineMeta.readiness.groqConfigured'))
        : createReadiness('needs_config', t('engineMeta.readiness.groqRequired')),
    });
  }

  if (isOpenAiReady) {
    cloudOptions.push({
      value: 'openai_whisper',
      label: 'OpenAI Whisper Cloud',
      description: t('engineDescriptions.openaiWhisper'),
      badge: isOpenAiDll ? '.DLL' : t('engineBadges.cloudApi'),
      badgeType: isOpenAiDll ? ('dll' as const) : ('api' as const),
      badges: [
        { text: isOpenAiDll ? '.DLL' : t('engineBadges.cloudApi'), type: isOpenAiDll ? 'dll' : 'api' },
        { text: t('engineBadges.needsApiKey'), type: 'api' },
      ],
      iconId: 'openai_whisper',
      keywords: ['openai', 'whisper', 'cloud', 'large', 'stt', 'chmura', 'chatgpt', 'ai'],
      readiness: openaiApiKey?.trim()
        ? createReadiness('ready', t('engineMeta.readiness.openaiConfigured'))
        : createReadiness('needs_config', t('engineMeta.readiness.openaiOrOllamaRequired')),
    });
  }

  if (isCustomWhisperReady) {
    cloudOptions.push({
      value: 'custom_whisper',
      label: t('engineLabels.customWhisperApi'),
      description: t('engineDescriptions.customWhisper'),
      badge: isCustomWhisperDll ? '.DLL' : t('engineMeta.badges.serverApi'),
      badgeType: isCustomWhisperDll ? ('dll' as const) : ('api' as const),
      badges: [
        { text: isCustomWhisperDll ? '.DLL' : t('engineMeta.badges.serverApi'), type: isCustomWhisperDll ? 'dll' : 'api' },
        { text: t('engineBadges.needsServer'), type: 'neural' },
      ],
      iconId: 'custom_whisper',
      keywords: ['custom', 'whisper', 'serwer', 'local', 'ollama', 'api', 'endpoint', 'ai'],
      readiness: createReadiness('needs_config', t('engineMeta.readiness.whisperServerRequired')),
    });
  }

  const localOptions: SearchableSelectOption[] = [
    {
      value: 'whisper',
      label: t('engineMeta.options.fasterWhisperLabel'),
      description: t('engineMeta.options.fasterWhisperDesc'),
      badge: 'LOCAL AI',
      badgeType: 'neural' as const,
      iconId: 'whistle_speech',
      keywords: ['whisper', 'faster-whisper', 'asr', 'stt', 'transcribe.cpp', 'gguf', 'cuda', 'local'],
      readiness: createReadiness('ready', t('engineMeta.readiness.modelCenterRuntime')),
    },
    {
      value: 'parakeet',
      label: t('engineMeta.options.parakeetLabel'),
      description: t('engineMeta.options.parakeetDesc'),
      badge: 'NVIDIA / GGUF',
      badgeType: 'neural' as const,
      iconId: 'whistle_speech',
      keywords: ['parakeet', 'nvidia', 'ultra', 'tdt', 'transcribe.cpp', 'gguf', 'vulkan', 'pl', 'offline'],
      readiness: createReadiness('ready', t('engineMeta.readiness.modelCenterRuntime')),
    },
    {
      value: 'cohere-transcribe',
      label: t('engineMeta.options.cohereTranscribeLabel'),
      description: t('engineMeta.options.cohereTranscribeDesc'),
      badge: 'COHERE / GGUF',
      badgeType: 'neural' as const,
      iconId: 'whistle_speech',
      keywords: ['cohere', 'transcribe', 'transcribe.cpp', 'gguf', 'vulkan', 'pl', 'offline'],
      readiness: createReadiness('ready', t('engineMeta.readiness.modelCenterRuntime')),
    },
    {
      value: 'canary',
      label: t('engineMeta.options.canaryLabel'),
      description: t('engineMeta.options.canaryDesc'),
      badge: 'NVIDIA / GGUF',
      badgeType: 'neural' as const,
      iconId: 'whistle_speech',
      keywords: ['canary', 'nvidia', 'transcribe.cpp', 'gguf', 'vulkan', 'offline'],
      readiness: createReadiness('ready', t('engineMeta.readiness.modelCenterRuntime')),
    },
    {
      value: 'nemotron-asr',
      label: t('engineMeta.options.nemotronAsrLabel'),
      description: t('engineMeta.options.nemotronAsrDesc'),
      badge: 'STREAMING GGUF',
      badgeType: 'neural' as const,
      iconId: 'whistle_speech',
      keywords: ['nemotron', 'nvidia', 'streaming', 'transcribe.cpp', 'gguf', 'vulkan', 'offline'],
      readiness: createReadiness('ready', t('engineMeta.readiness.modelCenterRuntime')),
    },
    {
      value: 'voxtral',
      label: t('engineMeta.options.voxtralLabel'),
      description: t('engineMeta.options.voxtralDesc'),
      badge: 'VOXTRAL / GGUF',
      badgeType: 'neural' as const,
      iconId: 'whistle_speech',
      keywords: ['voxtral', 'mistral', 'realtime', 'transcribe.cpp', 'gguf', 'vulkan', 'offline'],
      readiness: createReadiness('ready', t('engineMeta.readiness.modelCenterRuntime')),
    },
    {
      value: 'qwen3-asr',
      label: t('engineMeta.options.qwenAsrLabel'),
      description: t('engineMeta.options.qwenAsrDesc'),
      badge: 'QWEN / GGUF',
      badgeType: 'neural' as const,
      iconId: 'qwen3-asr',
      keywords: ['qwen', 'qwen3-asr', 'asr', 'stt', 'audiocpp', 'multilingual'],
      readiness: createReadiness('ready', t('engineMeta.readiness.modelCenterRuntime')),
    },
    {
      value: 'crisperwhisper',
      label: t('engineMeta.options.crisperWhisperLabel'),
      description: t('engineMeta.options.crisperWhisperDesc'),
      badge: 'VERBATIM + ALIGN',
      badgeType: 'neural' as const,
      iconId: 'whistle_speech',
      keywords: ['crisperwhisper', 'verbatim', 'align', 'asr', 'stt'],
      readiness: createReadiness('ready', t('engineMeta.readiness.modelCenterRuntime')),
    },
    {
      value: 'ChromeSpeech',
      label: t('engineMeta.options.chromeSpeechLabel'),
      description: t('engineDescriptions.chromiumSpeech'),
      badge: t('engineBadges.local'),
      badgeType: 'free' as const,
      badges: [
        { text: t('engineBadges.builtin'), type: 'offline' },
        { text: t('engineBadges.readyInstant'), type: 'free' },
      ],
      iconId: 'ChromeSpeech',
      keywords: ['chrome', 'chromium', 'google', 'speech', 'lokalny', 'darmowy'],
      readiness: createReadiness('ready', t('engineMeta.readiness.builtinChromiumSpeech')),
    },
    {
      value: 'Edge',
      label: t('engineMeta.options.edgeLabel'),
      description: t('engineDescriptions.edgeOffline'),
      badge: '100% OFFLINE',
      badgeType: 'offline' as const,
      badges: [
        { text: '100% OFFLINE', type: 'offline' },
        { text: t('engineBadges.needsPack'), type: 'ai' },
      ],
      iconId: 'Edge',
      keywords: ['edge', 'microsoft', 'offline', 'ondevice', 'lokalny', 'bez sieci', 'ai'],
      readiness: createReadiness('ready', t('engineMeta.readiness.edgeOnDevicePack')),
    },
    {
      value: 'WebSpeech',
      label: 'Web Speech API (WebView2)',
      description: t('engineDescriptions.webview2Speech'),
      badge: 'WEBVIEW2',
      badgeType: 'free' as const,
      badges: [
        { text: t('engineBadges.builtin'), type: 'offline' },
        { text: t('engineBadges.readyInstant'), type: 'free' },
      ],
      iconId: 'WebSpeech',
      keywords: ['webspeech', 'webview2', 'microsoft', 'w3c', 'browser', 'systemowy'],
      readiness: createReadiness('ready', t('engineMeta.readiness.builtinWebview2')),
    },
  ];

  const pluginOptions: SearchableSelectOption[] = externalSpeechPlugins.map((p) => {
    if (!p.id.includes('whistle')) {
      return {
        ...buildExternalNativePluginOption(p, {
          getDescription: () => t('engineMeta.options.nativeSpeechDesc'),
        }),
        keywords: [p.id, p.name, 'plugin', 'stt', 'speech', 'dll'],
      };
    }
    return {
      value: p.id,
      label: t('engineMeta.options.whistleLabel'),
      description: t('engineMeta.options.whistleDesc'),
      badge: '100% OFFLINE',
      badgeType: 'offline' as const,
      badges: [
        { text: '.DLL', type: 'dll' as const },
        { text: '100% OFFLINE', type: 'offline' as const },
        { text: 'WHISPER AI', type: 'neural' as const },
      ],
      iconId: p.id,
      keywords: [p.id, p.name, 'whistle', 'whisper', 'stt', 'speech', 'lokalny', 'offline', 'cactus', 'ai', 'mowa'],
      readiness: createReadiness('ready', t('engineMeta.readiness.whistleLocal')),
    };
  });

  const groups: SearchableSelectGroup[] = [];

  if (cloudOptions.length > 0) {
    groups.push({
      label: t('engineLabels.cloudWhisperEngines'),
      iconId: 'groq_whisper',
      options: cloudOptions,
    });
  }

  if (localOptions.length > 0) {
    groups.push({
      label: t('engineLabels.localBrowserSpeech'),
      iconId: 'ChromeSpeech',
      options: localOptions,
    });
  }

  if (pluginOptions.length > 0) {
    groups.push({
      label: t('engineMeta.groups.nativeSpeechPlugins'),
      iconId: 'plugin',
      options: pluginOptions,
    });
  }

  return groups;
}

export interface BuildTtsGroupsOptions {
  nativePlugins?: NativePluginInfo[];
  disabledPlugins?: string[];
  openaiApiKey?: string;
  hideUnready?: boolean;
  locale?: string;
}

export const BUILTIN_TTS_IDS = new Set([
  'web_speech',
  'piper_tts',
  'pocket_tts',
  'openai',
  'openai_tts',
  'custom_http',
  'custom_http_tts',
  'dots-tts',
  'fish-speech',
  'voxcpm',
  'audiocpp',
  'gemini-tts',
]);

export function buildTtsSelectGroups(
  options: BuildTtsGroupsOptions = {}
): SearchableSelectGroup[] {
  const {
    nativePlugins = [],
    disabledPlugins = [],
    openaiApiKey = '',
    geminiApiKey = '',
    hideUnready = false,
  } = options as BuildTtsGroupsOptions & { geminiApiKey?: string };

  const isPluginDisabled = createPluginDisabledChecker(disabledPlugins, 'tts');

  const isPiperDll = hasNativePlugin(nativePlugins, 'piper_tts');
  const isPocketDll = hasNativePlugin(nativePlugins, 'pocket_tts');
  const isOpenAiDll = hasNativePlugin(nativePlugins, ['openai_tts', 'openai']);
  const isCustomHttpDll = hasNativePlugin(nativePlugins, ['custom_http_tts', 'custom_http']);

  const externalTtsPlugins = filterExternalNativePlugins(
    nativePlugins,
    'has_tts',
    BUILTIN_TTS_IDS,
    isPluginDisabled
  );

  const localOptions: SearchableSelectOption[] = [];

  // 1. Web Speech API
  if (!isPluginDisabled('web_speech')) {
    localOptions.push({
      value: 'web_speech',
      label: t('engineMeta.options.webSpeechTtsLabel'),
      description: t('engineMeta.options.webSpeechTtsDesc'),
      badge: t('engineBadges.builtin'),
      badgeType: 'offline',
      badges: [
        { text: t('engineBadges.builtin'), type: 'offline' },
        { text: t('engineBadges.readyInstant'), type: 'free' },
      ],
      iconId: 'web_speech_tts',
      keywords: ['web_speech', 'webspeech', 'systemowy', 'windows', 'chromium', 'offline', 'lektor', 'wbudowany'],
      readiness: createReadiness('ready', t('engineMeta.readiness.builtinTts')),
    });
  }

  // 2. Piper Neural TTS
  if (!isPluginDisabled('piper_tts')) {
    localOptions.push({
      value: 'piper_tts',
      label: 'Piper Neural TTS',
      description: t('engineMeta.options.piperTtsDesc'),
      badge: isPiperDll ? '.DLL' : t('engineBadges.local'),
      badgeType: isPiperDll ? 'dll' : 'offline',
      badges: [
        { text: isPiperDll ? '.DLL' : t('engineBadges.local'), type: isPiperDll ? 'dll' : 'offline' },
        { text: 'NEURAL OFFLINE', type: 'neural' },
      ],
      iconId: 'piper_tts',
      keywords: ['piper', 'piper_tts', 'vits', 'onnx', 'neural', 'offline', 'dll', 'ai', 'lektor'],
      readiness: createReadiness('needs_model', t('engineMeta.readiness.needsVoiceModel')),
    });
  }

  // 3. Pocket TTS
  if (!isPluginDisabled('pocket_tts')) {
    localOptions.push({
      value: 'pocket_tts',
      label: 'Pocket TTS (Kyutai Labs)',
      description: t('engineMeta.options.pocketTtsDesc'),
      badge: isPocketDll ? '.DLL' : t('engineBadges.local'),
      badgeType: isPocketDll ? 'dll' : 'offline',
      badges: [
        { text: isPocketDll ? '.DLL' : t('engineBadges.local'), type: isPocketDll ? 'dll' : 'offline' },
        { text: 'NEURAL KYUTAI', type: 'neural' },
      ],
      iconId: 'pocket_tts',
      keywords: ['pocket', 'pocket_tts', 'kyutai', 'neural', 'offline', 'lekki', 'dll', 'ai', 'lektor'],
      readiness: createReadiness('needs_model', t('engineMeta.readiness.needsKyutaiWeights')),
    });
  }

  // 3b. Local AI Voice Cloning & Neural Dubbing Runtimes
  const aiRuntimes: Array<{
    value: string;
    labelKey: string;
    descKey: string;
    badge: string;
    keywords: string[];
  }> = [
    {
      value: 'audiocpp',
      labelKey: 'engineMeta.options.drama3AudiocppLabel',
      descKey: 'engineMeta.options.drama3AudiocppDesc',
      badge: 'GGUF / CUDA',
      keywords: ['audiocpp', 'drama3', 'gguf', 'fish', 'cloning', 'dubbing'],
    },
    {
      value: 'fish-speech',
      labelKey: 'engineMeta.options.fishSpeechLabel',
      descKey: 'engineMeta.options.fishSpeechDesc',
      badge: 'VOICE CLONE',
      keywords: ['fish', 'fish-speech', 's2-pro', 'cloning', 'dubbing'],
    },
    {
      value: 'dots-tts',
      labelKey: 'engineMeta.options.dotsTtsLabel',
      descKey: 'engineMeta.options.dotsTtsDesc',
      badge: 'NEURAL TTS',
      keywords: ['dots', 'dots-tts', 'flow', 'dubbing'],
    },
    {
      value: 'voxcpm',
      labelKey: 'engineMeta.options.voxcpmLabel',
      descKey: 'engineMeta.options.voxcpmDesc',
      badge: 'ZERO-SHOT',
      keywords: ['voxcpm', 'cloning', 'dubbing'],
    },
  ];
  for (const rt of aiRuntimes) {
    if (!isPluginDisabled(rt.value)) {
      localOptions.push({
        value: rt.value,
        label: t(rt.labelKey),
        description: t(rt.descKey),
        badge: rt.badge,
        badgeType: 'neural',
        iconId: rt.value,
        keywords: rt.keywords,
        readiness: createReadiness('ready', t('engineMeta.readiness.modelCenterRuntime')),
      });
    }
  }

  const cloudOptions: SearchableSelectGroup['options'][number][] = [];

  // 3c. Gemini TTS Cloud
  if (!isPluginDisabled('gemini-tts') && (!hideUnready || Boolean(geminiApiKey?.trim()))) {
    cloudOptions.push({
      value: 'gemini-tts',
      label: t('engineMeta.options.geminiTtsLabel'),
      description: t('engineMeta.options.geminiTtsDesc'),
      badge: 'GEMINI AI',
      badgeType: 'api',
      iconId: 'gemini',
      keywords: ['gemini', 'gemini-tts', 'google', 'cloud', 'tts', 'dubbing'],
      readiness: geminiApiKey?.trim()
        ? createReadiness('ready', t('engineMeta.readiness.geminiConfigured'))
        : createReadiness('needs_config', t('engineMeta.readiness.geminiKeyRequired')),
    });
  }

  // 4. OpenAI TTS Cloud
  const isOpenAiReady = !isPluginDisabled('openai') && (!hideUnready || Boolean(openaiApiKey?.trim()));
  if (isOpenAiReady) {
    cloudOptions.push({
      value: 'openai',
      label: 'OpenAI TTS Cloud',
      description: t('engineMeta.options.openaiTtsDesc'),
      badge: isOpenAiDll ? '.DLL' : t('engineBadges.cloudApi'),
      badgeType: isOpenAiDll ? 'dll' : 'api',
      badges: [
        { text: isOpenAiDll ? '.DLL' : t('engineBadges.cloudApi'), type: isOpenAiDll ? 'dll' : 'api' },
        { text: t('engineBadges.needsApiKey'), type: 'api' },
      ],
      iconId: 'openai',
      keywords: ['openai', 'openai_tts', 'chatgpt', 'cloud', 'tts-1', 'chmura', 'api', 'ai', 'lektor'],
      readiness: openaiApiKey?.trim()
        ? createReadiness('ready', t('engineMeta.readiness.openaiConfigured'))
        : createReadiness('needs_config', t('engineMeta.readiness.openaiOrOllamaRequired')),
    });
  }

  // 5. Custom HTTP Endpoint
  if (!isPluginDisabled('custom_http')) {
    cloudOptions.push({
      value: 'custom_http',
      label: t('engineLabels.customHttpEndpoint'),
      description: t('engineMeta.options.customHttpTtsDesc'),
      badge: isCustomHttpDll ? '.DLL' : t('engineBadges.httpServer'),
      badgeType: isCustomHttpDll ? 'dll' : 'api',
      badges: [
        { text: isCustomHttpDll ? '.DLL' : t('engineBadges.httpServer'), type: isCustomHttpDll ? 'dll' : 'api' },
        { text: t('engineBadges.needsServer'), type: 'neural' },
      ],
      iconId: 'custom_http',
      keywords: ['custom', 'custom_http_tts', 'http', 'kokoro', 'ollama', 'serwer', 'local', 'api', 'ai', 'lektor'],
      readiness: createReadiness('needs_config', t('engineMeta.readiness.httpServerRequired')),
    });
  }

  const pluginOptions: SearchableSelectOption[] = buildExternalNativePluginOptions(
    externalTtsPlugins,
    {
      getDescription: () => t('engineMeta.options.nativeTtsDesc'),
      roleKeyword: 'tts',
    }
  );

  const groups: SearchableSelectGroup[] = [];

  if (localOptions.length > 0) {
    groups.push({
      label: t('engineLabels.localTtsEngines'),
      iconId: 'web_speech_tts',
      options: localOptions,
    });
  }

  if (cloudOptions.length > 0) {
    groups.push({
      label: t('engineLabels.cloudTtsEngines'),
      iconId: 'openai',
      options: cloudOptions,
    });
  }

  if (pluginOptions.length > 0) {
    groups.push({
      label: t('engineMeta.groups.nativeTtsPlugins'),
      iconId: 'plugin',
      options: pluginOptions,
    });
  }

  return groups;
}

export function groupTranslators(dynamicTranslators: DynamicExtensionInfo[] = []) {
  const webFreeDynamic: DynamicExtensionInfo[] = [];
  const apiKeyDynamic: DynamicExtensionInfo[] = [];
  const llmDynamic: DynamicExtensionInfo[] = [];

  for (const t of dynamicTranslators) {
    // Skip disabled plugins and developer boilerplate templates
    if (
      !t.enabled ||
      t.id.toLowerCase().includes('template') ||
      t.id.toLowerCase().includes('example')
    ) {
      continue;
    }
    const meta = getTranslatorMeta(t.id);
    if (meta.category === 'api_key') {
      apiKeyDynamic.push(t);
    } else if (meta.category === 'llm') {
      llmDynamic.push(t);
    } else {
      webFreeDynamic.push(t);
    }
  }

  return {
    webFreeDynamic,
    apiKeyDynamic,
    llmDynamic,
  };
}

// ---------------------------------------------------------------------------
// Plugin Execution Method (Lokalny, Klucz API, Web Scraper, AI / LLM)
// ---------------------------------------------------------------------------

export type PluginExecutionMethod = 'local' | 'api' | 'scraper' | 'llm';

export interface PluginBadge {
  text: string;
  type: 'local' | 'api' | 'scraper' | 'llm' | 'neural' | 'dll' | 'dynamic' | 'default';
  tooltip?: string;
  badgeClass?: string;
}

export interface PluginMethodMeta {
  type: PluginExecutionMethod;
  label: string;
  tooltip: string;
  badgeClass: string;
  isLocal: boolean;
  isAi: boolean;
  isCloudApi: boolean;
  isScraper: boolean;
  aiType?: 'vlm' | 'llm' | 'neural';
  badges: PluginBadge[];
}

export function getPluginExecutionMethod(
  id: string,
  category: 'ocr' | 'translator' | 'speech' | 'tts' | 'tools',
  _type?: 'native' | 'dynamic',
  extensionInfo?: DynamicExtensionInfo
): PluginMethodMeta {
  const cleanId = stripPluginPrefixes(id).toLowerCase();
  const ext =
    extensionInfo ||
    (category === 'ocr' ? getRegisteredDynamicOcr(cleanId) : getRegisteredDynamicTranslator(cleanId));

  if (ext && category === 'translator') {
    if (ext.executionType === 'llm') {
      const hasKey = Boolean(ext.configSchema?.some((f) => f.type === 'secret' || f.id.toLowerCase().includes('key')));
      return {
        type: 'llm',
        label: hasKey ? t('engineMeta.exec.llmApiLabel') : t('engineMeta.exec.llmScraperLabel'),
        tooltip: ext.description || t('engineMeta.categories.llmDesc'),
        badgeClass: 'plugin-badge-llm',
        isLocal: false,
        isAi: true,
        isCloudApi: hasKey,
        isScraper: !hasKey,
        aiType: 'llm',
        badges: [
          hasKey
            ? { text: t('engineMeta.badges.apiKey'), type: 'api', tooltip: t('engineMeta.exec.cloudApiTooltip') }
            : { text: t('engineMeta.badges.webScraper'), type: 'scraper', tooltip: t('engineMeta.exec.freeAiChatTooltip') },
          { text: t('engineMeta.badges.aiLlm'), type: 'llm', tooltip: t('engineMeta.exec.llmBadgeTooltip') },
        ],
      };
    }

    if (ext.executionType === 'api' || ext.configSchema?.some((f) => f.type === 'secret' || f.id.toLowerCase().includes('key'))) {
      return {
        type: 'api',
        label: t('engineMeta.badges.apiKey'),
        tooltip: ext.description || t('engineMeta.exec.cloudApiReqTooltip'),
        badgeClass: 'plugin-badge-api',
        isLocal: false,
        isAi: false,
        isCloudApi: true,
        isScraper: false,
        badges: [
          { text: t('engineMeta.badges.apiKey'), type: 'api', tooltip: t('engineMeta.exec.requiresApiKeyShort') },
        ],
      };
    }
  }

  // 0. Tools / Utilities (Captcha Resolver, Text Hooker)
  if (cleanId === 'captcha_resolver' || cleanId.includes('captcha')) {
    return {
      type: 'local',
      label: t('engineMeta.exec.localCdpLabel'),
      tooltip: t('engineMeta.exec.localCdpTooltip'),
      badgeClass: 'plugin-badge-local',
      isLocal: true,
      isAi: false,
      isCloudApi: false,
      isScraper: false,
      badges: [
        { text: t('engineMeta.badges.local'), type: 'local', tooltip: t('engineMeta.exec.localCdpBadge') },
        { text: t('engineMeta.badges.tool'), type: 'local', tooltip: t('engineMeta.exec.captchaBadge') },
      ],
    };
  }

  if (cleanId === 'text_hooker' || cleanId.includes('texthook') || cleanId.includes('hooker')) {
    return {
      type: 'local',
      label: t('engineMeta.exec.win32HookLabel'),
      tooltip: t('engineMeta.exec.win32HookTooltip'),
      badgeClass: 'plugin-badge-local',
      isLocal: true,
      isAi: false,
      isCloudApi: false,
      isScraper: false,
      badges: [
        { text: t('engineMeta.badges.local'), type: 'local', tooltip: t('engineMeta.exec.win32HookBadge') },
        { text: t('engineMeta.badges.tool'), type: 'local', tooltip: t('engineMeta.exec.gameHookBadge') },
      ],
    };
  }

  // 1. Mirage OCR / Cactus VLM (Vision-Language Model)
  if (cleanId.includes('mirage') || cleanId.includes('cactus')) {
    return {
      type: 'llm',
      label: t('engineMeta.exec.localVlmLabel'),
      tooltip: t('engineMeta.exec.localVlmTooltip'),
      badgeClass: 'plugin-badge-llm',
      isLocal: true,
      isAi: true,
      isCloudApi: false,
      isScraper: false,
      aiType: 'vlm',
      badges: [
        { text: t('engineMeta.badges.local'), type: 'local', tooltip: t('engineMeta.exec.offlineNoNetwork') },
        { text: t('engineMeta.badges.aiVlm'), type: 'llm', tooltip: t('engineMeta.exec.cactusVlmBadge') },
      ],
    };
  }

  // 2. LLM / AI models
  if (
    cleanId === 'custom_llm_translator' ||
    cleanId === 'custom_llm' ||
    cleanId === 'customllm' ||
    cleanId === 'hy_mt3' ||
    cleanId.includes('ollama') ||
    cleanId.includes('lmstudio')
  ) {
    return {
      type: 'llm',
      label: t('engineMeta.exec.llmHybridLabel'),
      tooltip: t('engineMeta.exec.llmHybridTooltip'),
      badgeClass: 'plugin-badge-llm',
      isLocal: true,
      isAi: true,
      isCloudApi: true,
      isScraper: false,
      aiType: 'llm',
      badges: [
        { text: t('engineMeta.badges.localOrApi'), type: 'local', tooltip: t('engineMeta.exec.ollamaOrOpenai') },
        { text: t('engineMeta.badges.aiLlm'), type: 'llm', tooltip: t('engineMeta.exec.llmBadgeTooltip') },
      ],
    };
  }

  if (
    cleanId === 'grok_translator' ||
    cleanId === 'grok_translator_plugin' ||
    cleanId === 'grok' ||
    cleanId === 'gemini' ||
    cleanId.includes('gpt') ||
    cleanId.includes('claude') ||
    cleanId.includes('chatgpt')
  ) {
    return {
      type: 'llm',
      label: t('engineMeta.exec.llmApiLabel'),
      tooltip: t('engineMeta.exec.cloudAiTooltip'),
      badgeClass: 'plugin-badge-llm',
      isLocal: false,
      isAi: true,
      isCloudApi: true,
      isScraper: false,
      aiType: 'llm',
      badges: [
        { text: t('engineMeta.badges.apiKey'), type: 'api', tooltip: t('engineMeta.exec.cloudApiTooltip') },
        { text: t('engineMeta.badges.aiLlm'), type: 'llm', tooltip: t('engineMeta.exec.llmBadgeTooltip') },
      ],
    };
  }

  // 3. OCR category
  if (category === 'ocr') {
    if (ext) {
      const hasKey = Boolean(ext.configSchema?.some((f) => f.type === 'secret' || f.id.toLowerCase().includes('key')));
      if (ext.executionType === 'api' || hasKey) {
        return {
          type: 'api',
          label: t('engineMeta.badges.apiKey'),
          tooltip: ext.description || t('engineMeta.exec.cloudApiReqTooltip'),
          badgeClass: 'plugin-badge-api',
          isLocal: false,
          isAi: false,
          isCloudApi: true,
          isScraper: false,
          badges: [
            { text: t('engineMeta.badges.apiKey'), type: 'api', tooltip: t('engineMeta.exec.cloudApiTooltip') },
          ],
        };
      }
      return {
        type: 'scraper',
        label: t('engineMeta.badges.webScraper'),
        tooltip: ext.description || t('engineMeta.exec.webScraperTooltip'),
        badgeClass: 'plugin-badge-scraper',
        isLocal: false,
        isAi: false,
        isCloudApi: false,
        isScraper: true,
        badges: [
          { text: t('engineMeta.badges.webScraper'), type: 'scraper', tooltip: t('engineMeta.exec.freeWebShort') },
        ],
      };
    }

    // Windows OneOCR (Windows 11 AI OCR)
    if (cleanId === 'one_ocr' || cleanId === 'oneocr' || cleanId === 'windows_oneocr') {
      return {
        type: 'local',
        label: t('engineMeta.exec.windowsAiLabel'),
        tooltip: t('engineMeta.exec.oneOcrTooltip'),
        badgeClass: 'plugin-badge-local',
        isLocal: true,
        isAi: true,
        isCloudApi: false,
        isScraper: false,
        aiType: 'neural',
        badges: [
          { text: t('engineMeta.badges.local'), type: 'local', tooltip: t('engineMeta.exec.offlineOnDevice') },
          { text: 'Windows 11 AI', type: 'neural', tooltip: t('engineMeta.exec.oneOcrBadge') },
        ],
      };
    }

    // PP-OCRv6, RapidOCR, PP-DocLayout-S (Neural ONNX models)
    if (
      cleanId === 'pp_ocrv6' ||
      cleanId === 'pp_ocr' ||
      cleanId === 'ppocr' ||
      cleanId === 'rapid_ocr' ||
      cleanId === 'rapid' ||
      cleanId === 'pp_doclayout' ||
      cleanId.includes('onnx')
    ) {
      return {
        type: 'local',
        label: t('engineMeta.exec.localNeuralLabel'),
        tooltip: t('engineMeta.exec.paddleOnnxTooltip'),
        badgeClass: 'plugin-badge-local',
        isLocal: true,
        isAi: true,
        isCloudApi: false,
        isScraper: false,
        aiType: 'neural',
        badges: [
          { text: t('engineMeta.badges.local'), type: 'local', tooltip: t('engineMeta.exec.offlineOnDevice') },
          { text: t('engineMeta.badges.neuralOnnx'), type: 'neural', tooltip: t('engineMeta.exec.deepOnnxBadge') },
        ],
      };
    }

    // Cloud API OCR
    if (
      cleanId === 'baidu_ocr' ||
      cleanId === 'baidu' ||
      cleanId === 'google_vision_ocr' ||
      cleanId === 'google_vision' ||
      cleanId === 'googlevision'
    ) {
      return {
        type: 'api',
        label: t('engineMeta.badges.apiKey'),
        tooltip: t('engineMeta.exec.cloudApiReqTooltip'),
        badgeClass: 'plugin-badge-api',
        isLocal: false,
        isAi: false,
        isCloudApi: true,
        isScraper: false,
        badges: [
          { text: t('engineMeta.badges.apiKey'), type: 'api', tooltip: t('engineMeta.exec.cloudApiTooltip') },
        ],
      };
    }

    // Web scrapers / free proxy web endpoints
    if (
      cleanId === 'google_vision_free' ||
      cleanId === 'google_free' ||
      cleanId.includes('free') ||
      cleanId.includes('proxy')
    ) {
      return {
        type: 'scraper',
        label: t('engineMeta.badges.webScraper'),
        tooltip: t('engineMeta.exec.webScraperTooltip'),
        badgeClass: 'plugin-badge-scraper',
        isLocal: false,
        isAi: false,
        isCloudApi: false,
        isScraper: true,
        badges: [
          { text: t('engineMeta.badges.webScraper'), type: 'scraper', tooltip: t('engineMeta.exec.freeWebShort') },
        ],
      };
    }

    // Default for OCR plugins (windows_ocr, tesseract_ocr, capture2text_ocr, text_hooker, etc.)
    const isWindows = cleanId.includes('windows') || cleanId.includes('win_ocr') || cleanId.includes('winocr');
    const isExe = cleanId.includes('tesseract') || cleanId.includes('capture2text');
    return {
      type: 'local',
      label: t('engineMeta.badges.local'),
      tooltip: t('engineMeta.exec.localOcrTooltip'),
      badgeClass: 'plugin-badge-local',
      isLocal: true,
      isAi: false,
      isCloudApi: false,
      isScraper: false,
      badges: [
        { text: t('engineMeta.badges.local'), type: 'local', tooltip: t('engineMeta.exec.offlineOnDevice') },
        ...(isWindows ? [{ text: 'WinRT', type: 'default' as const, tooltip: t('engineMeta.exec.winrtBadge') }] : []),
        ...(isExe ? [{ text: t('engineMeta.badges.exeFile'), type: 'default' as const, tooltip: t('engineMeta.exec.exeBadge') }] : []),
      ],
    };
  }

  // 4. Translator category
  if (category === 'translator') {
    // API key translators
    if (
      cleanId === 'deepl_translator' ||
      cleanId === 'deepl' ||
      cleanId.includes('api_key')
    ) {
      return {
        type: 'api',
        label: t('engineMeta.badges.apiKey'),
        tooltip: t('engineMeta.exec.cloudApiReqTooltip'),
        badgeClass: 'plugin-badge-api',
        isLocal: false,
        isAi: false,
        isCloudApi: true,
        isScraper: false,
        badges: [
          { text: t('engineMeta.badges.apiKey'), type: 'api', tooltip: t('engineMeta.exec.requiresApiKeyShort') },
        ],
      };
    }

    // Local templates, offline neural translation
    if (
      cleanId.includes('opus') ||
      cleanId.includes('marian') ||
      cleanId.includes('bergamot') ||
      cleanId === 'echo_translator' ||
      cleanId === 'example-template' ||
      cleanId.includes('template') ||
      cleanId.includes('mock')
    ) {
      const isNeural = cleanId.includes('opus') || cleanId.includes('marian');
      return {
        type: 'local',
        label: isNeural ? t('engineMeta.exec.localNeuralLabel') : t('engineMeta.badges.local'),
        tooltip: isNeural
          ? t('engineMeta.exec.marianTooltip')
          : t('engineMeta.exec.templateTooltip'),
        badgeClass: 'plugin-badge-local',
        isLocal: true,
        isAi: isNeural,
        isCloudApi: false,
        isScraper: false,
        aiType: isNeural ? 'neural' : undefined,
        badges: [
          { text: t('engineMeta.badges.local'), type: 'local', tooltip: t('engineMeta.exec.offlineShort') },
          ...(isNeural ? [{ text: t('engineMeta.badges.neural'), type: 'neural' as const, tooltip: 'Helsinki-NLP Marian' }] : []),
        ],
      };
    }

    // All dynamic scrapers and google_free_translator are Web Scrapers
    return {
      type: 'scraper',
      label: t('engineMeta.badges.webScraper'),
      tooltip: t('engineMeta.exec.webScraperTooltip'),
      badgeClass: 'plugin-badge-scraper',
      isLocal: false,
      isAi: false,
      isCloudApi: false,
      isScraper: true,
      badges: [
        { text: t('engineMeta.badges.webScraper'), type: 'scraper', tooltip: t('engineMeta.exec.freeWebShort') },
      ],
    };
  }

  // 5. Speech STT category
  if (category === 'speech') {
    if (
      cleanId.includes('whistle') ||
      cleanId.includes('edge') ||
      cleanId.includes('local') ||
      cleanId.includes('offline') ||
      cleanId.includes('device')
    ) {
      return {
        type: 'local',
        label: t('engineMeta.exec.localWhisperLabel'),
        tooltip: t('engineMeta.exec.localWhisperTooltip'),
        badgeClass: 'plugin-badge-local',
        isLocal: true,
        isAi: true,
        isCloudApi: false,
        isScraper: false,
        aiType: 'neural',
        badges: [
          { text: t('engineMeta.badges.local'), type: 'local', tooltip: t('engineMeta.exec.offlineOnDevice') },
          { text: 'AI Whisper', type: 'neural', tooltip: t('engineMeta.exec.whisperBadge') },
        ],
      };
    }

    // groq_whisper, openai_whisper, custom_whisper require cloud API endpoint / key
    return {
      type: 'api',
      label: t('engineMeta.exec.cloudWhisperLabel'),
      tooltip: t('engineMeta.exec.cloudWhisperTooltip'),
      badgeClass: 'plugin-badge-api',
      isLocal: false,
      isAi: true,
      isCloudApi: true,
      isScraper: false,
      aiType: 'neural',
      badges: [
        { text: t('engineMeta.badges.apiKey'), type: 'api', tooltip: t('engineMeta.exec.cloudApiTooltip') },
        { text: 'AI Whisper', type: 'llm', tooltip: t('engineMeta.exec.whisperCloudBadge') },
      ],
    };
  }

  // 6. TTS category
  if (category === 'tts') {
    if (
      cleanId === 'openai' ||
      cleanId.includes('openai') ||
      cleanId.includes('elevenlabs')
    ) {
      return {
        type: 'api',
        label: t('engineMeta.exec.cloudTtsLabel'),
        tooltip: t('engineMeta.exec.cloudTtsTooltip'),
        badgeClass: 'plugin-badge-api',
        isLocal: false,
        isAi: true,
        isCloudApi: true,
        isScraper: false,
        aiType: 'llm',
        badges: [
          { text: t('engineMeta.badges.apiKey'), type: 'api', tooltip: t('engineMeta.exec.cloudApiTooltip') },
          { text: 'AI Speech', type: 'llm', tooltip: t('engineMeta.exec.openaiTtsBadge') },
        ],
      };
    }

    if (cleanId === 'piper_tts' || cleanId === 'piper') {
      return {
        type: 'local',
        label: t('engineMeta.exec.localVitsLabel'),
        tooltip: t('engineMeta.exec.localVitsTooltip'),
        badgeClass: 'plugin-badge-local',
        isLocal: true,
        isAi: true,
        isCloudApi: false,
        isScraper: false,
        aiType: 'neural',
        badges: [
          { text: t('engineMeta.badges.local'), type: 'local', tooltip: t('engineMeta.exec.offlineShort') },
          { text: t('engineMeta.badges.neuralVits'), type: 'neural', tooltip: t('engineMeta.exec.vitsBadge') },
        ],
      };
    }

    if (cleanId === 'pocket_tts' || cleanId === 'pocket' || cleanId.includes('kyutai')) {
      return {
        type: 'local',
        label: t('engineMeta.exec.localKyutaiLabel'),
        tooltip: t('engineMeta.exec.localKyutaiTooltip'),
        badgeClass: 'plugin-badge-local',
        isLocal: true,
        isAi: true,
        isCloudApi: false,
        isScraper: false,
        aiType: 'neural',
        badges: [
          { text: t('engineMeta.badges.local'), type: 'local', tooltip: t('engineMeta.exec.offlineShort') },
          { text: t('engineMeta.badges.neuralKyutai'), type: 'neural', tooltip: t('engineMeta.exec.kyutaiBadge') },
        ],
      };
    }

    if (cleanId === 'custom_http' || cleanId.includes('kokoro')) {
      return {
        type: 'api',
        label: t('engineMeta.exec.httpKokoroLabel'),
        tooltip: t('engineMeta.exec.httpKokoroTooltip'),
        badgeClass: 'plugin-badge-api',
        isLocal: true,
        isAi: true,
        isCloudApi: true,
        isScraper: false,
        aiType: 'neural',
        badges: [
          { text: t('engineMeta.badges.httpServer'), type: 'api', tooltip: t('engineMeta.exec.httpServerBadge') },
          { text: 'AI Kokoro', type: 'neural', tooltip: t('engineMeta.exec.kokoroBadge') },
        ],
      };
    }

    // web_speech fallback
    return {
      type: 'local',
      label: t('engineMeta.exec.localBuiltinLabel'),
      tooltip: t('engineMeta.exec.localBuiltinTooltip'),
      badgeClass: 'plugin-badge-local',
      isLocal: true,
      isAi: false,
      isCloudApi: false,
      isScraper: false,
      badges: [
        { text: t('engineMeta.badges.local'), type: 'local', tooltip: t('engineMeta.exec.offlineOnDevice') },
        { text: t('engineMeta.badges.system'), type: 'default', tooltip: t('engineMeta.exec.systemWindowsBadge') },
      ],
    };
  }

  return {
    type: 'local',
    label: t('engineMeta.badges.local'),
    tooltip: t('engineMeta.exec.localModuleTooltip'),
    badgeClass: 'plugin-badge-local',
    isLocal: true,
    isAi: false,
    isCloudApi: false,
    isScraper: false,
    badges: [{ text: t('engineMeta.badges.local'), type: 'local' }],
  };
}

export interface BuildLlmPresetGroupsOptions {
  includeCustom?: boolean;
  locale?: string;
}

export function buildLlmPresetSelectGroups(
  options: BuildLlmPresetGroupsOptions = {}
): SearchableSelectGroup[] {
  const { includeCustom = true } = options;

  const groups: SearchableSelectGroup[] = [
    {
      label: t('engineMeta.groups.cloudLlmProviders'),
      iconId: 'openai',
      options: [
        {
          value: 'openai',
          label: t('engineMeta.options.llmOpenaiLabel'),
          description: t('engineMeta.options.llmOpenaiDesc'),
          badge: t('engineBadges.cloudApi'),
          badgeType: 'api',
          badges: [
            { text: 'API KEY', type: 'api' },
            { text: 'GPT-4o', type: 'ai' },
          ],
          iconId: 'openai',
          keywords: ['openai', 'chatgpt', 'gpt', 'gpt-4o', 'gpt-4o-mini', 'cloud', 'chmura', 'api'],
        },
        {
          value: 'groq',
          label: t('engineMeta.options.llmGroqLabel'),
          description: t('engineMeta.options.llmGroqDesc'),
          badge: t('engineBadges.ultraFast'),
          badgeType: 'neural',
          badges: [
            { text: t('engineBadges.ultraFast'), type: 'neural' },
            { text: 'LPU CHIP', type: 'api' },
          ],
          iconId: 'groq',
          keywords: ['groq', 'lpu', 'fast', 'szybki', 'llama', 'whisper', 'chmura', 'api'],
        },
        {
          value: 'deepseek',
          label: t('engineMeta.options.llmDeepseekLabel'),
          description: t('engineMeta.options.llmDeepseekDesc'),
          badge: t('engineMeta.badges.economical'),
          badgeType: 'free',
          badges: [
            { text: t('engineMeta.badges.economical'), type: 'free' },
            { text: 'R1 / V3', type: 'ai' },
          ],
          iconId: 'deepseek',
          keywords: ['deepseek', 'r1', 'v3', 'tani', 'ekonomiczny', 'reasoning', 'chmura', 'api'],
        },
        {
          value: 'openrouter',
          label: t('engineMeta.options.llmOpenrouterLabel'),
          description: t('engineMeta.options.llmOpenrouterDesc'),
          badge: t('engineMeta.badges.aggregator'),
          badgeType: 'api',
          badges: [
            { text: t('engineMeta.badges.aggregator'), type: 'api' },
            { text: 'CLAUDE / GEMINI', type: 'ai' },
          ],
          iconId: 'openrouter',
          keywords: ['openrouter', 'agregator', 'claude', 'gemini', 'anthropic', 'mistral', 'chmura', 'api'],
        },
      ],
    },
    {
      label: t('engineLabels.localAiEngines'),
      iconId: 'ollama',
      options: [
        {
          value: 'ollama',
          label: t('engineMeta.options.llmOllamaLabel'),
          description: t('engineMeta.options.llmOllamaDesc'),
          badge: 'OFFLINE',
          badgeType: 'offline',
          badges: [
            { text: 'OFFLINE', type: 'offline' },
            { text: t('engineBadges.fullPrivacy'), type: 'free' },
          ],
          iconId: 'ollama',
          keywords: ['ollama', 'lokalny', 'offline', 'llama', 'qwen', 'localhost', '11434', 'prywatny'],
        },
        {
          value: 'lm_studio',
          label: t('engineMeta.options.llmLmStudioLabel'),
          description: t('engineMeta.options.llmLmStudioDesc'),
          badge: 'OFFLINE',
          badgeType: 'offline',
          badges: [
            { text: 'OFFLINE', type: 'offline' },
            { text: 'GGUF / GPU', type: 'default' },
          ],
          iconId: 'lm_studio',
          keywords: ['lm_studio', 'lmstudio', 'lokalny', 'offline', 'gguf', 'gpu', 'localhost', '1234'],
        },
      ],
    },
  ];

  if (includeCustom) {
    groups.push({
      label: t('engineLabels.customEndpointGroup'),
      iconId: 'tools',
      options: [
        {
          value: 'custom',
          label: t('engineLabels.customEndpointOption'),
          description: t('engineMeta.options.llmCustomDesc'),
          badge: 'CUSTOM',
          badgeType: 'default',
          badges: [
            { text: 'CUSTOM', type: 'default' },
            { text: 'OPENAI COMPAT', type: 'neural' },
          ],
          iconId: 'tools',
          keywords: ['custom', 'wlasny', 'reczna', 'endpoint', 'vllm', 'localai', 'litellm', 'proxy'],
        },
      ],
    });
  }

  return groups;
}
