import type { DynamicExtensionInfo, NativePluginInfo } from '../types';
import type { SearchableSelectGroup, SearchableSelectOption } from '../components/common/SearchableSelect';
import { getTranslatorInfo, getRegisteredDynamicTranslator, getRegisteredDynamicOcr } from './translatorDetails.ts';
import { stripPluginPrefixes } from './pluginSchemas.ts';

export const cleanPluginName = (name: string): string =>
  name.replace(/\s*\(\.(dll|rs)\)\s*/gi, '').trim();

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
      return { status, dotColor: 'bg-emerald-500', title: title || 'Gotowy do użycia' };
    case 'needs_config':
      return { status, dotColor: 'bg-amber-400', title: title || 'Wymaga konfiguracji klucza lub ścieżki' };
    case 'needs_model':
      return { status, dotColor: 'bg-sky-400', title: title || 'Wymaga pobrania modelu AI' };
    case 'disabled':
      return { status, dotColor: 'bg-zinc-500', title: title || 'Wyłączony' };
  }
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

  const isPluginDisabled = (id: string) =>
    disabledPlugins.includes(id) || disabledPlugins.includes(`${id}_translator`);

  const isGoogleDll = nativePlugins.some((p) => p.id === 'google_free_translator');
  const isDeeplDll = nativePlugins.some((p) => p.id === 'deepl_translator');
  const isCustomLlmDll = nativePlugins.some((p) => p.id === 'custom_llm_translator');
  const isGrokDll = nativePlugins.some((p) => p.id.startsWith('grok_translator'));

  const externalPlugins = nativePlugins.filter(
    (p) => p.has_translator && !BUILTIN_TRANSLATOR_IDS.has(p.id) && !isPluginDisabled(p.id)
  );

  const { webFreeDynamic, apiKeyDynamic, llmDynamic } = groupTranslators(
    dynamicTranslators.filter((d) => d.enabled && !isPluginDisabled(d.id))
  );

  const isDeeplReady = !isPluginDisabled('deepl_translator') && (!hideUnready || Boolean(deeplApiKey?.trim()));
  const isGrokReady = !isPluginDisabled('grok_translator') && !isPluginDisabled('grok_translator_plugin') && !hideUnready;
  const isLocalLlm = Boolean(
    openaiApiUrl &&
      (openaiApiUrl.includes('localhost') ||
        openaiApiUrl.includes('127.0.0.1') ||
        openaiApiUrl.includes('11434') ||
        openaiApiUrl.includes('1234'))
  );
  const isCustomLlmReady = !isPluginDisabled('custom_llm_translator') && (!hideUnready || isLocalLlm || Boolean(openaiApiKey?.trim()));
  const isGrokWebReady = !isPluginDisabled('grok_translator') && !isPluginDisabled('grok_translator_plugin');
  const isGoogleFreeReady = !isPluginDisabled('google_free_translator');

  const groups: SearchableSelectGroup[] = [];

  if (includeDisabledOption) {
    groups.push({
      label: 'Inne Opcje',
      iconId: 'disabled',
      options: [
        {
          value: 'Disabled',
          label: 'Wyłączone (Tylko OCR)',
          description: 'Wyłącza automatyczne tłumaczenie tekstu',
          badge: 'WYŁĄCZONE',
          badgeType: 'default' as const,
          iconId: 'disabled',
          keywords: ['disabled', 'wylaczone', 'wyłączone', 'ocr only', 'brak', 'none', 'off', 'tylko ocr'],
          infoData: getTranslatorInfo('Disabled'),
          readiness: createReadiness('disabled', 'Tłumaczenie wyłączone'),
        },
      ],
    });
  }

  groups.push(
    {
      label: 'Darmowe Silniki Web (Bez Klucza API)',
      iconId: 'google',
      options: [
        ...(isGoogleFreeReady
          ? [
              {
                value: 'GoogleFree',
                label: 'Google Translate',
                description: 'Szybki i darmowy endpoint webowy bez wymaganego klucza API',
                badge: isGoogleDll ? '.DLL' : 'DARMOWY',
                badgeType: isGoogleDll ? ('dll' as const) : ('free' as const),
                badges: [
                  { text: isGoogleDll ? '.DLL' : 'WEB FREE', type: isGoogleDll ? 'dll' : 'free' },
                  { text: 'DZIAŁA OD RAZU', type: 'free' },
                ],
                iconId: 'google',
                keywords: ['google', 'translate', 'free', 'szybki', 'darmowy'],
                infoData: getTranslatorInfo('GoogleFree'),
                readiness: createReadiness('ready', 'Działa od razu bez klucza'),
              },
            ]
          : []),
        ...webFreeDynamic.map((t) => ({
          value: t.id,
          label: t.name,
          description: `Skrypt QuickJS v${t.version}`,
          badge: `JS v${t.version}`,
          badgeType: 'dynamic' as const,
          badges: [
            { text: `JS v${t.version}`, type: 'dynamic' as const },
            { text: 'WEB SCRAPER', type: 'free' as const },
          ],
          iconId: t.id,
          keywords: ['js', 'quickjs', t.id, t.name],
          infoData: getTranslatorInfo(t.id, t),
          readiness: createReadiness('ready', `Skrypt QuickJS v${t.version} gotowy`),
        })),
      ],
    },
    {
      label: 'Oficjalne API (Wymaga Własnego Klucza)',
      iconId: 'deepl',
      options: [
        ...(isDeeplReady
          ? [
              {
                value: 'DeepL',
                label: 'DeepL API',
                description: 'Wysoka wierność tłumaczeń kontekstowych (wymaga klucza DeepL)',
                badge: isDeeplDll ? '.DLL' : 'API KEY',
                badgeType: isDeeplDll ? ('dll' as const) : ('api' as const),
                badges: [
                  { text: isDeeplDll ? '.DLL' : 'API KEY', type: isDeeplDll ? 'dll' : 'api' },
                  { text: 'WYMAGA API KEY', type: 'api' },
                ],
                iconId: 'deepl',
                keywords: ['deepl', 'api', 'tlumacz', 'pro'],
                infoData: getTranslatorInfo('DeepL'),
                readiness: deeplApiKey?.trim()
                  ? createReadiness('ready', 'Klucz DeepL API skonfigurowany')
                  : createReadiness('needs_config', 'Wymaga klucza DeepL API'),
              },
            ]
          : []),
        ...(isGrokReady
          ? [
              {
                value: 'Grok',
                label: 'Grok API (x.ai)',
                description: 'Zaawansowany model językowy x.ai',
                badge: isGrokDll ? '.DLL' : 'API KEY',
                badgeType: isGrokDll ? ('dll' as const) : ('api' as const),
                badges: [
                  { text: isGrokDll ? '.DLL' : 'API KEY', type: isGrokDll ? 'dll' : 'api' },
                  { text: 'AI / LLM', type: 'ai' },
                ],
                iconId: 'groq',
                keywords: ['grok', 'xai', 'api', 'llm', 'ai'],
                infoData: getTranslatorInfo('Grok'),
                readiness: createReadiness('needs_config', 'Wymaga klucza Grok API'),
              },
            ]
          : []),
        ...apiKeyDynamic
          .filter(() => !hideUnready)
          .map((t) => ({
            value: t.id,
            label: t.name,
            description: `Zewnętrzne API v${t.version}`,
            badge: 'API KEY',
            badgeType: 'api' as const,
            badges: [
              { text: 'API KEY', type: 'api' as const },
            ],
            iconId: t.id,
            keywords: ['api', t.id, t.name],
            infoData: getTranslatorInfo(t.id, t),
            readiness: createReadiness('needs_config', `Wymaga konfiguracji klucza API (${t.name})`),
          })),
      ],
    },
    {
      label: 'Sztuczna Inteligencja (LLM & Offline)',
      iconId: 'custom_llm',
      options: [
        ...(isGrokWebReady
          ? [
              {
                value: 'GrokWeb',
                label: 'Grok Web (Darmowy Browser CDP)',
                description: 'Automatyzacja Grok.com przez przeglądarkę bez opłat i bez klucza API',
                badge: 'WEB CDP',
                badgeType: 'dynamic' as const,
                badges: [
                  { text: 'WEB CDP', type: 'free' },
                  { text: 'AI / LLM', type: 'ai' },
                ],
                iconId: 'groq',
                keywords: ['grok', 'web', 'browser', 'darmowy', 'free', 'cdp', 'chrome', 'edge', 'ai', 'llm'],
                infoData: getTranslatorInfo('GrokWeb'),
                readiness: createReadiness('ready', 'Darmowy CDP w przeglądarce'),
              },
            ]
          : []),
        ...(isCustomLlmReady
          ? [
              {
                value: 'CustomLLM',
                label: 'OpenAI & Custom LLM',
                description: 'Ollama, LM Studio (100% Offline) oraz chmura OpenAI/Claude',
                badge: isCustomLlmDll ? '.DLL' : 'AI / LLM',
                badgeType: isCustomLlmDll ? ('dll' as const) : ('offline' as const),
                badges: [
                  { text: isCustomLlmDll ? '.DLL' : 'LOKALNY / API', type: isCustomLlmDll ? 'dll' : 'offline' },
                  { text: 'WYMAGA MODELU', type: 'ai' },
                ],
                iconId: 'custom_llm',
                keywords: ['ollama', 'openai', 'llm', 'chatgpt', 'offline', 'lm studio', 'ai'],
                infoData: getTranslatorInfo('CustomLLM'),
                readiness: isLocalLlm || Boolean(openaiApiKey?.trim())
                  ? createReadiness('ready', isLocalLlm ? 'Lokalny serwer LLM aktywny' : 'Klucz OpenAI API skonfigurowany')
                  : createReadiness('needs_config', 'Wymaga klucza API lub serwera Ollama'),
              },
            ]
          : []),
        {
          value: 'Multi',
          label: 'Multi-Translators Pool',
          description: 'Pula agregująca z automatycznym fallbackiem',
          badge: 'POOL',
          badgeType: 'default' as const,
          badges: [
            { text: 'PULA', type: 'default' },
            { text: 'FALLBACK', type: 'default' },
          ],
          iconId: 'multi',
          keywords: ['multi', 'pool', 'fallback', 'agregator'],
          infoData: getTranslatorInfo('Multi'),
          readiness: createReadiness('ready', 'Pula agregująca z fallbackiem'),
        },
        ...llmDynamic.map((t) => ({
          value: t.id,
          label: t.name,
          description: `Model LLM v${t.version}`,
          badge: `AI v${t.version}`,
          badgeType: 'dynamic' as const,
          iconId: t.id,
          keywords: ['llm', 'ai', t.id, t.name],
          infoData: getTranslatorInfo(t.id, t),
          readiness: createReadiness('needs_model', `Model LLM v${t.version}`),
        })),
      ],
    }
  );

  if (externalPlugins.length > 0) {
    groups.push({
      label: 'Zewnętrzne Wtyczki C-ABI (.dll)',
      iconId: 'plugin',
      options: externalPlugins.map((p) => ({
        value: `plugin:${p.id}`,
        label: cleanPluginName(p.name),
        description: 'Zewnętrzny moduł tłumaczący C-ABI (.dll)',
        badge: '.DLL',
        badgeType: 'dll' as const,
        iconId: 'plugin',
        keywords: ['plugin', 'dll', p.id, p.name],
        infoData: getTranslatorInfo(`plugin:${p.id}`),
        readiness: createReadiness('ready', `Natywna wtyczka .DLL (${cleanPluginName(p.name)})`),
      })),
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
  const cleanId = id.trim().toLowerCase().replace(/^dynamic:/, '').replace(/^plugin:/, '');
  const ext = extensionInfo || getRegisteredDynamicTranslator(cleanId);

  if (cleanId === 'disabled') {
    return {
      category: 'disabled',
      categoryLabel: 'Wyłączone',
      badgeLabel: 'Wyłączone',
      badgeClass: 'calm',
      description: 'Tłumaczenie wyłączone (tylko OCR)',
    };
  }

  if (cleanId.includes('opus') || cleanId.includes('marian')) {
    return {
      category: 'offline',
      categoryLabel: 'Model On-Device (100% Offline / OPUS-MT)',
      badgeLabel: '100% Offline',
      badgeClass: 'new',
      description: 'Neuronowy tłumacz offline Helsinki-NLP (Marian Transformer), zero ruchu sieciowego',
    };
  }

  if (ext) {
    if (ext.executionType === 'llm') {
      const isFree = !ext.configSchema?.some((f) => f.type === 'secret');
      return {
        category: 'llm',
        categoryLabel: 'Sztuczna Inteligencja (LLM)',
        badgeLabel: isFree ? 'Darmowe AI' : 'AI / LLM',
        badgeClass: 'working',
        description: ext.description || 'Model sztucznej inteligencji LLM',
      };
    }
    if (ext.executionType === 'api' || ext.configSchema?.some((f) => f.type === 'secret')) {
      return {
        category: 'api_key',
        categoryLabel: 'Oficjalne API (Wymaga Klucza)',
        badgeLabel: 'Klucz API',
        badgeClass: 'awaiting_permission',
        description: ext.description || 'Wymaga skonfigurowania klucza API w Ustawieniach',
      };
    }
  }

  if (LLM_TRANSLATORS.has(cleanId)) {
    if (cleanId === 'multi') {
      return {
        category: 'llm',
        categoryLabel: 'Sztuczna Inteligencja (LLM)',
        badgeLabel: 'Pula Agregator',
        badgeClass: 'working',
        description: 'Automatyczna pula translatorów z automatycznym fallbackiem',
      };
    }

    return {
      category: 'llm',
      categoryLabel: 'Sztuczna Inteligencja (LLM)',
      badgeLabel: 'AI / LLM (Offline Ollama lub Cloud)',
      badgeClass: 'working',
      description: 'Wspiera lokalne modele Ollama/LM Studio (100% Offline) oraz chmurę OpenAI/Claude',
    };
  }

  if (API_KEY_TRANSLATORS.has(cleanId)) {
    return {
      category: 'api_key',
      categoryLabel: 'Oficjalne API (Wymaga Klucza)',
      badgeLabel: 'Klucz API',
      badgeClass: 'awaiting_permission',
      description: 'Wymaga skonfigurowania klucza API w Ustawieniach',
    };
  }

  // All other built-in and dynamic scrapers are Web Free
  return {
    category: 'web_free',
    categoryLabel: 'Darmowe Web (Bez Klucza API)',
    badgeLabel: 'Web Free',
    badgeClass: 'new',
    description: 'Darmowy endpoint webowy, działa natychmiast bez rejestracji i kluczy',
  };
}

export function getTranslatorDisplayName(id: string, extensionInfo?: DynamicExtensionInfo): string {
  const cleanId = id.trim().toLowerCase().replace(/^dynamic:/, '').replace(/^plugin:/, '');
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
      return 'Wyłączone';
    default:
      return id;
  }
}

// ---------------------------------------------------------------------------
// OCR Engines Categorization
// ---------------------------------------------------------------------------

export function canonicalizeOcrId(id: string): string {
  const cleanId = stripPluginPrefixes(id).toLowerCase();
  if (cleanId.startsWith('pp_ocrv6:') || cleanId.startsWith('ppocrv6:') || cleanId.startsWith('pp_ocr:')) {
    const tier = cleanId.split(':')[1] || 'small';
    const norm = tier === 'tiny' ? 'tiny' : tier === 'medium' || tier === 'base' ? 'medium' : 'small';
    return `pp_ocrv6:${norm}`;
  }
  switch (cleanId) {
    case 'pp_ocrv6_tiny':
      return 'pp_ocrv6:tiny';
    case 'pp_ocrv6_small':
      return 'pp_ocrv6:small';
    case 'pp_ocrv6_medium':
      return 'pp_ocrv6:medium';
    case 'windows_ocr':
    case 'windows_local':
    case 'windows':
      return 'windows_ocr';
    case 'google_free':
    case 'google_vision_free':
      return 'google_free';
    case 'tesseract':
    case 'tesseract_ocr':
      return 'tesseract';
    case 'rapid_ocr':
    case 'rapid':
      return 'rapid_ocr';
    case 'baidu':
    case 'baidu_ocr':
      return 'baidu';
    case 'capture2text':
    case 'capture2text_ocr':
      return 'capture2text';
    case 'google_api':
    case 'google_vision':
    case 'google_vision_ocr':
      return 'google_vision_ocr';
    case 'mirage':
    case 'mirage_ocr':
    case 'cactus':
    case 'cactus_mirage':
      return 'mirage_ocr';
    case 'ocr_space':
    case 'ocrspace':
      return 'ocr_space';
    default:
      return cleanId;
  }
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
    case 'google_free':
      return 'Google Vision Free';
    case 'tesseract':
      return 'Tesseract';
    case 'rapid_ocr':
      return 'RapidOCR';
    case 'pp_ocrv6':
      return 'PP-OCRv6 Small (PaddlePaddle 2026)';
    case 'pp_ocrv6:tiny':
      return 'PP-OCRv6 Tiny (Ultraszybki)';
    case 'pp_ocrv6:small':
      return 'PP-OCRv6 Small (Zbalansowany)';
    case 'pp_ocrv6:medium':
      return 'PP-OCRv6 Medium (Serwerowy)';
    case 'pp_doclayout':
      return 'PP-DocLayout-S (Analiza Układu)';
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
      categoryLabel: 'Lokalne (100% Offline / Pełna Prywatność)',
      badgeLabel: 'Lokalny',
      badgeClass: 'new',
      description: 'Przetwarzanie 100% na Twoim komputerze, zero ruchu sieciowego',
    };
  }

  if (cleanId.includes('baidu') || cleanId === 'google_vision' || cleanId === 'googlevision') {
    return {
      category: 'api_key',
      categoryLabel: 'Oficjalne API w Chmurze (Wymaga Klucza)',
      badgeLabel: 'Klucz API',
      badgeClass: 'awaiting_permission',
      description: 'Wymaga konta i klucza API w chmurze',
    };
  }

  return {
    category: 'web_free',
    categoryLabel: 'Darmowe Web / Chmura (Bez Klucza)',
    badgeLabel: 'Web Free',
    badgeClass: 'working',
    description: 'Darmowy endpoint online, nie wymaga własnego klucza',
  };
}

