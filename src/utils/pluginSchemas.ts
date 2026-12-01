import type { AppSettings, PluginDescriptor, PluginConfigField } from '../types';
import i18n from '../i18n/index.ts';
import { downloadTextFile } from '../shared-ui/utils/download.ts';

const t = (key: string): string => String(i18n.t(key));

/**
 * Strips leading engine namespace prefixes (`plugin:`, `dynamic:`, `builtin:`).
 */
export function stripPluginPrefixes(id: string): string {
  return id.trim().replace(/^(?:(?:plugin|dynamic|builtin):)+/i, '').trim();
}

/**
 * Clean plugin ID by removing common prefixes and resolving known aliases.
 */
export function normalizePluginId(
  id: string,
  kind?: 'ocr' | 'translator' | 'speech' | 'tts'
): string {
  const trimmed = id.trim();
  const hasDynamicPrefix = trimmed.toLowerCase().startsWith('dynamic:');
  const base = stripPluginPrefixes(trimmed);
  const lower = base.toLowerCase();
  if (lower === 'baidu') {
    if (kind === 'translator' || (hasDynamicPrefix && kind !== 'ocr')) {
      return 'baidu';
    }
    return 'baidu_ocr';
  }
  switch (lower) {
    case 'deepl':
      return 'deepl_translator';
    case 'customllm':
    case 'custom_llm':
      return 'custom_llm_translator';
    case 'grok':
    case 'grokweb':
    case 'grok_translator_plugin':
      return 'grok_translator';
    case 'tesseract':
      return 'tesseract_ocr';
    case 'oneocr':
    case 'windows_oneocr':
    case 'windows_one_ocr':
    case 'snipping_ocr':
      return 'one_ocr';
    case 'capture2text':
      return 'capture2text_ocr';
    case 'google_vision':
      return 'google_vision_ocr';
    case 'ocr_space':
    case 'ocrspace':
      return 'ocr_space';
    case 'opus_mt':
    case 'opus':
      return 'opus_mt_translator';
    case 'piper':
      return 'piper_tts';
    case 'pocket':
      return 'pocket_tts';
    case 'whistle':
    case 'whistle_stt':
      return 'whistle_speech';
    case 'transcribe':
    case 'local_asr':
    case 'transcribe_cpp':
      return 'local_gguf';
    case 'groqwhisper':
      return 'groq_whisper';
    case 'openaiwhisper':
      return 'openai_whisper';
    case 'customwhisper':
      return 'custom_whisper';
    case 'chromewebspeech':
    case 'chromespeech':
    case 'webspeech':
      return 'chrome_speech';
    default:
      return base;
  }
}

