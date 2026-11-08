import type { DynamicExtensionInfo } from '../types';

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
