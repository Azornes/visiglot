import type { DynamicExtensionInfo, NativePluginInfo } from '../types';
import type { SearchableSelectGroup } from '../components/common/SearchableSelect';
import { getTranslatorInfo } from './translatorDetails.ts';

export const cleanPluginName = (name: string): string =>
  name.replace(/\s*\(\.(dll|rs)\)\s*/gi, '').trim();

export const BUILTIN_TRANSLATOR_IDS = new Set([
  'google_free_translator',
  'deepl_translator',
  'custom_llm_translator',
  'grok_translator',
  'grok_translator_plugin',
]);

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

  const groups: SearchableSelectGroup[] = [
    {
      label: 'Darmowe Silniki Web (Bez Klucza API)',
      iconId: 'google',
      options: [
        ...(isGoogleFreeReady
          ? [
              {
                value: 'GoogleFree',
                label: 'Google Translate',
                description: 'Darmowy endpoint webowy, ultra-szybki',
                badge: isGoogleDll ? '.DLL' : 'DARMOWY',
                badgeType: isGoogleDll ? ('dll' as const) : ('free' as const),
                iconId: 'google',
                keywords: ['google', 'translate', 'free', 'szybki', 'darmowy'],
                infoData: getTranslatorInfo('GoogleFree'),
              },
            ]
          : []),
        ...webFreeDynamic.map((t) => ({
          value: t.id,
          label: t.name,
          description: `Skrypt QuickJS v${t.version}`,
          badge: `JS v${t.version}`,
          badgeType: 'dynamic' as const,
          iconId: t.id,
          keywords: ['js', 'quickjs', t.id, t.name],
          infoData: getTranslatorInfo(t.id, t),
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
                description: 'Najwyższa jakość tłumaczeń (Free / Pro)',
                badge: isDeeplDll ? '.DLL' : 'API KEY',
                badgeType: isDeeplDll ? ('dll' as const) : ('api' as const),
                iconId: 'deepl',
                keywords: ['deepl', 'api', 'tlumacz', 'pro'],
                infoData: getTranslatorInfo('DeepL'),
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
                iconId: 'groq',
                keywords: ['grok', 'xai', 'api'],
                infoData: getTranslatorInfo('Grok'),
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
            iconId: t.id,
            keywords: ['api', t.id, t.name],
            infoData: getTranslatorInfo(t.id, t),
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
                iconId: 'groq',
                keywords: ['grok', 'web', 'browser', 'darmowy', 'free', 'cdp', 'chrome', 'edge'],
                infoData: getTranslatorInfo('GrokWeb'),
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
                iconId: 'custom_llm',
                keywords: ['ollama', 'openai', 'llm', 'chatgpt', 'offline', 'lm studio'],
                infoData: getTranslatorInfo('CustomLLM'),
              },
            ]
          : []),
        {
          value: 'Multi',
          label: 'Multi-Translators Pool',
          description: 'Pula agregująca z automatycznym fallbackiem',
          badge: 'POOL',
          badgeType: 'default' as const,
          iconId: 'multi',
          keywords: ['multi', 'pool', 'fallback', 'agregator'],
          infoData: getTranslatorInfo('Multi'),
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
        })),
      ],
    },
  ];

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
      })),
    });
  }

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
          keywords: ['disabled', 'wylaczone', 'ocr only'],
          infoData: getTranslatorInfo('Disabled'),
        },
      ],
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
  'gemini',
  'grok',
  'niutrans',
]);

const LLM_TRANSLATORS = new Set([
  'customllm',
  'custom_llm',
  'duckduckgo',
  'multi',
  'fallback',
]);