function buildPluginDescriptors(): Record<string, PluginDescriptor> {
  return {
    // 1. Translators
    deepl_translator: {
      schema: [
        {
          id: 'api_key',
          label: t('pluginSchemas.fields.deeplKeyLabel'),
          type: 'secret',
          required: true,
          placeholder: t('pluginSchemas.fields.deeplKeyPlaceholder'),
          hint: t('pluginSchemas.fields.deeplKeyHint'),
        },
      ],
      capabilities: {
        isCloudApi: true,
        requiresNetwork: true,
      },
    },

    custom_llm_translator: {
      schema: [
        {
          id: 'api_url',
          label: t('pluginSchemas.fields.llmUrlLabel'),
          type: 'text',
          defaultValue: 'https://api.openai.com/v1',
          placeholder: 'https://api.openai.com/v1',
          urlProtocol: true,
          hint: t('pluginSchemas.fields.llmUrlHint'),
        },
        {
          id: 'model',
          label: t('pluginSchemas.fields.llmModelLabel'),
          type: 'text',
          defaultValue: 'gpt-4o-mini',
          placeholder: 'gpt-4o-mini',
          hint: t('pluginSchemas.fields.llmModelHint'),
        },
        {
          id: 'api_key',
          label: t('pluginSchemas.fields.llmKeyLabel'),
          type: 'secret',
          placeholder: 'sk-...',
          hint: t('pluginSchemas.fields.llmKeyHint'),
        },
      ],
      capabilities: {
        isAi: true,
        requiresNetwork: true,
      },
    },

    grok_translator: {
      schema: [
        {
          id: 'chrome_path',
          label: t('pluginSchemas.fields.grokChromeLabel'),
          type: 'file_path',
          fileFilter: { name: 'Google Chrome', extensions: ['exe'] },
          placeholder: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          hint: t('pluginSchemas.fields.grokChromeHint'),
        },
        {
          id: 'profile_dir',
          label: t('pluginSchemas.fields.grokProfileLabel'),
          type: 'directory_path',
          placeholder: t('pluginSchemas.fields.grokProfilePlaceholder'),
          hint: t('pluginSchemas.fields.grokProfileHint'),
        },
      ],
      capabilities: {
        isScraper: true,
        requiresNetwork: true,
      },
    },

    opus_mt_translator: {
      schema: [
        {
          id: 'pair',
          label: t('pluginSchemas.fields.opusPairLabel'),
          type: 'select',
          defaultValue: 'pl-en',
          options: [
            { value: 'pl-en', label: t('pluginSchemas.fields.opusPlEn') },
            { value: 'de-en', label: t('pluginSchemas.fields.opusDeEn') },
            { value: 'en-de', label: t('pluginSchemas.fields.opusEnDe') },
            { value: 'fr-en', label: t('pluginSchemas.fields.opusFrEn') },
            { value: 'en-fr', label: t('pluginSchemas.fields.opusEnFr') },
            { value: 'es-en', label: t('pluginSchemas.fields.opusEsEn') },
            { value: 'en-es', label: t('pluginSchemas.fields.opusEnEs') },
            { value: 'ja-en', label: t('pluginSchemas.fields.opusJaEn') },
            { value: 'zh-en', label: t('pluginSchemas.fields.opusZhEn') },
            { value: 'ru-en', label: t('pluginSchemas.fields.opusRuEn') },
            { value: 'mul-en', label: t('pluginSchemas.fields.opusMulEn') },
          ],
        },
        {
          id: 'device',
          label: t('pluginSchemas.common.deviceLabel'),
          type: 'select',
          defaultValue: 'cpu',
          options: [
            {
              value: 'cpu',
              label: t('pluginSchemas.common.cpuGameSafe'),
              hint: t('pluginSchemas.common.cpuGameSafeHint'),
            },
            {
              value: 'gpu',
              label: t('pluginSchemas.common.gpuDirectml'),
              hint: t('pluginSchemas.common.gpuDirectmlHint'),
            },
          ],
        },
        {
          id: 'models_dir',
          label: t('pluginSchemas.fields.opusModelsDirLabel'),
          type: 'directory_path',
          placeholder: t('pluginSchemas.fields.opusModelsDirPlaceholder'),
          hint: t('pluginSchemas.fields.opusModelsDirHint'),
        },
      ],
      capabilities: {
        isLocal: true,
        requiresNetwork: false,
        modelRequirement: {
          engine: 'opus_mt_translator',
          modelId: 'dynamic_pair',
          title: 'Opus-MT (Helsinki-NLP ONNX)',
          description: t('pluginSchemas.fields.opusReqDesc'),
          canDownload: true,
          modelsDirSettingKey: 'opus_models_dir',
        },
      },
    },

    // 2. OCR
    one_ocr: {
      schema: [
        {
          id: 'models_dir',
          label: t('pluginSchemas.fields.oneOcrDirLabel'),
          type: 'directory_path',
          placeholder: t('pluginSchemas.fields.oneOcrDirPlaceholder'),
          hint: t('pluginSchemas.fields.oneOcrDirHint'),
        },
        {
          id: 'dll_path',
          label: t('pluginSchemas.fields.oneOcrDllLabel'),
          type: 'file_path',
          fileFilter: { name: t('pluginSchemas.common.dllFilterName'), extensions: ['dll'] },
          placeholder: t('pluginSchemas.fields.oneOcrDllPlaceholder'),
          hint: t('pluginSchemas.fields.oneOcrDllHint'),
        },
        {
          id: 'model_path',
          label: t('pluginSchemas.fields.oneOcrModelLabel'),
          type: 'file_path',
          fileFilter: { name: 'OneOCR Model', extensions: ['onemodel'] },
          placeholder: t('pluginSchemas.fields.oneOcrModelPlaceholder'),
          hint: t('pluginSchemas.fields.oneOcrModelHint'),
        },
      ],
      capabilities: {
        isLocal: true,
        isAi: true,
        requiresNetwork: false,
      },
    },

    tesseract_ocr: {
      schema: [
        {
          id: 'executable_path',
          label: t('pluginSchemas.fields.tessExeLabel'),
          type: 'file_path',
          required: true,
          fileFilter: { name: 'Tesseract OCR', extensions: ['exe'] },
          placeholder: 'C:\\Program Files\\Tesseract-OCR\\tesseract.exe',
          hint: t('pluginSchemas.fields.tessExeHint'),
        },
      ],
      capabilities: {
        isLocal: true,
        requiresNetwork: false,
        modelRequirement: {
          engine: 'tesseract_ocr',
          modelId: 'tesseract',
          title: t('pluginSchemas.fields.tessReqTitle'),
          description: t('pluginSchemas.fields.tessReqDesc'),
          canDownload: true,
          isBinaryTool: true,
          downloadLabelKey: 'settings.downloadInstallerExe',
        },
      },
    },

    capture2text_ocr: {
      schema: [
        {
          id: 'executable_path',
          label: t('pluginSchemas.fields.c2tExeLabel'),
          type: 'file_path',
          required: true,
          fileFilter: { name: 'Capture2Text CLI', extensions: ['exe'] },
          placeholder: 'D:\\Capture2Text\\Capture2Text_CLI.exe',
          hint: t('pluginSchemas.fields.c2tExeHint'),
        },
      ],
      capabilities: {
        isLocal: true,
        requiresNetwork: false,
        modelRequirement: {
          engine: 'capture2text_ocr',
          modelId: 'capture2text',
          title: t('pluginSchemas.fields.c2tReqTitle'),
          description: t('pluginSchemas.fields.c2tReqDesc'),
          canDownload: true,
          isBinaryTool: true,
          downloadLabelKey: 'settings.downloadArchiveZip',
        },
      },
    },

    mirage_ocr: {
      schema: [
        {
          id: 'tier',
          label: t('pluginSchemas.fields.mirageTierLabel'),
          type: 'select',
          defaultValue: 'mirage',
          options: [
            {
              value: 'mirage',
              label: t('pluginSchemas.fields.mirageTierOpt'),
              hint: t('pluginSchemas.fields.mirageTierHint'),
            },
          ],
        },
        {
          id: 'model_path',
          label: t('pluginSchemas.fields.mirageModelLabel'),
          type: 'file_path',
          fileFilter: { name: 'Cactus Model Weights', extensions: ['cact', 'bin', 'onnx'] },
          placeholder: t('pluginSchemas.fields.mirageModelPlaceholder'),
          hint: t('pluginSchemas.fields.mirageModelHint'),
        },
        {
          id: 'dll_path',
          label: t('pluginSchemas.fields.mirageDllLabel'),
          type: 'file_path',
          fileFilter: { name: t('pluginSchemas.common.dllFilterName'), extensions: ['dll'] },
          placeholder: t('pluginSchemas.fields.mirageDllPlaceholder'),
          hint: t('pluginSchemas.fields.mirageDllHint'),
        },
        {
          id: 'device',
          label: t('pluginSchemas.common.deviceLabel'),
          type: 'select',
          defaultValue: 'cpu',
          options: [
            {
              value: 'cpu',
              label: t('pluginSchemas.common.cpuSimd'),
              hint: t('pluginSchemas.common.cpuSimdCactusHint'),
            },
            {
              value: 'gpu',
              label: t('pluginSchemas.common.gpuExperimental'),
              hint: t('pluginSchemas.common.gpuExperimentalOffloadHint'),
            },
          ],
        },
      ],
      capabilities: {
        isLocal: true,
        isAi: true,
        requiresNetwork: false,
        modelRequirement: {
          engine: 'mirage_ocr',
          modelId: 'mirage',
          title: 'Mirage OCR (Cactus Compute)',
          description: t('pluginSchemas.fields.mirageReqDesc'),
          canDownload: true,
        },
      },
    },

    pp_ocrv6: {
      schema: [
        {
          id: 'tier',
          label: t('pluginSchemas.fields.ppOcrTierLabel'),
          type: 'select',
          defaultValue: 'small',
          options: [
            {
              value: 'tiny',
              label: t('pluginSchemas.fields.ppOcrTinyLabel'),
              hint: t('pluginSchemas.fields.ppOcrTinyHint'),
            },
            {
              value: 'small',
              label: t('pluginSchemas.fields.ppOcrSmallLabel'),
              hint: t('pluginSchemas.fields.ppOcrSmallHint'),
            },
            {
              value: 'medium',
              label: t('pluginSchemas.fields.ppOcrMediumLabel'),
              hint: t('pluginSchemas.fields.ppOcrMediumHint'),
            },
          ],
        },
        {
          id: 'device',
          label: t('pluginSchemas.common.deviceLabel'),
          type: 'select',
          defaultValue: 'cpu',
          options: [
            {
              value: 'cpu',
              label: t('pluginSchemas.common.cpuGameSafe'),
              hint: t('pluginSchemas.common.cpuGameSafeHint'),
            },
            {
              value: 'gpu',
              label: t('pluginSchemas.common.gpuDirectml'),
              hint: t('pluginSchemas.common.gpuDirectmlDx12Hint'),
            },
          ],
        },
        {
          id: 'models_dir',
          label: t('pluginSchemas.fields.ppOcrDirLabel'),
          type: 'directory_path',
          placeholder: t('pluginSchemas.fields.ppOcrDirPlaceholder'),
          hint: t('pluginSchemas.fields.ppOcrDirHint'),
        },
      ],
      capabilities: {
        isLocal: true,
        isAi: true,
        requiresNetwork: false,
        modelRequirement: {
          engine: 'pp_ocrv6',
          modelId: 'dynamic_tier',
          title: 'PP-OCRv6 ONNX (PaddleOCR)',
          description: t('pluginSchemas.fields.ppOcrReqDesc'),
          canDownload: true,
          modelsDirSettingKey: 'pp_ocrv6_models_dir',
          tierSettingKey: 'pp_ocrv6_tier',
        },
      },
    },

    rapid_ocr: {
      schema: [
        {
          id: 'tier',
          label: t('pluginSchemas.fields.rapidTierLabel'),
          type: 'select',
          defaultValue: 'ppocrv6-small',
          options: [
            {
              value: 'ppocrv6-small',
              label: t('pluginSchemas.fields.rapidTierOpt'),
              hint: t('pluginSchemas.fields.rapidTierHint'),
            },
          ],
        },
        {
          id: 'device',
          label: t('pluginSchemas.common.deviceLabel'),
          type: 'select',
          defaultValue: 'cpu',
          options: [
            {
              value: 'cpu',
              label: t('pluginSchemas.common.cpuGameSafe'),
              hint: t('pluginSchemas.common.cpuGameSafeHint'),
            },
            {
              value: 'gpu',
              label: t('pluginSchemas.common.gpuDirectml'),
              hint: t('pluginSchemas.common.gpuDirectmlDx12Hint'),
            },
          ],
        },
        {
          id: 'models_dir',
          label: t('pluginSchemas.fields.rapidDirLabel'),
          type: 'directory_path',
          placeholder: t('pluginSchemas.fields.rapidDirPlaceholder'),
          hint: t('pluginSchemas.fields.rapidDirHint'),
        },
      ],
      capabilities: {
        isLocal: true,
        isAi: true,
        requiresNetwork: false,
        modelRequirement: {
          engine: 'rapid_ocr',
          modelId: 'ppocrv6-small',
          title: 'RapidOCR (ONNX Runtime)',
          description: t('pluginSchemas.fields.rapidReqDesc'),
          canDownload: true,
          modelsDirSettingKey: 'rapid_ocr_models_dir',
        },
      },
    },

    pp_doclayout: {
      schema: [
        {
          id: 'tier',
          label: t('pluginSchemas.fields.docLayoutTierLabel'),
          type: 'select',
          defaultValue: 'pp_doclayout_s',
          options: [
            {
              value: 'pp_doclayout_s',
              label: t('pluginSchemas.fields.docLayoutTierOpt'),
              hint: t('pluginSchemas.fields.docLayoutTierHint'),
            },
          ],
        },
        {
          id: 'device',
          label: t('pluginSchemas.common.deviceLabel'),
          type: 'select',
          defaultValue: 'cpu',
          options: [
            {
              value: 'cpu',
              label: t('pluginSchemas.common.cpuGameSafe'),
              hint: t('pluginSchemas.common.cpuGameSafeHint'),
            },
            {
              value: 'gpu',
              label: t('pluginSchemas.common.gpuDirectml'),
              hint: t('pluginSchemas.common.gpuDirectmlDx12Hint'),
            },
          ],
        },
        {
          id: 'model_path',
          label: t('pluginSchemas.fields.docLayoutPathLabel'),
          type: 'file_path',
          fileFilter: { name: t('pluginSchemas.common.onnxFilterName'), extensions: ['onnx'] },
          placeholder: t('pluginSchemas.fields.docLayoutPathPlaceholder'),
          hint: t('pluginSchemas.fields.docLayoutPathHint'),
        },
      ],
      capabilities: {
        isLocal: true,
        isAi: true,
        requiresNetwork: false,
        modelRequirement: {
          engine: 'pp_doclayout',
          modelId: 'pp_doclayout_s',
          title: t('pluginSchemas.fields.docLayoutReqTitle'),
          description: t('pluginSchemas.fields.docLayoutReqDesc'),
          canDownload: true,
        },
      },
    },

    baidu_ocr: {
      schema: [
        {
          id: 'app_id',
          label: 'App ID (Baidu AI Cloud)',
          type: 'text',
          placeholder: t('pluginSchemas.fields.baiduAppIdPlaceholder'),
        },
        {
          id: 'api_key',
          label: t('pluginSchemas.fields.baiduApiKeyLabel'),
          type: 'secret',
          required: true,
          placeholder: t('pluginSchemas.fields.baiduApiKeyPlaceholder'),
        },
        {
          id: 'secret_key',
          label: t('pluginSchemas.fields.baiduSecretLabel'),
          type: 'secret',
          required: true,
          placeholder: t('pluginSchemas.fields.baiduSecretPlaceholder'),
        },
      ],
      capabilities: {
        isCloudApi: true,
        requiresNetwork: true,
      },
    },

    google_vision_ocr: {
      schema: [
        {
          id: 'creds_path',
          label: t('pluginSchemas.fields.gvisionCredsLabel'),
          type: 'secret',
          placeholder: t('pluginSchemas.fields.gvisionCredsPlaceholder'),
          hint: t('pluginSchemas.fields.gvisionCredsHint'),
        },
      ],
      capabilities: {
        isCloudApi: true,
        requiresNetwork: true,
      },
    },

    ocr_space: {
      schema: [
        {
          id: 'api_key',
          label: t('pluginSchemas.fields.ocrSpaceKeyLabel'),
          type: 'secret',
          placeholder: 'K8...',
          hint: t('pluginSchemas.fields.ocrSpaceKeyHint'),
        },
      ],
      capabilities: {
        isCloudApi: true,
        requiresNetwork: true,
      },
    },

    // 3. Speech STT
    groq_whisper: {
      schema: [
        {
          id: 'api_key',
          label: 'Groq Cloud API Key (Whisper LPU)',
          type: 'secret',
          required: true,
          placeholder: 'gsk_...',
          hint: t('pluginSchemas.fields.groqWhisperHint'),
        },
      ],
      capabilities: {
        isCloudApi: true,
        isAi: true,
        requiresNetwork: true,
      },
    },

    openai_whisper: {
      schema: [
        {
          id: 'api_key',
          label: 'OpenAI API Key (Whisper Cloud)',
          type: 'secret',
          required: true,
          placeholder: 'sk-...',
          hint: t('pluginSchemas.fields.openaiWhisperHint'),
        },
      ],
      capabilities: {
        isCloudApi: true,
        isAi: true,
        requiresNetwork: true,
      },
    },

    custom_whisper: {
      schema: [
        {
          id: 'endpoint',
          label: t('pluginSchemas.fields.customWhisperUrlLabel'),
          type: 'text',
          placeholder: 'http://localhost:8000/v1/audio/transcriptions',
          urlProtocol: true,
          hint: t('pluginSchemas.fields.customWhisperUrlHint'),
        },
        {
          id: 'model',
          label: 'Whisper Model',
          type: 'text',
          defaultValue: 'whisper-large-v3',
          placeholder: 'whisper-large-v3',
          hint: t('pluginSchemas.fields.customWhisperModelHint'),
        },
        {
          id: 'api_key',
          label: t('pluginSchemas.fields.customWhisperKeyLabel'),
          type: 'secret',
          placeholder: t('pluginSchemas.fields.customWhisperKeyPlaceholder'),
        },
      ],
      capabilities: {
        isAi: true,
        requiresNetwork: true,
      },
    },

    whistle_speech: {
      schema: [
        {
          id: 'models_dir',
          label: t('pluginSchemas.fields.whistleDirLabel'),
          type: 'directory_path',
          placeholder: t('pluginSchemas.fields.whistleDirPlaceholder'),
        },
        {
          id: 'model_path',
          label: t('pluginSchemas.fields.whistleModelLabel'),
          type: 'file_path',
          fileFilter: { name: 'Whistle Model Weights', extensions: ['cact', 'bin'] },
          placeholder: t('pluginSchemas.fields.whistleModelPlaceholder'),
        },
        {
          id: 'dll_path',
          label: t('pluginSchemas.fields.mirageDllLabel'),
          type: 'file_path',
          fileFilter: { name: t('pluginSchemas.common.dllFilterName'), extensions: ['dll'] },
          placeholder: t('pluginSchemas.fields.whistleDllPlaceholder'),
        },
        {
          id: 'device',
          label: t('pluginSchemas.common.deviceLabel'),
          type: 'select',
          defaultValue: 'cpu',
          options: [
            {
              value: 'cpu',
              label: t('pluginSchemas.common.cpuSimd'),
              hint: t('pluginSchemas.common.cpuSimdSttHint'),
            },
            {
              value: 'gpu',
              label: t('pluginSchemas.common.gpuExperimental'),
              hint: t('pluginSchemas.common.gpuExperimentalAccelHint'),
            },
          ],
        },
      ],
      capabilities: {
        isLocal: true,
        isAi: true,
        requiresNetwork: false,
        modelRequirement: {
          engine: 'whistle_stt',
          modelId: 'whistle',
          title: 'Whistle Whisper STT (Cactus Compute)',
          description: t('pluginSchemas.fields.whistleReqDesc'),
          canDownload: true,
          modelsDirSettingKey: 'whistle_models_dir',
        },
      },
    },

    local_gguf: {
      schema: [
        {
          id: 'model',
          label: t('pluginSchemas.fields.localGgufModelLabel'),
          type: 'select',
          defaultValue: 'cohere-transcribe-03-2026',
          options: [
            {
              value: 'cohere-transcribe-03-2026',
              label: 'Cohere Transcribe 03-2026 (Q8_0, EN/PL/Multi)',
              hint: t('pluginSchemas.fields.localGgufCohereHint'),
            },
            {
              value: 'parakeet-ultra',
              label: 'NVIDIA Parakeet Ultra (Q8_0, 25 EU langs, Top PL)',
              hint: t('pluginSchemas.fields.localGgufParakeetUltraHint'),
            },
            {
              value: 'nemotron-3.5-asr-streaming-0.6b',
              label: 'NVIDIA Nemotron 3.5 Streaming 0.6B (Live)',
              hint: t('pluginSchemas.fields.localGgufNemotronHint'),
            },
            {
              value: 'parakeet-tdt-0.6b-v3',
              label: 'NVIDIA Parakeet TDT v3 0.6B (25 langs)',
              hint: t('pluginSchemas.fields.localGgufParakeetHint'),
            },
            {
              value: 'canary-1b-v2',
              label: 'NVIDIA Canary 1B v2 (Accurate, Multi)',
              hint: t('pluginSchemas.fields.localGgufCanaryHint'),
            },
            {
              value: 'Voxtral-Mini-4B-Realtime-2602',
              label: 'Voxtral Mini 4B Realtime (Live, GPU)',
              hint: t('pluginSchemas.fields.localGgufVoxtralHint'),
            },
            {
              value: 'Qwen3-ASR-0.6B',
              label: 'Qwen3-ASR 0.6B (Q8_0, Asian/EN/PL)',
              hint: t('pluginSchemas.fields.localGgufQwen06Hint'),
            },
            {
              value: 'Qwen3-ASR-1.7B',
              label: 'Qwen3-ASR 1.7B (Q8_0, High Accuracy, GPU)',
              hint: t('pluginSchemas.fields.localGgufQwen17Hint'),
            },
            {
              value: 'whisper-large-v3-turbo',
              label: 'Whisper Large v3 Turbo (Q8_0, 99 langs)',
              hint: t('pluginSchemas.fields.localGgufWhisperTurboHint'),
            },
            {
              value: 'whisper-small',
              label: 'Whisper Small (Q8_0, Light/Fast)',
              hint: t('pluginSchemas.fields.localGgufWhisperSmallHint'),
            },
          ],
        },
        {
          id: 'device',
          label: t('pluginSchemas.common.deviceLabel'),
          type: 'select',
          defaultValue: 'auto',
          options: [
            {
              value: 'auto',
              label: 'Auto (Vulkan GPU + CPU fallback)',
              hint: t('pluginSchemas.fields.localGgufAutoHint'),
            },
            {
              value: 'gpu',
              label: 'Vulkan GPU',
              hint: t('pluginSchemas.fields.localGgufGpuHint'),
            },
            {
              value: 'cpu',
              label: 'CPU SIMD / OpenMP',
              hint: t('pluginSchemas.fields.localGgufCpuHint'),
            },
          ],
        },
        {
          id: 'models_dir',
          label: t('pluginSchemas.fields.localGgufDirLabel'),
          type: 'directory_path',
          placeholder: 'models/transcribe',
        },
      ],
      capabilities: {
        isLocal: true,
        isAi: true,
        requiresNetwork: false,
        modelRequirement: {
          engine: 'transcribe',
          modelId: 'dynamic_local_asr',
          title: 'Local GGUF Neural STT (transcribe.dll + Silero VAD)',
          description: t('pluginSchemas.fields.localGgufReqDesc'),
          canDownload: true,
          modelsDirSettingKey: 'local_asr_models_dir',
        },
      },
    },

    // 4. TTS
    piper_tts: {
      schema: [
        {
          id: 'voice',
          label: t('pluginSchemas.fields.piperVoiceLabel'),
          type: 'select',
          defaultValue: 'pl_PL-gosia-medium',
          options: [
            { value: 'pl_PL-gosia-medium', label: t('pluginSchemas.fields.piperVoiceGosia') },
            { value: 'pl_PL-mc_speech-medium', label: t('pluginSchemas.fields.piperVoiceMc') },
            { value: 'pl_PL-darkman-medium', label: t('pluginSchemas.fields.piperVoiceDarkman') },
            { value: 'en_US-lessac-medium', label: t('pluginSchemas.fields.piperVoiceLessac') },
            { value: 'en_US-ryan-medium', label: t('pluginSchemas.fields.piperVoiceRyan') },
            { value: 'de_DE-thorsten-medium', label: t('pluginSchemas.fields.piperVoiceThorsten') },
            { value: 'uk_UA-ukrainian_tts-medium', label: t('pluginSchemas.fields.piperVoiceLada') },
          ],
        },
        {
          id: 'device',
          label: t('pluginSchemas.common.deviceLabel'),
          type: 'select',
          defaultValue: 'cpu',
          options: [
            {
              value: 'cpu',
              label: t('pluginSchemas.fields.piperCpuOpt'),
              hint: t('pluginSchemas.fields.piperCpuHint'),
            },
            {
              value: 'gpu',
              label: t('pluginSchemas.common.gpuExperimental'),
              hint: t('pluginSchemas.fields.piperGpuHint'),
            },
          ],
        },
        {
          id: 'models_dir',
          label: t('pluginSchemas.fields.piperDirLabel'),
          type: 'directory_path',
          placeholder: t('pluginSchemas.fields.piperDirPlaceholder'),
          hint: t('pluginSchemas.fields.piperDirHint'),
        },
      ],
      capabilities: {
        isLocal: true,
        isAi: true,
        requiresNetwork: false,
        modelRequirement: {
          engine: 'piper_tts',
          modelId: 'dynamic_voice',
          title: 'Piper Neural TTS (ONNX VITS)',
          description: t('pluginSchemas.fields.piperReqDesc'),
          canDownload: true,
          modelsDirSettingKey: 'piper_models_dir',
          tierSettingKey: 'piper_voice',
        },
      },
    },

    pocket_tts: {
      schema: [
        {
          id: 'tier',
          label: t('pluginSchemas.fields.pocketTierLabel'),
          type: 'select',
          defaultValue: '18.2m',
          options: [
            { value: '1.9m', label: 'Pocket TTS Nano (2M ~45 MB)' },
            { value: '3.8m', label: 'Pocket TTS Micro (7M ~63 MB)' },
            { value: '7.8m', label: 'Pocket TTS Mini (7M ~63 MB)' },
            { value: '18.2m', label: 'Pocket TTS Base (18M ~107 MB)' },
          ],
        },
        {
          id: 'device',
          label: t('pluginSchemas.common.deviceLabel'),
          type: 'select',
          defaultValue: 'cpu',
          options: [
            {
              value: 'cpu',
              label: t('pluginSchemas.fields.pocketCpuOpt'),
              hint: t('pluginSchemas.fields.pocketCpuHint'),
            },
            {
              value: 'gpu',
              label: t('pluginSchemas.common.gpuExperimental'),
              hint: t('pluginSchemas.common.gpuExperimentalAccelHint'),
            },
          ],
        },
        {
          id: 'models_dir',
          label: t('pluginSchemas.fields.pocketDirLabel'),
          type: 'directory_path',
          placeholder: t('pluginSchemas.fields.pocketDirPlaceholder'),
        },
      ],
      capabilities: {
        isLocal: true,
        isAi: true,
        requiresNetwork: false,
        modelRequirement: {
          engine: 'pocket_tts',
          modelId: 'dynamic_tier',
          title: 'Pocket TTS (Kyutai Labs)',
          description: t('pluginSchemas.fields.pocketReqDesc'),
          canDownload: true,
          modelsDirSettingKey: 'pocket_models_dir',
          tierSettingKey: 'pocket_tier',
        },
      },
    },

    openai_tts: {
      schema: [
        {
          id: 'voice',
          label: t('pluginSchemas.fields.openaiVoiceLabel'),
          type: 'select',
          defaultValue: 'alloy',
          options: [
            { value: 'alloy', label: t('pluginSchemas.fields.openaiVoiceAlloy') },
            { value: 'echo', label: t('pluginSchemas.fields.openaiVoiceEcho') },
            { value: 'fable', label: t('pluginSchemas.fields.openaiVoiceFable') },
            { value: 'onyx', label: t('pluginSchemas.fields.openaiVoiceOnyx') },
            { value: 'nova', label: t('pluginSchemas.fields.openaiVoiceNova') },
            { value: 'shimmer', label: t('pluginSchemas.fields.openaiVoiceShimmer') },
          ],
        },
        {
          id: 'api_key',
          label: t('pluginSchemas.fields.openaiKeyLabel'),
          type: 'secret',
          required: true,
          placeholder: 'sk-...',
          hint: t('pluginSchemas.fields.openaiTtsHint'),
        },
      ],
      capabilities: {
        isCloudApi: true,
        isAi: true,
        requiresNetwork: true,
      },
    },

    custom_http_tts: {
      schema: [
        {
          id: 'endpoint',
          label: t('pluginSchemas.fields.httpTtsUrlLabel'),
          type: 'text',
          placeholder: 'http://localhost:8880/v1/audio/speech',
          urlProtocol: true,
          hint: t('pluginSchemas.fields.httpTtsUrlHint'),
        },
        {
          id: 'model',
          label: t('pluginSchemas.fields.httpTtsModelLabel'),
          type: 'text',
          defaultValue: 'kokoro',
          placeholder: 'kokoro',
          hint: t('pluginSchemas.fields.httpTtsModelHint'),
        },
      ],
      capabilities: {
        isAi: true,
        requiresNetwork: true,
      },
    },
  };
}

