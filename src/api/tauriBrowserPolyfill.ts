import type {
  AppSettings,
  DetectedLine,
  DynamicExtensionInfo,
  ModelStatus,
  NativePluginInfo,
  OcrResultPayload,
  SystemDiagnostics,
  ProcessResourceMetrics,
  SystemFontFamily,
} from '../types';

import { createDefaultAppSettings } from '../utils/settings.ts';
import {
  BUNDLED_DYNAMIC_OCR_META,
  BUNDLED_DYNAMIC_TRANSLATORS_META,
} from '../services/bundledDynamicMeta.ts';

const BROWSER_SETTINGS_KEY = 'visiglot_browser_settings_v1';

const DEFAULT_DYNAMIC_TRANSLATORS: DynamicExtensionInfo[] = BUNDLED_DYNAMIC_TRANSLATORS_META.map((m) => ({
  id: m.id,
  name: m.name,
  version: '1.0.0',
  description: m.specialization,
  author: 'Visiglot Extensions',
  enabled: true,
  priority: 50,
  path: `extensions/translators/${m.id}`,
  executionType: m.category === 'llm' ? 'llm' : m.category === 'api_key' ? 'api' : 'scraper',
  specialization: m.specialization,
  bestFor: m.bestFor,
  weaknesses: m.weaknesses,
}));

const DEFAULT_DYNAMIC_OCR: DynamicExtensionInfo[] = BUNDLED_DYNAMIC_OCR_META.map((m) => ({
  id: m.id,
  name: m.name,
  version: '1.0.0',
  description: m.bestFor[0] || m.name,
  author: 'Visiglot Extensions',
  enabled: true,
  priority: 50,
  path: `extensions/ocr/${m.id}`,
  executionType: 'scraper',
  bestFor: m.bestFor,
  weaknesses: m.weaknesses,
}));

const DEFAULT_NATIVE_PLUGINS: NativePluginInfo[] = [
  { id: 'windows_ocr', name: 'Windows.Media.Ocr (WinRT)', file_name: 'visiglot_windows_ocr.dll', path: 'plugins/visiglot_windows_ocr.dll', has_ocr: true, has_translator: false },
  { id: 'one_ocr', name: 'Windows OneOCR', file_name: 'one_ocr.dll', path: 'plugins/one_ocr.dll', has_ocr: true, has_translator: false },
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
  const defaults = createDefaultAppSettings();
  try {
    const raw = localStorage.getItem(BROWSER_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      return {
        ...defaults,
        ...parsed,
        ocr: { ...defaults.ocr, ...(parsed.ocr || {}) },
        translation: { ...defaults.translation, ...(parsed.translation || {}) },
        llm: { ...defaults.llm, ...(parsed.llm || {}) },
        subtitles: { ...defaults.subtitles, ...(parsed.subtitles || {}) },
        speech: { ...defaults.speech, ...(parsed.speech || {}) },
        tts: { ...defaults.tts, ...(parsed.tts || {}) },
        ui: { ...defaults.ui, ...(parsed.ui || {}) },
      };
    }
  } catch {}
  return defaults;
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
  const trimmed = text.trim();
  if (!trimmed) return '';
  if (sourceLang.toLowerCase() === 'chat') {
    return `[Browser Preview Assistant] ${trimmed}`;
  }
  const tl = mapLanguageNameToIso(targetLang === 'auto' ? 'pl' : targetLang);

  // Built-in browser preview translation map (avoids CORS-blocked external fetches in Web Preview)
  const exactPhrases: Record<string, Record<string, string>> = {
    'ancient dragon shrine gate': {
      pl: 'Brama Starożytnej Świątyni Smoka',
      de: 'Tor des Alten Drachenschreins',
      en: 'Ancient Dragon Shrine Gate',
    },
    'critical strike damage +45%': {
      pl: 'Obrażenia Krytyczne +45%',
      de: 'Kritischer Trefferschaden +45%',
      en: 'Critical Strike Damage +45%',
    },
    'press e to interact with merchant': {
      pl: 'Naciśnij E, aby porozmawiać z kupcem',
      de: 'Drücke E, um mit dem Händler zu sprechen',
      en: 'Press E to interact with merchant',
    },
  };

  const exactHit = exactPhrases[trimmed.toLowerCase()]?.[tl];
  if (exactHit) return exactHit;

  if (tl === 'pl') {
    const wordMap: Record<string, string> = {
      ancient: 'Starożytnej',
      dragon: 'Smoka',
      shrine: 'Świątyni',
      gate: 'Brama',
      warning: 'Ostrzeżenie',
      shield: 'tarcza',
      guard: 'strażnik',
      quest: 'zadanie',
      sword: 'miecz',
      shadow: 'cień',
      soul: 'dusza',
      core: 'rdzeń',
    };
    let replacedAny = false;
    const translated = trimmed.replace(/\b([A-Za-z]+)\b/g, (m) => {
      const hit = wordMap[m.toLowerCase()];
      if (hit) {
        replacedAny = true;
        return hit;
      }
      return m;
    });
    if (replacedAny) return translated;
  }

  return trimmed;
}

