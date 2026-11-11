import type {
  AppSettings,
  DetectedLine,
  DynamicExtensionInfo,
  ModelStatus,
  NativePluginInfo,
  OcrResultPayload,
  SystemDiagnostics,
  SystemFontFamily,
} from '../types';

const BROWSER_SETTINGS_KEY = 'visiglot_browser_settings_v1';

const DEFAULT_BROWSER_SETTINGS: AppSettings = {
  ocr: {
    active_engine: 'google_free',
    is_multi_engine: false,
    selected_multi_engines: ['google_free'],
    google_free: true,
    windows_local: true,
    tesseract: false,
    rapid_ocr: false,
    baidu: false,
    capture2text: false,
    google_api: false,
    mirage_ocr: false,
    pp_ocrv6: false,
    pp_doclayout: false,
    last_ocr_area_mode: 'off',
    last_ocr_x: 0,
    last_ocr_y: 0,
    last_ocr_x2: 0,
    last_ocr_y2: 0,
    tesseract_exe_path: 'C:\\Program Files\\Tesseract-OCR\\tesseract.exe',
    capture2text_exe_path: '',
    baidu_app_id: '',
    baidu_api_key: '',
    baidu_secret_key: '',
    google_vision_creds_path: '',
    rapid_ocr_models_dir: '',
  },
  translation: {
    active_provider: 'GoogleFree',
    source_language: 'auto',
    target_language: 'Polish',
    results_to_clipboard: true,
    window_mode: false,
    game_mode: false,
    deepl_api_key: '',
    openai_api_key: '',
    openai_api_url: 'https://api.openai.com/v1',
    openai_model: 'gpt-4o-mini',
    grok_chrome_path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    grok_chromedriver_path: '',
    edge_gpt_cookies_path: '',
    opus_models_dir: '',
  },
  llm: {
    api_url: 'https://api.openai.com/v1',
    api_key: '',
    model: 'gpt-4o-mini',
    translation_model: 'gpt-4o-mini',
    vision_model: 'gpt-4o',
    audio_model: 'whisper-1',
    tts_model: 'tts-1',
    chat_model: 'gpt-4o-mini',
    temperature: 0.3,
    max_tokens: 2048,
    system_prompt: '',
    provider_preset: 'openai',
  },
  subtitles: {
    default_chunk_size: 50,
    auto_save_interval_mins: 5,
    prompt_profile: 'general',
    custom_prompt: '',
    merge_dual_subs: false,
    secondary_on_top: false,
    secondary_scale: 80,
    secondary_alpha: 50,
    line_char_limit: 35,
  },
  speech: {
    active_provider: 'GroqWhisper',
    language: 'auto',
    groq_api_key: '',
    openai_api_key: '',
    custom_endpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
    custom_model: 'whisper-large-v3-turbo',
    auto_translate: false,
    microphone_device_id: 'default',
    edge_process_locally: true,
    edge_quality: 'dictation',
    vad_enabled: true,
    vad_threshold: 0.015,
    auto_paste_active_window: false,
    whistle_models_dir: '',
    whistle_model_path: '',
    whistle_dll_path: '',
  },
  tts: {
    active_provider: 'web_speech',
    voice: '',
    speed: 1.0,
    pitch: 1.0,
    volume: 1.0,
    auto_read_ocr: false,
    auto_read_translation: false,
    auto_read_clipboard: false,
    openai_api_key: '',
    openai_model: 'tts-1',
    openai_voice: 'alloy',
    custom_endpoint: '',
    custom_model: '',
    piper_voice: 'pl_PL-darkman-medium',
    piper_models_dir: '',
    pocket_tier: 'base_18.2m',
    pocket_models_dir: '',
  },
  ui: {
    theme: 'dark',
    scaling: '100%',
    global_hotkey: 'Control+Alt+Q',
    selection_hotkey: 'Control+Alt+T',
    replace_hotkey: 'Control+Alt+R',
    dictation_hotkey: 'Control+Alt+D',
    sound_cues_enabled: true,
    theme_preset: 'visiglot',
    accent_color: '#d97757',
    bg_color: '#191918',
    fg_color: '#faf9f5',
    font_family: 'system',
    ui_font_size: 14,
    code_font_size: 12,
    reduce_motion: 'system',
    separate_light_dark: false,
    ui_font_style: 'normal',
    content_font: 'same_as_ui',
    content_font_style: 'normal',
    code_font: 'system',
    code_font_style: 'normal',
    translucent_sidebar: false,
    contrast: 60,
  },
  global_models_dir: '',
  disabled_plugins: [],
  plugin_configs: {},
};