/**
 * Universal Plugin Schemas Registry.
 * Resolves localized labels/hints dynamically for the active i18n language.
 */
export const PLUGIN_DESCRIPTORS: Record<string, PluginDescriptor> = new Proxy(
  {} as Record<string, PluginDescriptor>,
  {
    get(_target, prop) {
      if (typeof prop !== 'string') return undefined;
      return buildPluginDescriptors()[prop];
    },
    has(_target, prop) {
      if (typeof prop !== 'string') return false;
      return prop in buildPluginDescriptors();
    },
    ownKeys() {
      return Object.keys(buildPluginDescriptors());
    },
    getOwnPropertyDescriptor(_target, prop) {
      if (typeof prop !== 'string') return undefined;
      const value = buildPluginDescriptors()[prop];
      if (!value) return undefined;
      return { configurable: true, enumerable: true, value };
    },
  }
);

export interface PluginDisplayMeta {
  headerTitle: string;
  title: string;
  description: string;
}

function buildPluginDisplayMeta(): Record<string, PluginDisplayMeta> {
  return {
    // Translators
    deepl_translator: {
      headerTitle: 'DeepL Translator',
      title: 'DeepL Translator (API)',
      description: t('pluginSchemas.displayMeta.deeplDesc'),
    },
    custom_llm_translator: {
      headerTitle: 'Custom LLM / OpenAI',
      title: t('pluginSchemas.displayMeta.customLlmTitle'),
      description: t('pluginSchemas.displayMeta.customLlmDesc'),
    },
    grok_translator: {
      headerTitle: 'Grok Web Scraper',
      title: t('pluginSchemas.displayMeta.grokTitle'),
      description: t('pluginSchemas.displayMeta.grokDesc'),
    },
    opus_mt_translator: {
      headerTitle: 'Opus-MT',
      title: 'Opus-MT (Helsinki-NLP ONNX)',
      description: t('pluginSchemas.displayMeta.opusDesc'),
    },
    google_free_translator: {
      headerTitle: 'Google Translate',
      title: 'Google Translate (Web Scraper)',
      description: t('pluginSchemas.displayMeta.googleFreeDesc'),
    },
    multi: {
      headerTitle: 'Multi-Translators',
      title: t('pluginSchemas.displayMeta.multiTitle'),
      description: t('pluginSchemas.displayMeta.multiDesc'),
    },
    disabled: {
      headerTitle: t('pluginSchemas.displayMeta.disabledHeader'),
      title: t('pluginSchemas.displayMeta.disabledTitle'),
      description: t('pluginSchemas.displayMeta.disabledDesc'),
    },

    // OCR Engines
    pp_ocrv6: {
      headerTitle: 'PP-OCRv6',
      title: 'PP-OCRv6 (PaddleOCR)',
      description: t('pluginSchemas.displayMeta.ppOcrDesc'),
    },
    rapid_ocr: {
      headerTitle: 'RapidOCR',
      title: 'RapidOCR (ONNX Runtime)',
      description: t('pluginSchemas.displayMeta.rapidOcrDesc'),
    },
    pp_doclayout: {
      headerTitle: 'PP-DocLayout-S',
      title: t('pluginSchemas.displayMeta.docLayoutTitle'),
      description: t('pluginSchemas.displayMeta.docLayoutDesc'),
    },
    mirage_ocr: {
      headerTitle: 'Mirage OCR',
      title: 'Mirage OCR (Cactus Compute)',
      description: t('pluginSchemas.displayMeta.mirageDesc'),
    },
    tesseract_ocr: {
      headerTitle: 'Tesseract OCR',
      title: t('pluginSchemas.displayMeta.tessTitle'),
      description: t('pluginSchemas.displayMeta.tessDesc'),
    },
    capture2text_ocr: {
      headerTitle: 'Capture2Text CLI',
      title: t('pluginSchemas.displayMeta.c2tTitle'),
      description: t('pluginSchemas.displayMeta.c2tDesc'),
    },
    baidu_ocr: {
      headerTitle: 'Baidu AI Cloud',
      title: 'Baidu AI Cloud OCR',
      description: t('pluginSchemas.displayMeta.baiduDesc'),
    },
    google_vision_ocr: {
      headerTitle: 'Google Cloud Vision',
      title: 'Google Cloud Vision API',
      description: t('pluginSchemas.displayMeta.gvisionDesc'),
    },
    windows_ocr: {
      headerTitle: 'Windows Media OCR',
      title: 'Windows Media OCR (WinRT)',
      description: t('pluginSchemas.displayMeta.winrtDesc'),
    },
    one_ocr: {
      headerTitle: 'Windows OneOCR',
      title: 'Windows OneOCR (Snipping Tool / Photos AI)',
      description: t('pluginSchemas.displayMeta.oneOcrDesc'),
    },
    google_free: {
      headerTitle: 'Google Vision Free',
      title: 'Google Vision Free Proxy',
      description: t('pluginSchemas.displayMeta.googleFreeOcrDesc'),
    },
    ocr_space: {
      headerTitle: 'OCR.space',
      title: 'OCR.space Web Engine',
      description: t('pluginSchemas.displayMeta.ocrSpaceDesc'),
    },

    // Speech (STT)
    chrome_speech: {
      headerTitle: 'Chrome Speech',
      title: t('pluginSchemas.displayMeta.chromeSpeechTitle'),
      description: t('pluginSchemas.displayMeta.chromeSpeechDesc'),
    },
    edge: {
      headerTitle: 'Edge On-Device',
      title: t('pluginSchemas.displayMeta.edgeTitle'),
      description: t('pluginSchemas.displayMeta.edgeDesc'),
    },
    whistle_speech: {
      headerTitle: 'Whistle STT',
      title: 'Whistle Whisper STT (Cactus Compute)',
      description: t('pluginSchemas.displayMeta.whistleDesc'),
    },
    local_gguf: {
      headerTitle: 'Local GGUF (Vulkan/CPU)',
      title: 'Transcribe.cpp GGUF (Cohere / Parakeet / Nemotron / Whisper)',
      description: t('pluginSchemas.displayMeta.localGgufDesc'),
    },
    groq_whisper: {
      headerTitle: 'Groq Whisper',
      title: t('pluginSchemas.displayMeta.groqTitle'),
      description: t('pluginSchemas.displayMeta.groqDesc'),
    },
    openai_whisper: {
      headerTitle: 'OpenAI Whisper',
      title: 'OpenAI Whisper Cloud (whisper-1)',
      description: t('pluginSchemas.displayMeta.openaiWhisperDesc'),
    },
    custom_whisper: {
      headerTitle: 'Custom Whisper HTTP',
      title: t('pluginSchemas.displayMeta.customWhisperTitle'),
      description: t('pluginSchemas.displayMeta.customWhisperDesc'),
    },

    // TTS
    web_speech: {
      headerTitle: 'Web Speech API',
      title: t('pluginSchemas.displayMeta.webSpeechTitle'),
      description: t('pluginSchemas.displayMeta.webSpeechDesc'),
    },
    piper_tts: {
      headerTitle: 'Piper TTS',
      title: 'Piper Neural TTS (ONNX VITS)',
      description: t('pluginSchemas.displayMeta.piperDesc'),
    },
    pocket_tts: {
      headerTitle: 'Pocket TTS',
      title: 'Pocket TTS (Kyutai Labs)',
      description: t('pluginSchemas.displayMeta.pocketDesc'),
    },
    openai_tts: {
      headerTitle: 'OpenAI TTS',
      title: 'OpenAI Generative TTS (API)',
      description: t('pluginSchemas.displayMeta.openaiTtsDesc'),
    },
    custom_http_tts: {
      headerTitle: 'Custom HTTP TTS',
      title: t('pluginSchemas.displayMeta.httpTtsTitle'),
      description: t('pluginSchemas.displayMeta.httpTtsDesc'),
    },
  };
}