function buildBrowserMultiProviderVariant(baseText: string, providerIndex: number, providerId: string): string {
  const trimmed = baseText.trim();
  if (!trimmed || providerIndex === 0) return baseText;

  // Deterministic preview phrasing variations so Word-Level Diff highlights realistic differences in Web Preview
  const synonymPairs: Array<[RegExp, string]> = [
    [/\bancient\b/i, 'elder'],
    [/\bstarożytnej\b/i, 'pradawnej'],
    [/\bshrine\b/i, 'sanctuary'],
    [/\bświątyni\b/i, 'sanktuarium'],
    [/\bdragon\b/i, 'wyrm'],
    [/\bsmoka\b/i, 'smoczej'],
    [/\bgate\b/i, 'portal'],
    [/\bbrama\b/i, 'wrota'],
    [/\bguard\b/i, 'sentinel'],
    [/\bstrażnik\b/i, 'wartownik'],
    [/\bwarning\b/i, 'caution'],
    [/\bostrzeżenie\b/i, 'uwaga'],
  ];

  let varied = trimmed;
  let changed = false;
  for (let i = 0; i < synonymPairs.length; i++) {
    const idx = (i + providerIndex - 1) % synonymPairs.length;
    const [pattern, replacement] = synonymPairs[idx];
    if (pattern.test(varied)) {
      varied = varied.replace(pattern, replacement);
      changed = true;
      break;
    }
  }

  if (!changed) {
    const words = varied.split(/\s+/);
    if (words.length >= 2) {
      const tag = providerId.replace(/^dynamic:/, '').split(/[^a-zA-Z0-9]+/)[0] || `v${providerIndex + 1}`;
      words[words.length - 1] = `${words[words.length - 1]} (${tag})`;
      varied = words.join(' ');
    } else {
      varied = `${varied} (${providerIndex + 1})`;
    }
  }
  return varied;
}

const browserSavedSubtitleProjects = new Map<string, unknown>();

