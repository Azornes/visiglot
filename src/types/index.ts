export interface RegexRule {
  id: string;
  name: string;
  pattern: string;
  replacement: string;
  enabled: boolean;
}

export interface TextCleanSettings {
  enabled: boolean;
  remove_duplicate_chars: boolean;
  max_duplicate_chars: number;
  trim_symbols_noise: boolean;
  remove_empty_lines: boolean;
  remove_dialogue_brackets: boolean;
  custom_rules: RegexRule[];
}

export interface HookProcessInfo {
  pid: number;
  name: string;
  title: string;
  is_anticheat_protected?: boolean;
  anticheat_name?: string | null;
}

export interface HookStatus {
  is_attached: boolean;
  pid?: number | null;
  process_name?: string | null;
}

export interface TextHookEventPayload {
  text: string;
  pid: number;
  process_name: string;
}

export interface OcrSettings {
  active_engine?: string;
  is_multi_engine?: boolean;
  selected_multi_engines?: string[];
  google_free: boolean;
  windows_local: boolean;
  tesseract: boolean;
  rapid_ocr: boolean;
  baidu: boolean;
  capture2text: boolean;
  google_api: boolean;
  mirage_ocr?: boolean;
  pp_ocrv6?: boolean;
  pp_doclayout?: boolean;
  one_ocr?: boolean;
  last_ocr_area_mode: 'off' | 'on' | 'saved';
  last_ocr_x: number;
  last_ocr_y: number;
  last_ocr_x2: number;
  last_ocr_y2: number;
  tesseract_exe_path: string;
  capture2text_exe_path: string;
  baidu_app_id: string;
  baidu_api_key: string;
  baidu_secret_key: string;
  google_vision_creds_path: string;
  mirage_model_path?: string;
  mirage_dll_path?: string;
  pp_ocrv6_models_dir?: string;
  rapid_ocr_models_dir?: string;
  pp_ocrv6_tier?: 'tiny' | 'small' | 'medium' | 'base' | string;
  pp_ocrv6_device?: 'cpu' | 'gpu' | string;
  rapid_ocr_device?: 'cpu' | 'gpu' | string;
  pp_doclayout_device?: 'cpu' | 'gpu' | string;
  pp_doclayout_model_path?: string;
  one_ocr_models_dir?: string;
  one_ocr_dll_path?: string;
  one_ocr_model_path?: string;
  text_clean?: TextCleanSettings;
}

export interface GrokWebStatus {
  is_running: boolean;
  is_connected: boolean;
  is_logged_in: boolean;
  current_url: string;
  browser_path: string;
  profile_dir?: string;
  port: number;
  error?: string | null;
}

export interface GlossaryEntry {
  id: string;
  source: string;
  target: string;
  source_lang?: string;
  target_lang?: string;
  case_sensitive?: boolean;
  is_regex?: boolean;
  enabled: boolean;
  notes?: string;
}

export type TextCleanupStage = 'pre' | 'post';

export interface TextCleanupRule {
  id: string;
  name?: string;
  stage: TextCleanupStage;
  pattern: string;
  replacement: string;
  is_regex: boolean;
  case_sensitive?: boolean;
  enabled: boolean;
}