export function getPluginDisplayMeta(
  pluginId: string,
  fallbackName?: string,
  fallbackDescription?: string
): PluginDisplayMeta {
  const cleanId = normalizePluginId(pluginId);
  const displayMeta = buildPluginDisplayMeta();
  const direct = displayMeta[cleanId] || displayMeta[cleanId.toLowerCase()];
  if (direct) return direct;

  const req = buildPluginDescriptors()[cleanId]?.capabilities?.modelRequirement;
  const headerTitle = fallbackName || req?.title || cleanId;
  return {
    headerTitle,
    title: req?.title || fallbackName || cleanId,
    description: req?.description || fallbackDescription || '',
  };
}

/**
 * Returns descriptor for a plugin ID, or an empty zero-config descriptor if unknown.
 */
export function getPluginDescriptor(
  pluginId: string,
  dynamicSchema?: PluginConfigField[]
): PluginDescriptor {
  const cleanId = normalizePluginId(pluginId);
  const meta = buildPluginDisplayMeta()[cleanId];
  const descriptors = buildPluginDescriptors();
  if (dynamicSchema && dynamicSchema.length > 0) {
    return {
      title: meta?.title,
      description: meta?.description,
      schema: dynamicSchema,
      capabilities: descriptors[cleanId]?.capabilities || { isLocal: false },
    };
  }
  const base = descriptors[cleanId];
  if (!base) {
    return { title: meta?.title, description: meta?.description, schema: [] };
  }
  return {
    ...base,
    title: base.title || meta?.title || base.capabilities?.modelRequirement?.title,
    description: base.description || meta?.description || base.capabilities?.modelRequirement?.description,
  };
}

