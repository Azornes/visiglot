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
  if (norm.includes('windows')) return 'Microsoft Corporation';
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
  dynamicExt?: DynamicExtensionInfo
): string {
  if (dynamicExt?.highlights && dynamicExt.highlights.length > 0) {
    return dynamicExt.highlights.join(', ');
  }
  if (dynamicExt?.specialization) {
    return dynamicExt.specialization;
  }
  if (category === 'tts') {
    if (id.includes('piper')) return 'Neuronowy lektor VITS ONNX, Lokalne generowanie próbek PCM WAV, 0 ms do sieci';
    if (id.includes('pocket')) return 'Ultralekki model Kyutai Labs (1.9M-18.2M), Niskie zużycie RAM, Lokalne audio';
    if (id.includes('openai')) return 'OpenAI Audio Speech API, tts-1 / tts-1-hd, Studyjna jakość głosu';
    return 'Natywna synteza mowy C-ABI, Buforowanie audio RIFF WAVE';
  }
  if (category === 'ocr') {
    if (id === 'windows_ocr') return 'In-Place HUD Zero-Copy (0 ms), Bitmap direct scan, Windows Media OCR';
    if (id.includes('google')) return 'Google Cloud Vision REST API, Detekcja akapitów i orientacji tekstu';
    if (id.includes('tesseract')) return 'Lokalny proces CLI, Wykrywanie ponad 100 języków, LSTM Engine';
    if (id.includes('rapid')) return 'Lokalny model ONNX Runtime, Detekcja kąta obrotu, Wysoka prędkość CPU';
    if (id.includes('baidu')) return 'Baidu AIP Chmura, Azjatyckie znaki CJK, Precyzyjne rozpoznawanie';
    if (id.includes('capture2text')) return 'Lokalny CLI, Wycinanie fragmentów gier i komiksów';
    return 'Lokalna analiza obrazu, OCR bounding boxes, Formatowanie linii';
  }
  if (category === 'speech') {
    if (id.includes('groq')) return 'Groq LPU Inference Cloud, Ultra-niskie opóźnienie, Whisper Large v3';
    if (id.includes('openai')) return 'OpenAI Whisper API, Wielojęzyczna transkrypcja i tłumaczenie audio';
    if (id.includes('custom')) return 'Zewnętrzny serwer OpenAI-compatible Whisper, Przechwytywanie WASAPI';
    return 'Transkrypcja strumieniowa, Przechwytywanie mikrofonu Windows WASAPI';
  }
  // Translator
  if (type === 'native') {
    if (id.includes('deepl')) return 'DeepL v2 API, Zachowanie tagów XML/ASS, Precyzyjny dobór słownictwa';
    if (id.includes('grok')) return 'xAI Grok API, Dogłębna analiza kulturowa, Tłumaczenie idiomów i slangu';
    if (id.includes('custom_llm')) return 'OpenAI-Compatible Chat Completions, Prompty kontekstowe, Token budgeting';
    if (id.includes('google')) return 'Google Translate REST, Błyskawiczny czas odpowiedzi, Brak limitu zapytań';
    return 'Natywne tłumaczenie C-ABI, Cache zapytań, Równoległe przetwarzanie zdań';
  }
  return 'Dynamiczny QuickJS Web Scraper, Automatyczna detekcja języka, Bezkluczowy endpoint';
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