export interface TranslationSettings {
  active_provider: string; // "GoogleFree" | "DeepL" | "OpenAI" | "EdgeGPT" | "Grok" | "GrokWeb" | "Multi" | "Disabled"
  source_language: string;
  target_language: string;
  results_to_clipboard: boolean;
  window_mode: boolean;
  game_mode: boolean;
  game_hud_mode?: 'floating' | 'inplace';
  clipboard_watcher_enabled?: boolean;
  clipboard_watcher_auto_translate?: boolean;
  deepl_api_key: string;
  openai_api_key: string;
  openai_api_url: string;
  openai_model: string;
  grok_chrome_path: string;
  grok_chromedriver_path: string;
  grok_browser_type?: 'auto' | 'chrome' | 'edge' | 'brave' | 'custom';
  grok_port?: number;
  grok_web_url?: string;
  grok_profile_dir?: string;
  edge_gpt_cookies_path: string;
  opus_models_dir?: string;
  opus_device?: 'cpu' | 'gpu' | string;
  clipboard_reaction_mode?: 'auto' | 'hotkey' | string;
  clipboard_clean_rule?: 'join_broken_lines' | 'keep_paragraphs' | 'clean_spaces' | 'raw' | string;
  clipboard_ignore_code?: boolean;
  clipboard_dedup?: boolean;
  text_translation_mode?: 'live' | 'manual' | string;
  text_active_glossary?: string;
  glossary_enabled?: boolean;
  glossary_entries?: GlossaryEntry[];
  cleanup_rules_enabled?: boolean;
  cleanup_rules?: TextCleanupRule[];
  hook_thread_mode?: 'auto' | 'manual' | string;
  hook_delay_ms?: number;
  hook_selected_thread?: string;
}

export interface LlmProviderProfile {
  api_url: string;
  api_key: string;
  model: string;
  translation_model: string;
  vision_model: string;
  audio_model: string;
  tts_model: string;
  chat_model: string;
  temperature: number;
  max_tokens: number;
  system_prompt: string;
}

export interface LlmSettings {
  api_url: string;
  api_key: string;
  model: string;
  translation_model: string;
  vision_model: string;
  audio_model: string;
  tts_model: string;
  chat_model: string;
  temperature: number;
  max_tokens: number;
  system_prompt: string;
  provider_preset?: 'openai' | 'ollama' | 'lm_studio' | 'groq' | 'openrouter' | 'deepseek' | 'custom';
  providers?: Record<string, LlmProviderProfile>;
}

export interface LlmTestResult {
  success: boolean;
  latency_ms: number;
  reply: string;
  error?: string | null;
}

export interface PluginTestResult {
  ok: boolean;
  duration_ms: number;
  message: string;
  details?: string | null;
}

export interface InstallPluginResponse {
  kind: string;
  file_name: string;
  destination_path: string;
  message: string;
}

export interface ModelListResult {
  success: boolean;
  models: string[];
  error?: string | null;
}

export interface SubtitleSettings {
  default_chunk_size: number;
  auto_save_interval_mins: number;
  prompt_profile: string; // "general" | "english_polish" | "chinese_cultivation" | "custom"
  custom_prompt: string;
  merge_dual_subs: boolean;
  secondary_on_top: boolean;
  secondary_scale: number;
  secondary_alpha: number;
  line_char_limit: number;
}

export interface SpeechSettings {
  active_provider: string; // 'ChromeWebSpeech' | 'GroqWhisper' | 'EdgeSpeech' | 'OpenAIWhisper' | 'CustomWhisper' | 'WebSpeech' | 'plugin:<id>'
  language: string;
  groq_api_key: string;
  openai_api_key: string;
  custom_endpoint: string;
  custom_model: string;
  auto_translate: boolean;
  microphone_device_id?: string;
  edge_process_locally?: boolean;
  edge_quality?: 'dictation' | 'command';
  chrome_process_mode?: 'close_on_stop' | 'keep_alive' | 'timeout_30s';
  vad_enabled?: boolean;
  vad_threshold?: number;
  auto_paste_active_window?: boolean;
  whistle_models_dir?: string;
  whistle_model_path?: string;
  whistle_dll_path?: string;
  whisper_model_tier?: 'tiny' | 'base' | 'small' | 'medium' | 'large' | string;
  whisper_device?: 'cpu' | 'gpu' | string;
  speech_trigger_mode?: 'push_to_talk' | 'toggle' | 'hold_or_toggle' | 'vad' | string;
  native_capture_enabled?: boolean;
  vad_backend?: 'auto' | 'silero' | 'earshot' | string;
  restore_clipboard_after_paste?: boolean;
  mute_while_recording?: boolean;
  custom_words?: string[];
  word_correction_threshold?: number;
  filler_word_removal_enabled?: boolean;
  collapse_stutters_enabled?: boolean;
  local_asr_model?: string;
  local_asr_device?: 'auto' | 'gpu' | 'cpu' | string;
  local_asr_models_dir?: string;
  hold_threshold_ms?: number;
}