/**
 * Reads a plugin field value from plugin_configs or legacy settings fields.
 */
export function getPluginFieldValue(
  pluginId: string,
  fieldId: string,
  settings: AppSettings
): string | number | boolean {
  const cleanId = normalizePluginId(pluginId);

  // 1. Direct plugin_configs lookup
  const fromPluginConfigs = settings.plugin_configs?.[cleanId]?.[fieldId];
  if (fromPluginConfigs !== undefined && fromPluginConfigs !== null && fromPluginConfigs !== '') {
    if (cleanId === 'pp_ocrv6' && fieldId === 'tier' && fromPluginConfigs === 'base') {
      return 'medium';
    }
    return fromPluginConfigs;
  }

  // 2. Legacy AppSettings fallback
  switch (`${cleanId}.${fieldId}`) {
    case 'deepl_translator.api_key':
      return settings.translation.deepl_api_key || '';
    case 'custom_llm_translator.api_url':
      return settings.translation.openai_api_url || 'https://api.openai.com/v1';
    case 'custom_llm_translator.model':
      return settings.translation.openai_model || 'gpt-4o-mini';
    case 'custom_llm_translator.api_key':
      return settings.translation.openai_api_key || settings.llm?.api_key || '';
    case 'grok_translator.chrome_path':
      return settings.translation.grok_chrome_path || '';
    case 'grok_translator.profile_dir':
      return settings.translation.grok_profile_dir || '';
    case 'tesseract_ocr.executable_path':
      return settings.ocr.tesseract_exe_path || '';
    case 'capture2text_ocr.executable_path':
      return settings.ocr.capture2text_exe_path || '';
    case 'mirage_ocr.model_path':
      return settings.ocr.mirage_model_path || '';
    case 'mirage_ocr.dll_path':
      return settings.ocr.mirage_dll_path || '';
    case 'mirage_ocr.tier':
      return 'mirage';
    case 'pp_ocrv6.tier':
      return settings.ocr.pp_ocrv6_tier === 'base'
        ? 'medium'
        : settings.ocr.pp_ocrv6_tier || 'small';
    case 'pp_ocrv6.models_dir':
      return settings.ocr.pp_ocrv6_models_dir || '';
    case 'pp_ocrv6.device':
      return settings.ocr.pp_ocrv6_device || 'cpu';
    case 'rapid_ocr.tier':
      return 'ppocrv6-small';
    case 'rapid_ocr.models_dir':
      return settings.ocr.rapid_ocr_models_dir || '';
    case 'rapid_ocr.device':
      return settings.ocr.rapid_ocr_device || 'cpu';
    case 'pp_doclayout.tier':
      return 'pp_doclayout_s';
    case 'pp_doclayout.model_path':
      return settings.ocr.pp_doclayout_model_path || '';
    case 'pp_doclayout.device':
      return settings.ocr.pp_doclayout_device || 'cpu';
    case 'one_ocr.models_dir':
      return settings.ocr.one_ocr_models_dir || '';
    case 'one_ocr.dll_path':
      return settings.ocr.one_ocr_dll_path || '';
    case 'one_ocr.model_path':
      return settings.ocr.one_ocr_model_path || '';
    case 'baidu_ocr.app_id':
      return settings.ocr.baidu_app_id || '';
    case 'baidu_ocr.api_key':
      return settings.ocr.baidu_api_key || '';
    case 'baidu_ocr.secret_key':
      return settings.ocr.baidu_secret_key || '';
    case 'google_vision_ocr.creds_path':
      return settings.ocr.google_vision_creds_path || '';
    case 'groq_whisper.api_key':
      return settings.speech.groq_api_key || '';
    case 'openai_whisper.api_key':
      return settings.speech.openai_api_key || settings.llm?.api_key || '';
    case 'custom_whisper.endpoint':
      return settings.speech.custom_endpoint || '';
    case 'custom_whisper.model':
      return settings.speech.custom_model || 'whisper-large-v3';
    case 'custom_whisper.api_key':
      return settings.speech.openai_api_key || '';
    case 'whistle_speech.models_dir':
      return settings.speech.whistle_models_dir || '';
    case 'whistle_speech.model_path':
      return settings.speech.whistle_model_path || '';
    case 'whistle_speech.dll_path':
      return settings.speech.whistle_dll_path || '';
    case 'local_gguf.model':
      return settings.speech.local_asr_model || 'cohere-transcribe-03-2026';
    case 'local_gguf.device':
      return settings.speech.local_asr_device || 'auto';
    case 'local_gguf.models_dir':
      return settings.speech.local_asr_models_dir || '';
    case 'piper_tts.voice':
      return settings.tts.piper_voice || 'pl_PL-gosia-medium';
    case 'piper_tts.models_dir':
      return settings.tts.piper_models_dir || '';
    case 'pocket_tts.tier':
      return settings.tts.pocket_tier || '18.2m';
    case 'pocket_tts.models_dir':
      return settings.tts.pocket_models_dir || '';
    case 'opus_mt_translator.pair':
      return 'pl-en';
    case 'opus_mt_translator.models_dir':
      return settings.translation.opus_models_dir || '';
    case 'opus_mt_translator.device':
      return settings.translation.opus_device || 'cpu';
    case 'openai_tts.voice':
      return settings.tts.openai_voice || 'alloy';
    case 'openai_tts.api_key':
      return settings.tts.openai_api_key || settings.llm?.api_key || '';
    case 'custom_http_tts.endpoint':
      return settings.tts.custom_endpoint || '';
    case 'custom_http_tts.model':
      return settings.tts.custom_model || 'kokoro';
    default:
      return '';
  }
}

