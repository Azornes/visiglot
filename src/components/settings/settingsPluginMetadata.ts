import type React from 'react';
import type { DynamicExtensionInfo, PluginConfigField } from '../../types';
import type { PluginExecutionMethod } from '../../utils/engineCategories';

export interface UnifiedPluginBadge {
  text: string;
  type: string;
  title?: string;
  tooltip?: string;
  badgeClass?: string;
  icon?: React.ReactNode;
}

export interface UnifiedPluginItem {
  uniqueKey: string;
  id: string;
  name: string;
  description: string;
  type: 'native' | 'dynamic' | 'builtin';
  category: 'ocr' | 'translator' | 'speech' | 'tts';
  originBadge: string;
  categoryBadge: string;
  methodBadge: {
    type: PluginExecutionMethod;
    label: string;
    tooltip: string;
    badgeClass: string;
    icon: React.ReactNode;
  };
  badges: UnifiedPluginBadge[];
  isLocal: boolean;
  isAi: boolean;
  isCloudApi: boolean;
  isScraper: boolean;
  enabled: boolean;
  isActiveMain: boolean;
  icon: React.ReactNode;
  developer: string;
  version: string;
  fileName: string;
  filePath: string;
  verificationStatus: string;
  supportedMethods: string;
  configSchema?: PluginConfigField[];
  onSelectMain?: () => void;
  onToggle?: (enabled: boolean) => void;
}

export function getPluginDeveloper(id: string, author?: string): string {
  if (author && author.trim()) return author.trim();
  const norm = id.toLowerCase();
  if (norm.includes('google')) return 'Google LLC';
  if (norm.includes('windows') || norm.includes('one_ocr') || norm.includes('oneocr')) return 'Microsoft Corporation';
  if (norm.includes('deepl')) return 'DeepL SE';
  if (norm.includes('grok') || norm.includes('xai')) return 'xAI Corporation';
  if (norm.includes('openai') || norm.includes('chatgpt')) return 'OpenAI Inc.';
  if (norm.includes('groq')) return 'Groq Inc.';
  if (norm.includes('whisper')) return 'OpenAI Whisper Community';
  if (norm.includes('tesseract')) return 'Tesseract Open Source';
  if (norm.includes('rapid')) return 'RapidAI / ONNX Runtime';
  if (norm.includes('capture2text')) return 'Capture2Text Team';
  return 'Visiglot Plugin Team';
}

export function getPluginMethods(
  type: 'native' | 'dynamic',
  category: 'ocr' | 'translator' | 'speech' | 'tts',
  id: string,
  dynamicExt?: DynamicExtensionInfo,
  t?: (key: string, opts?: Record<string, unknown>) => string
): string {
  const tr = (key: string, fallback: string) =>
    t ? String(t(key, { defaultValue: fallback })) : fallback;

  if (dynamicExt?.highlights && dynamicExt.highlights.length > 0) {
    return dynamicExt.highlights.join(', ');
  }
  if (dynamicExt?.specialization) {
    return dynamicExt.specialization;
  }
  if (category === 'tts') {
    if (id.includes('piper')) {
      return tr('plugin.methodsPiperTts', 'Neural VITS ONNX voice, Local PCM WAV synthesis, 0 ms network latency');
    }
    if (id.includes('pocket')) {
      return tr('plugin.methodsPocketTts', 'Ultralight Kyutai Labs model (1.9M-18.2M), Low RAM footprint, Local audio');
    }
    if (id.includes('openai')) {
      return tr('plugin.methodsOpenaiTts', 'OpenAI Audio Speech API, tts-1 / tts-1-hd, Studio voice quality');
    }
    return tr('plugin.methodsNativeTts', 'Native C-ABI speech synthesis, RIFF WAVE audio buffering');
  }
  if (category === 'ocr') {
    if (id === 'windows_ocr') {
      return tr('plugin.methodsWindowsOcr', 'In-Place HUD Zero-Copy (0 ms), Direct bitmap scan, Windows Media OCR');
    }
    if (id === 'one_ocr') {
      return tr('plugin.methodsOneOcr', 'Windows 11 AI OCR (Snipping Tool / Photos), Word & line boxes, Zero language pack setup');
    }
    if (id.includes('google')) {
      return tr('plugin.methodsGoogleOcr', 'Google Cloud Vision REST API, Paragraph & text orientation detection');
    }
    if (id.includes('tesseract')) {
      return tr('plugin.methodsTesseractOcr', 'Local CLI process, 100+ language recognition, LSTM Engine');
    }
    if (id.includes('rapid')) {
      return tr('plugin.methodsRapidOcr', 'Local ONNX Runtime model, Rotation angle detection, High CPU speed');
    }
    if (id.includes('baidu')) {
      return tr('plugin.methodsBaiduOcr', 'Baidu AIP Cloud, Asian CJK characters, High-precision recognition');
    }
    if (id.includes('capture2text')) {
      return tr('plugin.methodsCapture2Text', 'Local CLI, Cropping game and comic regions');
    }
    return tr('plugin.methodsNativeOcr', 'Local image analysis, OCR bounding boxes, Line formatting');
  }
  if (category === 'speech') {
    if (id.includes('groq')) {
      return tr('plugin.methodsGroqStt', 'Groq LPU Inference Cloud, Ultra-low latency, Whisper Large v3');
    }
    if (id.includes('openai')) {
      return tr('plugin.methodsOpenaiStt', 'OpenAI Whisper API, Multilingual audio transcription and translation');
    }
    if (id.includes('custom')) {
      return tr('plugin.methodsCustomStt', 'External OpenAI-compatible Whisper server, WASAPI capture');
    }
    return tr('plugin.methodsNativeStt', 'Streaming transcription, Windows WASAPI microphone capture');
  }
  // Translator
  if (type === 'native') {
    if (id.includes('deepl')) {
      return tr('plugin.methodsDeeplTranslator', 'DeepL v2 API, XML/ASS tag preservation, Precise terminology');
    }
    if (id.includes('grok')) {
      return tr('plugin.methodsGrokTranslator', 'xAI Grok API, Deep cultural analysis, Idioms and slang translation');
    }
    if (id.includes('custom_llm')) {
      return tr('plugin.methodsCustomLlmTranslator', 'OpenAI-Compatible Chat Completions, Context prompts, Token budgeting');
    }
    if (id.includes('google')) {
      return tr('plugin.methodsGoogleTranslator', 'Google Translate REST, Instant response time, No request quota');
    }
    return tr('plugin.methodsNativeTranslator', 'Native C-ABI translation, Query cache, Parallel sentence processing');
  }
  return tr('plugin.methodsDynamicScraper', 'Dynamic QuickJS Web Scraper, Automatic language detection, Keyless endpoint');
}

export function getMethodBadgeClass(type: string): string {
  switch (type) {
    case 'local':
      return 'plugin-badge-local';
    case 'api':
      return 'plugin-badge-api';
    case 'scraper':
      return 'plugin-badge-scraper';
    case 'llm':
      return 'plugin-badge-llm';
    case 'neural':
      return 'plugin-badge-neural';
    default:
      return 'plugin-badge-local';
  }
}
