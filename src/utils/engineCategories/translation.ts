import type { DynamicExtensionInfo, NativePluginInfo } from '../../types/index.ts';
import type { SearchableSelectGroup } from '../../components/common/SearchableSelect.tsx';
import { getTranslatorInfo, getRegisteredDynamicTranslator } from '../translatorDetails.ts';
import { stripPluginPrefixes } from '../pluginSchemas.ts';
import {
  BUILTIN_TRANSLATOR_IDS,
  buildExternalNativePluginOptions,
  createPluginDisabledChecker,
  createReadiness,
  engineT as t,
  filterExternalNativePlugins,
  hasNativePlugin,
  isLocalLlmEndpoint,
  isTranslationProviderReady,
  type EngineCategoryMeta,
  type TranslationReadinessOptions,
} from './shared.ts';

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
          readiness: createReadiness(
            'ready',
            t('engineMeta.readiness.quickjsReady', { version: item.version })
          ),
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
            badges: [{ text: 'API KEY', type: 'api' as const }],
            iconId: item.id,
            keywords: ['api', item.id, item.name],
            infoData: getTranslatorInfo(item.id, item),
            readiness: createReadiness(
              'needs_config',
              t('engineMeta.readiness.apiKeyRequiredFor', { name: item.name })
            ),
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
                  {
                    text: isCustomLlmDll ? '.DLL' : t('engineMeta.badges.localOrApi'),
                    type: isCustomLlmDll ? 'dll' : 'offline',
                  },
                  { text: t('engineBadges.needsModel'), type: 'ai' },
                ],
                iconId: 'custom_llm',
                keywords: ['ollama', 'openai', 'llm', 'chatgpt', 'offline', 'lm studio', 'ai'],
                infoData: getTranslatorInfo('CustomLLM'),
                readiness:
                  isLocalLlm || Boolean(openaiApiKey?.trim())
                    ? createReadiness(
                        'ready',
                        isLocalLlm
                          ? t('engineMeta.readiness.localLlmActive')
                          : t('engineMeta.readiness.openaiConfigured')
                      )
                    : createReadiness(
                        'needs_config',
                        t('engineMeta.readiness.openaiOrOllamaRequired')
                      ),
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
          readiness: createReadiness(
            'needs_model',
            t('engineMeta.readiness.llmModelVersion', { version: item.version })
          ),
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

// ---------------------------------------------------------------------------
// Translator Engines Categorization
// ---------------------------------------------------------------------------

const API_KEY_TRANSLATORS = new Set(['deepl', 'grok']);

const LLM_TRANSLATORS = new Set(['customllm', 'custom_llm', 'multi']);

export function getTranslatorMeta(
  id: string,
  extensionInfo?: DynamicExtensionInfo
): EngineCategoryMeta {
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

export function getTranslatorDisplayName(
  id: string,
  extensionInfo?: DynamicExtensionInfo
): string {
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

export function groupTranslators(dynamicTranslators: DynamicExtensionInfo[] = []) {
  const webFreeDynamic: DynamicExtensionInfo[] = [];
  const apiKeyDynamic: DynamicExtensionInfo[] = [];
  const llmDynamic: DynamicExtensionInfo[] = [];

  for (const tItem of dynamicTranslators) {
    // Skip disabled plugins and developer boilerplate templates
    if (
      !tItem.enabled ||
      tItem.id.toLowerCase().includes('template') ||
      tItem.id.toLowerCase().includes('example')
    ) {
      continue;
    }
    const meta = getTranslatorMeta(tItem.id);
    if (meta.category === 'api_key') {
      apiKeyDynamic.push(tItem);
    } else if (meta.category === 'llm') {
      llmDynamic.push(tItem);
    } else {
      webFreeDynamic.push(tItem);
    }
  }

  return {
    webFreeDynamic,
    apiKeyDynamic,
    llmDynamic,
  };
}
