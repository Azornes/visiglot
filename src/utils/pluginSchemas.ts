import type { AppSettings, PluginDescriptor, PluginConfigField } from '../types';

/**
 * Clean plugin ID by removing common prefixes.
 */
export function normalizePluginId(id: string): string {
  const base = id.replace(/^(plugin|dynamic|builtin):/, '').trim();
  const lower = base.toLowerCase();
  switch (lower) {
    case 'deepl':
      return 'deepl_translator';
    case 'customllm':
    case 'custom_llm':
      return 'custom_llm_translator';
    case 'grok':
    case 'grokweb':
      return 'grok_translator';
    case 'tesseract':
      return 'tesseract_ocr';
    case 'capture2text':
      return 'capture2text_ocr';
    case 'baidu':
      return 'baidu_ocr';
    case 'google_vision':
      return 'google_vision_ocr';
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
    default:
      return base;
  }
}

/**
 * Universal Plugin Schemas Registry.
 * Defines configuration fields and capabilities for all engines.
 */
export const PLUGIN_DESCRIPTORS: Record<string, PluginDescriptor> = {
  // 1. Tłumacze
  deepl_translator: {
    schema: [
      {
        id: 'api_key',
        label: 'Klucz DeepL API (Auth Key)',
        type: 'secret',
        required: true,
        placeholder: 'Wklej klucz API DeepL...',
        hint: 'Obsługuje darmowe konta DeepL API (:fx) oraz płatne plany DeepL Pro.',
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
        label: 'Adres URL API (Endpoint)',
        type: 'text',
        defaultValue: 'https://api.openai.com/v1',
        placeholder: 'https://api.openai.com/v1',
        urlProtocol: true,
        hint: 'Standardowy endpoint zgodny z OpenAI API (Ollama, LM Studio, Groq, OpenRouter).',
      },
      {
        id: 'model',
        label: 'Model LLM',
        type: 'text',
        defaultValue: 'gpt-4o-mini',
        placeholder: 'gpt-4o-mini',
        hint: 'Identyfikator modelu (np. gpt-4o-mini, llama3.2, qwen2.5:7b).',
      },
      {
        id: 'api_key',
        label: 'Klucz API',
        type: 'secret',
        placeholder: 'sk-...',
        hint: 'Dla lokalnych serwerów (Ollama/LM Studio) możesz wpisać dowolny ciąg znaków.',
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
        label: 'Ścieżka do przeglądarki Chrome (CDP)',
        type: 'file_path',
        fileFilter: { name: 'Google Chrome', extensions: ['exe'] },
        placeholder: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        hint: 'Używana do bezpłatnego tłumaczenia przez automatyzację sesji przeglądarki.',
      },
    ],
    capabilities: {
      isScraper: true,
      requiresNetwork: true,
    },
  },

  grok_translator_plugin: {
    schema: [
      {
        id: 'chrome_path',
        label: 'Ścieżka do przeglądarki Chrome (CDP)',
        type: 'file_path',
        fileFilter: { name: 'Google Chrome', extensions: ['exe'] },
        placeholder: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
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
        id: 'models_dir',
        label: 'Katalog modeli Opus-MT (opcjonalnie)',
        type: 'directory_path',
        placeholder: 'Automatycznie: models/opus_mt/ lub AppData',
        hint: 'Folder z plikami modeli ONNX MarianMT / Helsinki-NLP.',
      },
    ],
    capabilities: {
      isLocal: true,
      requiresNetwork: false,
      modelRequirement: {
        engine: 'opus_mt_translator',
        modelId: 'opus-mt',
        title: 'Opus-MT (Helsinki-NLP ONNX)',
        description: 'Lokalne tłumaczenie maszynowe offline oparte na modelach ONNX MarianMT.',
        canDownload: false,
        modelsDirSettingKey: 'opus_models_dir',
      },
    },
  },

  // 2. OCR
  tesseract_ocr: {
    schema: [
      {
        id: 'executable_path',
        label: 'Ścieżka do pliku tesseract.exe',
        type: 'file_path',
        required: true,
        fileFilter: { name: 'Tesseract OCR', extensions: ['exe'] },
        placeholder: 'C:\\Program Files\\Tesseract-OCR\\tesseract.exe',
        hint: 'Wymaga zainstalowanego pakietu Tesseract-OCR dla systemu Windows.',
      },
    ],
    capabilities: {
      isLocal: true,
      requiresNetwork: false,
    },
  },

  capture2text_ocr: {
    schema: [
      {
        id: 'executable_path',
        label: 'Ścieżka do Capture2Text_CLI.exe',
        type: 'file_path',
        required: true,
        fileFilter: { name: 'Capture2Text CLI', extensions: ['exe'] },
        placeholder: 'D:\\Capture2Text\\Capture2Text_CLI.exe',
        hint: 'Narzędzie CLI do szybkiego przechwytywania i rozpoznawania tekstu na ekranie.',
      },
    ],
    capabilities: {
      isLocal: true,
      requiresNetwork: false,
    },
  },

  mirage_ocr: {
    schema: [
      {
        id: 'model_path',
        label: 'Ścieżka do wag mirage.cact (opcjonalnie)',
        type: 'file_path',
        fileFilter: { name: 'Cactus Model Weights', extensions: ['cact', 'bin', 'onnx'] },
        placeholder: 'Automatycznie: models/mirage/mirage.cact',
        hint: 'Domyślnie automatycznie wykrywane w folderze models/mirage/ lub plugins/.',
      },
      {
        id: 'dll_path',
        label: 'Ścieżka do libcactus.dll (opcjonalnie)',
        type: 'file_path',
        fileFilter: { name: 'Biblioteka DLL', extensions: ['dll'] },
        placeholder: 'Automatycznie: models/mirage/libcactus.dll',
        hint: 'Biblioteka wykonawcza akceleratora Cactus Compute VLM.',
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
        description: 'Lokalne rozpoznawanie oparte na architekturze Cactus Vision-Language.',
        canDownload: false,
      },
    },
  },

  pp_ocrv6: {
    schema: [
      {
        id: 'tier',
        label: 'Wariant modelu PP-OCRv6',
        type: 'select',
        defaultValue: 'small',
        options: [
          { value: 'small', label: 'PP-OCRv6 Small (Mobilny / Ultralekki ~15 MB)', hint: 'Optymalny do gier i tłumaczeń live' },
          { value: 'base', label: 'PP-OCRv6 Server (Większy / Wysoka dokładność ~90 MB)', hint: 'Wyższa dokładność dla małych i ozdobnych czcionek' },
        ],
      },
      {
        id: 'models_dir',
        label: 'Katalog modeli PP-OCRv6 (opcjonalnie)',
        type: 'directory_path',
        placeholder: 'Automatycznie: models/pp_ocrv6/ lub AppData',
        hint: 'Lokalizacja plików ONNX detektora i rozpoznawania PP-OCRv6.',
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
        description: 'Nowoczesny silnik OCR offline o wysokiej precyzji znaków łacińskich, azjatyckich i cyfr.',
        canDownload: true,
        modelsDirSettingKey: 'pp_ocrv6_models_dir',
        tierSettingKey: 'pp_ocrv6_tier',
      },
    },
  },

  rapid_ocr: {
    schema: [
      {
        id: 'models_dir',
        label: 'Katalog modeli RapidOCR (opcjonalnie)',
        type: 'directory_path',
        placeholder: 'Automatycznie: models/rapid_ocr/ lub AppData',
        hint: 'Lokalizacja wag detektora i rozpoznawania RapidOCR ONNX.',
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
        description: 'Kompaktowy silnik ONNX Runtime zoptymalizowany pod kątem niskiego zużycia CPU/RAM.',
        canDownload: true,
        modelsDirSettingKey: 'rapid_ocr_models_dir',
      },
    },
  },

  pp_doclayout: {
    schema: [
      {
        id: 'model_path',
        label: 'Ścieżka do modelu pp_doclayout_s.onnx (opcjonalnie)',
        type: 'file_path',
        fileFilter: { name: 'Model ONNX', extensions: ['onnx'] },
        placeholder: 'Automatycznie: models/pp_doclayout/pp_doclayout_s.onnx',
        hint: 'Model segmentacji dymków komiksowych i układu wielokolumnowego (waga 4.8 MB).',
      },
    ],
    capabilities: {
      isLocal: true,
      isAi: true,
      requiresNetwork: false,
      modelRequirement: {
        engine: 'pp_doclayout',
        modelId: 'pp_doclayout_s',
        title: 'PP-DocLayout-S (Segmentacja ONNX)',
        description: 'Wykrywanie struktury tekstu, dymków i kolumn w trudnych układach graficznych.',
        canDownload: false,
      },
    },
  },

  baidu_ocr: {
    schema: [
      {
        id: 'app_id',
        label: 'App ID (Baidu AI Cloud)',
        type: 'text',
        placeholder: 'Wprowadź App ID...',
      },
      {
        id: 'api_key',
        label: 'Klucz API (API Key)',
        type: 'secret',
        required: true,
        placeholder: 'Wprowadź API Key...',
      },
      {
        id: 'secret_key',
        label: 'Klucz Secret (Secret Key)',
        type: 'secret',
        required: true,
        placeholder: 'Wprowadź Secret Key...',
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
        label: 'Klucz API Google Cloud Vision / Ścieżka JSON',
        type: 'secret',
        placeholder: 'AIzaSy... lub C:\\credentials.json',
        hint: 'Wprowadź bezpośredni klucz API lub ścieżkę do pliku konta usługi (Service Account JSON).',
      },
    ],
    capabilities: {
      isCloudApi: true,
      requiresNetwork: true,
    },
  },

  // 3. Mowa STT
  groq_whisper: {
    schema: [
      {
        id: 'api_key',
        label: 'Groq Cloud API Key (Whisper LPU)',
        type: 'secret',
        required: true,
        placeholder: 'gsk_...',
        hint: 'Umożliwia błyskawiczną transkrypcję mowy Whisper Turbo na procesorach LPU Groq (~200ms).',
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
        hint: 'Oficjalny model rozpoznawania mowy whisper-1 od OpenAI.',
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
        label: 'Adres URL serwera Whisper API',
        type: 'text',
        placeholder: 'http://localhost:8000/v1/audio/transcriptions',
        urlProtocol: true,
        hint: 'Kompatybilne z lokalnymi instancjami Faster-Whisper, Whisper.cpp lub serwerami REST.',
      },
      {
        id: 'api_key',
        label: 'Klucz autoryzacyjny Bearer (opcjonalnie)',
        type: 'secret',
        placeholder: 'Bearer token lub klucz API...',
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
        label: 'Katalog modeli Whistle STT (opcjonalnie)',
        type: 'directory_path',
        placeholder: 'Automatycznie: models/whistle/ lub AppData',
      },
      {
        id: 'model_path',
        label: 'Ścieżka do wag whistle.cact (opcjonalnie)',
        type: 'file_path',
        fileFilter: { name: 'Whistle Model Weights', extensions: ['cact', 'bin'] },
        placeholder: 'Automatycznie: models/whistle/whistle.cact',
      },
      {
        id: 'dll_path',
        label: 'Ścieżka do libcactus.dll (opcjonalnie)',
        type: 'file_path',
        fileFilter: { name: 'Biblioteka DLL', extensions: ['dll'] },
        placeholder: 'Automatycznie: models/whistle/libcactus.dll',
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
        description: 'Lokalne rozpoznawanie mowy offline oparte na architekturze Whisper i akceleratorze Cactus.',
        canDownload: false,
        modelsDirSettingKey: 'whistle_models_dir',
      },
    },
  },

  whistle_stt: {
    schema: [
      {
        id: 'models_dir',
        label: 'Katalog modeli Whistle STT (opcjonalnie)',
        type: 'directory_path',
        placeholder: 'Automatycznie: models/whistle/ lub AppData',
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
        canDownload: false,
        modelsDirSettingKey: 'whistle_models_dir',
      },
    },
  },

  // 4. Synteza TTS
  piper_tts: {
    schema: [
      {
        id: 'voice',
        label: 'Głos lektora Piper ONNX',
        type: 'select',
        defaultValue: 'pl_PL-gosia-medium',
        options: [
          { value: 'pl_PL-gosia-medium', label: 'Polski: Gosia (Żeński, naturalny)' },
          { value: 'pl_PL-mc_speech-medium', label: 'Polski: MC Speech (Męski)' },
          { value: 'pl_PL-darkman-medium', label: 'Polski: Darkman (Głęboki, lektorski)' },
          { value: 'en_US-lessac-medium', label: 'Angielski: Lessac (Żeński)' },
          { value: 'en_US-ryan-medium', label: 'Angielski: Ryan (Męski)' },
          { value: 'de_DE-thorsten-medium', label: 'Niemiecki: Thorsten (Męski)' },
          { value: 'uk_UA-ukrainian_tts-medium', label: 'Ukraiński: Lada (Żeński)' },
        ],
      },
      {
        id: 'models_dir',
        label: 'Katalog modeli Piper ONNX (opcjonalnie)',
        type: 'directory_path',
        placeholder: 'Automatycznie: models/piper/ lub AppData',
        hint: 'Folder z pobranymi plikami .onnx oraz .onnx.json dla syntezy głosu.',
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
        description: 'Lokalna synteza mowy neuronowej offline o bardzo niskim opóźnieniu.',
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
        label: 'Wariant modelu Pocket TTS',
        type: 'select',
        defaultValue: '18.2m',
        options: [
          { value: '1.9m', label: 'Pocket TTS Nano (1.9M ~7.6 MB)' },
          { value: '3.8m', label: 'Pocket TTS Micro (3.8M ~15 MB)' },
          { value: '7.8m', label: 'Pocket TTS Mini (7.8M ~31 MB)' },
          { value: '18.2m', label: 'Pocket TTS Base (18.2M ~73 MB)' },
        ],
      },
      {
        id: 'models_dir',
        label: 'Katalog modeli Pocket TTS (opcjonalnie)',
        type: 'directory_path',
        placeholder: 'Automatycznie: models/pocket_tts/ lub AppData',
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
        description: 'Ultralekki neuronowy generator mowy o minimalnym zużyciu zasobów pamięciowych.',
        canDownload: true,
        modelsDirSettingKey: 'pocket_models_dir',
        tierSettingKey: 'pocket_tier',
      },
    },
  },

  openai_tts: {
    schema: [
      {
        id: 'api_key',
        label: 'Klucz OpenAI API',
        type: 'secret',
        required: true,
        placeholder: 'sk-...',
        hint: 'Generatywna synteza głosu lektora w chmurze OpenAI (modele tts-1 oraz tts-1-hd).',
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
        label: 'Adres URL serwera Kokoro / HTTP TTS',
        type: 'text',
        placeholder: 'http://localhost:8880/v1/audio/speech',
        urlProtocol: true,
        hint: 'Kompatybilne z lokalnymi serwerami Kokoro TTS, Ollama, ElevenLabs-compatible.',
      },
    ],
    capabilities: {
      isAi: true,
      requiresNetwork: true,
    },
  },
};