const DEFAULT_DYNAMIC_TRANSLATORS: DynamicExtensionInfo[] = [
  { id: 'google_web', name: 'Google Translate (Web GTX)', version: '1.0.0', description: 'Google Translate free web endpoint', enabled: true, priority: 10, path: 'extensions/translators/google_web' },
  { id: 'bing_web', name: 'Microsoft Bing Translator', version: '1.0.0', description: 'Bing Web translator', enabled: true, priority: 20, path: 'extensions/translators/bing_web' },
  { id: 'deepl_web', name: 'DeepL Web JSON-RPC', version: '1.0.0', description: 'DeepL web translator', enabled: true, priority: 30, path: 'extensions/translators/deepl_web' },
  { id: 'lingva', name: 'Lingva Translate', version: '1.0.0', description: 'Lingva open-source frontend proxy', enabled: true, priority: 40, path: 'extensions/translators/lingva' },
  { id: 'mymemory', name: 'MyMemory Translated', version: '1.0.0', description: 'MyMemory translation memory API', enabled: true, priority: 50, path: 'extensions/translators/mymemory' },
  { id: 'papago_web', name: 'Naver Papago Web', version: '1.0.0', description: 'Naver Papago neural translator', enabled: true, priority: 60, path: 'extensions/translators/papago_web' },
  { id: 'pons_web', name: 'PONS Dictionary & Text', version: '1.0.0', description: 'PONS European dictionary translator', enabled: true, priority: 70, path: 'extensions/translators/pons_web' },
  { id: 'reverso_web', name: 'Reverso Context Web', version: '1.0.0', description: 'Reverso idiomatic context translator', enabled: true, priority: 80, path: 'extensions/translators/reverso_web' },
  { id: 'yandex_web', name: 'Yandex Translate Web', version: '1.0.0', description: 'Yandex web translation engine', enabled: true, priority: 90, path: 'extensions/translators/yandex_web' },
  { id: 'glosbe_web', name: 'Glosbe Dictionary API', version: '1.0.0', description: 'Glosbe parallel corpus translator', enabled: true, priority: 100, path: 'extensions/translators/glosbe_web' },
  { id: 'lara_web', name: 'Translated Lara AI Web', version: '1.0.0', description: 'Lara context-aware translator', enabled: true, priority: 110, path: 'extensions/translators/lara_web' },
  { id: 'systran_web', name: 'SYSTRAN Pure Neural', version: '1.0.0', description: 'SYSTRAN enterprise neural translator', enabled: true, priority: 120, path: 'extensions/translators/systran_web' },
  { id: 'fallback', name: 'Multi-Mirror Fallback Cascade', version: '1.0.0', description: 'Resilient multi-mirror translation cascade', enabled: true, priority: 130, path: 'extensions/translators/fallback' },
];

const DEFAULT_DYNAMIC_OCR: DynamicExtensionInfo[] = [
  { id: 'ocr_space', name: 'OCR.space Cloud Engine', version: '1.0.0', description: 'OCR.space REST API with word bounding boxes', enabled: true, priority: 10, path: 'extensions/ocr/ocr_space' },
];