export interface NativeAudioDevice {
  id: string;
  name: string;
  is_default: boolean;
}

export interface NativeMicLevelEvent {
  rms: number;
  peak: number;
  bands: number[];
  speech: boolean;
}

export interface NativeRecordingResult {
  wav_base64: string;
  duration_ms: number;
  sample_count: number;
  vad_backend: string;
  input_silent: boolean;
  stream_text?: string | null;
}

export interface NativeStreamTextEvent {
  committed: string;
  tentative: string;
  text: string;
}

export interface NativeVadUtteranceEvent {
  wav_base64: string;
  duration_ms: number;
  sample_count: number;
  vad_backend: string;
}

export interface DictationHotkeyActionEvent {
  action: 'start' | 'stop' | 'toggle' | 'locked' | 'toggle_vad' | string;
  mode: string;
  source: string;
}

export interface ChromeSpeechEvent {
  type: 'started' | 'interim' | 'final' | 'error' | 'ended';
  text?: string;
  error?: string;
}

export interface TtsSettings {
  active_provider: string; // 'web_speech' | 'piper_tts' | 'pocket_tts' | 'openai' | 'custom_http' | string
  voice: string;
  speed: number;
  pitch: number;
  volume: number;
  auto_read_ocr?: boolean;
  auto_read_translation?: boolean;
  auto_read_clipboard?: boolean;
  openai_api_key?: string;
  openai_model?: string;
  openai_voice?: string;
  custom_endpoint?: string;
  custom_model?: string;
  piper_voice?: string;
  piper_models_dir?: string;
  pocket_tier?: string;
  pocket_models_dir?: string;
}

export interface TtsAudioResult {
  audio_base64: string;
  format: string;
  sample_rate: number;
  channels: number;
  message?: string | null;
}

export interface ModelFileInfo {
  file_name: string;
  exists: boolean;
  size_bytes?: number | null;
}

export interface ModelStatus {
  engine: string;
  model_id: string;
  installed: boolean;
  destination_dir: string;
  files: ModelFileInfo[];
  total_size_bytes: number;
  has_binary: boolean;
  binary_name?: string | null;
  resolved_binary_path?: string | null;
}

export interface ModelDownloadProgress {
  engine: string;
  model_id: string;
  file_name: string;
  downloaded_bytes: number;
  total_bytes: number;
  percent: number;
  status: 'downloading' | 'extracting' | 'completed' | 'error' | string;
  error?: string | null;
}

export interface UiSettings {
  theme: 'dark' | 'light' | 'system';
  scaling: string;
  global_hotkey: string;
  selection_hotkey?: string;
  replace_hotkey?: string;
  dictation_hotkey?: string;
  sound_cues_enabled?: boolean;
  theme_preset?: string;
  light_theme_preset?: string;
  dark_theme_preset?: string;
  light_accent_color?: string;
  dark_accent_color?: string;
  light_bg_color?: string;
  dark_bg_color?: string;
  light_fg_color?: string;
  dark_fg_color?: string;
  light_font_family?: string;
  dark_font_family?: string;
  accent_color?: string;
  bg_color?: string;
  fg_color?: string;
  font_family?: string;
  ui_font_size?: number;
  code_font_size?: number;
  reduce_motion?: 'system' | 'enabled' | 'disabled';
  separate_light_dark?: boolean;
  ui_font_style?: string;
  content_font?: string;
  content_font_style?: string;
  code_font?: string;
  code_font_style?: string;
  translucent_sidebar?: boolean;
  contrast?: number;
  sidebar_show_language?: boolean;
  sidebar_show_theme_toggle?: boolean;
  sidebar_show_logs?: boolean;
}

