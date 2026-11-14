import type { AppSettings, PluginDescriptor, PluginConfigField } from '../types';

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
      {
        id: 'profile_dir',
        label: 'Katalog profilu sesji Chrome (User Data Dir)',
        type: 'directory_path',
        placeholder: 'Pozostaw puste dla domyślnego (%LOCALAPPDATA% lub ocrTranslator3)',
        hint: 'Katalog przechowujący zalogowaną sesję na grok.com (np. grok_chrome_profile z ocrTranslator3).',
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
        label: 'Para językowa modelu Opus-MT',
        type: 'select',
        defaultValue: 'pl-en',
        options: [
          { value: 'pl-en', label: 'Polski → Angielski (opus-mt-pl-en, ~106 MB)' },
          { value: 'de-en', label: 'Niemiecki → Angielski (opus-mt-de-en, ~101 MB)' },
          { value: 'en-de', label: 'Angielski → Niemiecki (opus-mt-en-de, ~101 MB)' },
          { value: 'fr-en', label: 'Francuski → Angielski (opus-mt-fr-en, ~102 MB)' },
          { value: 'en-fr', label: 'Angielski → Francuski (opus-mt-en-fr, ~102 MB)' },
          { value: 'es-en', label: 'Hiszpański → Angielski (opus-mt-es-en, ~108 MB)' },
          { value: 'en-es', label: 'Angielski → Hiszpański (opus-mt-en-es, ~108 MB)' },
          { value: 'ja-en', label: 'Japoński → Angielski (opus-mt-ja-en, ~104 MB)' },
          { value: 'zh-en', label: 'Chiński → Angielski (opus-mt-zh-en, ~108 MB)' },
          { value: 'ru-en', label: 'Rosyjski → Angielski (opus-mt-ru-en, ~105 MB)' },
          { value: 'mul-en', label: 'Wielojęzyczny → Angielski (opus-mt-mul-en, ~107 MB)' },
        ],
      },
      {
        id: 'device',
        label: 'Urządzenie obliczeniowe (Hardware)',
        type: 'select',
        defaultValue: 'cpu',
        options: [
          { value: 'cpu', label: 'CPU (Wielowątkowy, bezpieczny dla gier)', hint: 'Zero obciążenia karty graficznej, idealny podczas gry' },
          { value: 'gpu', label: 'GPU (DirectML / Karta graficzna)', hint: 'Akceleracja na GPU (NVIDIA, AMD Radeon, Intel Arc/Iris)' },
        ],
      },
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
        modelId: 'dynamic_pair',
        title: 'Opus-MT (Helsinki-NLP ONNX)',
        description: 'Lokalne tłumaczenie maszynowe offline oparte na modelach ONNX MarianMT.',
        canDownload: true,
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
        hint: 'Możesz wskazać własny plik tesseract.exe lub pobrać instalator automatycznie powyżej.',
      },
    ],
    capabilities: {
      isLocal: true,
      requiresNetwork: false,
      modelRequirement: {
        engine: 'tesseract_ocr',
        modelId: 'tesseract',
        title: 'Tesseract OCR (Instalator Windows .exe)',
        description:
          'Pobiera oficjalny instalator UB-Mannheim (.exe, ~48 MB), instaluje go cicho do katalogu modeli oraz dołącza dane językowe (eng, pol).',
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
        label: 'Ścieżka do Capture2Text_CLI.exe',
        type: 'file_path',
        required: true,
        fileFilter: { name: 'Capture2Text CLI', extensions: ['exe'] },
        placeholder: 'D:\\Capture2Text\\Capture2Text_CLI.exe',
        hint: 'Narzędzie CLI do szybkiego przechwytywania tekstu — możesz je pobrać automatycznie powyżej.',
      },
    ],
    capabilities: {
      isLocal: true,
      requiresNetwork: false,
      modelRequirement: {
        engine: 'capture2text_ocr',
        modelId: 'capture2text',
        title: 'Capture2Text CLI (Paczka Portable .zip)',
        description:
          'Pobiera i rozpakowuje przenośną paczkę Capture2Text (~64 MB) z plikiem Capture2Text_CLI.exe — bez instalacji w systemie.',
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
        label: 'Wariant modelu Mirage OCR',
        type: 'select',
        defaultValue: 'mirage',
        options: [
          { value: 'mirage', label: 'Mirage Vision-Language (~22 MB)', hint: 'Wielozadaniowy lokalny model wizyjny Cactus VLM' },
        ],
      },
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
      {
        id: 'device',
        label: 'Urządzenie obliczeniowe (Hardware)',
        type: 'select',
        defaultValue: 'cpu',
        options: [
          { value: 'cpu', label: 'CPU (Zoptymalizowany x86_64 SIMD)', hint: 'Natywna inferencja CPU Cactus Compute' },
          { value: 'gpu', label: 'GPU (Eksperymentalny / Auto-fallback)', hint: 'Próba odciążenia procesora' },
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
        description: 'Lokalne rozpoznawanie oparte na architekturze Cactus Vision-Language (~21 MB + libcactus.dll).',
        canDownload: true,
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
          { value: 'tiny', label: 'PP-OCRv6 Tiny (Ultraszybki ~6 MB)', hint: 'Minimalne zużycie CPU, błyskawiczny start' },
          { value: 'small', label: 'PP-OCRv6 Small (Mobilny / Zbalansowany ~31 MB)', hint: 'Optymalny do gier i tłumaczeń live' },
          { value: 'medium', label: 'PP-OCRv6 Medium (Serwerowy / Wysoka dokładność ~139 MB)', hint: 'Najwyższa dokładność dla małych i ozdobnych czcionek' },
        ],
      },
      {
        id: 'device',
        label: 'Urządzenie obliczeniowe (Hardware)',
        type: 'select',
        defaultValue: 'cpu',
        options: [
          { value: 'cpu', label: 'CPU (Wielowątkowy, bezpieczny dla gier)', hint: 'Zero obciążenia karty graficznej, idealny podczas gry' },
          { value: 'gpu', label: 'GPU (DirectML / Karta graficzna)', hint: 'Akceleracja na GPU (DirectX 12)' },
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
        id: 'tier',
        label: 'Wariant modelu RapidOCR',
        type: 'select',
        defaultValue: 'ppocrv6-small',
        options: [
          { value: 'ppocrv6-small', label: 'PP-OCRv6 Small (ONNX Runtime ~31 MB)', hint: 'Natywny zestaw modeli detektora i rozpoznawania RapidOCR' },
        ],
      },
      {
        id: 'device',
        label: 'Urządzenie obliczeniowe (Hardware)',
        type: 'select',
        defaultValue: 'cpu',
        options: [
          { value: 'cpu', label: 'CPU (Wielowątkowy, bezpieczny dla gier)', hint: 'Zero obciążenia karty graficznej, idealny podczas gry' },
          { value: 'gpu', label: 'GPU (DirectML / Karta graficzna)', hint: 'Akceleracja na GPU (DirectX 12)' },
        ],
      },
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
        id: 'tier',
        label: 'Wariant modelu PP-DocLayout',
        type: 'select',
        defaultValue: 'pp_doclayout_s',
        options: [
          { value: 'pp_doclayout_s', label: 'PP-DocLayout-S (PicoDet LCNet ~4.8 MB)', hint: 'Segmentacja dymków komiksowych i analizy układu' },
        ],
      },
      {
        id: 'device',
        label: 'Urządzenie obliczeniowe (Hardware)',
        type: 'select',
        defaultValue: 'cpu',
        options: [
          { value: 'cpu', label: 'CPU (Wielowątkowy, bezpieczny dla gier)', hint: 'Zero obciążenia karty graficznej, idealny podczas gry' },
          { value: 'gpu', label: 'GPU (DirectML / Karta graficzna)', hint: 'Akceleracja na GPU (DirectX 12)' },
        ],
      },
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
        description: 'Wykrywanie struktury tekstu, dymków i kolumn w trudnych układach graficznych (~4.7 MB).',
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

  ocr_space: {
    schema: [
      {
        id: 'api_key',
        label: 'Klucz API OCR.space (Personal Key)',
        type: 'secret',
        placeholder: 'K8...',
        hint: 'Darmowy osobisty klucz API z https://ocr.space/ocrapi/freekey (25 000 zapytań/miesiąc). Pozostaw puste dla współdzielonego klucza demo "helloworld".',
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
        id: 'model',
        label: 'Model Whisper',
        type: 'text',
        defaultValue: 'whisper-large-v3',
        placeholder: 'whisper-large-v3',
        hint: 'Nazwa modelu przekazywana w żądaniu HTTP (np. whisper-large-v3, whisper-1).',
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
      {
        id: 'device',
        label: 'Urządzenie obliczeniowe (Hardware)',
        type: 'select',
        defaultValue: 'cpu',
        options: [
          { value: 'cpu', label: 'CPU (Zoptymalizowany x86_64 SIMD)', hint: 'Natywna inferencja Cactus STT' },
          { value: 'gpu', label: 'GPU (Eksperymentalny / Auto-fallback)', hint: 'Próba akceleracji GPU' },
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
        description: 'Lokalne rozpoznawanie mowy offline oparte na architekturze Whisper i akceleratorze Cactus (~17 MB + libcactus.dll).',
        canDownload: true,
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
        id: 'device',
        label: 'Urządzenie obliczeniowe (Hardware)',
        type: 'select',
        defaultValue: 'cpu',
        options: [
          { value: 'cpu', label: 'CPU (Zoptymalizowany ONNX CPU)', hint: 'Niezwykle szybka synteza mowy na rdzeniach CPU' },
          { value: 'gpu', label: 'GPU (Eksperymentalny / Auto-fallback)', hint: 'Próba syntezy z użyciem karty graficznej' },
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
          { value: '1.9m', label: 'Pocket TTS Nano (2M ~45 MB)' },
          { value: '3.8m', label: 'Pocket TTS Micro (7M ~63 MB)' },
          { value: '7.8m', label: 'Pocket TTS Mini (7M ~63 MB)' },
          { value: '18.2m', label: 'Pocket TTS Base (18M ~107 MB)' },
        ],
      },
      {
        id: 'device',
        label: 'Urządzenie obliczeniowe (Hardware)',
        type: 'select',
        defaultValue: 'cpu',
        options: [
          { value: 'cpu', label: 'CPU (Wielowątkowy)', hint: 'Inferencja PocketTTS na procesorze' },
          { value: 'gpu', label: 'GPU (Eksperymentalny / Auto-fallback)', hint: 'Próba akceleracji GPU' },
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
        id: 'voice',
        label: 'Głos AI OpenAI',
        type: 'select',
        defaultValue: 'alloy',
        options: [
          { value: 'alloy', label: 'Alloy (Neutralny, zrównoważony)' },
          { value: 'echo', label: 'Echo (Męski, ciepły)' },
          { value: 'fable', label: 'Fable (Brytyjski, ekspresyjny)' },
          { value: 'onyx', label: 'Onyx (Męski, głęboki)' },
          { value: 'nova', label: 'Nova (Kobiecy, energiczny)' },
          { value: 'shimmer', label: 'Shimmer (Kobiecy, czysty)' },
        ],
      },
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
      {
        id: 'model',
        label: 'Model TTS',
        type: 'text',
        defaultValue: 'kokoro',
        placeholder: 'kokoro',
        hint: 'Identyfikator modelu na docelowym serwerze HTTP TTS.',
      },
    ],
    capabilities: {
      isAi: true,
      requiresNetwork: true,
    },
  },
};

export interface PluginDisplayMeta {
  headerTitle: string;
  title: string;
  description: string;
}

const PLUGIN_DISPLAY_META: Record<string, PluginDisplayMeta> = {
  // Translators
  deepl_translator: {
    headerTitle: 'DeepL Translator',
    title: 'DeepL Translator (API)',
    description: 'Profesjonalny tłumacz neuronowy wspierający darmowe konta Free (:fx) oraz plany DeepL Pro.',
  },
  custom_llm_translator: {
    headerTitle: 'Custom LLM / OpenAI',
    title: 'Własny punkt końcowy LLM (OpenAI-compatible)',
    description: 'Tłumaczenie kontekstowe przez OpenAI API, Ollama, LM Studio, OpenRouter, Groq lub własny serwer.',
  },
  grok_translator: {
    headerTitle: 'Grok Web Scraper',
    title: 'Grok AI (Automatyzacja Chrome)',
    description: 'Darmowe tłumaczenie kontekstowe wykorzystujące sesję przeglądarki Chrome z debugowaniem CDP.',
  },
  opus_mt_translator: {
    headerTitle: 'Opus-MT',
    title: 'Opus-MT (Helsinki-NLP ONNX)',
    description: 'Lokalne tłumaczenie maszynowe offline oparte na modelach ONNX MarianMT.',
  },
  google_free_translator: {
    headerTitle: 'Google Translate',
    title: 'Google Translate (Web Scraper)',
    description: 'W 100% bezpłatny i nielimitowany tłumacz online działający bez kluczy API i bez rejestracji.',
  },
  multi: {
    headerTitle: 'Multi-Translators',
    title: 'Multi-Translators Pool (Równoległy)',
    description: 'Równoległe zapytania do wielu dostawców tłumaczeń z automatycznym fallbackiem w razie błędu.',
  },
  disabled: {
    headerTitle: 'Wyłączone',
    title: 'Tłumaczenie wyłączone',
    description: 'Aplikacja działa w trybie samego rozpoznawania tekstu (OCR) bez wysyłania zapytań tłumaczących.',
  },

  // OCR Engines
  pp_ocrv6: {
    headerTitle: 'PP-OCRv6',
    title: 'PP-OCRv6 (PaddleOCR)',
    description: 'Nowoczesny silnik OCR offline o wysokiej precyzji znaków łacińskich, azjatyckich i cyfr.',
  },
  rapid_ocr: {
    headerTitle: 'RapidOCR',
    title: 'RapidOCR (ONNX Runtime)',
    description: 'Kompaktowy silnik ONNX Runtime zoptymalizowany pod kątem niskiego zużycia CPU/RAM.',
  },
  pp_doclayout: {
    headerTitle: 'PP-DocLayout-S',
    title: 'PP-DocLayout-S (Segmentacja ONNX)',
    description: 'Wykrywanie struktury tekstu, dymków i kolumn w trudnych układach graficznych.',
  },
  mirage_ocr: {
    headerTitle: 'Mirage OCR',
    title: 'Mirage OCR (Cactus Compute)',
    description: 'Lokalne rozpoznawanie oparte na architekturze Cactus Vision-Language (~21 MB + libcactus.dll).',
  },
  tesseract_ocr: {
    headerTitle: 'Tesseract OCR',
    title: 'Tesseract OCR (Silnik CLI)',
    description: 'Lokalny silnik OCR oparty na pliku wykonywalnym tesseract.exe z automatycznym instalatorem Windows.',
  },
  capture2text_ocr: {
    headerTitle: 'Capture2Text CLI',
    title: 'Capture2Text CLI (Paczka Portable)',
    description: 'Narzędzie wiersza poleceń Capture2Text_CLI.exe do szybkiego rozpoznawania tekstu z ekranu.',
  },
  baidu_ocr: {
    headerTitle: 'Baidu AI Cloud',
    title: 'Baidu AI Cloud OCR',
    description: 'Rozpoznawanie pisma chińskiego, japońskiego i łacińskiego przez chmurowe API Baidu AIP.',
  },
  google_vision_ocr: {
    headerTitle: 'Google Cloud Vision',
    title: 'Google Cloud Vision API',
    description: 'Zaawansowane chmurowe OCR od Google Cloud wymagające poświadczeń Service Account JSON.',
  },
  windows_ocr: {
    headerTitle: 'Windows Media OCR',
    title: 'Windows Media OCR (WinRT)',
    description: 'Wbudowany w system Windows 10/11. Działa w 100% lokalnie i offline z zerowym opóźnieniem (0 ms).',
  },
  google_free: {
    headerTitle: 'Google Vision Free',
    title: 'Google Vision Free Proxy',
    description: 'Darmowy odczyt tekstu bez kluczy API z obsługą ramek słownych oraz automatycznego inpaintingu.',
  },
  ocr_space: {
    headerTitle: 'OCR.space',
    title: 'OCR.space Web Engine',
    description: 'Chmurowy silnik OCR z darmowym kluczem API (do 25 000 zapytań/miesiąc) oraz współdzielonym kluczem demonstracyjnym.',
  },

  // Speech (STT)
  chrome_speech: {
    headerTitle: 'Chrome Speech',
    title: 'Rozpoznawanie mowy Chromium / WebView2',
    description: 'Wbudowany silnik STT gotowy do pracy od zaraz. Działa bezpłatnie, bez limitów i kluczy API.',
  },
  edge: {
    headerTitle: 'Edge On-Device',
    title: 'Modele mowy Edge On-Device',
    description: 'Lokalne rozpoznawanie mowy wbudowane w silnik Microsoft Edge WebView2.',
  },
  whistle_speech: {
    headerTitle: 'Whistle STT',
    title: 'Whistle Whisper STT (Cactus Compute)',
    description: 'Lokalne rozpoznawanie mowy offline oparte na architekturze Whisper i akceleratorze Cactus.',
  },
  groq_whisper: {
    headerTitle: 'Groq Whisper',
    title: 'Groq Whisper Cloud (Ultraszybki)',
    description: 'Ekstremalnie szybka transkrypcja w chmurze Groq za pomocą modelu whisper-large-v3-turbo.',
  },
  openai_whisper: {
    headerTitle: 'OpenAI Whisper',
    title: 'OpenAI Whisper Cloud (whisper-1)',
    description: 'Chmurowa transkrypcja mowy z wykorzystaniem oficjalnego interfejsu OpenAI Audio API.',
  },
  custom_whisper: {
    headerTitle: 'Custom Whisper HTTP',
    title: 'Własny serwer Whisper (Faster-Whisper / REST)',
    description: 'Połączenie z lokalną instancją Faster-Whisper, Whisper.cpp lub kompatybilnym serwerem REST.',
  },

  // TTS
  web_speech: {
    headerTitle: 'Web Speech API',
    title: 'Web Speech API (Syntezator systemowy)',
    description: 'Wbudowany syntezator systemu Windows / Chromium. Działa lokalnie, bezpłatnie i bez modeli (0 ms).',
  },
  piper_tts: {
    headerTitle: 'Piper TTS',
    title: 'Piper Neural TTS (ONNX VITS)',
    description: 'Lokalna synteza mowy neuronowej offline o bardzo niskim opóźnieniu i naturalnej barwie głosu.',
  },
  pocket_tts: {
    headerTitle: 'Pocket TTS',
    title: 'Pocket TTS (Kyutai Labs)',
    description: 'Ultralekki neuronowy generator mowy offline o minimalnym zużyciu zasobów pamięciowych.',
  },
  openai_tts: {
    headerTitle: 'OpenAI TTS',
    title: 'OpenAI Generative TTS (API)',
    description: 'Generatywna synteza głosu lektora w chmurze OpenAI (modele tts-1 oraz tts-1-hd).',
  },
  custom_http_tts: {
    headerTitle: 'Custom HTTP TTS',
    title: 'Własny serwer HTTP TTS (Kokoro / Coqui / OpenAI)',
    description: 'Synteza mowy przez lokalny lub zdalny serwer HTTP kompatybilny ze standardem OpenAI Audio.',
  },
};

export function getPluginDisplayMeta(
  pluginId: string,
  fallbackName?: string,
  fallbackDescription?: string
): PluginDisplayMeta {
  const cleanId = normalizePluginId(pluginId);
  const direct = PLUGIN_DISPLAY_META[cleanId] || PLUGIN_DISPLAY_META[cleanId.toLowerCase()];
  if (direct) return direct;

  const req = PLUGIN_DESCRIPTORS[cleanId]?.capabilities?.modelRequirement;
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
  const meta = PLUGIN_DISPLAY_META[cleanId];
  if (dynamicSchema && dynamicSchema.length > 0) {
    return {
      title: meta?.title,
      description: meta?.description,
      schema: dynamicSchema,
      capabilities: PLUGIN_DESCRIPTORS[cleanId]?.capabilities || { isLocal: false },
    };
  }
  const base = PLUGIN_DESCRIPTORS[cleanId];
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
      lowerLabel.includes('wariant')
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
    label: modelField.label || 'Wariant modelu',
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