/**
 * Returns descriptor for a plugin ID, or an empty zero-config descriptor if unknown.
 */
export function getPluginDescriptor(
  pluginId: string,
  dynamicSchema?: PluginConfigField[]
): PluginDescriptor {
  const cleanId = normalizePluginId(pluginId);
  if (dynamicSchema && dynamicSchema.length > 0) {
    return {
      schema: dynamicSchema,
      capabilities: PLUGIN_DESCRIPTORS[cleanId]?.capabilities || { isLocal: false },
    };
  }
  return PLUGIN_DESCRIPTORS[cleanId] || { schema: [] };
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
    case 'grok_translator_plugin.chrome_path':
      return settings.translation.grok_chrome_path || '';
    case 'tesseract_ocr.executable_path':
      return settings.ocr.tesseract_exe_path || '';
    case 'capture2text_ocr.executable_path':
      return settings.ocr.capture2text_exe_path || '';
    case 'mirage_ocr.model_path':
      return settings.ocr.mirage_model_path || '';
    case 'mirage_ocr.dll_path':
      return settings.ocr.mirage_dll_path || '';
    case 'pp_ocrv6.tier':
      return settings.ocr.pp_ocrv6_tier || 'small';
    case 'pp_ocrv6.models_dir':
      return settings.ocr.pp_ocrv6_models_dir || '';
    case 'rapid_ocr.models_dir':
      return settings.ocr.rapid_ocr_models_dir || '';
    case 'pp_doclayout.model_path':
      return settings.ocr.pp_doclayout_model_path || '';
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
    case 'custom_whisper.api_key':
      return settings.speech.openai_api_key || '';
    case 'whistle_speech.models_dir':
    case 'whistle_stt.models_dir':
      return settings.speech.whistle_models_dir || '';
    case 'whistle_speech.model_path':
      return settings.speech.whistle_model_path || '';
    case 'whistle_speech.dll_path':
      return settings.speech.whistle_dll_path || '';
    case 'piper_tts.voice':
      return settings.tts.piper_voice || 'pl_PL-gosia-medium';
    case 'piper_tts.models_dir':
      return settings.tts.piper_models_dir || '';
    case 'pocket_tts.tier':
      return settings.tts.pocket_tier || '18.2m';
    case 'pocket_tts.models_dir':
      return settings.tts.pocket_models_dir || '';
    case 'opus_mt_translator.models_dir':
      return settings.translation.opus_models_dir || '';
    case 'openai_tts.api_key':
      return settings.tts.openai_api_key || settings.llm?.api_key || '';
    case 'custom_http_tts.endpoint':
      return settings.tts.custom_endpoint || '';
    default:
      return '';
  }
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
    case 'grok_translator_plugin.chrome_path':
      next.translation = { ...next.translation, grok_chrome_path: strVal };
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
      next.ocr = { ...next.ocr, pp_ocrv6_tier: strVal as 'small' | 'base' };
      break;
    case 'pp_ocrv6.models_dir':
      next.ocr = { ...next.ocr, pp_ocrv6_models_dir: strVal };
      break;
    case 'rapid_ocr.models_dir':
      next.ocr = { ...next.ocr, rapid_ocr_models_dir: strVal };
      break;
    case 'pp_doclayout.model_path':
      next.ocr = { ...next.ocr, pp_doclayout_model_path: strVal };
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
    case 'whistle_speech.models_dir':
    case 'whistle_stt.models_dir':
      next.speech = { ...next.speech, whistle_models_dir: strVal };
      break;
    case 'whistle_speech.model_path':
      next.speech = { ...next.speech, whistle_model_path: strVal };
      break;
    case 'whistle_speech.dll_path':
      next.speech = { ...next.speech, whistle_dll_path: strVal };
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
    case 'openai_tts.api_key':
      next.tts = { ...next.tts, openai_api_key: strVal };
      break;
    case 'custom_http_tts.endpoint':
      next.tts = { ...next.tts, custom_endpoint: strVal };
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
        return field.validationMessage || 'Wartość ma nieprawidłowy format';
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
  const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const dateStr = new Date().toISOString().slice(0, 10);
  a.download = `visiglot-plugin-configs-${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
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
