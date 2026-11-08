import type { DynamicExtensionInfo, NativePluginInfo } from '../types';
import type { SearchableSelectGroup } from '../components/common/SearchableSelect';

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
}

export function buildTranslationSelectGroups(
  options: BuildTranslationGroupsOptions = {}
): SearchableSelectGroup[] {
  const { dynamicTranslators = [], nativePlugins = [], includeDisabledOption = true } = options;

  const isGoogleDll = nativePlugins.some((p) => p.id === 'google_free_translator');
  const isDeeplDll = nativePlugins.some((p) => p.id === 'deepl_translator');
  const isCustomLlmDll = nativePlugins.some((p) => p.id === 'custom_llm_translator');
  const isGrokDll = nativePlugins.some((p) => p.id.startsWith('grok_translator'));

  const externalPlugins = nativePlugins.filter(
    (p) => p.has_translator && !BUILTIN_TRANSLATOR_IDS.has(p.id)
  );

  const { webFreeDynamic, apiKeyDynamic, llmDynamic } = groupTranslators(dynamicTranslators);

  const groups: SearchableSelectGroup[] = [
    {
      label: 'Darmowe Silniki Web (Bez Klucza API)',
      iconId: 'google',
      options: [
        {
          value: 'GoogleFree',
          label: 'Google Translate',
          description: 'Darmowy endpoint webowy, ultra-szybki',
          badge: isGoogleDll ? '.DLL' : 'DARMOWY',
          badgeType: isGoogleDll ? 'dll' : 'free',
          iconId: 'google',
          keywords: ['google', 'translate', 'free', 'szybki', 'darmowy'],
        },
        ...webFreeDynamic.map((t) => ({
          value: t.id,
          label: t.name,
          description: `Skrypt QuickJS v${t.version}`,
          badge: `JS v${t.version}`,
          badgeType: 'dynamic' as const,
          iconId: t.id,
          keywords: ['js', 'quickjs', t.id, t.name],
        })),
      ],
    },
    {
      label: 'Oficjalne API (Wymaga Własnego Klucza)',
      iconId: 'deepl',
      options: [
        {
          value: 'DeepL',
          label: 'DeepL API',
          description: 'Najwyższa jakość tłumaczeń (Free / Pro)',
          badge: isDeeplDll ? '.DLL' : 'API KEY',
          badgeType: isDeeplDll ? 'dll' : 'api',
          iconId: 'deepl',
          keywords: ['deepl', 'api', 'tlumacz', 'pro'],
        },
        {
          value: 'Grok',
          label: 'Grok API (x.ai)',
          description: 'Zaawansowany model językowy x.ai',
          badge: isGrokDll ? '.DLL' : 'API KEY',
          badgeType: isGrokDll ? 'dll' : 'api',
          iconId: 'groq',
          keywords: ['grok', 'xai', 'api'],
        },
        ...apiKeyDynamic.map((t) => ({
          value: t.id,
          label: t.name,
          description: `Zewnętrzne API v${t.version}`,
          badge: 'API KEY',
          badgeType: 'api' as const,
          iconId: t.id,
          keywords: ['api', t.id, t.name],
        })),
      ],
    },
    {
      label: 'Sztuczna Inteligencja (LLM & Offline)',
      iconId: 'custom_llm',
      options: [
        {
          value: 'GrokWeb',
          label: 'Grok Web (Darmowy Browser CDP)',
          description: 'Automatyzacja Grok.com przez przeglądarkę bez opłat i bez klucza API',
          badge: 'WEB CDP',
          badgeType: 'dynamic' as const,
          iconId: 'groq',
          keywords: ['grok', 'web', 'browser', 'darmowy', 'free', 'cdp', 'chrome', 'edge'],
        },
        {
          value: 'CustomLLM',
          label: 'OpenAI & Custom LLM',
          description: 'Ollama, LM Studio (100% Offline) oraz chmura OpenAI/Claude',
          badge: isCustomLlmDll ? '.DLL' : 'AI / LLM',
          badgeType: isCustomLlmDll ? 'dll' : 'offline',
          iconId: 'custom_llm',
          keywords: ['ollama', 'openai', 'llm', 'chatgpt', 'offline', 'lm studio'],
        },
        {
          value: 'Multi',
          label: 'Multi-Translators Pool',
          description: 'Pula agregująca z automatycznym fallbackiem',
          badge: 'POOL',
          badgeType: 'default' as const,
          iconId: 'multi',
          keywords: ['multi', 'pool', 'fallback', 'agregator'],
        },
        ...llmDynamic.map((t) => ({
          value: t.id,
          label: t.name,
          description: `Model LLM v${t.version}`,
          badge: `AI v${t.version}`,
          badgeType: 'dynamic' as const,
          iconId: t.id,
          keywords: ['llm', 'ai', t.id, t.name],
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
        },
      ],
    });
  }

  return groups;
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
  'itranslate',
  'grok',
  'qcri',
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
    case 'baidu':
      return 'Baidu AIP';
    case 'capture2text':
      return 'Capture2Text';
    case 'google_vision_ocr':
      return 'Google Cloud Vision';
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
    cleanId.includes('capture2text')
  ) {
    return {
      category: 'offline',
      categoryLabel: '💻 Lokalne (100% Offline / Pełna Prywatność)',
      badgeLabel: 'Offline',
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