export interface ClipboardCapturedPayload {
  text: string;
  autoTranslate: boolean;
}

export interface SystemFontStyle {
  name: string;
  weight: number;
  style: string;
}

export interface SystemFontFamily {
  name: string;
  styles: SystemFontStyle[];
}

export interface AppSettings {
  ocr: OcrSettings;
  translation: TranslationSettings;
  llm: LlmSettings;
  subtitles: SubtitleSettings;
  speech: SpeechSettings;
  tts: TtsSettings;
  ui: UiSettings;
  global_models_dir?: string;
  disabled_plugins?: string[];
  plugin_configs?: Record<string, Record<string, string | number | boolean>>;
}

export type PluginConfigFieldType =
  | 'text'
  | 'secret'
  | 'file_path'
  | 'directory_path'
  | 'boolean'
  | 'select'
  | 'number';

export interface PluginConfigFieldOption {
  value: string;
  label: string;
  hint?: string;
}

export interface PluginConfigFileFilter {
  name: string;
  extensions: string[];
}

export interface PluginConfigField {
  id: string;
  label: string;
  type: PluginConfigFieldType;
  required?: boolean;
  defaultValue?: string | number | boolean;
  placeholder?: string;
  hint?: string;
  options?: PluginConfigFieldOption[];
  fileFilter?: PluginConfigFileFilter;
  min?: number;
  max?: number;
  step?: number;
  pattern?: string;
  urlProtocol?: boolean;
  validationMessage?: string;
}

export interface PluginCapabilityInfo {
  isLocal?: boolean;
  isCloudApi?: boolean;
  isAi?: boolean;
  isScraper?: boolean;
  requiresNetwork?: boolean;
  modelRequirement?: {
    engine: string;
    modelId: string;
    title: string;
    description?: string;
    canDownload?: boolean;
    modelsDirSettingKey?: string;
    tierSettingKey?: string;
    downloadLabelKey?: string;
    isBinaryTool?: boolean;
  };
}

export interface PluginDescriptor {
  title?: string;
  description?: string;
  schema: PluginConfigField[];
  capabilities?: PluginCapabilityInfo;
}

export interface SubtitleEntry {
  index: number;
  start_time: string;
  end_time: string;
  start_ms: number;
  end_ms: number;
  original_text: string;
  translated_text: string;
  is_edited: boolean;
  is_translated: boolean;
  open_style: string;
  close_style: string;
  style_name: string;
}

export interface SubtitleTrackInfo {
  track_index: number;
  stream_index: number;
  codec_name: string;
  language: string;
  title: string;
  display_name: string;
}

export interface SubtitleProject {
  source_file: string;
  target_language: string;
  chunk_size: number;
  format: string;
  headers: string[];
  entries: SubtitleEntry[];
  origin_video_file?: string | null;
}

export interface ChunkTranslationResponse {
  success: boolean;
  translations: string[];
  error_message: string;
  raw_response: string;
  chunk_indices: number[];
}

export interface ScreenBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FullScreenCaptureResult {
  bounds: ScreenBounds;
  image_base64: string;
}

export interface MultiOcrResult {
  engine: string;
  success: boolean;
  text: string;
  error?: string | null;
  duration_ms: number;
}

export interface DetectedWord {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
}

