import type { NativePluginInfo } from '../../types/index.ts';
import type { SearchableSelectGroup, SearchableSelectOption } from '../../components/common/SearchableSelect.tsx';
import {
  buildExternalNativePluginOption,
  buildExternalNativePluginOptions,
  createPluginDisabledChecker,
  createReadiness,
  engineT as t,
  filterExternalNativePlugins,
  hasNativePlugin,
} from './shared.ts';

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

  const isGroqReady =
    !isPluginDisabled('groq_whisper') && (!hideUnready || Boolean(groqApiKey?.trim()));
  const isOpenAiReady =
    !isPluginDisabled('openai_whisper') && (!hideUnready || Boolean(openaiApiKey?.trim()));
  const isCustomWhisperReady = !isPluginDisabled('custom_whisper');

  const builtinSpeechIds = new Set([
    'groq_whisper',
    'openai_whisper',
    'custom_whisper',
    'chrome_speech',
  ]);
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
        {
          text: isOpenAiDll ? '.DLL' : t('engineBadges.cloudApi'),
          type: isOpenAiDll ? 'dll' : 'api',
        },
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
        {
          text: isCustomWhisperDll ? '.DLL' : t('engineMeta.badges.serverApi'),
          type: isCustomWhisperDll ? 'dll' : 'api',
        },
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
      value: 'moonshine',
      label: 'Moonshine ASR',
      description: t('engineMeta.options.moonshineDesc'),
      badge: 'ULTRA-FAST GGUF',
      badgeType: 'neural' as const,
      iconId: 'whistle_speech',
      keywords: ['moonshine', 'streaming', 'tiny', 'base', 'cpu', 'fast', 'transcribe.cpp', 'gguf', 'offline'],
      readiness: createReadiness('ready', t('engineMeta.readiness.modelCenterRuntime')),
    },
    {
      value: 'funasr-nano',
      label: 'Fun-ASR Nano',
      description: t('engineMeta.options.funasrNanoDesc'),
      badge: 'MULTILINGUAL GGUF',
      badgeType: 'neural' as const,
      iconId: 'whistle_speech',
      keywords: ['funasr', 'fun-asr', 'nano', 'japanese', 'chinese', 'multilingual', 'transcribe.cpp', 'gguf', 'offline'],
      readiness: createReadiness('ready', t('engineMeta.readiness.modelCenterRuntime')),
    },
    {
      value: 'medasr',
      label: 'MedASR (Clinical)',
      description: t('engineMeta.options.medasrDesc'),
      badge: 'MEDICAL GGUF',
      badgeType: 'neural' as const,
      iconId: 'whistle_speech',
      keywords: ['medasr', 'medical', 'clinical', 'dictation', 'en', 'transcribe.cpp', 'gguf', 'offline'],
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
      value: 'moss-transcribe-diarize',
      label: 'MOSS Transcribe-Diarize 0.9B',
      description: t('engineMeta.options.mossDiarizeDesc', {
        defaultValue: 'Local audio.cpp transcription with native speaker diarization and timestamps.',
      }),
      badge: 'ASR + DIARIZE',
      badgeType: 'neural' as const,
      iconId: 'whistle_speech',
      keywords: ['moss', 'diarize', 'speaker', 'diarization', 'audiocpp', 'gguf', 'stt', 'asr'],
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

// ---------------------------------------------------------------------------
// TTS Engines Categorization
// ---------------------------------------------------------------------------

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
        {
          text: isPiperDll ? '.DLL' : t('engineBadges.local'),
          type: isPiperDll ? 'dll' : 'offline',
        },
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
        {
          text: isPocketDll ? '.DLL' : t('engineBadges.local'),
          type: isPocketDll ? 'dll' : 'offline',
        },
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
  const isOpenAiReady =
    !isPluginDisabled('openai') && (!hideUnready || Boolean(openaiApiKey?.trim()));
  if (isOpenAiReady) {
    cloudOptions.push({
      value: 'openai',
      label: 'OpenAI TTS Cloud',
      description: t('engineMeta.options.openaiTtsDesc'),
      badge: isOpenAiDll ? '.DLL' : t('engineBadges.cloudApi'),
      badgeType: isOpenAiDll ? 'dll' : 'api',
      badges: [
        {
          text: isOpenAiDll ? '.DLL' : t('engineBadges.cloudApi'),
          type: isOpenAiDll ? 'dll' : 'api',
        },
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
        {
          text: isCustomHttpDll ? '.DLL' : t('engineBadges.httpServer'),
          type: isCustomHttpDll ? 'dll' : 'api',
        },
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