/**
 * Resolves the concrete modelId for a plugin's modelRequirement (e.g. tier, voice, or language pair).
 */
export function resolvePluginModelId(
  pluginId: string,
  descriptor: PluginDescriptor,
  settings: AppSettings
): string {
  const req = descriptor.capabilities?.modelRequirement;
  if (!req) return '';
  if (req.modelId === 'dynamic_tier') {
    const defaultTier = normalizePluginId(pluginId) === 'pocket_tts' ? '18.2m' : 'small';
    return String(getPluginFieldValue(pluginId, 'tier', settings) || defaultTier);
  }
  if (req.modelId === 'dynamic_voice') {
    return String(getPluginFieldValue(pluginId, 'voice', settings) || 'pl_PL-gosia-medium');
  }
  if (req.modelId === 'dynamic_pair') {
    return String(getPluginFieldValue(pluginId, 'pair', settings) || 'pl-en');
  }
  if (req.modelId === 'dynamic_local_asr') {
    return String(getPluginFieldValue(pluginId, 'model', settings) || 'cohere-transcribe-03-2026');
  }
  return req.modelId;
}

/**
 * Updates a plugin field, synchronizing both plugin_configs and legacy settings fields.
 */
export function setPluginFieldValue(
  pluginId: string,
  fieldId: string,
  value: string | number | boolean,
  settings: AppSettings
): AppSettings {
  const cleanId = normalizePluginId(pluginId);
  const next = { ...settings };

  // 1. Update plugin_configs
  const currentConfigs = { ...(next.plugin_configs || {}) };
  currentConfigs[cleanId] = {
    ...(currentConfigs[cleanId] || {}),
    [fieldId]: value,
  };
  next.plugin_configs = currentConfigs;

  // 2. Sync to legacy fields for 100% backend compatibility
  const strVal = String(value);
  switch (`${cleanId}.${fieldId}`) {
    case 'deepl_translator.api_key':
      next.translation = { ...next.translation, deepl_api_key: strVal };
      break;
    case 'custom_llm_translator.api_url':
      next.translation = { ...next.translation, openai_api_url: strVal };
      break;
    case 'custom_llm_translator.model':
      next.translation = { ...next.translation, openai_model: strVal };
      break;
    case 'custom_llm_translator.api_key':
      next.translation = { ...next.translation, openai_api_key: strVal };
      break;
    case 'grok_translator.chrome_path':
      next.translation = { ...next.translation, grok_chrome_path: strVal };
      break;
    case 'grok_translator.profile_dir':
      next.translation = { ...next.translation, grok_profile_dir: strVal };
      break;
    case 'tesseract_ocr.executable_path':
      next.ocr = { ...next.ocr, tesseract_exe_path: strVal };
      break;
    case 'capture2text_ocr.executable_path':
      next.ocr = { ...next.ocr, capture2text_exe_path: strVal };
      break;
    case 'mirage_ocr.model_path':
      next.ocr = { ...next.ocr, mirage_model_path: strVal };
      break;
    case 'mirage_ocr.dll_path':
      next.ocr = { ...next.ocr, mirage_dll_path: strVal };
      break;
    case 'pp_ocrv6.tier':
      next.ocr = {
        ...next.ocr,
        pp_ocrv6_tier: (strVal === 'base' ? 'medium' : strVal) as 'tiny' | 'small' | 'medium',
      };
      break;
    case 'pp_ocrv6.models_dir':
      next.ocr = { ...next.ocr, pp_ocrv6_models_dir: strVal };
      break;
    case 'pp_ocrv6.device':
      next.ocr = { ...next.ocr, pp_ocrv6_device: strVal };
      break;
    case 'rapid_ocr.models_dir':
      next.ocr = { ...next.ocr, rapid_ocr_models_dir: strVal };
      break;
    case 'rapid_ocr.device':
      next.ocr = { ...next.ocr, rapid_ocr_device: strVal };
      break;
    case 'pp_doclayout.model_path':
      next.ocr = { ...next.ocr, pp_doclayout_model_path: strVal };
      break;
    case 'pp_doclayout.device':
      next.ocr = { ...next.ocr, pp_doclayout_device: strVal };
      break;
    case 'one_ocr.models_dir':
      next.ocr = { ...next.ocr, one_ocr_models_dir: strVal };
      break;
    case 'one_ocr.dll_path':
      next.ocr = { ...next.ocr, one_ocr_dll_path: strVal };
      break;
    case 'one_ocr.model_path':
      next.ocr = { ...next.ocr, one_ocr_model_path: strVal };
      break;
    case 'baidu_ocr.app_id':
      next.ocr = { ...next.ocr, baidu_app_id: strVal };
      break;
    case 'baidu_ocr.api_key':
      next.ocr = { ...next.ocr, baidu_api_key: strVal };
      break;
    case 'baidu_ocr.secret_key':
      next.ocr = { ...next.ocr, baidu_secret_key: strVal };
      break;
    case 'google_vision_ocr.creds_path':
      next.ocr = { ...next.ocr, google_vision_creds_path: strVal };
      break;
    case 'groq_whisper.api_key':
      next.speech = { ...next.speech, groq_api_key: strVal };
      break;
    case 'openai_whisper.api_key':
      next.speech = { ...next.speech, openai_api_key: strVal };
      break;
    case 'custom_whisper.endpoint':
      next.speech = { ...next.speech, custom_endpoint: strVal };
      break;
    case 'custom_whisper.model':
      next.speech = { ...next.speech, custom_model: strVal };
      break;
    case 'custom_whisper.api_key':
      next.speech = { ...next.speech, openai_api_key: strVal };
      break;
    case 'whistle_speech.models_dir':
      next.speech = { ...next.speech, whistle_models_dir: strVal };
      break;
    case 'whistle_speech.model_path':
      next.speech = { ...next.speech, whistle_model_path: strVal };
      break;
    case 'whistle_speech.dll_path':
      next.speech = { ...next.speech, whistle_dll_path: strVal };
      break;
    case 'local_gguf.model':
      next.speech = { ...next.speech, local_asr_model: strVal };
      break;
    case 'local_gguf.device':
      next.speech = { ...next.speech, local_asr_device: strVal };
      break;
    case 'local_gguf.models_dir':
      next.speech = { ...next.speech, local_asr_models_dir: strVal };
      break;
    case 'piper_tts.voice':
      next.tts = { ...next.tts, piper_voice: strVal };
      break;
    case 'piper_tts.models_dir':
      next.tts = { ...next.tts, piper_models_dir: strVal };
      break;
    case 'pocket_tts.tier':
      next.tts = { ...next.tts, pocket_tier: strVal as '1.9m' | '3.8m' | '7.8m' | '18.2m' };
      break;
    case 'pocket_tts.models_dir':
      next.tts = { ...next.tts, pocket_models_dir: strVal };
      break;
    case 'opus_mt_translator.models_dir':
      next.translation = { ...next.translation, opus_models_dir: strVal };
      break;
    case 'opus_mt_translator.device':
      next.translation = { ...next.translation, opus_device: strVal };
      break;
    case 'openai_tts.voice':
      next.tts = { ...next.tts, openai_voice: strVal };
      break;
    case 'openai_tts.api_key':
      next.tts = { ...next.tts, openai_api_key: strVal };
      break;
    case 'custom_http_tts.endpoint':
      next.tts = { ...next.tts, custom_endpoint: strVal };
      break;
    case 'custom_http_tts.model':
      next.tts = { ...next.tts, custom_model: strVal };
      break;
  }

  return next;
}