export interface ColorSpan {
  text: string;
  color: string;
  is_accent: boolean;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type BlockKind = 'paragraph' | 'header' | 'single_line_widget' | 'table_cell';
export type OverflowAxis = 'horizontal_only' | 'vertical_only' | 'both' | 'none';
export type HorizontalAlign = 'left' | 'center' | 'right';

export interface DetectedLine {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  words: DetectedWord[];
  translated_text?: string;
  text_color?: string;
  accent_color?: string;
  bg_color?: string;
  font_size?: number;
  is_bold?: boolean;
  line_count?: number;
  color_spans?: ColorSpan[];
  tight_bounds?: Rect;
  safe_bounds?: Rect;
  block_kind?: BlockKind;
  allowed_overflow?: OverflowAxis;
  alignment?: HorizontalAlign;
  inpainted_patch_url?: string;
  inpaint_bounds?: Rect;
}

export interface TextColorProfile {
  text_color: string;
  bg_color: string;
  stroke_color: string;
  is_dark_bg: boolean;
}

export interface GameHudPayload {
  text: string;
  mode?: 'floating' | 'inplace';
  width?: number;
  height?: number;
  originX?: number;
  originY?: number;
  selW?: number;
  selH?: number;
  lines?: DetectedLine[];
  colorProfile?: TextColorProfile;
}

export interface OcrResultPayload {
  recognized_text: string;
  image_base64?: string;
  bounds?: ScreenBounds;
  lines?: DetectedLine[];
  color_profile?: TextColorProfile;
  multi_results?: MultiOcrResult[];
}

export interface HistoryItem {
  id: string;
  timestamp: string;
  type: 'ocr' | 'translation' | 'subtitles';
  source_text: string;
  translated_text?: string;
  provider: string;
  source_lang?: string;
  target_lang?: string;
  is_favorite?: boolean;
  tags?: string[];
  thumbnail_base64?: string;
}

export type RoiFrameStatus = 'Initial' | 'Unchanged' | 'Animating' | 'Stabilized';

export interface RoiWatchEvaluation {
  status: RoiFrameStatus;
  should_run_ocr: boolean;
  frame_hash: number;
  hamming_distance: number;
}

export interface ForegroundWindowInfo {
  title: string;
  process_name: string;
  pid: number;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  content: string;
  timestamp: string;
  provider?: string;
}

export interface QueueItem {
  id: string;
  filePath: string;
  fileName: string;
  status: 'pending' | 'translating' | 'completed' | 'error';
  progress: number; // 0 - 100
  totalLines: number;
  translatedLines: number;
  error?: string;
}

export interface DynamicExtensionInfo {
  id: string;
  name: string;
  version: string;
  description?: string;
  author?: string;
  enabled: boolean;
  priority: number;
  supportedLanguages?: string[];
  configSchema?: PluginConfigField[];
  permissions?: string[];
  manifestUri?: string;
  path: string;
  specialization?: string;
  highlights?: string[];
  proTip?: string;
  bestFor?: string[];
  weaknesses?: string[];
  executionType?: string;
  categoryLabel?: string;
  recommendedUseCases?: string[];
}

export interface PluginUpdateInfo {
  id: string;
  name: string;
  currentVersion: string;
  newVersion: string;
  manifestUri: string;
  changelog?: string;
}

export interface MarketplacePluginItem {
  id: string;
  name: string;
  version: string;
  author?: string;
  category: 'translator' | 'ocr' | string;
  description: string;
  manifestUri: string;
  iconUrl?: string;
  isInstalled: boolean;
  installedVersion?: string;
  updateAvailable: boolean;
}

export interface MarketplaceIndexResponse {
  name: string;
  url: string;
  plugins: MarketplacePluginItem[];
}

export interface NativePluginInfo {
  id: string;
  name: string;
  file_name: string;
  path: string;
  has_ocr: boolean;
  has_translator: boolean;
  has_speech?: boolean;
  has_text_hook?: boolean;
  has_tts?: boolean;
}

export interface MultiTranslationResult {
  provider: string;
  success: boolean;
  text: string;
  error?: string | null;
  duration_ms: number;
}

export interface SystemDiagnostics {
  app_version: string;
  os: string;
  arch: string;
  log_dir: string;
  log_file: string;
}

export interface ProcessResourceMetrics {
  rss_mb: number;
  private_mb: number;
  peak_rss_mb: number;
  cpu_time_ms: number;
  source: string;
}