export const BUILTIN_OCR_IDS = new Set([
  'windows_ocr',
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

  const isPluginDisabled = (id: string) =>
    disabledPlugins.includes(id) || disabledPlugins.includes(`${id}_ocr`);

  const isProbeUnavailable = (id: string) =>
    ocrAvailability[id] === false || ocrAvailability[`${id}_ocr`] === false;

  const isWindowsDll = nativePlugins.some((p) => p.id === 'windows_ocr');
  const isRapidDll = nativePlugins.some((p) => p.id === 'rapid_ocr');
  const isTessDll = nativePlugins.some((p) => p.id === 'tesseract_ocr' || p.id === 'tesseract');
  const isC2tDll = nativePlugins.some((p) => p.id === 'capture2text_ocr' || p.id === 'capture2text');
  const isGoogleDll = nativePlugins.some((p) => p.id === 'google_free' || p.id === 'google_vision_free');
  const isBaiduDll = nativePlugins.some((p) => p.id === 'baidu_ocr' || p.id === 'baidu');
  const isGVisionDll = nativePlugins.some((p) => p.id === 'google_vision_ocr' || p.id === 'google_vision');

  const externalOcrPlugins = nativePlugins.filter(
    (p) => p.has_ocr && !BUILTIN_OCR_IDS.has(p.id) && !isPluginDisabled(p.id)
  );

  const localOptions: SearchableSelectOption[] = [];

  // 1. Windows OCR
  const isWindowsReady = !isPluginDisabled('windows_ocr') && !isProbeUnavailable('windows_ocr');
  if (isWindowsReady || !hideUnready) {
    if (!isPluginDisabled('windows_ocr')) {
      localOptions.push({
        value: 'windows_ocr',
        label: 'Windows Media OCR',
        description: 'Wbudowany silnik systemowy WinRT (100% offline, natychmiastowe działanie)',
        badge: isWindowsDll ? '.DLL' : 'WBUDOWANY',
        badgeType: isWindowsDll ? 'dll' : 'offline',
        badges: [
          { text: isWindowsDll ? '.DLL' : 'WBUDOWANY', type: isWindowsDll ? 'dll' : 'offline' },
          { text: 'DZIAŁA OD RAZU', type: 'free' },
        ],
        iconId: 'windows_ocr',
        keywords: ['windows', 'winrt', 'offline', 'lokalny', 'systemowy', 'wbudowany', 'inplace'],
        readiness: isProbeUnavailable('windows_ocr')
          ? createReadiness('disabled', 'Niedostępny na tym systemie')
          : createReadiness('ready', 'Wbudowany systemowy WinRT'),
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
        description: 'PaddlePaddle 2026 (PPLCNetV4, 50 języków, czysty Rust/ONNX z inpaintingiem)',
        badge: 'LOKALNY',
        badgeType: 'offline',
        badges: [
          { text: 'LOKALNY', type: 'offline' },
          { text: 'NEURAL ONNX', type: 'neural' },
        ],
        iconId: 'pp_ocrv6',
        keywords: ['paddle', 'ppocr', 'pp_ocrv6', 'lokalny', 'offline', 'inplace', 'onnx', 'rust', 'neural', 'ai'],
        readiness: ocrAvailability['pp_ocrv6'] === false
          ? createReadiness('needs_model', 'Wymaga pobrania modelu ONNX')
          : createReadiness('ready', 'Czysty Rust/ONNX gotowy'),
      });
    }
  }

  // 3. PP-DocLayout-S
  const isPpDocReady = !isPluginDisabled('pp_doclayout');
  if (isPpDocReady || !hideUnready) {
    if (!isPluginDisabled('pp_doclayout')) {
      localOptions.push({
        value: 'pp_doclayout',
        label: 'PP-DocLayout-S (Układ i Dymki)',
        description: 'Analiza układu 4.8 MB (23 klasy struktury dokumentu, dymki komiksowe, tabele)',
        badge: 'LOKALNY',
        badgeType: 'offline',
        badges: [
          { text: 'LOKALNY', type: 'offline' },
          { text: 'AI UKŁAD', type: 'neural' },
        ],
        iconId: 'pp_doclayout',
        keywords: ['doclayout', 'layout', 'struktura', 'tabele', 'dymki', 'lokalny', 'inplace', 'ai', 'neural'],
        readiness: ocrAvailability['pp_doclayout'] === false
          ? createReadiness('needs_model', 'Wymaga pobrania modelu DocLayout')
          : createReadiness('ready', 'Model analizy układu gotowy'),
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
        description: 'Kompaktowy model wizyjny VLM Cactus (~22 MB, lokalna inferencja in-place)',
        badge: 'AI / VLM',
        badgeType: 'ai',
        badges: [
          { text: 'LOKALNY', type: 'offline' },
          { text: 'AI / VLM', type: 'ai' },
        ],
        iconId: 'mirage_ocr',
        keywords: ['mirage', 'cactus', 'vlm', 'llm', 'ai', 'model', 'lokalny', 'offline', 'inplace', 'sztuczna inteligencja'],
        readiness: ocrAvailability['mirage_ocr'] === false
          ? createReadiness('needs_model', 'Wymaga pobrania modelu Cactus VLM')
          : createReadiness('ready', 'Model VLM Cactus gotowy'),
      });
    }
  }

  // 5. RapidOCR
  const isRapidReady = !isPluginDisabled('rapid_ocr') && !isProbeUnavailable('rapid_ocr');
  if (isRapidReady || !hideUnready) {
    if (!isPluginDisabled('rapid_ocr')) {
      localOptions.push({
        value: 'rapid_ocr',
        label: 'RapidOCR (Natywny ONNX)',
        description: 'Natywny silnik ONNX (PP-OCRv6 w czystym Rust z inpaintingiem tekstu)',
        badge: isRapidDll ? '.DLL' : 'LOKALNY',
        badgeType: isRapidDll ? 'dll' : 'offline',
        badges: [
          { text: isRapidDll ? '.DLL' : 'LOKALNY', type: isRapidDll ? 'dll' : 'offline' },
          { text: 'NEURAL ONNX', type: 'neural' },
        ],
        iconId: 'rapid_ocr',
        keywords: ['rapid', 'rapidocr', 'onnx', 'rust', 'offline', 'lokalny', 'inplace', 'neural', 'ai'],
        readiness: ocrAvailability['rapid_ocr'] === false
          ? createReadiness('needs_model', 'Wymaga pobrania modeli RapidOCR')
          : createReadiness('ready', 'Natywny ONNX gotowy'),
      });
    }
  }

  // 6. Tesseract OCR
  const tessConfigured = Boolean(tesseractExePath?.trim()) && !isProbeUnavailable('tesseract');
  if (tessConfigured || !hideUnready) {
    if (!isPluginDisabled('tesseract_ocr') && !isPluginDisabled('tesseract')) {
      localOptions.push({
        value: 'tesseract',
        label: 'Tesseract OCR (Plik EXE)',
        description: tessConfigured
          ? 'Silnik open-source Tesseract OCR w nakładce HUD'
          : 'Wymaga wskazania pliku tesseract.exe w Ustawieniach',
        badge: tessConfigured ? (isTessDll ? '.DLL' : 'PLIK EXE') : 'BRAK PLIKU',
        badgeType: tessConfigured ? (isTessDll ? 'dll' : 'offline') : 'api',
        badges: [
          { text: tessConfigured ? (isTessDll ? '.DLL' : 'PLIK EXE') : 'BRAK PLIKU', type: tessConfigured ? (isTessDll ? 'dll' : 'offline') : 'api' },
          { text: 'OFFLINE', type: 'default' },
        ],
        iconId: 'tesseract',
        keywords: ['tesseract', 'tess', 'offline', 'lokalny', 'dymek', 'exe'],
        readiness: tessConfigured
          ? createReadiness('ready', 'Plik tesseract.exe skonfigurowany')
          : createReadiness('needs_config', 'Wymaga wskazania pliku tesseract.exe'),
      });
    }
  }

  // 7. Capture2Text
  const c2tConfigured = Boolean(capture2textExePath?.trim()) && !isProbeUnavailable('capture2text');
  if (c2tConfigured || !hideUnready) {
    if (!isPluginDisabled('capture2text_ocr') && !isPluginDisabled('capture2text')) {
      localOptions.push({
        value: 'capture2text',
        label: 'Capture2Text CLI (Plik EXE)',
        description: c2tConfigured
          ? 'Narzędzie konsolowe Capture2Text w nakładce HUD'
          : 'Wymaga ścieżki do Capture2Text w Ustawieniach',
        badge: c2tConfigured ? (isC2tDll ? '.DLL' : 'PLIK EXE') : 'BRAK PLIKU',
        badgeType: c2tConfigured ? (isC2tDll ? 'dll' : 'offline') : 'api',
        badges: [
          { text: c2tConfigured ? (isC2tDll ? '.DLL' : 'PLIK EXE') : 'BRAK PLIKU', type: c2tConfigured ? (isC2tDll ? 'dll' : 'offline') : 'api' },
          { text: 'OFFLINE', type: 'default' },
        ],
        iconId: 'capture2text',
        keywords: ['capture2text', 'cli', 'offline', 'lokalny', 'dymek', 'exe'],
        readiness: c2tConfigured
          ? createReadiness('ready', 'Plik capture2text.exe skonfigurowany')
          : createReadiness('needs_config', 'Wymaga wskazania Capture2Text.exe'),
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
        description: 'Szybki endpoint webowy z detekcją ramek, bez konfiguracji klucza',
        badge: isGoogleDll ? '.DLL' : 'WEB FREE',
        badgeType: isGoogleDll ? 'dll' : 'free',
        badges: [
          { text: isGoogleDll ? '.DLL' : 'WEB FREE', type: isGoogleDll ? 'dll' : 'free' },
          { text: 'DZIAŁA OD RAZU', type: 'free' },
        ],
        iconId: 'google_free',
        keywords: ['google', 'vision', 'free', 'darmowy', 'web', 'inplace', 'captcha', 'proxy'],
        readiness: createReadiness('ready', 'Darmowy endpoint webowy'),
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
      description: d.description || `Skrypt QuickJS v${d.version}`,
      badge: d.enabled ? `JS v${d.version}` : 'WYŁĄCZONY',
      badgeType: d.enabled ? 'dynamic' : 'api',
      badges: [
        { text: d.enabled ? `JS v${d.version}` : 'WYŁĄCZONY', type: d.enabled ? 'dynamic' : 'api' },
        { text: 'WEB OCR', type: 'default' },
      ],
      iconId: d.id,
      keywords: ['js', 'quickjs', d.id, d.name, 'dynamiczny'],
      readiness: createReadiness(d.enabled ? 'ready' : 'disabled', d.enabled ? `Skrypt QuickJS v${d.version} gotowy` : 'Wyłączony'),
    });
  }

  // Cloud API Key options
  const apiKeyOptions: SearchableSelectOption[] = [];

  const baiduConfigured = Boolean(baiduApiKey?.trim() && baiduSecretKey?.trim()) && !isProbeUnavailable('baidu');
  if (baiduConfigured || !hideUnready) {
    if (!isPluginDisabled('baidu_ocr') && !isPluginDisabled('baidu')) {
      apiKeyOptions.push({
        value: 'baidu',
        label: 'Baidu AIP OCR (Chmura)',
        description: baiduConfigured
          ? 'Oficjalna chmura Baidu Cloud OCR zoptymalizowana pod pismo azjatyckie'
          : 'Wymaga klucza API i Secret Key w Ustawieniach',
        badge: baiduConfigured ? (isBaiduDll ? '.DLL' : 'CHMURA API') : 'BRAK KLUCZA',
        badgeType: 'api',
        badges: [
          { text: baiduConfigured ? (isBaiduDll ? '.DLL' : 'CHMURA API') : 'BRAK KLUCZA', type: 'api' },
        ],
        iconId: 'baidu',
        keywords: ['baidu', 'api', 'chmura', 'cloud', 'chinese', 'dymek'],
        readiness: baiduConfigured
          ? createReadiness('ready', 'Klucze Baidu AIP skonfigurowane')
          : createReadiness('needs_config', 'Wymaga API Key oraz Secret Key'),
      });
    }
  }

  const gVisionConfigured = Boolean(googleVisionCredsPath?.trim()) && !isProbeUnavailable('google_vision');
  if (gVisionConfigured || !hideUnready) {
    if (!isPluginDisabled('google_vision_ocr') && !isPluginDisabled('google_vision')) {
      apiKeyOptions.push({
        value: 'google_vision_ocr',
        label: 'Google Cloud Vision API (Chmura)',
        description: gVisionConfigured
          ? 'Oficjalna chmura Google Cloud Vision z zaawansowaną detekcją bloków tekstu'
          : 'Wymaga pliku klucza Service Account JSON w Ustawieniach',
        badge: gVisionConfigured ? (isGVisionDll ? '.DLL' : 'CHMURA API') : 'BRAK KLUCZA',
        badgeType: 'api',
        badges: [
          { text: gVisionConfigured ? (isGVisionDll ? '.DLL' : 'CHMURA API') : 'BRAK KLUCZA', type: 'api' },
          { text: 'AI VISION', type: 'ai' },
        ],
        iconId: 'google_vision_ocr',
        keywords: ['google', 'vision', 'cloud', 'api', 'service_account', 'inplace', 'ai'],
        readiness: gVisionConfigured
          ? createReadiness('ready', 'Klucz Google Vision JSON skonfigurowany')
          : createReadiness('needs_config', 'Wymaga pliku Service Account JSON'),
      });
    }
  }

  // Native plugin DLLs (.DLL)
  const pluginOptions: SearchableSelectOption[] = externalOcrPlugins.map((p) => ({
    value: p.id,
    label: cleanPluginName(p.name),
    description: `Natywna wtyczka .DLL: ${p.file_name}`,
    badge: '.DLL',
    badgeType: 'dll',
    iconId: p.id,
    keywords: [p.id, p.name, 'plugin', 'ocr', 'dll'],
    readiness: createReadiness('ready', `Natywna wtyczka .DLL (${cleanPluginName(p.name)})`),
  }));

  const groups: SearchableSelectGroup[] = [];

  if (localOptions.length > 0) {
    groups.push({
      label: 'Lokalne Silniki OCR (100% Offline & Prywatność)',
      iconId: 'windows_ocr',
      options: localOptions,
    });
  }

  if (webFreeOptions.length > 0) {
    groups.push({
      label: 'Darmowe Silniki Web (Bez Klucza API)',
      iconId: 'google_free',
      options: webFreeOptions,
    });
  }

  if (apiKeyOptions.length > 0) {
    groups.push({
      label: 'Oficjalne API w Chmurze (Własny Klucz)',
      iconId: 'baidu',
      options: apiKeyOptions,
    });
  }

  if (pluginOptions.length > 0) {
    groups.push({
      label: 'Wtyczki Natywne OCR (.DLL)',
      iconId: 'plugin',
      options: pluginOptions,
    });
  }

  return groups;
}

// ---------------------------------------------------------------------------
// Speech / STT Engines Categorization
// ---------------------------------------------------------------------------

export function getSpeechMeta(id: string): EngineCategoryMeta {
  const cleanId = id.trim().toLowerCase();

  if (cleanId.includes('whistle')) {
    return {
      category: 'offline',
      categoryLabel: 'Model On-Device (100% Offline / Whistle 16.9 MB)',
      badgeLabel: '100% Offline',
      badgeClass: 'new',
      description: 'Lokalny model Whistle (16.9 MB, Cactus Compute), 4.31% WER, word timestamps, bez wysyłania audio do chmury',
    };
  }

  if (cleanId.includes('edge')) {
    return {
      category: 'offline',
      categoryLabel: 'Model On-Device (100% Offline na Dysku)',
      badgeLabel: '100% Offline',
      badgeClass: 'new',
      description: 'Lokalny model Microsoft Edge pobrany na dysk, bez opłat i bez wysyłania audio do sieci',
    };
  }

  if (cleanId.includes('chrome')) {
    return {
      category: 'offline',
      categoryLabel: 'Przeglądarkowy Mostek Web Speech',
      badgeLabel: 'Mostek Web Speech',
      badgeClass: 'working',
      description: 'Wbudowane rozpoznawanie mowy w przeglądarce Chrome (szerokie wsparcie języków)',
    };
  }

  return {
    category: 'api_key',
    categoryLabel: 'Chmurowe Modele AI (Wymaga Klucza)',
    badgeLabel: 'Groq / OpenAI Whisper',
    badgeClass: 'awaiting_permission',
    description: 'Ultra-szybka transkrypcja Whisper w chmurze (~0.3s)',
  };
}

export interface BuildSpeechGroupsOptions {
  nativePlugins?: NativePluginInfo[];
  disabledPlugins?: string[];
  groqApiKey?: string;
  openaiApiKey?: string;
  hideUnready?: boolean;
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

  const isPluginDisabled = (id: string) =>
    disabledPlugins.includes(id) || disabledPlugins.includes(`${id}_speech`);

  const isGroqDll = nativePlugins.some((p) => p.id === 'groq_whisper');
  const isOpenAiDll = nativePlugins.some((p) => p.id === 'openai_whisper');
  const isCustomWhisperDll = nativePlugins.some((p) => p.id === 'custom_whisper');

  const isGroqReady = !isPluginDisabled('groq_whisper') && (!hideUnready || Boolean(groqApiKey?.trim()));
  const isOpenAiReady = !isPluginDisabled('openai_whisper') && (!hideUnready || Boolean(openaiApiKey?.trim()));
  const isCustomWhisperReady = !isPluginDisabled('custom_whisper');

  const builtinSpeechIds = new Set(['groq_whisper', 'openai_whisper', 'custom_whisper', 'chrome_speech']);
  const externalSpeechPlugins = nativePlugins.filter(
    (p) => p.has_speech && !builtinSpeechIds.has(p.id) && !isPluginDisabled(p.id)
  );

  const cloudOptions: SearchableSelectOption[] = [];

  if (isGroqReady) {
    cloudOptions.push({
      value: 'groq_whisper',
      label: 'Groq Whisper Cloud (Super szybki)',
      description: 'Akcelerowana sprzętowo transkrypcja w chmurze LPU Groq (~0.3s opóźnienia)',
      badge: isGroqDll ? '.DLL' : 'SUPER SZYBKI',
      badgeType: isGroqDll ? ('dll' as const) : ('api' as const),
      badges: [
        { text: isGroqDll ? '.DLL' : 'CHMURA API', type: isGroqDll ? 'dll' : 'api' },
        { text: 'WYMAGA API KEY', type: 'api' },
      ],
      iconId: 'groq_whisper',
      keywords: ['groq', 'whisper', 'cloud', 'stt', 'szybki', 'chmura', 'lpu', 'ai'],
      readiness: groqApiKey?.trim()
        ? createReadiness('ready', 'Klucz Groq API skonfigurowany')
        : createReadiness('needs_config', 'Wymaga klucza Groq API'),
    });
  }

  if (isOpenAiReady) {
    cloudOptions.push({
      value: 'openai_whisper',
      label: 'OpenAI Whisper Cloud',
      description: 'Oficjalny model Whisper-large w chmurze OpenAI o najwyższej precyzji',
      badge: isOpenAiDll ? '.DLL' : 'CLOUD API',
      badgeType: isOpenAiDll ? ('dll' as const) : ('api' as const),
      badges: [
        { text: isOpenAiDll ? '.DLL' : 'CHMURA API', type: isOpenAiDll ? 'dll' : 'api' },
        { text: 'WYMAGA API KEY', type: 'api' },
      ],
      iconId: 'openai_whisper',
      keywords: ['openai', 'whisper', 'cloud', 'large', 'stt', 'chmura', 'chatgpt', 'ai'],
      readiness: openaiApiKey?.trim()
        ? createReadiness('ready', 'Klucz OpenAI API skonfigurowany')
        : createReadiness('needs_config', 'Wymaga klucza OpenAI API'),
    });
  }

  if (isCustomWhisperReady) {
    cloudOptions.push({
      value: 'custom_whisper',
      label: 'Custom Whisper API (Własny Serwer)',
      description: 'Własny serwer zgodny z API Whisper (np. Faster-Whisper, vLLM, Ollama)',
      badge: isCustomWhisperDll ? '.DLL' : 'SERWER',
      badgeType: isCustomWhisperDll ? ('dll' as const) : ('api' as const),
      badges: [
        { text: isCustomWhisperDll ? '.DLL' : 'SERWER API', type: isCustomWhisperDll ? 'dll' : 'api' },
        { text: 'WYMAGA SERWERA', type: 'neural' },
      ],
      iconId: 'custom_whisper',
      keywords: ['custom', 'whisper', 'serwer', 'local', 'ollama', 'api', 'endpoint', 'ai'],
      readiness: createReadiness('needs_config', 'Wymaga serwera Whisper API'),
    });
  }

  const localOptions: SearchableSelectOption[] = [
    {
      value: 'ChromeSpeech',
      label: 'Chrome Speech (Lokalny Chromium)',
      description: 'Wbudowany silnik mowy Chromium, bez zewnętrznych zależności i kluczy',
      badge: 'LOKALNY',
      badgeType: 'free' as const,
      badges: [
        { text: 'WBUDOWANY', type: 'offline' },
        { text: 'DZIAŁA OD RAZU', type: 'free' },
      ],
      iconId: 'ChromeSpeech',
      keywords: ['chrome', 'chromium', 'google', 'speech', 'lokalny', 'darmowy'],
      readiness: createReadiness('ready', 'Wbudowany silnik mowy Chromium'),
    },
    {
      value: 'Edge',
      label: 'Microsoft Edge On-Device (Lokalny)',
      description: 'Lokalny model Microsoft Edge działający w 100% offline na urządzeniu',
      badge: '100% OFFLINE',
      badgeType: 'offline' as const,
      badges: [
        { text: '100% OFFLINE', type: 'offline' },
        { text: 'WYMAGA PAKIETU', type: 'ai' },
      ],
      iconId: 'Edge',
      keywords: ['edge', 'microsoft', 'offline', 'ondevice', 'lokalny', 'bez sieci', 'ai'],
      readiness: createReadiness('ready', 'Lokalny pakiet Edge On-Device'),
    },
    {
      value: 'WebSpeech',
      label: 'Web Speech API (WebView2)',
      description: 'Wbudowane rozpoznawanie mowy w kontrolce systemowej WebView2',
      badge: 'WEBVIEW2',
      badgeType: 'free' as const,
      badges: [
        { text: 'WBUDOWANY', type: 'offline' },
        { text: 'DZIAŁA OD RAZU', type: 'free' },
      ],
      iconId: 'WebSpeech',
      keywords: ['webspeech', 'webview2', 'microsoft', 'w3c', 'browser', 'systemowy'],
      readiness: createReadiness('ready', 'Wbudowane rozpoznawanie WebView2'),
    },
  ];

  const pluginOptions: SearchableSelectOption[] = externalSpeechPlugins.map((p) => {
    const isWhistle = p.id.includes('whistle');
    const label = isWhistle
      ? 'Whistle Whisper STT (Lokalny 100% Offline)'
      : cleanPluginName(p.name);
    return {
      value: p.id,
      label,
      description: isWhistle
        ? 'Lokalny neuronowy model Whisper (~17.9 MB, Cactus Compute), 100% offline bez wysyłania danych do chmury'
        : 'Natywna wtyczka Speech-to-Text (.DLL C-ABI)',
      badge: isWhistle ? '100% OFFLINE' : '.DLL',
      badgeType: isWhistle ? ('offline' as const) : ('dll' as const),
      badges: isWhistle
        ? [
            { text: '.DLL', type: 'dll' as const },
            { text: '100% OFFLINE', type: 'offline' as const },
            { text: 'WHISPER AI', type: 'neural' as const },
          ]
        : undefined,
      iconId: p.id,
      keywords: isWhistle
        ? [p.id, p.name, 'whistle', 'whisper', 'stt', 'speech', 'lokalny', 'offline', 'cactus', 'ai', 'mowa']
        : [p.id, p.name, 'plugin', 'stt', 'speech', 'dll'],
      readiness: createReadiness(
        'ready',
        isWhistle ? 'Lokalny model Whisper (Whistle STT)' : `Natywna wtyczka .DLL (${cleanPluginName(p.name)})`
      ),
    };
  });

  const groups: SearchableSelectGroup[] = [];

  if (cloudOptions.length > 0) {
    groups.push({
      label: 'Chmurowe Silniki Whisper AI (Klucz API)',
      iconId: 'groq_whisper',
      options: cloudOptions,
    });
  }

  if (localOptions.length > 0) {
    groups.push({
      label: 'Lokalne & Przeglądarkowe Silniki Mowy (Bez Klucza)',
      iconId: 'ChromeSpeech',
      options: localOptions,
    });
  }

  if (pluginOptions.length > 0) {
    groups.push({
      label: 'Wtyczki Natywne Speech-to-Text (.DLL)',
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
}

export const BUILTIN_TTS_IDS = new Set([
  'web_speech',
  'piper_tts',
  'pocket_tts',
  'openai',
  'openai_tts',
  'custom_http',
  'custom_http_tts',
]);

export function buildTtsSelectGroups(
  options: BuildTtsGroupsOptions = {}
): SearchableSelectGroup[] {
  const {
    nativePlugins = [],
    disabledPlugins = [],
    openaiApiKey = '',
    hideUnready = false,
  } = options;

  const isPluginDisabled = (id: string) =>
    disabledPlugins.includes(id) || disabledPlugins.includes(`${id}_tts`);

  const isPiperDll = nativePlugins.some((p) => p.id === 'piper_tts');
  const isPocketDll = nativePlugins.some((p) => p.id === 'pocket_tts');
  const isOpenAiDll = nativePlugins.some((p) => p.id === 'openai_tts' || p.id === 'openai');
  const isCustomHttpDll = nativePlugins.some((p) => p.id === 'custom_http_tts' || p.id === 'custom_http');

  const externalTtsPlugins = nativePlugins.filter(
    (p) => p.has_tts && !BUILTIN_TTS_IDS.has(p.id) && !isPluginDisabled(p.id)
  );

  const localOptions: SearchableSelectOption[] = [];

  // 1. Web Speech API
  if (!isPluginDisabled('web_speech')) {
    localOptions.push({
      value: 'web_speech',
      label: 'Web Speech API (Wbudowany)',
      description: 'Wbudowany silnik syntezy mowy Windows i Chromium bez dodatkowych wag',
      badge: 'WBUDOWANY',
      badgeType: 'offline',
      badges: [
        { text: 'WBUDOWANY', type: 'offline' },
        { text: 'DZIAŁA OD RAZU', type: 'free' },
      ],
      iconId: 'web_speech_tts',
      keywords: ['web_speech', 'webspeech', 'systemowy', 'windows', 'chromium', 'offline', 'lektor', 'wbudowany'],
      readiness: createReadiness('ready', 'Wbudowany silnik syntezy mowy'),
    });
  }

  // 2. Piper Neural TTS
  if (!isPluginDisabled('piper_tts')) {
    localOptions.push({
      value: 'piper_tts',
      label: 'Piper Neural TTS',
      description: 'Wysokiej jakości neuronowa synteza mowy VITS ONNX (100% offline, wymaga pobrania modelu)',
      badge: isPiperDll ? '.DLL' : 'LOKALNY',
      badgeType: isPiperDll ? 'dll' : 'offline',
      badges: [
        { text: isPiperDll ? '.DLL' : 'LOKALNY', type: isPiperDll ? 'dll' : 'offline' },
        { text: 'NEURAL OFFLINE', type: 'neural' },
      ],
      iconId: 'piper_tts',
      keywords: ['piper', 'piper_tts', 'vits', 'onnx', 'neural', 'offline', 'dll', 'ai', 'lektor'],
      readiness: createReadiness('needs_model', 'Wymaga pobrania modelu głosu'),
    });
  }

  // 3. Pocket TTS
  if (!isPluginDisabled('pocket_tts')) {
    localOptions.push({
      value: 'pocket_tts',
      label: 'Pocket TTS (Kyutai Labs)',
      description: 'Ultralekki neuronowy model Kyutai Labs (18.2 MB / 6.9 MB, 100% offline, wymaga pobrania wag)',
      badge: isPocketDll ? '.DLL' : 'LOKALNY',
      badgeType: isPocketDll ? 'dll' : 'offline',
      badges: [
        { text: isPocketDll ? '.DLL' : 'LOKALNY', type: isPocketDll ? 'dll' : 'offline' },
        { text: 'NEURAL KYUTAI', type: 'neural' },
      ],
      iconId: 'pocket_tts',
      keywords: ['pocket', 'pocket_tts', 'kyutai', 'neural', 'offline', 'lekki', 'dll', 'ai', 'lektor'],
      readiness: createReadiness('needs_model', 'Wymaga pobrania wag Kyutai'),
    });
  }

  const cloudOptions: SearchableSelectOption[] = [];

  // 4. OpenAI TTS Cloud
  const isOpenAiReady = !isPluginDisabled('openai') && (!hideUnready || Boolean(openaiApiKey?.trim()));
  if (isOpenAiReady) {
    cloudOptions.push({
      value: 'openai',
      label: 'OpenAI TTS Cloud',
      description: 'Naturalnie brzmiąca synteza mowy modelami tts-1 i tts-1-hd w chmurze OpenAI',
      badge: isOpenAiDll ? '.DLL' : 'CHMURA API',
      badgeType: isOpenAiDll ? 'dll' : 'api',
      badges: [
        { text: isOpenAiDll ? '.DLL' : 'CHMURA API', type: isOpenAiDll ? 'dll' : 'api' },
        { text: 'WYMAGA API KEY', type: 'api' },
      ],
      iconId: 'openai',
      keywords: ['openai', 'openai_tts', 'chatgpt', 'cloud', 'tts-1', 'chmura', 'api', 'ai', 'lektor'],
      readiness: openaiApiKey?.trim()
        ? createReadiness('ready', 'Klucz OpenAI API skonfigurowany')
        : createReadiness('needs_config', 'Wymaga klucza OpenAI API'),
    });
  }

  // 5. Custom HTTP Endpoint
  if (!isPluginDisabled('custom_http')) {
    cloudOptions.push({
      value: 'custom_http',
      label: 'Własny endpoint HTTP (Kokoro / Ollama)',
      description: 'Wymaga uruchomionego serwera HTTP (np. Kokoro TTS na porcie 8880 lub Ollama)',
      badge: isCustomHttpDll ? '.DLL' : 'SERWER HTTP',
      badgeType: isCustomHttpDll ? 'dll' : 'api',
      badges: [
        { text: isCustomHttpDll ? '.DLL' : 'SERWER HTTP', type: isCustomHttpDll ? 'dll' : 'api' },
        { text: 'WYMAGA SERWERA', type: 'neural' },
      ],
      iconId: 'custom_http',
      keywords: ['custom', 'custom_http_tts', 'http', 'kokoro', 'ollama', 'serwer', 'local', 'api', 'ai', 'lektor'],
      readiness: createReadiness('needs_config', 'Wymaga działającego serwera HTTP'),
    });
  }

  const pluginOptions: SearchableSelectOption[] = externalTtsPlugins.map((p) => ({
    value: p.id,
    label: cleanPluginName(p.name),
    description: 'Natywna wtyczka Text-to-Speech (.DLL C-ABI)',
    badge: '.DLL',
    badgeType: 'dll' as const,
    iconId: p.id,
    keywords: [p.id, p.name, 'tts', 'plugin', 'dll'],
    readiness: createReadiness('ready', `Natywna wtyczka .DLL (${cleanPluginName(p.name)})`),
  }));

  const groups: SearchableSelectGroup[] = [];

  if (localOptions.length > 0) {
    groups.push({
      label: 'Lokalne Silniki Syntezy Mowy (100% Offline)',
      iconId: 'web_speech_tts',
      options: localOptions,
    });
  }

  if (cloudOptions.length > 0) {
    groups.push({
      label: 'Chmurowe i Serwerowe Silniki TTS (API)',
      iconId: 'openai',
      options: cloudOptions,
    });
  }

  if (pluginOptions.length > 0) {
    groups.push({
      label: 'Wtyczki Natywne Text-to-Speech (.DLL)',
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
  const cleanId = id.trim().toLowerCase().replace(/^plugin:/, '').replace(/^dynamic:/, '');
  const ext =
    extensionInfo ||
    (category === 'ocr' ? getRegisteredDynamicOcr(cleanId) : getRegisteredDynamicTranslator(cleanId));

  if (ext && category === 'translator') {
    if (ext.executionType === 'llm') {
      const hasKey = Boolean(ext.configSchema?.some((f) => f.type === 'secret' || f.id.toLowerCase().includes('key')));
      return {
        type: 'llm',
        label: hasKey ? 'AI / LLM (Klucz API)' : 'AI / LLM (Web Scraper)',
        tooltip: ext.description || 'Model sztucznej inteligencji (LLM)',
        badgeClass: 'plugin-badge-llm',
        isLocal: false,
        isAi: true,
        isCloudApi: hasKey,
        isScraper: !hasKey,
        aiType: 'llm',
        badges: [
          hasKey
            ? { text: 'Klucz API', type: 'api', tooltip: 'Oficjalne API w chmurze' }
            : { text: 'Web Scraper', type: 'scraper', tooltip: 'Darmowy czat AI bez klucza' },
          { text: 'AI / LLM', type: 'llm', tooltip: 'Duży model językowy (LLM)' },
        ],
      };
    }

    if (ext.executionType === 'api' || ext.configSchema?.some((f) => f.type === 'secret' || f.id.toLowerCase().includes('key'))) {
      return {
        type: 'api',
        label: 'Klucz API',
        tooltip: ext.description || 'Oficjalne API w chmurze (wymaga skonfigurowanego klucza API)',
        badgeClass: 'plugin-badge-api',
        isLocal: false,
        isAi: false,
        isCloudApi: true,
        isScraper: false,
        badges: [
          { text: 'Klucz API', type: 'api', tooltip: 'Wymaga klucza API' },
        ],
      };
    }
  }

  // 0. Tools / Utilities (Captcha Resolver, Text Hooker)
  if (cleanId === 'captcha_resolver' || cleanId.includes('captcha')) {
    return {
      type: 'local',
      label: 'Lokalny (CDP)',
      tooltip: 'Automatyzacja Chrome DevTools Protocol na lokalnym porcie dla Google reCAPTCHA',
      badgeClass: 'plugin-badge-local',
      isLocal: true,
      isAi: false,
      isCloudApi: false,
      isScraper: false,
      badges: [
        { text: 'Lokalny', type: 'local', tooltip: 'Lokalny proces Chromium CDP' },
        { text: 'Narzędzie', type: 'local', tooltip: 'Resolver Google reCAPTCHA' },
      ],
    };
  }

  if (cleanId === 'text_hooker' || cleanId.includes('texthook') || cleanId.includes('hooker')) {
    return {
      type: 'local',
      label: 'Lokalny (Win32 Hook)',
      tooltip: 'Bezpośredni odczyt pamięci procesów gier Win32 (Unity, Unreal, VN)',
      badgeClass: 'plugin-badge-local',
      isLocal: true,
      isAi: false,
      isCloudApi: false,
      isScraper: false,
      badges: [
        { text: 'Lokalny', type: 'local', tooltip: 'Lokalny hook Win32' },
        { text: 'Narzędzie', type: 'local', tooltip: 'Przechwytywanie tekstu z gier' },
      ],
    };
  }

  // 1. Mirage OCR / Cactus VLM (Vision-Language Model)
  if (cleanId.includes('mirage') || cleanId.includes('cactus')) {
    return {
      type: 'llm',
      label: 'Lokalny & AI (VLM)',
      tooltip: 'Kompaktowy model Vision-Language (VLM) Cactus (~22 MB), 100% lokalny offline',
      badgeClass: 'plugin-badge-llm',
      isLocal: true,
      isAi: true,
      isCloudApi: false,
      isScraper: false,
      aiType: 'vlm',
      badges: [
        { text: 'Lokalny', type: 'local', tooltip: '100% offline, brak wysyłania danych w sieć' },
        { text: 'AI / VLM', type: 'llm', tooltip: 'Multimodalny model Vision-Language Cactus' },
      ],
    };
  }

  // 2. LLM / AI models
  if (
    cleanId === 'custom_llm_translator' ||
    cleanId === 'custom_llm' ||
    cleanId === 'customllm' ||
    cleanId.includes('ollama') ||
    cleanId.includes('lmstudio')
  ) {
    return {
      type: 'llm',
      label: 'AI / LLM (Lokalny / Chmura)',
      tooltip: 'Model sztucznej inteligencji LLM (lokalny przez Ollama/LM Studio lub API w chmurze)',
      badgeClass: 'plugin-badge-llm',
      isLocal: true,
      isAi: true,
      isCloudApi: true,
      isScraper: false,
      aiType: 'llm',
      badges: [
        { text: 'Lokalny / API', type: 'local', tooltip: 'Ollama offline lub OpenAI w chmurze' },
        { text: 'AI / LLM', type: 'llm', tooltip: 'Duży model językowy (LLM)' },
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
      label: 'AI / LLM (Klucz API)',
      tooltip: 'Zaawansowany model sztucznej inteligencji w chmurze (wymaga klucza API)',
      badgeClass: 'plugin-badge-llm',
      isLocal: false,
      isAi: true,
      isCloudApi: true,
      isScraper: false,
      aiType: 'llm',
      badges: [
        { text: 'Klucz API', type: 'api', tooltip: 'Oficjalne API w chmurze' },
        { text: 'AI / LLM', type: 'llm', tooltip: 'Duży model językowy (LLM)' },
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
          label: 'Klucz API',
          tooltip: ext.description || 'Oficjalne API w chmurze (wymaga skonfigurowanego klucza API)',
          badgeClass: 'plugin-badge-api',
          isLocal: false,
          isAi: false,
          isCloudApi: true,
          isScraper: false,
          badges: [
            { text: 'Klucz API', type: 'api', tooltip: 'Oficjalne API w chmurze' },
          ],
        };
      }
      return {
        type: 'scraper',
        label: 'Web Scraper',
        tooltip: ext.description || 'Darmowy endpoint webowy bez klucza API (scraping HTTP, działa natychmiast)',
        badgeClass: 'plugin-badge-scraper',
        isLocal: false,
        isAi: false,
        isCloudApi: false,
        isScraper: true,
        badges: [
          { text: 'Web Scraper', type: 'scraper', tooltip: 'Darmowy endpoint webowy' },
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
        label: 'Lokalny & Neural',
        tooltip: 'Neuronowy silnik głębokiego uczenia PaddlePaddle / ONNX (100% offline, 0 ms)',
        badgeClass: 'plugin-badge-local',
        isLocal: true,
        isAi: true,
        isCloudApi: false,
        isScraper: false,
        aiType: 'neural',
        badges: [
          { text: 'Lokalny', type: 'local', tooltip: '100% offline na urządzeniu' },
          { text: 'Neuronowy ONNX', type: 'neural', tooltip: 'Głęboka sieć neuronowa ONNX' },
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
        label: 'Klucz API',
        tooltip: 'Oficjalne API w chmurze (wymaga skonfigurowanego klucza API)',
        badgeClass: 'plugin-badge-api',
        isLocal: false,
        isAi: false,
        isCloudApi: true,
        isScraper: false,
        badges: [
          { text: 'Klucz API', type: 'api', tooltip: 'Oficjalne API w chmurze' },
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
        label: 'Web Scraper',
        tooltip: 'Darmowy endpoint webowy bez klucza API (scraping HTTP, działa natychmiast)',
        badgeClass: 'plugin-badge-scraper',
        isLocal: false,
        isAi: false,
        isCloudApi: false,
        isScraper: true,
        badges: [
          { text: 'Web Scraper', type: 'scraper', tooltip: 'Darmowy endpoint webowy' },
        ],
      };
    }

    // Default for OCR plugins (windows_ocr, tesseract_ocr, capture2text_ocr, text_hooker, etc.)
    const isWindows = cleanId.includes('windows') || cleanId.includes('win_ocr') || cleanId.includes('winocr');
    const isExe = cleanId.includes('tesseract') || cleanId.includes('capture2text');
    return {
      type: 'local',
      label: 'Lokalny',
      tooltip: 'Przetwarzanie w 100% lokalne na Twoim komputerze (offline, 0 ms opóźnienia, pełna prywatność)',
      badgeClass: 'plugin-badge-local',
      isLocal: true,
      isAi: false,
      isCloudApi: false,
      isScraper: false,
      badges: [
        { text: 'Lokalny', type: 'local', tooltip: '100% offline na urządzeniu' },
        ...(isWindows ? [{ text: 'WinRT', type: 'default' as const, tooltip: 'Wbudowane WinRT OCR' }] : []),
        ...(isExe ? [{ text: 'Plik EXE', type: 'default' as const, tooltip: 'Lokalny plik wykonywalny' }] : []),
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
        label: 'Klucz API',
        tooltip: 'Oficjalne API w chmurze (wymaga skonfigurowanego klucza API)',
        badgeClass: 'plugin-badge-api',
        isLocal: false,
        isAi: false,
        isCloudApi: true,
        isScraper: false,
        badges: [
          { text: 'Klucz API', type: 'api', tooltip: 'Wymaga klucza API' },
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
        label: isNeural ? 'Lokalny & Neural' : 'Lokalny',
        tooltip: isNeural
          ? 'Neuronowy tłumacz offline na Twoim komputerze (100% offline, Helsinki-NLP Marian)'
          : 'Lokalna wtyczka szablonowa / testowa',
        badgeClass: 'plugin-badge-local',
        isLocal: true,
        isAi: isNeural,
        isCloudApi: false,
        isScraper: false,
        aiType: isNeural ? 'neural' : undefined,
        badges: [
          { text: 'Lokalny', type: 'local', tooltip: '100% offline' },
          ...(isNeural ? [{ text: 'Neuronowy', type: 'neural' as const, tooltip: 'Helsinki-NLP Marian' }] : []),
        ],
      };
    }

    // All dynamic scrapers and google_free_translator are Web Scrapers
    return {
      type: 'scraper',
      label: 'Web Scraper',
      tooltip: 'Darmowy endpoint webowy bez klucza API (scraping HTTP, działa od razu)',
      badgeClass: 'plugin-badge-scraper',
      isLocal: false,
      isAi: false,
      isCloudApi: false,
      isScraper: true,
      badges: [
        { text: 'Web Scraper', type: 'scraper', tooltip: 'Darmowy endpoint webowy' },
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
        label: 'Lokalny & AI Whisper',
        tooltip: 'Model rozpoznawania mowy na Twoim urządzeniu (100% offline, Whistle STT / Edge AI)',
        badgeClass: 'plugin-badge-local',
        isLocal: true,
        isAi: true,
        isCloudApi: false,
        isScraper: false,
        aiType: 'neural',
        badges: [
          { text: 'Lokalny', type: 'local', tooltip: '100% offline na urządzeniu' },
          { text: 'AI Whisper', type: 'neural', tooltip: 'Neuronowy model Whisper' },
        ],
      };
    }

    // groq_whisper, openai_whisper, custom_whisper require cloud API endpoint / key
    return {
      type: 'api',
      label: 'Klucz API & AI Whisper',
      tooltip: 'Oficjalne API Whisper w chmurze (wymaga skonfigurowanego klucza API)',
      badgeClass: 'plugin-badge-api',
      isLocal: false,
      isAi: true,
      isCloudApi: true,
      isScraper: false,
      aiType: 'neural',
      badges: [
        { text: 'Klucz API', type: 'api', tooltip: 'Oficjalne API w chmurze' },
        { text: 'AI Whisper', type: 'llm', tooltip: 'Neuronowa transkrypcja mowy Whisper' },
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
        label: 'Klucz API & AI Voice',
        tooltip: 'Oficjalne API syntezy mowy w chmurze (modele tts-1 / tts-1-hd)',
        badgeClass: 'plugin-badge-api',
        isLocal: false,
        isAi: true,
        isCloudApi: true,
        isScraper: false,
        aiType: 'llm',
        badges: [
          { text: 'Klucz API', type: 'api', tooltip: 'Oficjalne API w chmurze' },
          { text: 'AI Speech', type: 'llm', tooltip: 'Model syntezy mowy OpenAI' },
        ],
      };
    }

    if (cleanId === 'piper_tts' || cleanId === 'piper') {
      return {
        type: 'local',
        label: 'Lokalny & Neural VITS',
        tooltip: 'Wysokiej jakości neuronowa synteza mowy VITS ONNX (100% offline)',
        badgeClass: 'plugin-badge-local',
        isLocal: true,
        isAi: true,
        isCloudApi: false,
        isScraper: false,
        aiType: 'neural',
        badges: [
          { text: 'Lokalny', type: 'local', tooltip: '100% offline' },
          { text: 'Neuronowy VITS', type: 'neural', tooltip: 'Neuronowy model VITS ONNX' },
        ],
      };
    }

    if (cleanId === 'pocket_tts' || cleanId === 'pocket' || cleanId.includes('kyutai')) {
      return {
        type: 'local',
        label: 'Lokalny & Neural Kyutai',
        tooltip: 'Ultralekki neuronowy model Kyutai Labs (18.2 MB, 100% offline)',
        badgeClass: 'plugin-badge-local',
        isLocal: true,
        isAi: true,
        isCloudApi: false,
        isScraper: false,
        aiType: 'neural',
        badges: [
          { text: 'Lokalny', type: 'local', tooltip: '100% offline' },
          { text: 'Neuronowy Kyutai', type: 'neural', tooltip: 'Model neuronowy Kyutai Labs' },
        ],
      };
    }

    if (cleanId === 'custom_http' || cleanId.includes('kokoro')) {
      return {
        type: 'api',
        label: 'Serwer HTTP & AI Kokoro',
        tooltip: 'Zewnętrzny lub lokalny serwer HTTP syntezy mowy (Kokoro TTS / Ollama)',
        badgeClass: 'plugin-badge-api',
        isLocal: true,
        isAi: true,
        isCloudApi: true,
        isScraper: false,
        aiType: 'neural',
        badges: [
          { text: 'Serwer HTTP', type: 'api', tooltip: 'Serwer lokalny lub sieciowy' },
          { text: 'AI Kokoro', type: 'neural', tooltip: 'Model neuronowy Kokoro TTS' },
        ],
      };
    }

    // web_speech fallback
    return {
      type: 'local',
      label: 'Lokalny (Wbudowany)',
      tooltip: 'Wbudowany silnik systemowy Windows / Chromium (0 ms, bez pobierania)',
      badgeClass: 'plugin-badge-local',
      isLocal: true,
      isAi: false,
      isCloudApi: false,
      isScraper: false,
      badges: [
        { text: 'Lokalny', type: 'local', tooltip: '100% offline na urządzeniu' },
        { text: 'System', type: 'default', tooltip: 'Wbudowany w system Windows' },
      ],
    };
  }

  return {
    type: 'local',
    label: 'Lokalny',
    tooltip: 'Moduł lokalny',
    badgeClass: 'plugin-badge-local',
    isLocal: true,
    isAi: false,
    isCloudApi: false,
    isScraper: false,
    badges: [{ text: 'Lokalny', type: 'local' }],
  };
}

export interface BuildLlmPresetGroupsOptions {
  includeCustom?: boolean;
}

export function buildLlmPresetSelectGroups(
  options: BuildLlmPresetGroupsOptions = {}
): SearchableSelectGroup[] {
  const { includeCustom = true } = options;

  const groups: SearchableSelectGroup[] = [
    {
      label: 'Dostawcy Chmurowi (Oficjalne API)',
      iconId: 'openai',
      options: [
        {
          value: 'openai',
          label: 'OpenAI (Oficjalny API)',
          description: 'Oficjalna chmura OpenAI (GPT-4o, GPT-4o-mini, o1) do analizy i tłumaczeń',
          badge: 'CLOUD API',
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
          label: 'Groq Cloud LPU (Ultra-szybki)',
          description: 'Błyskawiczna inferencja procesorami LPU dla modeli Llama 3.3 i Whisper',
          badge: 'ULTRA FAST',
          badgeType: 'neural',
          badges: [
            { text: 'ULTRA FAST', type: 'neural' },
            { text: 'LPU CHIP', type: 'api' },
          ],
          iconId: 'groq',
          keywords: ['groq', 'lpu', 'fast', 'szybki', 'llama', 'whisper', 'chmura', 'api'],
        },
        {
          value: 'deepseek',
          label: 'DeepSeek API (Ekonomiczny)',
          description: 'Wysoka precyzja rozumowania przy niskim koszcie (DeepSeek-V3 i DeepSeek-R1)',
          badge: 'EKONOMICZNY',
          badgeType: 'free',
          badges: [
            { text: 'EKONOMICZNY', type: 'free' },
            { text: 'R1 / V3', type: 'ai' },
          ],
          iconId: 'deepseek',
          keywords: ['deepseek', 'r1', 'v3', 'tani', 'ekonomiczny', 'reasoning', 'chmura', 'api'],
        },
        {
          value: 'openrouter',
          label: 'OpenRouter (Agregator modeli)',
          description: 'Setki modeli w jednym miejscu: Claude 3.5 Sonnet, Gemini 2.0, DeepSeek, Mistral',
          badge: 'AGREGATOR',
          badgeType: 'api',
          badges: [
            { text: 'AGREGATOR', type: 'api' },
            { text: 'CLAUDE / GEMINI', type: 'ai' },
          ],
          iconId: 'openrouter',
          keywords: ['openrouter', 'agregator', 'claude', 'gemini', 'anthropic', 'mistral', 'chmura', 'api'],
        },
      ],
    },
    {
      label: 'Lokalne Silniki AI (100% Prywatności Offline)',
      iconId: 'ollama',
      options: [
        {
          value: 'ollama',
          label: 'Ollama (Lokalny serwer :11434)',
          description: 'Prywatna, lokalna sztuczna inteligencja (Llama 3.2, Qwen, DeepSeek-R1)',
          badge: 'OFFLINE',
          badgeType: 'offline',
          badges: [
            { text: 'OFFLINE', type: 'offline' },
            { text: '100% PRYWATNOŚCI', type: 'free' },
          ],
          iconId: 'ollama',
          keywords: ['ollama', 'lokalny', 'offline', 'llama', 'qwen', 'localhost', '11434', 'prywatny'],
        },
        {
          value: 'lm_studio',
          label: 'LM Studio (Lokalny serwer :1234)',
          description: 'Lokalny serwer z akceleracją GPU dla dowolnych modeli w formacie GGUF',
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
      label: 'Niestandardowe / Własny Endpoint',
      iconId: 'tools',
      options: [
        {
          value: 'custom',
          label: 'Własna konfiguracja (Custom Endpoint)',
          description: 'Ręcznie skonfigurowany serwer OpenAI-compatible (vLLM, LocalAI, Jan, LiteLLM, proxy)',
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