/**
 * Resets all schema-defined fields for a given plugin back to their defaultValue.
 */
export function resetPluginConfig(
  pluginId: string,
  settings: AppSettings,
  dynamicSchema?: PluginConfigField[]
): AppSettings {
  const desc = getPluginDescriptor(pluginId, dynamicSchema);
  let next = { ...settings };
  for (const field of desc.schema) {
    const defaultVal =
      field.defaultValue !== undefined
        ? field.defaultValue
        : field.type === 'boolean'
        ? false
        : field.type === 'number'
        ? 0
        : '';
    next = setPluginFieldValue(pluginId, field.id, defaultVal, next);
  }
  return next;
}

/**
 * Validates a single plugin field value against its schema rules.
 * Returns an error string or null if valid.
 */
export function validatePluginField(
  field: PluginConfigField,
  val: string | number | boolean
): string | null {
  const strVal = String(val ?? '').trim();

  if (field.required && !strVal) {
    return 'plugin.valRequired';
  }

  if (field.type === 'number') {
    const num = Number(val);
    if (!Number.isNaN(num)) {
      if (field.min !== undefined && num < field.min) {
        return `plugin.valMin:{"min":${field.min}}`;
      }
      if (field.max !== undefined && num > field.max) {
        return `plugin.valMax:{"max":${field.max}}`;
      }
    }
  }

  if (field.urlProtocol && strVal) {
    if (!/^https?:\/\//i.test(strVal)) {
      return 'plugin.valUrl';
    }
  }

  if (field.pattern && strVal) {
    try {
      const reg = new RegExp(field.pattern);
      if (!reg.test(strVal)) {
        return field.validationMessage || t('pluginSchemas.invalidFormat');
      }
    } catch {}
  }

  if (field.type === 'file_path' && strVal && field.fileFilter?.extensions?.includes('exe')) {
    if (!strVal.toLowerCase().endsWith('.exe')) {
      return 'plugin.valExe';
    }
  }

  return null;
}