function createBrowserSampleSubtitleProject(filePath: string) {
  return {
    source_file: filePath,
    format: 'srt',
    header_lines: [],
    entries: [
      {
        index: 1,
        start_time: '00:00:01,000',
        end_time: '00:00:03,800',
        original_text: 'Hold the gate until the reinforcement squad arrives.',
        translated_text: 'Utrzymaj bramę, aż nadejdą posiłki.',
        is_translated: true,
        is_edited: false,
      },
      {
        index: 2,
        start_time: '00:00:04,200',
        end_time: '00:00:07,500',
        original_text: 'The Ancient Dragon Shrine awakens beneath the valley.',
        translated_text: 'Starożytna Świątynia Smoka budzi się pod doliną.',
        is_translated: true,
        is_edited: false,
      },
      {
        index: 3,
        start_time: '00:00:08,000',
        end_time: '00:00:11,200',
        original_text: 'Check the compass and head toward the northern spire.',
        translated_text: '',
        is_translated: false,
        is_edited: false,
      },
      {
        index: 4,
        start_time: '00:00:11,600',
        end_time: '00:00:14,900',
        original_text: 'Do not break the seal before the ritual completes.',
        translated_text: '',
        is_translated: false,
        is_edited: false,
      },
    ],
  };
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
        const action = cmd.slice('plugin:dialog|'.length);
        if (action === 'open') {
          const opts = (args.options || args) as { filters?: Array<{ extensions?: string[] }> };
          const exts = (opts.filters || []).flatMap((f) => f.extensions || []);
          if (exts.includes('srt') || exts.includes('ass')) {
            return 'sample_rpg_dialogue.srt';
          }
        }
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
        case 'get_process_resource_metrics': {
          const perf = performance as unknown as {
            memory?: { usedJSHeapSize: number; totalJSHeapSize: number };
          };
          const usedMb = perf.memory
            ? Math.round((perf.memory.usedJSHeapSize / (1024 * 1024)) * 10) / 10
            : 48.0;
          const totalMb = perf.memory
            ? Math.round((perf.memory.totalJSHeapSize / (1024 * 1024)) * 10) / 10
            : 64.0;
          const metrics: ProcessResourceMetrics = {
            rss_mb: usedMb,
            private_mb: usedMb,
            peak_rss_mb: totalMb,
            cpu_time_ms: Math.round(performance.now() * 0.25),
            source: 'browser_js_heap',
          };
          return metrics;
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
            profile_dir: '',
            port: 9222,
            error: null,
          };
        case 'auto_detect_grok_profile':
          return 'D:\\Programowanie\\Projekty\\Python\\HelpApps\\ocrTranslator3\\grok_chrome_profile';
        case 'copy_grok_profile_from_source':
          return 'C:\\Users\\User\\AppData\\Local\\visiglot\\browser_profiles\\grok';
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
        case 'load_subtitles': {
          const filePath = String(args.filePath || 'sample_rpg_dialogue.srt');
          const saved = browserSavedSubtitleProjects.get(filePath);
          return saved || createBrowserSampleSubtitleProject(filePath);
        }
        case 'check_progress':
          return false;
        case 'load_progress': {
          const filePath = String(args.filePath || 'sample_rpg_dialogue.srt');
          return browserSavedSubtitleProjects.get(filePath) || createBrowserSampleSubtitleProject(filePath);
        }
        case 'save_progress': {
          const proj = args.project as { source_file?: string } | undefined;
          if (proj?.source_file) {
            browserSavedSubtitleProjects.set(proj.source_file, proj);
          }
          return null;
        }
        case 'export_subtitles':
          return null;
        case 'translate_text_multi':
        case 'translate_multi': {
          const text = String(args.text || '');
          const sourceLang = String(args.fromLang || args.sourceLang || 'auto');
          const targetLang = String(args.toLang || args.targetLang || 'Polish');
          const providers = Array.isArray(args.providers) ? (args.providers as string[]) : ['GoogleFree'];
          const t0 = performance.now();
          const translated = await browserTranslateText(text, sourceLang, targetLang);
          const duration = Math.max(1, Math.round(performance.now() - t0));
          return providers.map((provider, idx) => ({
            provider,
            success: true,
            text: buildBrowserMultiProviderVariant(translated, idx, provider),
            error: null,
            duration_ms: duration + idx * 14,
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
          const engines = Array.isArray(args.engines) ? (args.engines as string[]) : ['windows_ocr'];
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
        case 'transcribe_audio': {
          const lang = String(args.lang || 'en').toLowerCase();
          if (lang.startsWith('pl')) {
            return 'Zaczekaj przy bramie północnej, strażnicy właśnie zmieniają wartę.';
          }
          if (lang.startsWith('ja')) {
            return 'まだ終わっていない、最後の封印を解き放て！';
          }
          return 'Warning: Void shield depleted. Press SHIFT to activate emergency thruster.';
        }
        case 'list_native_audio_devices': {
          return [{ id: 'default', name: 'Default Microphone (Preview)', is_default: true }];
        }
        case 'list_local_asr_devices': {
          return [
            {
              index: 0,
              name: 'CPU',
              description: 'CPU Fallback (Preview)',
              kind: 'cpu',
              device_id: null,
              memory_total_mb: 0,
              device_type: 1,
            },
          ];
        }
        case 'inspect_local_gguf_model': {
          return {
            architecture: 'cohere_asr',
            name: 'Cohere Transcribe 03-2026 (Preview)',
            supports_streaming: false,
            supports_translate: false,
            supports_vocabulary: true,
            languages: ['en', 'pl', 'de', 'fr', 'es', 'ja', 'zh', 'ar'],
          };
        }
        case 'notify_dictation_processing_state': {
          return null;
        }
        case 'transcribe_audio_file': {
          const lang = String(args.lang || 'en').toLowerCase();
          if (lang.startsWith('pl')) {
            return 'Przykładowa transkrypcja pliku audio z dysku.';
          }
          return 'Sample local audio file transcription preview.';
        }
        case 'show_dictation_overlay':
        case 'hide_dictation_overlay':
        case 'cancel_dictation_session': {
          return null;
        }
        case 'list_speech_recordings': {
          return [];
        }
        case 'get_speech_recording_audio':
        case 'read_audio_cue_data_url': {
          return '';
        }
        case 'retranscribe_speech_recording': {
          return {
            id: String(args.id || 'preview'),
            timestamp_ms: Date.now(),
            wav_filename: null,
            source_file: null,
            duration_ms: 1200,
            provider: 'local_gguf',
            model: 'cohere-transcribe-03-2026',
            language: 'auto',
            text: 'Re-transcribed preview sample.',
          };
        }
        case 'delete_speech_recording':
        case 'clear_speech_recordings': {
          return null;
        }
        case 'get_last_transcript':
        case 'repaste_last_transcript': {
          return 'Sample previous transcript.';
        }
        case 'start_native_recording':
        case 'start_native_mic_test':
        case 'start_native_vad_continuous': {
          return 'earshot';
        }
        case 'stop_native_recording': {
          return {
            wav_base64: '',
            duration_ms: 850,
            sample_count: 13600,
            vad_backend: 'earshot',
            input_silent: false,
            stream_text: null,
            stream_vocabulary_prompted: false,
          };
        }
        case 'cancel_native_recording':
        case 'stop_native_mic_test':
        case 'stop_native_vad_continuous': {
          return null;
        }
        case 'synthesize_speech': {
          const text = String(args.text || '');
          const sampleRate = 22050;
          const durationSec = Math.max(0.4, Math.min(3.0, text.length * 0.055));
          const numSamples = Math.floor(sampleRate * durationSec);
          const dataSize = numSamples * 2;
          const buf = new ArrayBuffer(44 + dataSize);
          const view = new DataView(buf);
          const writeStr = (off: number, s: string) => {
            for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
          };
          writeStr(0, 'RIFF');
          view.setUint32(4, 36 + dataSize, true);
          writeStr(8, 'WAVEfmt ');
          view.setUint32(16, 16, true);
          view.setUint16(20, 1, true);
          view.setUint16(22, 1, true);
          view.setUint32(24, sampleRate, true);
          view.setUint32(28, sampleRate * 2, true);
          view.setUint16(32, 2, true);
          view.setUint16(34, 16, true);
          writeStr(36, 'data');
          view.setUint32(40, dataSize, true);
          const bytes = new Uint8Array(buf);
          let bin = '';
          for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
          return {
            audio_base64: btoa(bin),
            mime_type: 'audio/wav',
            sample_rate: sampleRate,
          };
        }
        case 'probe_roi_change': {
          return {
            status: 'Initial',
            should_run_ocr: true,
            frame_hash: Date.now() & 0xffff,
            hamming_distance: 64,
          };
        }
        case 'reset_roi_watch_state': {
          return null;
        }
        case 'get_foreground_window_info': {
          const mockWindow = (window as unknown as { __VISIGLOT_MOCK_WINDOW__?: unknown }).__VISIGLOT_MOCK_WINDOW__;
          if (mockWindow) return mockWindow;
          return {
            title: typeof document !== 'undefined' ? document.title || 'Visiglot Preview' : 'Visiglot Preview',
            process_name: 'visiglot-preview.exe',
            pid: 1000,
          };
        }
        case 'set_game_hud_click_through': {
          return Boolean(args.enabled);
        }
        // Stage 1: Model Center, Python Runtime & audio.cpp Browser Preview Shims
        case 'check_ffmpeg': {
          return true;
        }
        case 'list_cuda_gpus': {
          return [
            {
              cudaIndex: 0,
              name: 'NVIDIA GeForce RTX 4070 (Preview)',
              adapter: 'NVIDIA',
              selectable: true,
            },
          ];
        }
        case 'python_backend_diagnostics': {
          return {
            pythonFound: true,
            pythonExecutable: '.venv/Scripts/python.exe (Preview)',
            uvFound: true,
            ffmpegAvailable: true,
            ffprobeAvailable: true,
            doctorOk: true,
            doctor: { ok: true, requiredFailures: [] },
            message: 'Browser preview mode: Python runtime checks are simulated.',
          };
        }
        case 'python_backend_setup_status':
        case 'audiocpp_setup_status': {
          return {
            running: false,
            exitCode: 0,
            log: '',
            logPath: null,
            command: null,
          };
        }
        case 'runtime_model_backend_status': {
          return {
            running: false,
            pid: null,
            loadedModels: 0,
            protocolVersion: 1,
            adapters: [
              { backend: 'whisper', package: 'faster-whisper', capabilities: ['transcribe'], available: true, cuda: true },
              { backend: 'qwen3-asr', package: 'qwen-asr', capabilities: ['transcribe'], available: true, cuda: true },
              { backend: 'qwen3-forced-aligner', package: 'qwen-asr', capabilities: ['align'], available: true, cuda: true },
              { backend: 'crisperwhisper', package: 'crisperwhisper', capabilities: ['transcribe', 'align'], available: true, cuda: true },
              { backend: 'dots-tts', package: 'dots-tts', capabilities: ['synthesize'], available: false, cuda: true },
              { backend: 'fish-speech', package: 'fish-speech', capabilities: ['synthesize'], available: true, cuda: true },
              { backend: 'voxcpm', package: 'voxcpm', capabilities: ['synthesize'], available: false, cuda: true },
            ],
            autoStart: true,
            restartCount: 0,
            lastError: null,
            lastStartedAt: null,
            cudaMemory: {
              available: true,
              device: 0,
              allocatedBytes: 0,
              reservedBytes: 0,
              freeBytes: 10_737_418_240,
              totalBytes: 12_884_901_888,
            },
            loadedModelDetails: [],
          };
        }
        case 'list_runtime_model_backends': {
          return [
            { backend: 'whisper', package: 'faster-whisper', capabilities: ['transcribe'], available: true, cuda: true },
            { backend: 'fish-speech', package: 'fish-speech', capabilities: ['synthesize'], available: true, cuda: true },
          ];
        }
        case 'runtime_backend_manifest': {
          return [
            { backend: 'whisper', displayName: 'Faster-Whisper', runtime: 'python', capabilities: ['transcribe'], package: 'faster-whisper', available: true, cuda: true, modelCount: 4, external: false },
            { backend: 'fish-speech', displayName: 'Fish Speech S2 Pro', runtime: 'python', capabilities: ['synthesize'], package: 'fish-speech', available: true, cuda: true, modelCount: 1, external: false },
          ];
        }
        case 'runtime_model_catalog': {
          return [];
        }
        case 'runtime_model_inventory': {
          const reqs = Array.isArray(args.models) ? args.models as Array<{ backend: string; displayName: string; modelPath: string }> : [];
          return reqs.map((m, idx) => ({
            backend: m.backend,
            displayName: m.displayName,
            package: m.backend,
            capabilities: m.backend.includes('align') ? ['align'] : m.backend.includes('asr') || m.backend.includes('whisper') ? ['transcribe'] : ['synthesize'],
            runtimeAvailable: idx % 2 === 0,
            cuda: true,
            estimatedSizeBytes: 1_500_000_000,
            estimatedVramGb: 2.0,
            cudaRecommended: true,
            configuredReference: m.modelPath,
            resolvedReference: null,
            modelRevision: null,
            downloaded: idx === 0,
            location: idx === 0 ? 'models/preview/' + m.modelPath : null,
            sizeBytes: idx === 0 ? 150_000_000 : null,
            loaded: false,
            loadedCount: 0,
            canDownload: true,
            canDelete: idx === 0,
            freeDiskBytes: 64_000_000_000,
            downloadWarning: null,
            status: idx === 0 ? 'downloaded' : 'not-downloaded',
            message: null,
          }));
        }
        case 'runtime_model_cache_summary':
        case 'prune_runtime_model_cache': {
          return {
            cacheRoot: '~/.cache/huggingface/hub (Preview)',
            totalBytes: 150_000_000,
            reclaimableBytes: 0,
            entries: [],
            deletedCount: 0,
            deletedBytes: 0,
          };
        }
        case 'audiocpp_status': {
          return {
            installed: false,
            running: false,
            backend: 'cuda',
            incompatibleWhisperBinModels: [],
            drama3Models: [],
            asrModels: [
              { modelId: 'qwen3-asr', displayName: 'Qwen3-ASR 0.6B', localReady: false, resolvedPath: 'Qwen/Qwen3-ASR-0.6B (HF auto)' },
              { modelId: 'qwen3-forced-aligner', displayName: 'Qwen3-ForcedAligner 0.6B', localReady: false, resolvedPath: 'Qwen/Qwen3-ForcedAligner-0.6B (HF auto)' },
            ],
          };
        }
        case 'list_audiocpp_models': {
          return [];
        }
        case 'list_gemini_tts_models': {
          return ['gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts'];
        }
        case 'runtime_asr_status': {
          return { available: false, backend: 'browser preview' };
        }
        case 'verify_audio_with_whisper': {
          const expected = String((args.request as Record<string, unknown> | undefined)?.expectedText || '');
          return {
            available: true,
            transcribedText: expected,
            similarity: 1.0,
            confidence: 0.99,
            bestMatchStartOffset: 0,
            bestMatchEndOffset: 0,
            bestMatchSimilarity: 1.0,
            bestMatchText: expected,
            backend: 'browser-preview-asr',
          };
        }
        case 'align_audio': {
          const text = String((args.request as Record<string, unknown> | undefined)?.text || '');
          const words = text.split(/\s+/).filter(Boolean);
          return {
            items: words.map((w, idx) => ({
              text: w,
              startTime: Number((idx * 0.32).toFixed(2)),
              endTime: Number(((idx + 1) * 0.32).toFixed(2)),
            })),
            backend: 'browser-preview-aligner',
          };
        }
        case 'unload_runtime_model':
        case 'cancel_model_jobs': {
          return 0;
        }
        case 'stop_model_backend':
        case 'stop_audiocpp_server':
        case 'cancel_runtime_model_download': {
          return true;
        }
        case 'generate_dubbing_audio':
        case 'postprocess_generated_dub_audio':
        case 'fit_dub_row_audio_to_slot': {
          const req = (args.request as Record<string, unknown> | undefined) ?? args;
          const entry = (req.entry as Record<string, unknown> | undefined) ?? {};
          const idx = Number(entry.index ?? 1);
          const startMs = Number(entry.start_ms ?? 0);
          const endMs = Number(entry.end_ms ?? 2000);
          const slotSec = Math.max(0.4, (endMs - startMs) / 1000);
          const simDur = cmd === 'fit_dub_row_audio_to_slot' ? Math.min(slotSec * 0.96, slotSec) : Number((slotSec * 0.85).toFixed(2));
          return {
            ...entry,
            audio_file: String(entry.audio_file || `generated_audio/preview_row_${idx}.mp3`),
            audio_duration: simDur,
            timing_quality: simDur <= slotSec + 0.05 ? 'fits' : 'needs-speedup',
            audio_quality: 'good',
            audio_quality_issues: [],
            audio_peak_db: -1.8,
            audio_mean_db: -18.2,
            audio_silence_ratio: 0.06,
            audio_lufs: -16.1,
            audio_true_peak_db: -1.5,
            dub_status: 'completed',
            dub_error: null,
          };
        }
        case 'generate_dubbing_audio_batch': {
          const req = (args.request as Record<string, unknown> | undefined) ?? args;
          const entries = Array.isArray(req.entries) ? (req.entries as Array<Record<string, unknown>>) : [];
          return entries.map((entry, i) => ({
            ...entry,
            audio_file: `generated_audio/preview_batch_seg_${i}.mp3`,
            batch_audio_file: 'generated_audio/preview_batch.wav',
            audio_duration: 1.5,
            timing_quality: 'fits',
            audio_quality: 'good',
            audio_quality_issues: [],
            audio_lufs: -16.0,
            dub_status: 'completed',
            dub_error: null,
          }));
        }
        case 'cleanup_orphaned_dub_audio': {
          return { deletedCount: 0, freedBytes: 0, remainingCount: 0 };
        }
        case 'export_dubbed_audio':
        case 'export_dubbed_video':
        case 'save_dubbing_project':
        case 'export_dubbing_package': {
          return null;
        }
        case 'dubbing_project_asset_report': {
          return { assets: [], presentCount: 0, missingCount: 0 };
        }
        case 'read_dubbing_audio_data_url': {
          // Return a short silent WAV data URL in browser preview mode so waveform & player UI work without Rust
          return 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
        }
        case 'save_dubbing_autosave':
        case 'clear_dubbing_autosave': {
          return null;
        }
        case 'load_dubbing_autosave': {
          return null;
        }
        case 'split_dub_batch_audio_source':
        case 'split_dub_batch_audio_by_timestamps': {
          return [];
        }
        default:
          return null;
      }
    },
  };
  (window as unknown as Record<string, unknown>).__VISIGLOT_BROWSER_POLYFILL__ = true;
}

export function isBrowserPolyfillRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.__VISIGLOT_BROWSER_POLYFILL__);
}

installTauriBrowserPolyfill();
