import type React from 'react';
import type {
  DynamicExtensionInfo,
  NativePluginInfo,
  PluginConfigField,
} from '../../types/index.ts';
import {
  cleanPluginName,
  getPluginExecutionMethod,
  type PluginExecutionMethod,
} from '../../utils/engineCategories.ts';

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
  t?: { (key: string): string; (key: string, opts: Record<string, unknown>): string }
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
      return tr('plugin.methodsPocketTts', 'Compact Kyutai Labs model (1.9M-18.2M), Low RAM usage, Local audio');
    }
    if (id.includes('openai')) {
      return tr('plugin.methodsOpenaiTts', 'OpenAI Audio Speech API, tts-1 / tts-1-hd, Cloud neural voices');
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
      return tr('plugin.methodsGroqStt', 'Groq LPU Cloud, Low latency, Whisper Large v3');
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
      return tr('plugin.methodsGrokTranslator', 'xAI Grok API, Context-aware translation, Idioms and slang');
    }
    if (id.includes('custom_llm')) {
      return tr('plugin.methodsCustomLlmTranslator', 'OpenAI-Compatible Chat Completions, Context prompts, Token budgeting');
    }
    if (id.includes('google')) {
      return tr('plugin.methodsGoogleTranslator', 'Google Translate REST, Fast response, No API key needed');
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

export type PluginCategory = UnifiedPluginItem['category'];

export interface BuildUnifiedPluginItemParams {
  uniqueKey: string;
  id: string;
  name: string;
  description: string;
  type: UnifiedPluginItem['type'];
  category: PluginCategory;
  originBadge: string;
  categoryBadge: string;
  enabled: boolean;
  isActiveMain: boolean;
  developer: string;
  version: string;
  fileName: string;
  filePath: string;
  verificationStatus: string;
  supportedMethods: string;
  icon: React.ReactNode;
  renderMethodIcon: (type: string) => React.ReactNode;
  dynamicExt?: DynamicExtensionInfo;
  configSchema?: PluginConfigField[];
  onSelectMain?: () => void;
  onToggle?: (enabled: boolean) => void;
}

export function buildUnifiedPluginItem(
  params: BuildUnifiedPluginItemParams
): UnifiedPluginItem {
  const methodMeta = getPluginExecutionMethod(
    params.id,
    params.category,
    params.type === 'dynamic' ? 'dynamic' : 'native',
    params.dynamicExt
  );

  return {
    uniqueKey: params.uniqueKey,
    id: params.id,
    name: params.name,
    description: params.description,
    type: params.type,
    category: params.category,
    originBadge: params.originBadge,
    categoryBadge: params.categoryBadge,
    methodBadge: {
      ...methodMeta,
      icon: params.renderMethodIcon(methodMeta.type),
    },
    badges: methodMeta.badges.map((b) => ({
      ...b,
      badgeClass: b.badgeClass || getMethodBadgeClass(b.type),
      icon: params.renderMethodIcon(b.type),
    })),
    isLocal: methodMeta.isLocal,
    isAi: methodMeta.isAi,
    isCloudApi: methodMeta.isCloudApi,
    isScraper: methodMeta.isScraper,
    enabled: params.enabled,
    isActiveMain: params.isActiveMain,
    icon: params.icon,
    developer: params.developer,
    version: params.version,
    fileName: params.fileName,
    filePath: params.filePath,
    verificationStatus: params.verificationStatus,
    supportedMethods: params.supportedMethods,
    ...(params.configSchema !== undefined ? { configSchema: params.configSchema } : {}),
    onSelectMain: params.onSelectMain,
    onToggle: params.onToggle,
  };
}

export interface BuildAllUnifiedPluginItemsParams {
  nativeOcrPlugins: readonly NativePluginInfo[];
  nativeTranslatorPlugins: readonly NativePluginInfo[];
  nativeSpeechPlugins: readonly NativePluginInfo[];
  nativeTtsPlugins: readonly NativePluginInfo[];
  dynamicTranslators: readonly DynamicExtensionInfo[];
  dynamicOcrEngines: readonly DynamicExtensionInfo[];
  disabledPlugins: readonly string[];
  activeTranslationProvider?: string;
  activeOcrEngine?: string;
  activeSpeechProvider?: string;
  activeTtsProvider?: string;
  isOcrPluginSelected: (plugin: NativePluginInfo) => boolean;
  isTranslatorPluginSelected: (plugin: NativePluginInfo) => boolean;
  isSpeechPluginSelected: (plugin: NativePluginInfo) => boolean;
  isTtsPluginSelected: (plugin: NativePluginInfo) => boolean;
  onSelectMain: (category: PluginCategory, value: string) => void;
  onToggleNative: (id: string, enabled: boolean) => void;
  onToggleTranslator: (id: string, currentEnabled: boolean) => void;
  onToggleOcr: (id: string, currentEnabled: boolean) => void;
  renderEngineIcon: (id: string, name: string, category: PluginCategory) => React.ReactNode;
  renderMethodIcon: (type: string) => React.ReactNode;
  t: { (key: string): string; (key: string, params: Record<string, unknown>): string };
}

interface BuiltinEngineDef {
  id: string;
  name: string;
  description: string;
  originBadge: string;
  developer: string;
  version: string;
  filePath: string;
  supportedMethods: string;
  verificationStatus: string;
  iconId?: string;
  permanent?: boolean;
  isSelected: boolean;
}

export function buildAllUnifiedPluginItems({
  nativeOcrPlugins,
  nativeTranslatorPlugins,
  nativeSpeechPlugins,
  nativeTtsPlugins,
  dynamicTranslators,
  dynamicOcrEngines,
  disabledPlugins,
  activeTranslationProvider,
  activeOcrEngine,
  activeSpeechProvider,
  activeTtsProvider,
  isOcrPluginSelected,
  isTranslatorPluginSelected,
  isSpeechPluginSelected,
  isTtsPluginSelected,
  onSelectMain,
  onToggleNative,
  onToggleTranslator,
  onToggleOcr,
  renderEngineIcon,
  renderMethodIcon,
  t,
}: BuildAllUnifiedPluginItemsParams): UnifiedPluginItem[] {
  const items: UnifiedPluginItem[] = [];
  const verifiedNative = t('plugin.verifiedStableAbi');
  const verifiedBuiltin = t('plugin.verifiedBuiltin');
  const verifiedOfficial = t('plugin.verifiedOfficial');
  const verifiedDynamic = t('plugin.verifiedDynamicSandbox');
  const builtinBadge = t('plugin.originBuiltin');
  const disabledSet = new Set(disabledPlugins);

  const appendNativeCategory = (cfg: {
    plugins: readonly NativePluginInfo[];
    category: PluginCategory;
    uniqueKeyPrefix: string;
    categoryBadge: string;
    descMap: Record<string, string>;
    fallbackDescKey: string;
    isSelected: (p: NativePluginInfo) => boolean;
    resolveName?: (p: NativePluginInfo) => string;
    registerAliases?: (p: NativePluginInfo, seen: Set<string>) => void;
  }): Set<string> => {
    const seen = new Set<string>();
    for (const p of cfg.plugins) {
      const cleanNameLower = cleanPluginName(p.name).toLowerCase();
      const idLower = p.id.toLowerCase();
      if (seen.has(cleanNameLower) || seen.has(idLower)) continue;
      seen.add(cleanNameLower);
      seen.add(idLower);
      cfg.registerAliases?.(p, seen);

      const displayName = cfg.resolveName ? cfg.resolveName(p) : cleanPluginName(p.name);
      const description =
        cfg.descMap[p.id] || t(cfg.fallbackDescKey, { file: p.file_name });
      const fileName = p.file_name || `${p.id}.dll`;

      items.push(
        buildUnifiedPluginItem({
          uniqueKey: `${cfg.uniqueKeyPrefix}:${p.id}`,
          id: p.id,
          name: displayName,
          description,
          type: 'native',
          category: cfg.category,
          originBadge: '.DLL (C-ABI)',
          categoryBadge: cfg.categoryBadge,
          enabled: !disabledSet.has(p.id),
          isActiveMain: cfg.isSelected(p),
          icon: renderEngineIcon(p.id, p.name, cfg.category),
          renderMethodIcon,
          developer: getPluginDeveloper(p.id),
          version: '1.0.0 (abi_stable)',
          fileName,
          filePath: p.path || `plugins/${fileName}`,
          verificationStatus: verifiedNative,
          supportedMethods: getPluginMethods('native', cfg.category, p.id, undefined, t),
          onSelectMain: () => onSelectMain(cfg.category, p.id),
          onToggle: (enabled: boolean) => onToggleNative(p.id, enabled),
        })
      );
    }
    return seen;
  };

  const appendBuiltinCategory = (
    category: 'speech' | 'tts',
    uniqueKeyPrefix: string,
    categoryBadge: string,
    seen: Set<string>,
    entries: readonly BuiltinEngineDef[]
  ) => {
    for (const b of entries) {
      const idLower = b.id.toLowerCase();
      if (seen.has(idLower)) continue;
      seen.add(idLower);

      items.push(
        buildUnifiedPluginItem({
          uniqueKey: `${uniqueKeyPrefix}:${b.id}`,
          id: b.id,
          name: b.name,
          description: b.description,
          type: 'builtin',
          category,
          originBadge: b.originBadge,
          categoryBadge,
          enabled: b.permanent ? true : !disabledSet.has(b.id),
          isActiveMain: b.isSelected,
          icon: renderEngineIcon(b.iconId || b.id, b.name, category),
          renderMethodIcon,
          developer: b.developer,
          version: b.version,
          fileName: b.originBadge,
          filePath: b.filePath,
          verificationStatus: b.verificationStatus,
          supportedMethods: b.supportedMethods,
          onSelectMain: () => onSelectMain(category, b.id),
          onToggle: b.permanent
            ? undefined
            : (enabled: boolean) => onToggleNative(b.id, enabled),
        })
      );
    }
  };

  const appendDynamicCategory = (cfg: {
    plugins: readonly DynamicExtensionInfo[];
    category: 'translator' | 'ocr';
    uniqueKeyPrefix: string;
    categoryBadge: string;
    fallbackDescKey: string;
    folderName: string;
    isSelected: (p: DynamicExtensionInfo) => boolean;
    getEnabled: (p: DynamicExtensionInfo) => boolean;
    onToggle: (p: DynamicExtensionInfo) => void;
  }) => {
    for (const p of cfg.plugins) {
      const ver = p.version || '1.0';
      const enabled = cfg.getEnabled(p);
      items.push(
        buildUnifiedPluginItem({
          uniqueKey: `${cfg.uniqueKeyPrefix}:${p.id}`,
          id: p.id,
          name: p.name,
          description: p.description || t(cfg.fallbackDescKey, { id: p.id }),
          type: 'dynamic',
          category: cfg.category,
          originBadge: `QuickJS v${ver}`,
          categoryBadge: cfg.categoryBadge,
          enabled,
          isActiveMain: cfg.isSelected(p),
          icon: renderEngineIcon(p.id, p.name, cfg.category),
          renderMethodIcon,
          developer: getPluginDeveloper(p.id, p.author),
          version: `v${ver}`,
          fileName: `${p.id}.js`,
          filePath: p.path || `extensions/${cfg.folderName}/${p.id}.js`,
          verificationStatus: verifiedDynamic,
          supportedMethods: getPluginMethods('dynamic', cfg.category, p.id, p, t),
          dynamicExt: p,
          configSchema: p.configSchema,
          onSelectMain: () => onSelectMain(cfg.category, `dynamic:${p.id}`),
          onToggle: () => cfg.onToggle(p),
        })
      );
    }
  };

  // 1. Native OCR plugins
  appendNativeCategory({
    plugins: nativeOcrPlugins,
    category: 'ocr',
    uniqueKeyPrefix: 'native:ocr',
    categoryBadge: 'OCR',
    descMap: {
      windows_ocr: t('plugin.descWindowsOcr'),
      one_ocr: t('plugin.descOneOcr'),
      google_vision_ocr: t('plugin.descGoogleVisionOcr'),
      tesseract_ocr: t('plugin.descTesseractOcr'),
      rapid_ocr: t('plugin.descRapidOcr'),
      baidu_ocr: t('plugin.descBaiduOcr'),
      capture2text_ocr: t('plugin.descCapture2TextOcr'),
    },
    fallbackDescKey: 'plugin.descNativeOcrFallback',
    isSelected: isOcrPluginSelected,
  });

  // 2. Native Translator plugins
  appendNativeCategory({
    plugins: nativeTranslatorPlugins,
    category: 'translator',
    uniqueKeyPrefix: 'native:trans',
    categoryBadge: t('plugin.categoryTranslator'),
    descMap: {
      google_free_translator: t('plugin.descGoogleFreeTrans'),
      deepl_translator: t('plugin.descDeepLTrans'),
      custom_llm_translator: t('plugin.descCustomLlmTrans'),
      grok_translator: t('plugin.descGrokTrans'),
      grok_translator_plugin: t('plugin.descGrokTrans'),
    },
    fallbackDescKey: 'plugin.descNativeTransFallback',
    isSelected: isTranslatorPluginSelected,
  });

  // 3. Native Speech plugins
  const seenSpeech = appendNativeCategory({
    plugins: nativeSpeechPlugins,
    category: 'speech',
    uniqueKeyPrefix: 'native:speech',
    categoryBadge: t('plugin.categorySpeech'),
    descMap: {
      groq_whisper: t('plugin.descGroqWhisper'),
      openai_whisper: t('plugin.descOpenaiWhisper'),
      custom_whisper: t('plugin.descCustomWhisper'),
    },
    fallbackDescKey: 'plugin.descNativeSpeechFallback',
    isSelected: isSpeechPluginSelected,
  });

  // 3a. Built-in Speech STT engines
  appendBuiltinCategory('speech', 'builtin:speech', t('plugin.categorySpeech'), seenSpeech, [
    {
      id: 'WebSpeech',
      name: 'Web Speech API (WebView2)',
      description: t('plugin.descWebSpeechStt'),
      originBadge: builtinBadge,
      developer: 'Microsoft / Chromium',
      version: 'System Web API',
      filePath: 'webkitSpeechRecognition',
      supportedMethods: t('plugin.methodsWebSpeechStt'),
      verificationStatus: verifiedBuiltin,
      isSelected: activeSpeechProvider === 'WebSpeech',
    },
    {
      id: 'Edge',
      name: 'Microsoft Edge On-Device',
      description: t('plugin.descEdgeOnDeviceStt'),
      originBadge: builtinBadge,
      developer: 'Microsoft',
      version: 'Edge On-Device AI',
      filePath: 'Edge Chromium Speech Engine',
      supportedMethods: t('plugin.methodsEdgeOnDeviceStt'),
      verificationStatus: verifiedBuiltin,
      isSelected: activeSpeechProvider === 'Edge',
    },
  ]);

  // 3b. Native TTS plugins
  const seenTts = appendNativeCategory({
    plugins: nativeTtsPlugins,
    category: 'tts',
    uniqueKeyPrefix: 'native:tts',
    categoryBadge: t('plugin.categoryTts'),
    descMap: {
      piper_tts: t('plugin.descPiperTts'),
      pocket_tts: t('plugin.descPocketTts'),
      openai_tts: t('plugin.descOpenaiTts'),
      custom_http_tts: t('plugin.descCustomHttpTts'),
    },
    fallbackDescKey: 'plugin.descNativeTtsFallback',
    isSelected: isTtsPluginSelected,
    resolveName: (p) =>
      p.id === 'openai_tts'
        ? 'OpenAI TTS Cloud'
        : p.id === 'custom_http_tts'
          ? t('plugin.nameCustomHttpTts')
          : cleanPluginName(p.name),
    registerAliases: (p, seen) => {
      if (p.id === 'openai_tts') seen.add('openai');
      if (p.id === 'custom_http_tts') seen.add('custom_http');
    },
  });

  // 3c. Built-in TTS Engines
  appendBuiltinCategory('tts', 'builtin:tts', t('plugin.categoryTts'), seenTts, [
    {
      id: 'web_speech',
      iconId: 'web_speech_tts',
      name: 'Web Speech API',
      description: t('plugin.descWebSpeechTts'),
      originBadge: builtinBadge,
      developer: 'Microsoft / Chromium',
      version: 'System Web API',
      filePath: 'window.speechSynthesis',
      supportedMethods: t('plugin.methodsWebSpeechTts'),
      verificationStatus: verifiedBuiltin,
      permanent: true,
      isSelected: activeTtsProvider === 'web_speech' || !activeTtsProvider,
    },
    {
      id: 'openai',
      name: 'OpenAI TTS Cloud',
      description: t('plugin.descOpenaiTts'),
      originBadge: t('plugin.originCloudApi'),
      developer: 'OpenAI',
      version: 'v1 / Audio Speech',
      filePath: 'https://api.openai.com/v1/audio/speech',
      supportedMethods: 'tts-1, tts-1-hd (alloy, echo, fable, onyx, nova, shimmer)',
      verificationStatus: verifiedOfficial,
      isSelected: activeTtsProvider === 'openai',
    },
    {
      id: 'custom_http',
      name: t('plugin.nameCustomHttpTts'),
      description: t('plugin.descCustomHttpTts'),
      originBadge: t('plugin.originHttpServer'),
      developer: 'Open-Source Community',
      version: 'REST Audio Speech',
      filePath: 'http://localhost:8880/v1/audio/speech',
      supportedMethods: 'Kokoro TTS, ElevenLabs-compatible, Ollama, LocalAI',
      verificationStatus: verifiedOfficial,
      isSelected: activeTtsProvider === 'custom_http',
    },
  ]);

  // 4. Dynamic Translators (QuickJS)
  appendDynamicCategory({
    plugins: dynamicTranslators,
    category: 'translator',
    uniqueKeyPrefix: 'dynamic:trans',
    categoryBadge: t('plugin.categoryTranslator'),
    fallbackDescKey: 'plugin.descDynamicTransFallback',
    folderName: 'translators',
    isSelected: (p) =>
      activeTranslationProvider === `dynamic:${p.id}` || activeTranslationProvider === p.id,
    getEnabled: (p) => p.enabled ?? true,
    onToggle: (p) => onToggleTranslator(p.id, p.enabled ?? true),
  });

  // 5. Dynamic OCR Engines (QuickJS)
  appendDynamicCategory({
    plugins: dynamicOcrEngines,
    category: 'ocr',
    uniqueKeyPrefix: 'dynamic:ocr',
    categoryBadge: 'OCR',
    fallbackDescKey: 'plugin.descDynamicOcrFallback',
    folderName: 'ocr',
    isSelected: (p) => activeOcrEngine === `dynamic:${p.id}`,
    getEnabled: (p) => p.enabled,
    onToggle: (p) => onToggleOcr(p.id, p.enabled),
  });

  return items;
}