export function getTranslatorMeta(id: string): EngineCategoryMeta {
  const cleanId = id.trim().toLowerCase();

  if (cleanId === 'disabled') {
    return {
      category: 'disabled',
      categoryLabel: '🚫 Wyłączone',
      badgeLabel: 'Wyłączone',
      badgeClass: 'calm',
      description: 'Tłumaczenie wyłączone (tylko OCR)',
    };
  }

  if (cleanId.includes('opus') || cleanId.includes('marian')) {
    return {
      category: 'offline',
      categoryLabel: '💻 Model On-Device (100% Offline / OPUS-MT)',
      badgeLabel: '100% Offline',
      badgeClass: 'new',
      description: 'Neuronowy tłumacz offline Helsinki-NLP (Marian Transformer), zero ruchu sieciowego',
    };
  }

  if (LLM_TRANSLATORS.has(cleanId)) {
    if (cleanId === 'multi') {
      return {
        category: 'llm',
        categoryLabel: '🤖 Sztuczna Inteligencja (LLM)',
        badgeLabel: 'Pula Agregator',
        badgeClass: 'working',
        description: 'Automatyczna pula translatorów z automatycznym fallbackiem',
      };
    }

    if (cleanId === 'duckduckgo') {
      return {
        category: 'llm',
        categoryLabel: '🤖 Sztuczna Inteligencja (LLM)',
        badgeLabel: 'Darmowe AI',
        badgeClass: 'working',
        description: 'Darmowy model AI DuckDuckGo Chat bez klucza',
      };
    }

    return {
      category: 'llm',
      categoryLabel: '🤖 Sztuczna Inteligencja (LLM)',
      badgeLabel: 'AI / LLM (Offline Ollama lub Cloud)',
      badgeClass: 'working',
      description: 'Wspiera lokalne modele Ollama/LM Studio (100% Offline) oraz chmurę OpenAI/Claude',
    };
  }

  if (API_KEY_TRANSLATORS.has(cleanId)) {
    return {
      category: 'api_key',
      categoryLabel: '🔑 Oficjalne API (Wymaga Klucza)',
      badgeLabel: 'Klucz API',
      badgeClass: 'awaiting_permission',
      description: 'Wymaga skonfigurowania klucza API w Ustawieniach',
    };
  }

  // All other built-in and dynamic scrapers are Web Free
  return {
    category: 'web_free',
    categoryLabel: '🌐 Darmowe Web (Bez Klucza API)',
    badgeLabel: 'Web Free',
    badgeClass: 'new',
    description: 'Darmowy endpoint webowy, działa natychmiast bez rejestracji i kluczy',
  };
}

export function getTranslatorDisplayName(id: string): string {
  const cleanId = id.trim().toLowerCase().replace(/^dynamic:/, '').replace(/^plugin:/, '');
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
    case 'duckduckgo':
      return 'DuckDuckGo AI';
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
  const cleanId = id.trim().toLowerCase().replace(/^dynamic:/, '').replace(/^plugin:/, '');
  switch (cleanId) {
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
    default:
      return cleanId;
  }
}

export function areOcrIdsEquivalent(idA: string, idB: string): boolean {
  return canonicalizeOcrId(idA) === canonicalizeOcrId(idB);
}

export function getOcrDisplayName(id: string): string {
  const canonical = canonicalizeOcrId(id);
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
      return 'PP-OCRv6 (PaddlePaddle 2026)';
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
    case 'ocr_space':
      return 'OCR.space';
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
      categoryLabel: '💻 Lokalne (100% Offline / Pełna Prywatność)',
      badgeLabel: 'Lokalny',
      badgeClass: 'new',
      description: 'Przetwarzanie 100% na Twoim komputerze, zero ruchu sieciowego',
    };
  }

  if (cleanId.includes('baidu') || cleanId === 'google_vision' || cleanId === 'googlevision') {
    return {
      category: 'api_key',
      categoryLabel: '🔑 Oficjalne API w Chmurze (Wymaga Klucza)',
      badgeLabel: 'Klucz API',
      badgeClass: 'awaiting_permission',
      description: 'Wymaga konta i klucza API w chmurze',
    };
  }

  return {
    category: 'web_free',
    categoryLabel: '🌐 Darmowe Web / Chmura (Bez Klucza)',
    badgeLabel: 'Web Free',
    badgeClass: 'working',
    description: 'Darmowy endpoint online, nie wymaga własnego klucza',
  };
}

// ---------------------------------------------------------------------------
// Speech / STT Engines Categorization
// ---------------------------------------------------------------------------