const DEFAULT_NATIVE_PLUGINS: NativePluginInfo[] = [
  { id: 'windows_ocr', name: 'Windows.Media.Ocr (WinRT)', file_name: 'visiglot_windows_ocr.dll', path: 'plugins/visiglot_windows_ocr.dll', has_ocr: true, has_translator: false },
  { id: 'rapid_ocr', name: 'RapidOCR (ONNX Runtime)', file_name: 'visiglot_rapid_ocr.dll', path: 'plugins/visiglot_rapid_ocr.dll', has_ocr: true, has_translator: false },
  { id: 'tesseract_ocr', name: 'Tesseract 5 LSTM CLI', file_name: 'visiglot_tesseract_ocr.dll', path: 'plugins/visiglot_tesseract_ocr.dll', has_ocr: true, has_translator: false },
  { id: 'pp_ocrv6', name: 'PaddleOCR PP-OCRv6 ONNX', file_name: 'visiglot_pp_ocrv6.dll', path: 'plugins/visiglot_pp_ocrv6.dll', has_ocr: true, has_translator: false },
  { id: 'pp_doclayout', name: 'PP-DocLayout Document Analysis', file_name: 'visiglot_pp_doclayout.dll', path: 'plugins/visiglot_pp_doclayout.dll', has_ocr: true, has_translator: false },
  { id: 'mirage_ocr', name: 'MirageOCR Manga & Game Specialist', file_name: 'visiglot_mirage_ocr.dll', path: 'plugins/visiglot_mirage_ocr.dll', has_ocr: true, has_translator: false },
  { id: 'google_vision_ocr', name: 'Google Cloud Vision Document OCR', file_name: 'visiglot_google_vision_ocr.dll', path: 'plugins/visiglot_google_vision_ocr.dll', has_ocr: true, has_translator: false },
  { id: 'baidu_ocr', name: 'Baidu AI Cloud Accurate OCR', file_name: 'visiglot_baidu_ocr.dll', path: 'plugins/visiglot_baidu_ocr.dll', has_ocr: true, has_translator: false },
  { id: 'capture2text_ocr', name: 'Capture2Text CLI Bridge', file_name: 'visiglot_capture2text_ocr.dll', path: 'plugins/visiglot_capture2text_ocr.dll', has_ocr: true, has_translator: false },
  { id: 'opus_mt', name: 'OPUS-MT / MarianNMT Local ONNX', file_name: 'visiglot_opus_mt.dll', path: 'plugins/visiglot_opus_mt.dll', has_ocr: false, has_translator: true },
  { id: 'whistle_stt', name: 'Whistle / Whisper Local ONNX STT', file_name: 'visiglot_whistle_stt.dll', path: 'plugins/visiglot_whistle_stt.dll', has_ocr: false, has_translator: false, has_speech: true },
  { id: 'piper_tts', name: 'Piper Fast Local Neural TTS', file_name: 'visiglot_piper_tts.dll', path: 'plugins/visiglot_piper_tts.dll', has_ocr: false, has_translator: false, has_tts: true },
  { id: 'pocket_tts', name: 'PocketTTS Lightweight Neural TTS', file_name: 'visiglot_pocket_tts.dll', path: 'plugins/visiglot_pocket_tts.dll', has_ocr: false, has_translator: false, has_tts: true },
];

const DEFAULT_SYSTEM_FONT_FAMILIES: SystemFontFamily[] = [
  {
    name: 'Roboto Condensed',
    styles: [
      { name: 'Regular', weight: 400, style: 'normal' },
      { name: 'Bold', weight: 700, style: 'normal' },
    ],
  },
  {
    name: 'Inter',
    styles: [
      { name: 'Regular', weight: 400, style: 'normal' },
      { name: 'Medium', weight: 500, style: 'normal' },
      { name: 'Bold', weight: 700, style: 'normal' },
    ],
  },
  {
    name: 'JetBrains Mono',
    styles: [
      { name: 'Regular', weight: 400, style: 'normal' },
      { name: 'Bold', weight: 700, style: 'normal' },
    ],
  },
];

