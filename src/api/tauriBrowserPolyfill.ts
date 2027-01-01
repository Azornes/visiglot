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
import { bytesToBase64, encodePcm16MonoWavBuffer } from '../utils/wavCodec.ts';
import { isLocalLlmEndpoint } from '../utils/engineCategories.ts';

const BROWSER_SETTINGS_KEY = 'visiglot_browser_settings_v1';

const browserSpeechRecordings: Array<{
  id: string;
  timestamp_ms: number;
  wav_filename: string | null;
  source_file: string | null;
  duration_ms: number;
  provider: string;
  model: string;
  language: string;
  text: string;
  saved?: boolean;
}> = [];
const browserSpeechJobs: Array<{
  job_id: string;
  kind: { type: 'file'; path: string } | { type: 'retranscribe'; recording_id: string };
  label: string;
  recording_id: string | null;
  status:
    | { state: 'queued' }
    | { state: 'running'; percent: number }
    | { state: 'finished'; text: string }
    | { state: 'cancelled' }
    | { state: 'failed'; error: string };
}> = [];

function formatPolyfillSrtTs(ms: number): string {
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const r = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(r).padStart(3, '0')}`;
}

const DEFAULT_DYNAMIC_TRANSLATORS: DynamicExtensionInfo[] = BUNDLED_DYNAMIC_TRANSLATORS_META.map((m) => ({
  id: m.id,
  name: m.name,
  version: '1.0.0',
  get description() {
    return m.specialization;
  },
  author: 'Visiglot Extensions',
  enabled: true,
  priority: 50,
  path: `extensions/translators/${m.id}`,
  executionType: m.category === 'llm' ? 'llm' : m.category === 'api_key' ? 'api' : 'scraper',
  get specialization() {
    return m.specialization;
  },
  get bestFor() {
    return m.bestFor;
  },
  get weaknesses() {
    return m.weaknesses;
  },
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
    target_language: 'Polish',
    chunk_size: 20,
    format: 'srt',
    headers: [],
    entries: [
      {
        index: 1,
        start_time: '00:00:01,000',
        end_time: '00:00:03,800',
        start_ms: 1000,
        end_ms: 3800,
        original_text: 'Hold the gate until the reinforcement squad arrives.',
        translated_text: 'Utrzymaj bramę, aż nadejdą posiłki.',
        is_translated: true,
        is_edited: false,
        open_style: '',
        close_style: '',
        style_name: 'Default',
      },
      {
        index: 2,
        start_time: '00:00:04,200',
        end_time: '00:00:07,500',
        start_ms: 4200,
        end_ms: 7500,
        original_text: 'The Ancient Dragon Shrine awakens beneath the valley.',
        translated_text: 'Starożytna Świątynia Smoka budzi się pod doliną.',
        is_translated: true,
        is_edited: false,
        open_style: '',
        close_style: '',
        style_name: 'Default',
      },
      {
        index: 3,
        start_time: '00:00:08,000',
        end_time: '00:00:11,200',
        start_ms: 8000,
        end_ms: 11200,
        original_text: 'Check the compass and head toward the northern spire.',
        translated_text: '',
        is_translated: false,
        is_edited: false,
        open_style: '',
        close_style: '',
        style_name: 'Default',
      },
      {
        index: 4,
        start_time: '00:00:11,600',
        end_time: '00:00:14,900',
        start_ms: 11600,
        end_ms: 14900,
        original_text: 'Do not break the seal before the ritual completes.',
        translated_text: '',
        is_translated: false,
        is_edited: false,
        open_style: '',
        close_style: '',
        style_name: 'Default',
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
        case 'import_setting_file': {
          const raw = String(args.sourcePath || '').trim();
          const category = String(args.category || 'voices').trim();
          const engineId = String(args.engineId || '').trim();
          const fileName = raw.split(/[\\/]/).pop() || 'sample.wav';
          if (category === 'model' && engineId) {
            return `models/${engineId}/${fileName}`;
          }
          return `${category}/${fileName}`;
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
        case 'check_ocr_engines_availability':
          return {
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
        case 'open_logs_folder':
          return '/virtual/logs/visiglot.log';
        case 'get_recent_backend_logs':
          return [...browserBackendLogs];
        case 'log_client_message': {
          const level = String(args.level || 'INFO').toUpperCase();
          const source = String(args.source || 'Client');
          const message = String(args.message || '');
          browserBackendLogs.push(`[${level}] [${source}] ${message}`);
          return null;
        }
        case 'get_text_hook_status':
          return { is_attached: false, pid: null, process_name: null };
        case 'get_hookable_processes':
          return [];
        case 'get_web_translator_status':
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
        case 'translate_subtitle_chunk': {
          const entries = Array.isArray(args.entries)
            ? (args.entries as Array<{ index?: number; original_text?: string }>)
            : [];
          const sourceLang = String(args.fromLang || args.sourceLang || 'auto');
          const targetLang = String(args.toLang || args.targetLang || 'Polish');
          const translations: string[] = [];
          const chunkIndices: number[] = [];
          for (let i = 0; i < entries.length; i++) {
            const entry = entries[i];
            const translated = await browserTranslateText(
              String(entry?.original_text || ''),
              sourceLang,
              targetLang
            );
            translations.push(translated);
            chunkIndices.push(typeof entry?.index === 'number' ? entry.index : i + 1);
          }
          return {
            success: true,
            translations,
            error_message: '',
            raw_response: translations.map((t, i) => `${i + 1}. ${t}`).join('\n'),
            chunk_indices: chunkIndices,
          };
        }
        case 'translate_text_multi': {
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
        case 'install_transcribe_runtime': {
          return true;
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
        case 'take_pending_dictation_action': {
          return null;
        }
        case 'hide_dictation_overlay':
        case 'cancel_dictation_session': {
          return null;
        }
        case 'list_speech_recordings': {
          return [...browserSpeechRecordings];
        }
        case 'search_speech_recordings': {
          const q = String(args.query || '').trim().toLowerCase();
          if (!q) return [...browserSpeechRecordings];
          return browserSpeechRecordings.filter(
            (e) =>
              e.text.toLowerCase().includes(q) ||
              e.provider.toLowerCase().includes(q) ||
              e.language.toLowerCase().includes(q) ||
              (e.source_file || '').toLowerCase().includes(q)
          );
        }
        case 'export_speech_recordings': {
          const fmt = String(args.format || 'txt').toLowerCase();
          const ordered = [...browserSpeechRecordings].reverse();
          if (fmt === 'srt') {
            let cursor = 0;
            return ordered
              .map((e, idx) => {
                const dur = Math.max(1000, e.duration_ms);
                const block = `${idx + 1}\n${formatPolyfillSrtTs(cursor)} --> ${formatPolyfillSrtTs(cursor + dur)}\n${e.text.trim()}\n`;
                cursor += dur + 200;
                return block;
              })
              .join('\n');
          }
          return ordered
            .map((e) => `[${e.timestamp_ms} | ${e.provider} | ${e.language} | ${(e.duration_ms / 1000).toFixed(1)}s]\n${e.text.trim()}\n`)
            .join('\n');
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
            provider: 'cohere-transcribe',
            model: 'cohere-transcribe-03-2026',
            language: 'auto',
            text: 'Re-transcribed preview sample.',
          };
        }
        case 'toggle_speech_recording_saved': {
          const id = String(args.id || '');
          const found = browserSpeechRecordings.find((e) => e.id === id);
          if (!found) throw new Error('Recording not found');
          found.saved = !found.saved;
          return found.saved;
        }
        case 'get_dictation_notices': {
          return [];
        }
        case 'dismiss_dictation_notice': {
          return null;
        }
        case 'run_keyboard_diagnostic': {
          return {
            key_down: 0,
            key_up: 0,
            changed_modifier: 0,
            duration_ms: Number(args.durationSecs ?? 5) * 1000,
          };
        }
        case 'delete_speech_recording': {
          const id = String(args.id || '');
          const idx = browserSpeechRecordings.findIndex((e) => e.id === id);
          if (idx >= 0) browserSpeechRecordings.splice(idx, 1);
          return null;
        }
        case 'clear_speech_recordings': {
          browserSpeechRecordings.length = 0;
          return null;
        }
        case 'enqueue_speech_file_job': {
          const filePath = String(args.filePath || 'audio.wav');
          const label = filePath.split(/[\\/]/).pop() || filePath;
          const jobId = `preview-job-${Date.now()}`;
          const job = {
            job_id: jobId,
            kind: { type: 'file' as const, path: filePath },
            label,
            recording_id: null,
            status: { state: 'finished' as const, text: 'Sample local audio file transcription preview.' },
          };
          browserSpeechJobs.unshift(job);
          return job;
        }
        case 'enqueue_speech_retranscribe_job': {
          const recordingId = String(args.recordingId || '');
          const jobId = `preview-job-${Date.now()}`;
          const job = {
            job_id: jobId,
            kind: { type: 'retranscribe' as const, recording_id: recordingId },
            label: recordingId,
            recording_id: recordingId,
            status: { state: 'finished' as const, text: 'Re-transcribed preview sample.' },
          };
          browserSpeechJobs.unshift(job);
          return job;
        }
        case 'cancel_speech_job': {
          const jobId = String(args.jobId || '');
          const target = browserSpeechJobs.find((j) => j.job_id === jobId);
          if (!target) return false;
          target.status = { state: 'cancelled' };
          return true;
        }
        case 'list_speech_jobs': {
          return [...browserSpeechJobs];
        }
        case 'capture_hotkey_with_handy_keys': {
          return null;
        }
        case 'play_native_sound_cue': {
          return false;
        }
        case 'diarize_audio_file': {
          return [];
        }
        case 'diarize_speech_recording': {
          return [
            { t0_ms: 0, t1_ms: 1450, speaker_id: 1, confidence: 0.94 },
            { t0_ms: 1620, t1_ms: 3100, speaker_id: 2, confidence: 0.89 },
          ];
        }
        case 'detect_speech_turn': {
          return { probability: 0.9, ended: true, threshold: 0.5 };
        }
        case 'check_app_update': {
          return {
            status: 'unconfigured',
            current_version: '3.1.4',
            latest_version: null,
            release_notes: null,
            date: null,
            endpoint: 'https://github.com/Azornes/visiglot',
            engine: 'velopack',
            phase: 'not_installed',
            installed: false,
            is_portable: false,
            channel: 'stable',
          };
        }
        case 'install_app_update': {
          return false;
        }
        case 'get_app_update_state': {
          return {
            phase: 'not_installed',
            engine: 'velopack',
            installed: false,
            is_portable: false,
            current_version: '3.1.4',
            latest_version: null,
            release_notes: null,
            date: null,
            progress: null,
            channel: 'stable',
            endpoint: 'https://github.com/Azornes/visiglot',
            error: null,
            dismissed_version: null,
          };
        }
        case 'download_app_update': {
          throw new Error('Delta auto-updater is only active in Windows Velopack-installed builds.');
        }
        case 'restart_to_apply_update': {
          return false;
        }
        case 'dismiss_app_update': {
          return null;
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
          const buf = encodePcm16MonoWavBuffer(new Int16Array(numSamples), sampleRate);
          return {
            audio_base64: bytesToBase64(new Uint8Array(buf)),
            format: 'wav',
            sample_rate: sampleRate,
            channels: 1,
            message: null,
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
        // Stage 1: Model Center, transcribe.cpp & audio.cpp Browser Preview Shims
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
            protocolVersion: 2,
            adapters: [
              { backend: 'whisper', package: 'transcribe.cpp', capabilities: ['transcribe'], available: true, cuda: true },
              { backend: 'qwen3-asr', package: 'audio.cpp', capabilities: ['transcribe'], available: true, cuda: true },
              { backend: 'qwen3-forced-aligner', package: 'audio.cpp', capabilities: ['align'], available: true, cuda: true },
              { backend: 'crisperwhisper', package: 'audio.cpp', capabilities: ['transcribe', 'align'], available: true, cuda: true },
              { backend: 'dots-tts', package: 'audio.cpp', capabilities: ['synthesize'], available: false, cuda: true },
              { backend: 'fish-speech', package: 'audio.cpp', capabilities: ['synthesize'], available: true, cuda: true },
              { backend: 'voxcpm', package: 'audio.cpp', capabilities: ['synthesize'], available: false, cuda: true },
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
            runtimeAvailable: /whisper|parakeet|transcribe|canary|nemotron|voxtral|cohere/i.test(m.backend),
            cuda: true,
            estimatedSizeBytes: 1_500_000_000,
            estimatedVramGb: 2.0,
            cudaRecommended: true,
            configuredReference: m.modelPath,
            resolvedReference: null,
            modelRevision: null,
            downloaded: idx === 0,
            installedQuant: idx === 0 ? 'Q8_0' : null,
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
        case 'get_audiocpp_version': {
          return {
            installed: false,
            binaryPath: null,
            version: null,
            recommendedVersion: '0.9.9',
            outdated: false,
          };
        }
        case 'restart_audiocpp_server': {
          return false;
        }
        case 'unload_local_llm': {
          return {
            unloaded: false,
            provider: 'browser',
            message: 'Browser preview mode',
          };
        }
        case 'get_local_llm_router_status': {
          return {
            reachable: false,
            provider: 'browser',
            runningModels: [],
            message: 'Browser preview mode',
          };
        }
        case 'control_local_llm_router': {
          return {
            unloaded: false,
            provider: 'browser',
            message: 'Browser preview mode',
          };
        }
        case 'get_live_mcp_bridge_status':
        case 'stop_live_mcp_bridge': {
          return {
            running: false,
            host: '127.0.0.1',
            port: null,
            stateFile: null,
          };
        }
        case 'get_audio_spectrum_frames': {
          return {
            path: String((args as { path?: string })?.path ?? ''),
            frames: 72,
            bins: 24,
            data: new Array(72 * 24).fill(0),
          };
        }
        case 'list_gemini_tts_models': {
          return ['gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts'];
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
        case 'unload_runtime_model': {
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
        case 'detect_media_boundaries': {
          return {
            file_path: String(args?.path ?? 'video.mkv'),
            silences: [],
            scenes: [],
          };
        }
        case 'probe_media_streams': {
          const path = String(args?.path ?? 'video.mkv');
          const fileName = path.split(/[\\/]/).pop() || path;
          const isAudioOnly = /\.(mp3|wav|flac|m4a|aac|ogg|opus)$/i.test(fileName);
          if (isAudioOnly) {
            return {
              filePath: path,
              fileName,
              container: 'Audio',
              sizeBytes: 12_500_000,
              durationSeconds: 180,
              streams: [
                {
                  streamIndex: 0,
                  typeIndex: 0,
                  codecType: 'audio',
                  codecName: 'mp3',
                  language: 'pl',
                  title: 'Dubbing',
                  sampleRate: 48000,
                  channels: 1,
                  channelLayout: 'mono',
                  isDefault: true,
                  isForced: false,
                },
              ],
            };
          }
          return {
            filePath: path,
            fileName,
            container: 'Matroska',
            sizeBytes: 6_442_450_944,
            durationSeconds: 5400,
            streams: [
              {
                streamIndex: 0,
                typeIndex: 0,
                codecType: 'video',
                codecName: 'h264',
                language: 'und',
                title: '',
                width: 1920,
                height: 1080,
                isDefault: true,
                isForced: false,
              },
              {
                streamIndex: 1,
                typeIndex: 0,
                codecType: 'audio',
                codecName: 'eac3',
                language: 'fr',
                title: 'French',
                sampleRate: 48000,
                channels: 6,
                channelLayout: '5.1',
                isDefault: true,
                isForced: false,
              },
              {
                streamIndex: 2,
                typeIndex: 1,
                codecType: 'audio',
                codecName: 'eac3',
                language: 'fr',
                title: 'French AD',
                sampleRate: 48000,
                channels: 2,
                channelLayout: 'stereo',
                isDefault: false,
                isForced: false,
              },
              {
                streamIndex: 3,
                typeIndex: 0,
                codecType: 'subtitle',
                codecName: 'subrip',
                language: 'pl',
                title: 'Polish',
                isDefault: false,
                isForced: false,
              },
            ],
          };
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
        case 'list_audiobook_series': {
          try {
            const raw = localStorage.getItem('visiglot_browser_audiobook_series_v1');
            return raw ? JSON.parse(raw) : [];
          } catch {
            return [];
          }
        }
        case 'save_audiobook_series': {
          try {
            const roster = (args?.roster ?? {}) as Record<string, unknown>;
            const raw = localStorage.getItem('visiglot_browser_audiobook_series_v1');
            const list = raw ? (JSON.parse(raw) as Array<Record<string, unknown>>) : [];
            const id = String(roster.id || roster.name || 'series').toLowerCase().replace(/[^a-z0-9_-]/g, '_');
            const next = { ...roster, id, updatedAt: new Date().toISOString() };
            const filtered = list.filter((s) => s.id !== id);
            filtered.unshift(next);
            localStorage.setItem('visiglot_browser_audiobook_series_v1', JSON.stringify(filtered));
            return next;
          } catch {
            return args?.roster ?? null;
          }
        }
        case 'delete_audiobook_series': {
          try {
            const seriesId = String(args?.seriesId ?? '');
            const raw = localStorage.getItem('visiglot_browser_audiobook_series_v1');
            const list = raw ? (JSON.parse(raw) as Array<Record<string, unknown>>) : [];
            localStorage.setItem(
              'visiglot_browser_audiobook_series_v1',
              JSON.stringify(list.filter((s) => s.id !== seriesId))
            );
          } catch {
            // ignore
          }
          return null;
        }
        case 'list_audiobook_projects': {
          try {
            const raw = localStorage.getItem('visiglot_browser_audiobooks_v1');
            const map = raw ? (JSON.parse(raw) as Record<string, Record<string, unknown>>) : {};
            return Object.values(map).map((p) => {
              const chapters = Array.isArray(p.chapters) ? (p.chapters as Array<{ included?: boolean; pauseAfterMs?: number; segments?: Array<{ status?: string; audioDuration?: number; pauseAfterMs?: number }> }>) : [];
              let segmentCount = 0;
              let completedSegments = 0;
              let totalDurationSeconds = 0;
              for (const ch of chapters) {
                for (const seg of ch.segments ?? []) {
                  segmentCount += 1;
                  if (seg.status === 'completed') {
                    completedSegments += 1;
                    if (ch.included !== false) {
                      totalDurationSeconds += Number(seg.audioDuration ?? 0) + Number(seg.pauseAfterMs ?? 0) / 1000;
                    }
                  }
                }
              }
              const meta = (p.metadata as Record<string, unknown> | undefined) ?? {};
              return {
                id: String(p.id),
                title: String(meta.title || 'Untitled Audiobook'),
                author: String(meta.author || ''),
                sourceFormat: String(p.sourceFormat || 'paste'),
                chapterCount: chapters.length,
                segmentCount,
                completedSegments,
                totalDurationSeconds,
                coverPath: typeof meta.coverPath === 'string' ? meta.coverPath : null,
                updatedAt: String(p.updatedAt || new Date().toISOString()),
              };
            });
          } catch {
            return [];
          }
        }
        case 'load_audiobook_project': {
          try {
            const raw = localStorage.getItem('visiglot_browser_audiobooks_v1');
            const map = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
            const id = String(args.projectId || '');
            return map[id] ?? null;
          } catch {
            return null;
          }
        }
        case 'save_audiobook_project': {
          const project = (args.project as Record<string, unknown>) ?? {};
          const now = new Date().toISOString();
          const saved: Record<string, unknown> = { ...project, updatedAt: now };
          try {
            const raw = localStorage.getItem('visiglot_browser_audiobooks_v1');
            const map = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
            map[String(saved.id)] = saved;
            localStorage.setItem('visiglot_browser_audiobooks_v1', JSON.stringify(map));
          } catch {}
          const chapters = Array.isArray(saved.chapters) ? (saved.chapters as Array<{ included?: boolean; segments?: Array<{ status?: string; audioDuration?: number; pauseAfterMs?: number }> }>) : [];
          let segmentCount = 0;
          let completedSegments = 0;
          let totalDurationSeconds = 0;
          for (const ch of chapters) {
            for (const seg of ch.segments ?? []) {
              segmentCount += 1;
              if (seg.status === 'completed') {
                completedSegments += 1;
                if (ch.included !== false) {
                  totalDurationSeconds += Number(seg.audioDuration ?? 0) + Number(seg.pauseAfterMs ?? 0) / 1000;
                }
              }
            }
          }
          const meta = (saved.metadata as Record<string, unknown> | undefined) ?? {};
          return {
            id: String(saved.id),
            title: String(meta.title || 'Untitled Audiobook'),
            author: String(meta.author || ''),
            sourceFormat: String(saved.sourceFormat || 'paste'),
            chapterCount: chapters.length,
            segmentCount,
            completedSegments,
            totalDurationSeconds,
            coverPath: typeof meta.coverPath === 'string' ? meta.coverPath : null,
            updatedAt: now,
          };
        }
        case 'delete_audiobook_project': {
          try {
            const raw = localStorage.getItem('visiglot_browser_audiobooks_v1');
            const map = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
            delete map[String(args.projectId || '')];
            localStorage.setItem('visiglot_browser_audiobooks_v1', JSON.stringify(map));
          } catch {}
          return null;
        }
        case 'parse_audiobook_text':
        case 'import_audiobook_source': {
          const opts = (args.options as Record<string, unknown> | undefined) ?? {};
          const rawText = String(
            args.text ||
              '# Rozdział 1\nTo jest przykładowy akapit audiobooka w podglądzie przeglądarki.\n\n# Rozdział 2\nDrugi rozdział pozwala przetestować nawigację i kolejkę syntezy.'
          );
          const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
          const now = new Date().toISOString();
          const projectId = `book-${Date.now()}`;
          const chapters: Array<Record<string, unknown>> = [];
          let curTitle = 'Chapter 1';
          let curSegs: Array<Record<string, unknown>> = [];
          let paraBuf: string[] = [];
          const flushPara = () => {
            if (paraBuf.length === 0) return;
            const text = paraBuf.join(' ').replace(/\s+/g, ' ').trim();
            paraBuf = [];
            if (!text) return;
            curSegs.push({
              id: `seg-${chapters.length}-${curSegs.length}`,
              index: curSegs.length,
              text,
              pauseAfterMs: Number(opts.defaultPauseMs ?? 350),
              audioQualityIssues: [],
              status: 'pending',
              takes: [],
            });
          };
          const flushChapter = () => {
            flushPara();
            if (curSegs.length === 0) return;
            chapters.push({
              id: `ch-${chapters.length + 1}`,
              title: curTitle,
              included: true,
              pauseAfterMs: Number(opts.chapterPauseMs ?? 1200),
              voiceProfileId: null,
              segments: curSegs,
            });
            curSegs = [];
          };
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) {
              flushPara();
              continue;
            }
            if (/^#{1,3}\s+/.test(trimmed)) {
              flushChapter();
              curTitle = trimmed.replace(/^#{1,3}\s+/, '').trim() || `Chapter ${chapters.length + 1}`;
              continue;
            }
            paraBuf.push(trimmed);
          }
          flushChapter();
          const project = {
            schemaVersion: 1,
            id: projectId,
            sourceFile: typeof args.path === 'string' ? args.path : null,
            sourceFormat: typeof args.path === 'string' ? String(args.path.split('.').pop() || 'txt') : 'paste',
            createdAt: now,
            updatedAt: now,
            metadata: {
              title: String(opts.titleOverride || 'Preview Audiobook'),
              author: String(opts.authorOverride || ''),
              narrator: '',
              language: String(opts.languageOverride || 'pl'),
              year: '',
              genre: '',
              publisher: '',
              description: '',
              coverPath: null,
            },
            defaultPauseMs: Number(opts.defaultPauseMs ?? 350),
            chapterPauseMs: Number(opts.chapterPauseMs ?? 1200),
            maxSegmentChars: Number(opts.maxSegmentChars ?? 500),
            normalizePolishText: true,
            cleanTextForSpeech: true,
            trimAudioSilence: false,
            defaultVoiceProfileId: null,
            chapters: chapters.length > 0 ? chapters : [{ id: 'ch-1', title: 'Chapter 1', included: true, pauseAfterMs: 1200, voiceProfileId: null, segments: [] }],
          };
          try {
            const raw = localStorage.getItem('visiglot_browser_audiobooks_v1');
            const map = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
            map[projectId] = project;
            localStorage.setItem('visiglot_browser_audiobooks_v1', JSON.stringify(map));
          } catch {}
          return project;
        }
        case 'generate_audiobook_segment_audio':
        case 'reanalyze_audiobook_segment_audio': {
          const req = (args.request as Record<string, unknown> | undefined) ?? args;
          const seg = ((req.segment ?? args.segment) as Record<string, unknown>) ?? {};
          const text = String(seg.spokenTextOverride || seg.text || '');
          const estDur = Math.max(1.2, Math.min(25, text.length / 15));
          const audioFile = `audiobooks/audio_cache/preview/${String(seg.id || 'seg')}.mp3`;
          const prevTakes = Array.isArray(seg.takes) ? (seg.takes as Array<Record<string, unknown>>) : [];
          return {
            ...seg,
            voiceName: String(req.voice || seg.voiceName || 'Kore'),
            audioFile,
            audioDuration: estDur,
            audioQuality: 'good',
            audioQualityIssues: [],
            audioPeakDb: -1.6,
            audioMeanDb: -18.0,
            audioSilenceRatio: 0.05,
            audioLufs: -16.2,
            audioTruePeakDb: -1.2,
            status: 'completed',
            error: null,
            takes: [
              {
                id: `take-${Date.now()}`,
                audioFile,
                audioDuration: estDur,
                voiceName: String(req.voice || seg.voiceName || 'Kore'),
                backend: String(req.backend || 'preview'),
                model: String(req.model || 'preview'),
                createdAt: new Date().toISOString(),
              },
              ...prevTakes.filter((t) => t.audioFile !== audioFile).slice(0, 9),
            ],
          };
        }
        case 'export_audiobook': {
          const req = (args.request as Record<string, unknown>) ?? {};
          return {
            outputPath: String(req.outputPath || 'audiobook.m4b'),
            format: String(req.format || 'm4b'),
            chapterCount: 1,
            segmentCount: 1,
            totalDurationSeconds: 10.0,
            fileSizeBytes: 128_000,
          };
        }
        case 'cancel_audiobook_export':
        case 'save_audiobook_project_file':
          return null;
        case 'load_audiobook_project_file':
          return null;
        case 'import_audiobook_cover':
          return String(args.sourcePath || '');
        case 'read_audiobook_cover_data_url':
          return '';
        case 'cleanup_audiobook_cache':
          return { deletedCount: 0, freedBytes: 0, remainingCount: 0 };
        case 'generate_audiobook_audio_asset': {
          const req = (args.request as Record<string, unknown> | undefined) ?? args;
          const kind = String(req.kind || 'sfx') === 'music' ? 'bgm' : 'sfx';
          return {
            path: `audiobooks/audio_cache/preview/${kind}_${Date.now()}.wav`,
            durationSeconds: Number(req.durationSeconds || 5),
            modelId: kind === 'bgm' ? 'stable-audio-3-small-music' : 'stable-audio-3-small-sfx',
          };
        }
        case 'preview_audiobook_speech_text': {
          const raw = String(args.text || '').trim();
          return raw.replace(/\s+/g, ' ');
        }
        case 'evaluate_llm_judge': {
          const prompt = String(args?.prompt || '');
          const rawUrl = String(args?.apiUrl || '').trim().replace(/\/+$/, '');
          if (!rawUrl) {
            throw new Error(
              'Brak skonfigurowanego adresu API LLM. Przejdź do Ustawienia -> AI / LLM i wpisz adres endpointu (np. OpenAI, Groq, OpenRouter lub Ollama).'
            );
          }
          const apiKey = String(args?.apiKey || '').trim();
          if (!isLocalLlmEndpoint(rawUrl) && !apiKey) {
            throw new Error(
              'Brak klucza API LLM dla zewnętrznego dostawcy. Uzupełnij klucz w zakładce Ustawienia -> AI / LLM.'
            );
          }
          const model = String(args?.model || '').trim() || 'gpt-4o-mini';
          const endpoint = rawUrl.endsWith('/chat/completions')
            ? rawUrl
            : `${rawUrl}/chat/completions`;
          const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (apiKey) {
            headers.Authorization = `Bearer ${apiKey}`;
          }
          const resp = await fetch(endpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              model,
              messages: [{ role: 'user', content: prompt }],
              temperature: 0.1,
              max_tokens: 450,
            }),
          });
          if (!resp.ok) {
            const errBody = await resp.text().catch(() => '');
            throw new Error(
              `Sędzia LLM zwrócił HTTP ${resp.status}${errBody ? `: ${errBody.slice(0, 180)}` : ''}`
            );
          }
          const data = (await resp.json()) as {
            choices?: Array<{ message?: { content?: string }; text?: string }>;
            error?: { message?: string };
          };
          if (data?.error?.message) {
            throw new Error(`Błąd API LLM: ${data.error.message}`);
          }
          const content = (
            data?.choices?.[0]?.message?.content ||
            data?.choices?.[0]?.text ||
            ''
          ).trim();
          if (!content) {
            throw new Error('Model LLM-as-a-Judge zwrócił pustą odpowiedź.');
          }
          const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
          return {
            content,
            model,
            durationMs: Math.max(1, Math.round(t1 - t0)),
          };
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