export function getSpeechMeta(id: string): EngineCategoryMeta {
  const cleanId = id.trim().toLowerCase();

  if (cleanId.includes('whistle')) {
    return {
      category: 'offline',
      categoryLabel: '💻 Model On-Device (100% Offline / Whistle 16.9 MB)',
      badgeLabel: '100% Offline',
      badgeClass: 'new',
      description: 'Lokalny model Whistle (16.9 MB, Cactus Compute), 4.31% WER, word timestamps, bez wysyłania audio do chmury',
    };
  }

  if (cleanId.includes('edge')) {
    return {
      category: 'offline',
      categoryLabel: '💻 Model On-Device (100% Offline na Dysku)',
      badgeLabel: '100% Offline',
      badgeClass: 'new',
      description: 'Lokalny model Microsoft Edge pobrany na dysk, bez opłat i bez wysyłania audio do sieci',
    };
  }

  if (cleanId.includes('chrome')) {
    return {
      category: 'offline',
      categoryLabel: '🌐 Przeglądarkowy Mostek Web Speech',
      badgeLabel: 'Mostek Web Speech',
      badgeClass: 'working',
      description: 'Wbudowane rozpoznawanie mowy w przeglądarce Chrome (szerokie wsparcie języków)',
    };
  }

  return {
    category: 'api_key',
    categoryLabel: '🔑 Chmurowe Modele AI (Wymaga Klucza)',
    badgeLabel: 'Groq / OpenAI Whisper',
    badgeClass: 'awaiting_permission',
    description: 'Ultra-szybka transkrypcja Whisper w chmurze (~0.3s)',
  };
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

export interface PluginMethodMeta {
  type: PluginExecutionMethod;
  label: string;
  tooltip: string;
  badgeClass: string;
}

export function getPluginExecutionMethod(
  id: string,
  category: 'ocr' | 'translator' | 'speech',
  _type?: 'native' | 'dynamic'
): PluginMethodMeta {
  const cleanId = id.trim().toLowerCase().replace(/^plugin:/, '').replace(/^dynamic:/, '');

  // 1. LLM / AI models (checked first across all categories)
  if (
    cleanId === 'custom_llm_translator' ||
    cleanId === 'custom_llm' ||
    cleanId === 'customllm' ||
    cleanId === 'duckduckgo' ||
    cleanId.includes('gpt') ||
    cleanId.includes('claude') ||
    cleanId.includes('ollama') ||
    cleanId.includes('chatgpt')
  ) {
    return {
      type: 'llm',
      label: 'AI / LLM',
      tooltip: 'Model sztucznej inteligencji (lokalny przez Ollama/LM Studio lub API w chmurze)',
      badgeClass: 'plugin-badge-llm',
    };
  }

  // 2. OCR category
  if (category === 'ocr') {
    // Known Cloud API OCR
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
      };
    }

    // Web scrapers / free proxy web endpoints
    if (
      cleanId === 'google_vision_free' ||
      cleanId === 'google_free' ||
      cleanId === 'ocr_space' ||
      cleanId.includes('free') ||
      cleanId.includes('proxy')
    ) {
      return {
        type: 'scraper',
        label: 'Web Scraper',
        tooltip: 'Darmowy endpoint webowy bez klucza API (scraping HTTP, działa natychmiast)',
        badgeClass: 'plugin-badge-scraper',
      };
    }

    // Default for OCR plugins (windows_ocr, tesseract_ocr, rapid_ocr, capture2text_ocr, text_hooker, template, etc.)
    return {
      type: 'local',
      label: 'Lokalny',
      tooltip: 'Przetwarzanie w 100% lokalne na Twoim komputerze (offline, 0 ms opóźnienia, pełna prywatność)',
      badgeClass: 'plugin-badge-local',
    };
  }

  // 3. Translator category
  if (category === 'translator') {
    // API key translators
    if (
      cleanId === 'deepl_translator' ||
      cleanId === 'deepl' ||
      cleanId === 'grok_translator' ||
      cleanId === 'grok_translator_plugin' ||
      cleanId === 'grok' ||
      cleanId === 'gemini' ||
      cleanId === 'itranslate' ||
      cleanId === 'qcri' ||
      cleanId === 'niutrans' ||
      cleanId.includes('api_key')
    ) {
      return {
        type: 'api',
        label: 'Klucz API',
        tooltip: 'Oficjalne API w chmurze (wymaga skonfigurowanego klucza API)',
        badgeClass: 'plugin-badge-api',
      };
    }

    // Local templates, offline neural translation or echo translators
    if (
      cleanId.includes('opus') ||
      cleanId.includes('marian') ||
      cleanId.includes('bergamot') ||
      cleanId === 'echo_translator' ||
      cleanId === 'example-template' ||
      cleanId.includes('template') ||
      cleanId.includes('mock')
    ) {
      return {
        type: 'local',
        label: 'Lokalny',
        tooltip: 'Neuronowy tłumacz offline na Twoim komputerze (100% offline, Helsinki-NLP Marian)',
        badgeClass: 'plugin-badge-local',
      };
    }

    // All dynamic scrapers and google_free_translator are Web Scrapers
    return {
      type: 'scraper',
      label: 'Web Scraper',
      tooltip: 'Darmowy endpoint webowy bez klucza API (scraping HTTP, działa od razu)',
      badgeClass: 'plugin-badge-scraper',
    };
  }

  // 4. Speech STT category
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
        label: 'Lokalny',
        tooltip: 'Model rozpoznawania mowy na Twoim urządzeniu (100% offline, Whistle STT 16.9 MB)',
        badgeClass: 'plugin-badge-local',
      };
    }

    // groq_whisper, openai_whisper, custom_whisper require cloud API endpoint / key
    return {
      type: 'api',
      label: 'Klucz API',
      tooltip: 'Oficjalne API w chmurze (wymaga skonfigurowanego klucza API)',
      badgeClass: 'plugin-badge-api',
    };
  }

  return {
    type: 'local',
    label: 'Lokalny',
    tooltip: 'Moduł lokalny',
    badgeClass: 'plugin-badge-local',
  };
}