const DEFAULT_LANGUAGE_TUPLES: [string, string][] = [
  ['auto', 'Auto Detect'],
  ['Polish', 'Polish'],
  ['English', 'English'],
  ['German', 'German'],
  ['Japanese', 'Japanese'],
  ['Chinese (Simplified)', 'Chinese (Simplified)'],
  ['Chinese (Traditional)', 'Chinese (Traditional)'],
  ['Korean', 'Korean'],
  ['Spanish', 'Spanish'],
  ['French', 'French'],
  ['Italian', 'Italian'],
  ['Portuguese', 'Portuguese'],
  ['Russian', 'Russian'],
  ['Ukrainian', 'Ukrainian'],
  ['Arabic', 'Arabic'],
  ['Czech', 'Czech'],
  ['Dutch', 'Dutch'],
  ['Turkish', 'Turkish'],
  ['Vietnamese', 'Vietnamese'],
];

function loadBrowserSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(BROWSER_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      return {
        ...DEFAULT_BROWSER_SETTINGS,
        ...parsed,
        ocr: { ...DEFAULT_BROWSER_SETTINGS.ocr, ...(parsed.ocr || {}) },
        translation: { ...DEFAULT_BROWSER_SETTINGS.translation, ...(parsed.translation || {}) },
        llm: { ...DEFAULT_BROWSER_SETTINGS.llm, ...(parsed.llm || {}) },
        subtitles: { ...DEFAULT_BROWSER_SETTINGS.subtitles, ...(parsed.subtitles || {}) },
        speech: { ...DEFAULT_BROWSER_SETTINGS.speech, ...(parsed.speech || {}) },
        tts: { ...DEFAULT_BROWSER_SETTINGS.tts, ...(parsed.tts || {}) },
        ui: { ...DEFAULT_BROWSER_SETTINGS.ui, ...(parsed.ui || {}) },
      };
    }
  } catch {}
  return { ...DEFAULT_BROWSER_SETTINGS };
}

function saveBrowserSettings(nextSettings: AppSettings): void {
  try {
    localStorage.setItem(BROWSER_SETTINGS_KEY, JSON.stringify(nextSettings));
  } catch {}
}

function mapLanguageNameToIso(lang: string): string {
  const norm = (lang || 'auto').trim().toLowerCase();
  const map: Record<string, string> = {
    auto: 'auto',
    polish: 'pl',
    pl: 'pl',
    english: 'en',
    en: 'en',
    german: 'de',
    de: 'de',
    japanese: 'ja',
    ja: 'ja',
    'chinese (simplified)': 'zh-CN',
    chinese: 'zh-CN',
    zh: 'zh-CN',
    korean: 'ko',
    ko: 'ko',
    spanish: 'es',
    es: 'es',
    french: 'fr',
    fr: 'fr',
    italian: 'it',
    it: 'it',
    portuguese: 'pt',
    pt: 'pt',
    russian: 'ru',
    ru: 'ru',
    ukrainian: 'uk',
    uk: 'uk',
    arabic: 'ar',
    ar: 'ar',
  };
  return map[norm] || norm.slice(0, 2) || 'en';
}