/**
 * Exports all plugin configs as a downloadable JSON file.
 */
export function exportPluginConfigs(settings: AppSettings): void {
  const exportData = {
    visiglot_plugin_backup: true,
    version: 1,
    exported_at: new Date().toISOString(),
    plugin_configs: settings.plugin_configs || {},
  };
  const dateStr = new Date().toISOString().slice(0, 10);
  downloadTextFile(
    JSON.stringify(exportData, null, 2),
    `visiglot-plugin-configs-${dateStr}.json`,
    'application/json'
  );
}

/**
 * Validates and extracts plugin configs from an imported JSON string.
 */
export function parsePluginConfigsBackup(
  rawJson: string
): Record<string, Record<string, string | number | boolean>> | null {
  try {
    const data = JSON.parse(rawJson);
    if (!data || typeof data !== 'object') return null;

    if (data.plugin_configs && typeof data.plugin_configs === 'object') {
      return data.plugin_configs;
    }
    // If it's a direct dictionary of configs
    if (Object.values(data).every((v) => typeof v === 'object' && v !== null && !Array.isArray(v))) {
      return data as Record<string, Record<string, string | number | boolean>>;
    }
  } catch (err) {
    console.error('Failed to parse plugin configs backup:', err);
  }
  return null;
}

export interface OcrModelOption {
  value: string;
  label: string;
  hint?: string;
  badge?: string;
}

export interface OcrModelConfig {
  engineId: string;
  engineTitle: string;
  fieldId: string;
  label: string;
  currentValue: string;
  options: OcrModelOption[];
  canDownload: boolean;
  modelId: string;
  deviceFieldId?: string;
  currentDevice?: 'cpu' | 'gpu' | string;
}

/**
 * Resolves OCR engine model configuration for direct UI switching from the OCR card.
 * Returns null if the given engine has no selectable model/tier options.
 */
export function getOcrModelConfig(engineId: string, settings: AppSettings): OcrModelConfig | null {
  const cleanId = normalizePluginId(engineId);
  const descriptor = getPluginDescriptor(cleanId);
  if (!descriptor || !descriptor.schema || descriptor.schema.length === 0) {
    return null;
  }

  // Find model / tier / variant field
  const modelField = descriptor.schema.find((f) => {
    if (f.type !== 'select' || !f.options || f.options.length === 0) return false;
    const lowerId = f.id.toLowerCase();
    const lowerLabel = (f.label || '').toLowerCase();
    return (
      lowerId === 'tier' ||
      lowerId === 'model' ||
      lowerId === 'model_id' ||
      lowerId === 'model_set' ||
      lowerId === 'model_variant' ||
      lowerId.includes('model') ||
      lowerId.includes('tier') ||
      lowerLabel.includes('model') ||
      lowerLabel.includes('wariant') ||
      lowerLabel.includes('variant')
    );
  });

  if (!modelField || !modelField.options || modelField.options.length === 0) {
    return null;
  }

  const rawVal = String(
    getPluginFieldValue(cleanId, modelField.id, settings) ||
      modelField.defaultValue ||
      modelField.options[0].value
  );
  const currentValue = cleanId === 'pp_ocrv6' && rawVal === 'base' ? 'medium' : rawVal;

  // Find device field (cpu/gpu) if present
  const deviceField = descriptor.schema.find(
    (f) => f.id === 'device' && f.type === 'select'
  );
  const currentDevice = deviceField
    ? String(getPluginFieldValue(cleanId, 'device', settings) || deviceField.defaultValue || 'cpu')
    : undefined;

  const req = descriptor.capabilities?.modelRequirement;
  const modelId = req ? resolvePluginModelId(cleanId, descriptor, settings) : currentValue;

  return {
    engineId: cleanId,
    engineTitle: descriptor.title || cleanId,
    fieldId: modelField.id,
    label: modelField.label || t('pluginSchemas.modelVariantFallback'),
    currentValue,
    options: modelField.options.map((opt) => ({
      value: opt.value,
      label: opt.label,
      hint: opt.hint,
    })),
    canDownload: Boolean(req?.canDownload),
    modelId,
    deviceFieldId: deviceField?.id,
    currentDevice,
  };
}