async function browserTranslateText(text: string, sourceLang: string, targetLang: string): Promise<string> {
  if (!text.trim()) return '';
  const sl = mapLanguageNameToIso(sourceLang);
  const tl = mapLanguageNameToIso(targetLang === 'auto' ? 'pl' : targetLang);

  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
    const res = await fetch(url);
    if (res.ok) {
      const data = (await res.json()) as unknown[];
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const segments = data[0] as unknown[][];
        const joined = segments.map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : '')).join('');
        if (joined.trim()) return joined;
      }
    }
  } catch {}

  try {
    const pair = `${sl === 'auto' ? 'en' : sl}|${tl}`;
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(pair)}`;
    const res = await fetch(url);
    if (res.ok) {
      const data = (await res.json()) as { responseData?: { translatedText?: string } };
      if (data.responseData?.translatedText) {
        return data.responseData.translatedText;
      }
    }
  } catch {}

  return text;
}

async function browserOcrStructured(base64Image: string): Promise<OcrResultPayload> {
  const dataUri = base64Image.startsWith('data:') ? base64Image : `data:image/png;base64,${base64Image}`;
  const form = new URLSearchParams();
  form.append('apikey', 'helloworld');
  form.append('base64Image', dataUri);
  form.append('language', 'eng');
  form.append('isOverlayRequired', 'true');
  form.append('OCREngine', '1');
  form.append('scale', 'true');

  const res = await fetch('https://api.ocr.space/parse/image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  const json = (await res.json()) as {
    IsErroredOnProcessing?: boolean;
    ErrorMessage?: string[] | string;
    ParsedResults?: Array<{
      ParsedText?: string;
      TextOverlay?: {
        Lines?: Array<{
          LineText?: string;
          MinTop?: number;
          MaxHeight?: number;
          Words?: Array<{
            WordText?: string;
            Left?: number;
            Top?: number;
            Width?: number;
            Height?: number;
          }>;
        }>;
      };
    }>;
  };

  const parsed = json.ParsedResults?.[0];
  const recognizedText = (parsed?.ParsedText || '').trim();
  const rawLines = parsed?.TextOverlay?.Lines || [];

  const lines: DetectedLine[] = rawLines.map((ln) => {
    const words = (ln.Words || []).map((w) => ({
      text: w.WordText || '',
      x: Math.round(w.Left || 0),
      y: Math.round(w.Top || 0),
      width: Math.max(1, Math.round(w.Width || 10)),
      height: Math.max(1, Math.round(w.Height || 12)),
    }));
    const minX = words.length > 0 ? Math.min(...words.map((w) => w.x)) : 0;
    const minY = words.length > 0 ? Math.min(...words.map((w) => w.y)) : Math.round(ln.MinTop || 0);
    const maxX = words.length > 0 ? Math.max(...words.map((w) => w.x + w.width)) : 120;
    const maxY = words.length > 0 ? Math.max(...words.map((w) => w.y + w.height)) : minY + Math.max(12, Math.round(ln.MaxHeight || 16));
    const width = Math.max(1, maxX - minX);
    const height = Math.max(1, maxY - minY);
    const text = ln.LineText || words.map((w) => w.text).join(' ');

    return {
      text,
      x: minX,
      y: minY,
      width,
      height,
      words,
      tight_bounds: { x: minX, y: minY, w: width, h: height },
      safe_bounds: { x: Math.max(0, minX - 2), y: Math.max(0, minY - 2), w: width + 8, h: height + 4 },
      inpaint_bounds: { x: Math.max(0, minX - 2), y: Math.max(0, minY - 2), w: width + 4, h: height + 4 },
    };
  });

  return {
    recognized_text: recognizedText,
    image_base64: base64Image,
    bounds: { x: 0, y: 0, width: 520, height: 300 },
    lines,
    color_profile: {
      text_color: '#f8fafc',
      bg_color: '#1e293b',
      stroke_color: '#0f172a',
      is_dark_bg: true,
    },
  };
}

export function installTauriBrowserPolyfill(): void {
  if (typeof window === 'undefined') return;
  const win = window as unknown as Record<string, unknown>;
  if ('__TAURI_INTERNALS__' in win && win.__TAURI_INTERNALS__) {
    return;
  }

  let nextCallbackId = 1;
  let nextEventId = 1;
  const callbacks = new Map<number, { fn: (...args: unknown[]) => void; once: boolean }>();
  const eventListeners = new Map<string, Map<number, number>>();
  const browserBackendLogs: string[] = [
    '[INFO] [Visiglot::WebPreview] Running in browser preview mode (Tauri IPC polyfill active)',
  ];

  const transformCallback = (callback?: (...args: unknown[]) => void, once = false): number => {
    const id = nextCallbackId++;
    if (typeof callback === 'function') {
      callbacks.set(id, { fn: callback, once });
    }
    return id;
  };

  const unregisterCallback = (id: number): void => {
    callbacks.delete(id);
  };

  const emitBrowserEvent = (eventName: string, payload: unknown): void => {
    const listeners = eventListeners.get(eventName);
    if (!listeners) return;
    for (const [eventId, callbackId] of listeners.entries()) {
      const entry = callbacks.get(callbackId);
      if (entry) {
        try {
          entry.fn({ event: eventName, id: eventId, payload });
        } catch {}
        if (entry.once) {
          callbacks.delete(callbackId);
          listeners.delete(eventId);
        }
      }
    }
  };

  win.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener(event: string, eventId: number) {
      const listeners = eventListeners.get(event);
      if (listeners) {
        listeners.delete(eventId);
      }
    },
  };

  win.__TAURI_INTERNALS__ = {
    metadata: {
      currentWindow: { label: 'main' },
      currentWebview: { windowLabel: 'main', label: 'main' },
      windows: [{ label: 'main' }],
      webviews: [{ windowLabel: 'main', label: 'main' }],
    },
    transformCallback,
    unregisterCallback,
    convertFileSrc(filePath: string) {
      return filePath;
    },
    async invoke(cmd: string, args: Record<string, unknown> = {}): Promise<unknown> {
      // Tauri internal plugin commands
      if (cmd === 'plugin:event|listen') {
        const event = String(args.event || '');
        const handlerId = Number(args.handler || 0);
        const eventId = nextEventId++;
        if (!eventListeners.has(event)) {
          eventListeners.set(event, new Map());
        }
        eventListeners.get(event)!.set(eventId, handlerId);
        return eventId;
      }
      if (cmd === 'plugin:event|unlisten') {
        const event = String(args.event || '');
        const eventId = Number(args.eventId || 0);
        eventListeners.get(event)?.delete(eventId);
        return null;
      }
      if (cmd === 'plugin:event|emit' || cmd === 'plugin:event|emit_to') {
        emitBrowserEvent(String(args.event || ''), args.payload);
        return null;
      }
      if (cmd.startsWith('plugin:window|')) {
        const action = cmd.slice('plugin:window|'.length);
        if (action === 'set_title' && typeof args.title === 'string') {
          document.title = args.title;
          return null;
        }
        if (action === 'is_maximized' || action === 'is_fullscreen' || action === 'is_minimized') {
          return false;
        }
        if (action === 'is_visible' || action === 'is_focused' || action === 'is_decorated') {
          return true;
        }
        if (action === 'scale_factor') {
          return window.devicePixelRatio || 1;
        }
        if (action === 'theme') {
          return 'dark';
        }
        if (action === 'get_all_windows') {
          return ['main'];
        }
        return null;
      }
      if (cmd.startsWith('plugin:webview|') || cmd.startsWith('plugin:resources|')) {
        return null;
      }
      if (cmd.startsWith('plugin:dialog|')) {
        return null;
      }

      // Visiglot Application Commands
      switch (cmd) {
        case 'get_settings':
          return loadBrowserSettings();
        case 'save_settings': {
          const next = (args.newSettings || args.settings) as AppSettings | undefined;
          if (next) {
            saveBrowserSettings(next);
          }
          return null;
        }
        case 'set_window_title':
          if (typeof args.title === 'string') {
            document.title = args.title;
          }
          return null;
        case 'set_window_theme_color':
          return null;
        case 'get_dynamic_translators':
        case 'reload_dynamic_translators':
          return DEFAULT_DYNAMIC_TRANSLATORS;
        case 'toggle_dynamic_translator':
          return Boolean(args.enabled);
        case 'get_dynamic_ocr_engines':
        case 'reload_dynamic_ocr_engines':
          return DEFAULT_DYNAMIC_OCR;
        case 'toggle_dynamic_ocr_engine':
          return Boolean(args.enabled);
        case 'get_native_plugins':
        case 'reload_native_plugins':
          return DEFAULT_NATIVE_PLUGINS;
        case 'get_plugin_descriptors':
          return {};
        case 'get_languages':
          return DEFAULT_LANGUAGE_TUPLES;
        case 'check_ocr_engines_availability':
          return {
            google_free: true,
            windows_local: false,
            tesseract: false,
            rapid_ocr: false,
            baidu: false,
            capture2text: false,
            google_api: false,
            mirage_ocr: false,
            pp_ocrv6: false,
            pp_doclayout: false,
          };
        case 'is_chrome_speech_available':
          return true;
        case 'is_tts_plugin_available':
          return false;
        case 'check_model_status': {
          const status: ModelStatus = {
            engine: String(args.engine || ''),
            model_id: String(args.modelId || ''),
            installed: false,
            destination_dir: '/virtual/models',
            files: [],
            total_size_bytes: 0,
            has_binary: false,
            binary_name: null,
            resolved_binary_path: null,
          };
          return status;
        }
        case 'get_all_models_status':
          return [];
        case 'get_system_fonts':
          return DEFAULT_SYSTEM_FONT_FAMILIES.map((f) => f.name);
        case 'get_system_font_families':
          return DEFAULT_SYSTEM_FONT_FAMILIES;
        case 'get_system_diagnostics': {
          const diag: SystemDiagnostics = {
            app_version: '0.2.0-web',
            os: 'browser',
            arch: 'wasm',
            log_dir: '/virtual/logs',
            log_file: '/virtual/logs/visiglot.log',
          };
          return diag;
        }
        case 'get_logs_path':
        case 'open_logs_folder':
          return '/virtual/logs/visiglot.log';
        case 'get_recent_backend_logs':
        case 'get_backend_logs':
          return [...browserBackendLogs];
        case 'clear_backend_logs':
          browserBackendLogs.length = 0;
          return null;
        case 'log_client_message': {
          const level = String(args.level || 'INFO').toUpperCase();
          const source = String(args.source || 'Client');
          const message = String(args.message || '');
          browserBackendLogs.push(`[${level}] [${source}] ${message}`);
          return null;
        }
        case 'get_text_hook_status':
        case 'get_hook_status':
          return { is_attached: false, pid: null, process_name: null };
        case 'get_hookable_processes':
          return [];
        case 'get_grok_web_status':
          return {
            is_running: false,
            is_connected: false,
            is_logged_in: false,
            current_url: '',
            browser_path: '',
            port: 9222,
            error: null,
          };
        case 'check_plugin_updates':
          return [];
        case 'fetch_marketplace_plugins':
          return {
            name: 'Visiglot Official Marketplace',
            url: String(args.customUrl || 'https://marketplace.visiglot.dev/index.json'),
            plugins: [],
          };
        case 'test_plugin_health':
          return {
            ok: true,
            duration_ms: 38,
            message: 'OK (Browser Preview)',
            details: null,
          };
        case 'clean_text':
          return String(args.text || '').trim();
        case 'translate_text': {
          const text = String(args.text || '');
          const sourceLang = String(args.fromLang || args.sourceLang || 'auto');
          const targetLang = String(args.toLang || args.targetLang || 'Polish');
          return browserTranslateText(text, sourceLang, targetLang);
        }
        case 'translate_text_multi':
        case 'translate_multi': {
          const text = String(args.text || '');
          const sourceLang = String(args.fromLang || args.sourceLang || 'auto');
          const targetLang = String(args.toLang || args.targetLang || 'Polish');
          const providers = Array.isArray(args.providers) ? (args.providers as string[]) : ['GoogleFree'];
          const t0 = performance.now();
          const translated = await browserTranslateText(text, sourceLang, targetLang);
          const duration = Math.max(1, Math.round(performance.now() - t0));
          return providers.map((provider) => ({
            provider,
            success: true,
            text: translated,
            error: null,
            duration_ms: duration,
          }));
        }
        case 'ocr_image_structured': {
          const base64Image = String(args.imageBase64 || args.base64Image || '');
          return browserOcrStructured(base64Image);
        }
        case 'ocr_image_base64': {
          const base64Image = String(args.imageBase64 || args.base64Image || '');
          const structured = await browserOcrStructured(base64Image);
          return structured.recognized_text;
        }
        case 'ocr_image_multi': {
          const base64Image = String(args.imageBase64 || args.base64Image || '');
          const engines = Array.isArray(args.engines) ? (args.engines as string[]) : ['ocr_space'];
          const t0 = performance.now();
          const structured = await browserOcrStructured(base64Image);
          const duration = Math.max(1, Math.round(performance.now() - t0));
          return engines.map((engine) => ({
            engine,
            success: true,
            text: structured.recognized_text,
            error: null,
            duration_ms: duration,
          }));
        }
        default:
          return null;
      }
    },
  };
}

installTauriBrowserPolyfill();
