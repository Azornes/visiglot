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
  windows_local: boolean;
  tesseract: boolean;
  rapid_ocr: boolean;
  baidu: boolean;
  capture2text: boolean;
  google_api: boolean;
  mirage_ocr?: boolean;
  pp_ocrv6?: boolean;
  pp_doclayout?: boolean;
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
  text_clean?: TextCleanSettings;
}

export interface WebSessionStatus {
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
  active_provider: string; // "GoogleFree" | "DeepL" | "OpenAI" | "EdgeGPT" | "Grok" | "Multi" | "Disabled"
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

export type SubtitleCleanupRuleKind =
  | 'exact_text'
  | 'style_name'
  | 'music_lyrics'
  | 'empty_line'
  | 'outro_time_jump';

export interface SubtitleCleanupRule {
  id: string;
  kind: SubtitleCleanupRuleKind;
  pattern: string;
  series_key?: string | null;
  author_key?: string | null;
  hits: number;
  ignored?: boolean;
  updated_at: number;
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
  smart_cleanup_enabled?: boolean;
  learned_cleanup_rules?: SubtitleCleanupRule[];
  dub_export_smart_placement?: boolean;
  dub_export_allow_tail_overlap?: boolean;
  dub_export_max_speedup?: number | null;
  dub_export_normalize_loudness?: boolean;
  dub_export_target_lufs?: number;
  dub_export_normalize_per_clip?: boolean;
  dub_export_clip_fade_ms?: number;
  dub_export_audio_mix_mode?: 'duck' | 'mix' | 'replace' | string;
  dub_export_original_volume?: number;
  dub_export_duck_attenuation_pct?: number;
  dub_export_preserve_surround?: boolean;
  dubbing_three_stage_translation?: boolean;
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
  airpods_mode?: boolean;
  translate_to_english?: boolean;
  custom_words?: string[];
  word_correction_threshold?: number;
  filler_word_removal_enabled?: boolean;
  custom_filler_words?: string[] | null;
  collapse_stutters_enabled?: boolean;
  local_asr_device?: 'auto' | 'gpu' | 'cpu' | string;
  local_asr_models_dir?: string;
  hold_threshold_ms?: number;
  extra_recording_buffer_ms?: number;
  runtime_model?: string;
  aligner_backend?: string;
  use_gpu?: boolean;
  gpu_device?: number | null;
  auto_release_models?: boolean;
  whisper_compute_type?: string;
  whisper_vad_filter?: boolean;
  transcription_mode?: string;
  forced_aligner_language?: string;
  crisper_whisper_mode?: 'verbatim' | 'clean' | string;
  whisper_initial_prompt?: string;
  whisper_neighbor_matching?: boolean;
  always_on_microphone?: boolean;
  lazy_stream_close?: boolean;
  microphone_channel?: number | null;
  local_asr_device_index?: number | null;
  preferred_languages?: string[];
  llm_post_process_enabled?: boolean;
  llm_post_process_prompt?: string;
  paste_method?:
    | 'ctrl_v'
    | 'ctrl_shift_v'
    | 'shift_insert'
    | 'direct'
    | 'external_script'
    | 'clipboard_only'
    | string;
  auto_submit_after_paste?: boolean;
  auto_submit_key?: 'enter' | 'ctrl_enter' | 'cmd_enter' | string;
  append_trailing_space?: boolean;
  paste_delay_ms?: number;
  paste_delay_after_ms?: number;
  long_form_chunking?: boolean;
  external_paste_script?: string;
  show_tray_icon?: boolean;
  dictation_overlay_enabled?: boolean;
  dictation_overlay_position?: 'bottom' | 'top' | 'none' | string;
  cancel_dictation_on_escape?: boolean;
  model_unload_timeout_secs?: number;
  save_recordings_history?: boolean;
  recording_retention?: '3d' | '14d' | '30d' | 'max_20' | 'never' | string;
  chinese_script_mode?: 'auto' | 'simplified' | 'traditional' | string;
  sound_theme?: SoundTheme;
  audio_feedback_volume?: number;
  sound_custom_start_path?: string;
  sound_custom_stop_path?: string;
}

export type SoundTheme = 'builtin' | 'soft' | 'mechanical' | 'custom' | string;

export interface SpeechRecordingEntry {
  id: string;
  timestamp_ms: number;
  wav_filename?: string | null;
  source_file?: string | null;
  duration_ms: number;
  provider: string;
  model: string;
  language: string;
  text: string;
  saved?: boolean;
}

export interface DictationNotice {
  code: string;
  level: 'error' | 'warning';
  source: 'dictation' | 'file' | 'model';
  detail?: string | null;
}

export interface DictationNoticesChangedEvent {
  notices: DictationNotice[];
  raised?: DictationNotice | null;
}

export interface KeyboardDiagnosticReport {
  key_down: number;
  key_up: number;
  changed_modifier: number;
  duration_ms: number;
}

export interface DictationOverlayStateEvent {
  phase:
    | 'arming'
    | 'recording'
    | 'streaming'
    | 'transcribing'
    | 'warning'
    | 'error'
    | 'cancelled'
    | 'idle'
    | string;
  label?: string | null;
  notice_code?: string | null;
}

export interface TranscribeDeviceInfo {
  index: number;
  name: string;
  description: string;
  kind: string;
  device_id: string | null;
  memory_total_mb: number;
  device_type: number;
}

export interface GgufInspectResult {
  architecture: string | null;
  name: string | null;
  supports_streaming: boolean;
  supports_translate: boolean;
  supports_vocabulary: boolean;
  languages: string[];
  compatibility?: 'compatible' | 'maybe_incompatible' | 'unknown' | string;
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

export interface NativeRecordingReadyEvent {
  session_id: number;
  vad_backend: string;
}

export interface NativeRecordingResult {
  wav_base64: string;
  duration_ms: number;
  sample_count: number;
  vad_backend: string;
  input_silent: boolean;
  stream_text?: string | null;
  stream_vocabulary_prompted?: boolean;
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
  action: 'start' | 'stop' | 'toggle' | 'locked' | 'toggle_vad' | 'cancel' | string;
  mode: string;
  source: string;
  force_llm_post_process?: boolean;
}

export interface FishReferenceSample {
  audio_path: string;
  prompt_text: string;
}

export interface ModelProfile {
  id: string;
  name: string;
  backend: string;
  model: string;
  voice: string;
  quality_preset: string;
  reference_audio_path: string;
  reference_text: string;
  style_prompt: string;
  temperature?: number | null;
  top_p?: number | null;
  top_k?: number | null;
  seed?: number | null;
  extra_settings?: Record<string, unknown>;
}

export interface VoiceProfile {
  id: string;
  name: string;
  provider: string;
  voice_name: string;
  model: string;
  reference_audio_path: string;
  reference_text: string;
  style_prompt: string;
  accent?: string;
  notes?: string;
  speed?: number | null;
  temperature?: number | null;
  seed?: number | null;
  consent_holder?: string;
  consent_granted_at?: string;
  consent_notes?: string;
  is_ai_generated?: boolean;
  lora_path?: string;
  lora_scale?: number | null;
}

export interface TtsSynthesisOptions {
  promptAudioPath?: string | null;
  promptText?: string | null;
  language?: string | null;
  numSteps?: number | null;
  guidanceScale?: number | null;
  speakerScale?: number | null;
  useGpu?: boolean | null;
  gpuDevice?: number | null;
  maxNewTokens?: number | null;
  chunkLength?: number | null;
  topP?: number | null;
  repetitionPenalty?: number | null;
  temperature?: number | null;
  referenceAudioPath?: string | null;
  stylePrompt?: string | null;
  cfgValue?: number | null;
  inferenceTimesteps?: number | null;
  normalizeText?: boolean | null;
  useLocal?: boolean | null;
  preferAudiocpp?: boolean | null;
  audiocppBackend?: string | null;
  denoise?: boolean | null;
  torchCompile?: boolean | null;
  useMemoryCache?: boolean | null;
  latency?: string | null;
  topK?: number | null;
  seed?: number | null;
  cpuExpertLayers?: number | null;
  languageCode?: string | null;
  loraPath?: string | null;
  loraScale?: number | null;
}

export interface WhisperNeighborText {
  offset: number;
  text: string;
}

export interface WhisperVerifyRequest {
  audioPath: string;
  expectedText: string;
  neighborTexts?: WhisperNeighborText[];
  asrBackend?:
    | 'whisper'
    | 'qwen3-asr'
    | 'crisperwhisper'
    | 'moss-transcribe-diarize'
    | 'cohere-transcribe'
    | 'parakeet'
    | 'canary'
    | 'nemotron-asr'
    | 'voxtral';
  modelPath: string;
  qwenModelPath?: string | null;
  language?: string | null;
  useGpu: boolean;
  gpuDevice?: number | null;
  transcriptionMode?: string | null;
  whisperComputeType?: string | null;
  whisperVadFilter?: boolean | null;
  whisperInitialPrompt?: string | null;
  autoReleaseModels?: boolean;
  preferredSttProvider?: string | null;
}

export interface WhisperVerifyResult {
  available: boolean;
  transcribedText: string;
  similarity: number;
  confidence: number;
  bestMatchStartOffset?: number | null;
  bestMatchEndOffset?: number | null;
  bestMatchSimilarity?: number | null;
  bestMatchText?: string | null;
  backend: string;
}

export interface ForcedAlignRequest {
  backend?: string;
  audioPath: string;
  text: string;
  modelPath: string;
  language?: string | null;
  useGpu: boolean;
  gpuDevice?: number | null;
  autoReleaseModels?: boolean;
}

export interface ForcedAlignItem {
  text: string;
  startTime: number;
  endTime: number;
}

export interface ForcedAlignResult {
  items: ForcedAlignItem[];
  backend: string;
}

export interface PronunciationRule {
  id: string;
  term: string;
  spoken: string;
  is_regex?: boolean;
  case_sensitive?: boolean;
  enabled?: boolean;
}

export interface TtsSettings {
  active_provider: string; // 'web_speech' | 'piper_tts' | 'pocket_tts' | 'openai' | 'custom_http' | 'dots-tts' | 'fish-speech' | 'voxcpm' | 'audiocpp' | 'gemini-tts' | string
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
  model?: string;
  gemini_api_url?: string;
  gemini_api_key?: string;
  gemini_model?: string;
  gemini_voice?: string;
  use_gpu?: boolean;
  gpu_device?: number | null;
  audiocpp_backend?: string;
  audiocpp_max_loaded_models?: number;
  audiocpp_idle_unload_sec?: number;
  audiocpp_restart_every_n?: number;
  prefer_audiocpp?: boolean;
  cpu_expert_layers?: number;
  auto_release_models?: boolean;
  reference_audio_path?: string;
  reference_text?: string;
  style_prompt?: string;
  style?: string;
  pace?: string;
  accent?: string;
  verify_with_whisper?: boolean;
  verify_speaker_similarity?: boolean;
  speaker_similarity_threshold?: number;
  seed?: number | null;
  temperature?: number;
  top_p?: number;
  top_k?: number;
  voice_profiles?: VoiceProfile[];
  model_profiles?: ModelProfile[];
  pronunciation_rules?: PronunciationRule[];
  quality_preset?: 'fast' | 'balanced' | 'best' | 'custom' | string;
  gemini_language_code?: string;
  dots_num_steps?: number;
  dots_guidance_scale?: number;
  dots_speaker_scale?: number;
  dots_ode_method?: string;
  dots_template_name?: string;
  dots_language?: string;
  dots_normalize_text?: boolean;
  fish_use_local?: boolean;
  fish_api_url?: string;
  fish_reference_id?: string;
  fish_latency?: string;
  fish_chunk_length?: number;
  fish_max_new_tokens?: number;
  fish_repetition_penalty?: number;
  fish_use_memory_cache?: boolean;
  fish_extra_references?: FishReferenceSample[];
  voxcpm_cfg_value?: number;
  voxcpm_inference_timesteps?: number;
  voxcpm_denoise?: boolean;
  voxcpm_retry_badcase?: boolean;
  voxcpm_normalize_text?: boolean;
  voxcpm_cloning_mode?: string;
  use_torch_compile?: boolean;
  auto_repair_audio?: boolean;
  trim_audio_silence?: boolean;
  defer_postprocess?: boolean;
  remote_generation_concurrency?: number;
  lora_path?: string;
  lora_scale?: number | null;
  agent_voice_bindings?: Record<string, string>;
  vc_post_enabled?: boolean;
  vc_post_command?: string;
  vc_post_license_ack?: boolean;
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
  dictation_post_process_hotkey?: string;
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
  minimize_to_tray?: boolean;
  autostart_enabled?: boolean;
  start_minimized?: boolean;
  default_full_window?: boolean;
  confirm_before_exit?: boolean;
  repaste_last_hotkey?: string;
  app_language?: string;
  onboarding_completed?: boolean;
  last_seen_version?: string;
  commercial_safe_mode?: boolean;
  prefer_full_precision_quants?: boolean | null;
  offline_mode?: boolean;
  auto_check_updates?: boolean;
  auto_download_updates?: boolean;
  update_channel?: 'stable' | 'beta';
  dismissed_update_version?: string;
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
  extra_models_dirs?: string[];
  huggingface_cache_dir?: string;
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

export interface SubtitleAlignment {
  text: string;
  startTime: number;
  endTime: number;
}

export interface DubbingGenerationJob {
  jobId?: string | null;
  queueFingerprint?: string | null;
  attempts?: number;
  lastCompletedRow?: number | null;
  status: string;
  rows: number[];
  nextOffset: number;
  processed: number;
  total: number;
  startedAt: string;
  updatedAt?: string;
  lastError?: string | null;
}

export interface AudioTakeEntry {
  audioFile: string;
  audioDuration?: number | null;
  timingQuality?: string | null;
  verificationScore?: number | null;
  transcribedText?: string | null;
  label: string;
}

export interface SubtitleEntry {
  id?: string;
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
  speaker?: string | null;
  voice_name?: string | null;
  reference_audio_path?: string | null;
  reference_text?: string | null;
  style_prompt?: string | null;
  lora_path?: string | null;
  lora_scale?: number | null;
  audio_file?: string | null;
  batch_audio_file?: string | null;
  audio_duration?: number | null;
  timing_quality?: string | null;
  audio_quality?: string | null;
  audio_quality_issues?: string[];
  audio_peak_db?: number | null;
  audio_mean_db?: number | null;
  audio_silence_ratio?: number | null;
  audio_lufs?: number | null;
  audio_true_peak_db?: number | null;
  audio_snr_db?: number | null;
  audio_crest_db?: number | null;
  audio_clipping_ratio?: number | null;
  audio_hf_rolloff_ratio?: number | null;
  audio_acoustic_score?: number | null;
  dub_status?: string | null;
  dub_error?: string | null;
  verification_score?: number | null;
  speaker_similarity?: number | null;
  transcribed_text?: string | null;
  alignment?: SubtitleAlignment[] | null;
  generation_fingerprint?: string | null;
  generation_manifest?: Record<string, unknown> | null;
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
  generation_job?: DubbingGenerationJob | null;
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

// ============================================================================
// Stage 1: Model Center, Python Runtime & audio.cpp GGUF Types
// ============================================================================

export interface CudaGpuInfo {
  cudaIndex?: number | null;
  name: string;
  adapter?: string | null;
  selectable: boolean;
}

export interface PythonModelBackendInfo {
  backend: string;
  package: string;
  capabilities: string[];
  available: boolean;
  cuda: boolean;
}

export interface PythonCudaMemoryStatus {
  available: boolean;
  device?: number | null;
  allocatedBytes: number;
  reservedBytes: number;
  freeBytes?: number | null;
  totalBytes?: number | null;
}

export interface PythonLoadedModelInfo {
  backend: string;
  modelPath: string;
  label: string;
  useGpu: boolean;
  gpuDevice: number;
  estimatedVramGb?: number | null;
  lastUsed?: number | null;
}

export interface PythonBackendRuntimeStatus {
  running: boolean;
  pid?: number | null;
  loadedModels: number;
  protocolVersion: number;
  adapters: PythonModelBackendInfo[];
  autoStart?: boolean;
  restartCount?: number;
  lastError?: string | null;
  lastStartedAt?: string | null;
  cudaMemory?: PythonCudaMemoryStatus | null;
  loadedModelDetails?: PythonLoadedModelInfo[];
}

export interface PythonSetupStatus {
  running: boolean;
  exitCode?: number | null;
  log: string;
  logPath?: string | null;
  command?: string | null;
}

export interface ModelInventoryRequest {
  backend: string;
  displayName: string;
  modelPath: string;
}

export interface ModelQuantOption {
  quant: string;
  filename: string;
  sizeBytes: number;
  sha256?: string | null;
}

export interface ModelManagementRequest {
  backend: string;
  modelPath: string;
  quant?: string | null;
  /** Optional artifact format: 'hf' targets raw Hugging Face safetensors cache instead of GGUF. */
  format?: 'gguf' | 'hf' | null;
}

export interface ModelLoadRequest {
  backend: string;
  modelPath: string;
  useGpu: boolean;
  gpuDevice?: number | null;
  autoReleaseModels?: boolean;
}

export interface PythonModelBackendStatus {
  available: boolean;
  backend: string;
  loadedModels: number;
  pid?: number | null;
  protocolVersion?: number | null;
}

export interface PythonModelDownloadProgress {
  backend: string;
  configuredReference: string;
  repoId?: string | null;
  status: string;
  downloadedBytes: number;
  totalBytes?: number | null;
  progress?: number | null;
  speedBytesPerSecond?: number | null;
  etaSeconds?: number | null;
  currentFile?: string | null;
  error?: string | null;
}

export interface RuntimeModelInventoryItem {
  backend: string;
  displayName: string;
  package: string;
  capabilities: string[];
  runtimeAvailable: boolean;
  cuda: boolean;
  estimatedSizeBytes?: number | null;
  estimatedVramGb?: number | null;
  cudaRecommended: boolean;
  configuredReference: string;
  resolvedReference?: string | null;
  modelRevision?: string | null;
  installedQuant?: string | null;
  availableQuants?: ModelQuantOption[];
  downloaded: boolean;
  location?: string | null;
  sizeBytes?: number | null;
  hfCacheDownloaded?: boolean;
  hfCacheRepoId?: string | null;
  hfCacheLocation?: string | null;
  hfCacheSizeBytes?: number | null;
  loaded: boolean;
  loadedCount: number;
  canDownload: boolean;
  canDelete: boolean;
  freeDiskBytes?: number | null;
  downloadWarning?: string | null;
  status: string;
  message?: string | null;
}

export interface RuntimeModelCacheEntry {
  repoId: string;
  folderName: string;
  location: string;
  sizeBytes: number;
  downloaded: boolean;
  loaded: boolean;
  protected: boolean;
  canDelete: boolean;
  reason: string;
}

export interface RuntimeModelCacheSummary {
  cacheRoot?: string | null;
  totalBytes: number;
  reclaimableBytes: number;
  entries: RuntimeModelCacheEntry[];
  deletedCount?: number;
  deletedBytes?: number;
}

export interface StorageDiskInfo {
  root: string;
  freeBytes: number;
  totalBytes: number;
  isSystemDrive: boolean;
  modelsBytes: number;
  hfBytes: number;
}

export interface DuplicateModelCopy {
  path: string;
  sizeBytes: number;
  kind: 'hf_cache' | 'local_repo' | string;
  complete: boolean;
  suggestedDelete: boolean;
}

export interface DuplicateModelGroup {
  repoId: string;
  totalReclaimableBytes: number;
  copies: DuplicateModelCopy[];
}

export interface ModelStorageOverview {
  activeModelsDir: string;
  usingDefaultModelsDir: boolean;
  activeHfCacheDir: string;
  usingDefaultHfCacheDir: boolean;
  extraModelsDirs: string[];
  modelsDirSizeBytes: number;
  hfCacheSizeBytes: number;
  totalReclaimableDuplicateBytes: number;
  disks: StorageDiskInfo[];
  duplicates: DuplicateModelGroup[];
}

export interface ModelMigrationProgress {
  phase: string;
  currentItem: string;
  copiedBytes: number;
  totalBytes: number;
  filesCopied: number;
  totalFiles: number;
  done: boolean;
  error?: string | null;
}

export interface ModelMigrationResult {
  newModelsDir?: string | null;
  newHfCacheDir?: string | null;
  filesCopied: number;
  bytesCopied: number;
  bytesRemoved: number;
  warnings: string[];
}

export interface RuntimeModelOperationResult {
  backend: string;
  configuredReference: string;
  resolvedReference?: string | null;
  downloaded: boolean;
  alreadyPresent: boolean;
  deleted: boolean;
  location?: string | null;
  sizeBytes?: number | null;
  message: string;
}

export interface RuntimeBackendJobStart {
  jobId: string;
  operation: string;
  status: string;
  progress: number;
}

export interface RuntimeBackendJobStatus {
  jobId: string;
  operation: string;
  status: string;
  progress: number;
  progressPayload?: PythonModelDownloadProgress | null;
  result?: RuntimeModelOperationResult | null;
  error?: string | null;
}

export type ModelLoraRuntime = 'session' | 'per_request' | 'none';
export type ModelLoraTraining = 'supported' | 'experimental' | 'external_only' | 'none';
export type ModelStyleControl = 'parentheses' | 'tags' | 'instruction' | 'caption' | 'none';
export type ModelCommercialSafe = boolean | 'conditional';

export interface ModelHfCompanionRepo {
  repoId: string;
  estimatedSizeBytes?: number | null;
}

export interface ModelCapabilities {
  voiceCloning?: boolean;
  voiceDesign?: boolean;
  presetOnly?: boolean;
  loraRuntime?: ModelLoraRuntime;
  loraTraining?: ModelLoraTraining;
  loraTrainingUrl?: string | null;
  styleControl?: ModelStyleControl;
  styleControlExample?: string | null;
  polishNative?: boolean;
  task?: string;
  sampleRateHz?: number | null;
  trainingSampleRateHz?: number | null;
  trainingVramGb?: number | null;
  hfEstimatedSizeBytes?: number | null;
  hfCompanionRepos?: ModelHfCompanionRepo[];
  license?: string;
  commercialSafe?: ModelCommercialSafe;
  notes?: string;
}

export interface RuntimeModelCatalogItem {
  backend: string;
  value: string;
  modelId: string;
  label: string;
  group: string;
  description: string;
  recommended: boolean;
  license?: string | null;
  package: string;
  capabilities: string[];
  runtimeAvailable: boolean;
  cuda: boolean;
  estimatedSizeBytes?: number | null;
  estimatedVramGb?: number | null;
  cudaRecommended: boolean;
  parameters?: string | null;
  languages?: string[];
  streaming?: boolean;
  perfAccel?: number | null;
  perfCpu?: number | null;
  accuracy?: Record<string, number>;
  defaultQuant?: string | null;
  quants?: ModelQuantOption[];
  modelCapabilities?: ModelCapabilities | null;
}

export type SpeechJobKind = 'file' | 'retranscribe';

export type SpeechJobStatus =
  | { state: 'queued' }
  | { state: 'running'; percent: number }
  | { state: 'finished'; text: string }
  | { state: 'cancelled' }
  | { state: 'failed'; error: string };

export interface SpeechTranscriptionJob {
  job_id: string;
  kind: SpeechJobKind;
  label: string;
  recording_id?: string | null;
  status: SpeechJobStatus;
}

export interface AudioCppGgufEntry {
  fileName: string;
  path: string;
  sizeBytes: number;
}

export interface AudioCppAsrEntry {
  modelId: string;
  displayName: string;
  localReady: boolean;
  resolvedPath: string;
}

export interface AudioCppStatusResponse {
  installed: boolean;
  running: boolean;
  backend: string;
  incompatibleWhisperBinModels: string[];
  drama3Models: AudioCppGgufEntry[];
  asrModels: AudioCppAsrEntry[];
  loadedModels?: string[];
}

export interface AudioCppDownloadProgress {
  fileName: string;
  downloadedBytes: number;
  totalBytes?: number | null;
  status: string;
  path?: string | null;
  error?: string | null;
}

export interface TtsSpeakerSettings {
  directorNote?: string | null;
  style?: string | null;
  pace?: string | null;
  accent?: string | null;
}

export interface DubbingTtsOptions {
  backend?: string | null;
  targetLanguage?: string | null;
  modelRevision?: string | null;
  useTranslatedText?: boolean | null;
  forceRegenerate?: boolean | null;
  seed?: number | null;
  temperature?: number | null;
  topP?: number | null;
  topK?: number | null;
  numSteps?: number | null;
  guidanceScale?: number | null;
  speakerScale?: number | null;
  cfgValue?: number | null;
  inferenceTimesteps?: number | null;
  referenceAudioPath?: string | null;
  promptText?: string | null;
  stylePrompt?: string | null;
  useGpu?: boolean | null;
  gpuDevice?: number | null;
  cpuExpertLayers?: number | null;
  audiocppBackend?: string | null;
  maxNewTokens?: number | null;
  chunkLength?: number | null;
  repetitionPenalty?: number | null;
  denoise?: boolean | null;
  retryBadcase?: boolean | null;
  normalizeText?: boolean | null;
  odeMethod?: string | null;
  templateName?: string | null;
  referenceId?: string | null;
  latency?: string | null;
  useMemoryCache?: boolean | null;
  useLocal?: boolean | null;
  preferAudiocpp?: boolean | null;
  torchCompile?: boolean | null;
  languageCode?: string | null;
  extraReferences?: Array<{ audioPath: string; promptText: string }> | null;
}

export interface DubbingRequestSettings {
  voice?: string | null;
  model?: string | null;
  speakerSettings?: TtsSpeakerSettings | null;
  apiUrl?: string | null;
  apiKey?: string | null;
  ttsOptions?: DubbingTtsOptions | null;
  cleanTextForSpeech?: boolean;
  normalizePolishText?: boolean;
  trimAudioSilence?: boolean;
  deferPostprocess?: boolean;
  autoReleaseModels?: boolean;
}

export interface ExportDubbedAudioRequest {
  path: string;
  entries: SubtitleEntry[];
  smartPlacement?: boolean;
  normalizeLoudness?: boolean;
  targetLufs?: number;
  maxSpeedup?: number | null;
  normalizePerClip?: boolean;
  clipFadeMs?: number;
  allowTailOverlap?: boolean;
}

export interface MediaStreamInfo {
  streamIndex: number;
  typeIndex: number;
  codecType: 'video' | 'audio' | 'subtitle' | string;
  codecName: string;
  language: string;
  title: string;
  sampleRate?: number | null;
  channels?: number | null;
  channelLayout?: string | null;
  width?: number | null;
  height?: number | null;
  isDefault: boolean;
  isForced: boolean;
}

export interface MediaBoundaryMarker {
  time_sec: number;
  kind: 'silence' | 'scene' | string;
  duration_sec?: number | null;
}

export interface MediaBoundariesResult {
  file_path: string;
  silences: MediaBoundaryMarker[];
  scenes: MediaBoundaryMarker[];
}

export interface MediaFileProbeResult {
  filePath: string;
  fileName: string;
  container: string;
  sizeBytes: number;
  durationSeconds?: number | null;
  streams: MediaStreamInfo[];
}

export interface ExportDubbedVideoRequest {
  videoPath: string;
  outputPath: string;
  entries: SubtitleEntry[];
  smartPlacement?: boolean;
  normalizeLoudness?: boolean;
  targetLufs?: number;
  maxSpeedup?: number | null;
  normalizePerClip?: boolean;
  clipFadeMs?: number;
  allowTailOverlap?: boolean;
  audioMixMode?: 'duck' | 'mix' | 'replace' | string;
  originalAudioVolume?: number;
  dubAudioPath?: string | null;
  backgroundAudioPath?: string | null;
  targetOriginalAudioStreamIndex?: number | null;
  duckAttenuationPercent?: number | null;
  keptStreamIndices?: number[] | null;
  dubTrackLanguage?: string | null;
  dubTrackTitle?: string | null;
  dubTrackDefault?: boolean | null;
  defaultAudioStreamIndex?: number | null;
  defaultSubtitleStreamIndex?: number | null;
  preserveSurroundChannels?: boolean;
}

export interface CleanupOrphanedAudioResult {
  deletedCount: number;
  freedBytes: number;
  remainingCount: number;
}

export interface TtsGenerationPhaseEvent {
  phase: string;
  model: string;
  voice?: string | null;
  backend: string;
  row?: number | null;
  message: string;
  progress?: number | null;
  vramInfo?: string | null;
  modelLoaded?: boolean | null;
  detail?: string | null;
}

export interface AudioCppModelStatusEvent {
  phase: string;
  model: string;
  progress?: number | null;
  modelLoaded?: boolean | null;
  message: string;
  detail?: string | null;
}

export interface DubExportProgressEvent {
  phase: string;
  current: number;
  total: number;
  percent: number;
}

export interface DubbingRecastSnapshot {
  id: string;
  createdAt: string;
  speaker: string;
  beforeTakes: Record<number, AudioTakeEntry>;
  afterTakes: Record<number, AudioTakeEntry>;
}

export interface DubbingProjectDocument {
  schemaVersion: number;
  app: string;
  savedAt: string;
  project: SubtitleProject;
  settings: Record<string, unknown>;
  modelProfiles: unknown[];
  voiceProfiles: unknown[];
  audioTakeHistory?: Record<string, AudioTakeEntry[]> | null;
  recastSnapshots?: DubbingRecastSnapshot[] | null;
}

export interface DubbingProjectAsset {
  kind: string;
  label: string;
  path: string;
  exists: boolean;
  required: boolean;
  row?: number | null;
  profileId?: string | null;
  settingKey?: string | null;
}

export interface DubbingProjectAssetReport {
  assets: DubbingProjectAsset[];
  presentCount: number;
  missingCount: number;
}

export interface DubbingPackageImport {
  document: DubbingProjectDocument;
  extractedFiles: string[];
}

export type AudiobookSourceFormat =
  | 'txt'
  | 'md'
  | 'epub'
  | 'docx'
  | 'mobi'
  | 'html'
  | 'rtf'
  | 'srt'
  | 'vtt'
  | 'pdf'
  | 'pdf-ocr'
  | 'paste';
export type AudiobookExportFormat = 'm4b' | 'mp3' | 'opus' | 'flac' | 'wav' | 'mp4' | 'epub' | 'audacity';

export interface WaveformPeaksResult {
  path: string;
  durationSec: number;
  sampleRate: number;
  peaks: number[];
}
export type AudiobookSegmentStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface AudiobookMetadata {
  title: string;
  author: string;
  narrator: string;
  language: string;
  year: string;
  genre: string;
  publisher: string;
  description: string;
  coverPath?: string | null;
}

export interface AudiobookAudioTake {
  id: string;
  audioFile: string;
  audioDuration?: number | null;
  voiceName?: string | null;
  backend?: string | null;
  model?: string | null;
  seed?: number | null;
  temperature?: number | null;
  stylePrompt?: string | null;
  asrSimilarity?: number | null;
  asrTranscript?: string | null;
  createdAt: string;
}

export interface AudiobookCharacterEntry {
  id: string;
  name: string;
  aliases: string[];
  voiceProfileId?: string | null;
  description: string;
  defaultStylePrompt?: string | null;
}

export interface AudiobookSegment {
  id: string;
  index: number;
  text: string;
  spokenTextOverride?: string | null;
  speaker?: string | null;
  voiceProfileId?: string | null;
  voiceName?: string | null;
  referenceAudioPath?: string | null;
  referenceText?: string | null;
  stylePrompt?: string | null;
  loraPath?: string | null;
  loraScale?: number | null;
  pauseAfterMs: number;
  audioFile?: string | null;
  audioDuration?: number | null;
  audioQuality?: string | null;
  audioQualityIssues: string[];
  audioPeakDb?: number | null;
  audioMeanDb?: number | null;
  audioSilenceRatio?: number | null;
  audioLufs?: number | null;
  audioTruePeakDb?: number | null;
  audioSnrDb?: number | null;
  audioCrestDb?: number | null;
  audioClippingRatio?: number | null;
  audioHfRolloffRatio?: number | null;
  audioAcousticScore?: number | null;
  asrVerificationScore?: number | null;
  speakerSimilarity?: number | null;
  asrTranscribedText?: string | null;
  status: AudiobookSegmentStatus | string;
  error?: string | null;
  generationFingerprint?: string | null;
  takes: AudiobookAudioTake[];
}

export interface AudiobookChapter {
  id: string;
  title: string;
  included: boolean;
  pauseAfterMs: number;
  voiceProfileId?: string | null;
  segments: AudiobookSegment[];
}

export interface AudiobookExportPrefs {
  format: AudiobookExportFormat;
  bitrateKbps?: number;
  sampleRate?: number;
  mono: boolean;
  normalizeLoudness: boolean;
  targetLufs: number;
  includeChapters: boolean;
  includeCover: boolean;
  backgroundMusicPath?: string | null;
  musicVolume: number;
  musicDuckPct: number;
  sfxCues: AudiobookSfxCue[];
  includeAiDisclosure?: boolean;
  masteringPreset?: AudiobookMasteringPreset;
}

export type AudiobookMasteringPreset = 'none' | 'voice-clean' | 'voice-warm' | 'broadcast';

export interface AudiobookGenerateAssetRequest {
  projectId: string;
  kind: 'sfx' | 'music';
  prompt: string;
  durationSeconds: number;
}

export interface AudiobookGenerateAssetResult {
  path: string;
  durationSeconds: number;
  modelId: string;
}

export interface AudiobookSeriesRoster {
  id: string;
  name: string;
  description?: string;
  updatedAt?: string;
  characters: AudiobookCharacterEntry[];
}

export interface AudiobookProject {
  schemaVersion: number;
  id: string;
  sourceFile?: string | null;
  sourceFormat: AudiobookSourceFormat | string;
  createdAt: string;
  updatedAt: string;
  metadata: AudiobookMetadata;
  defaultPauseMs: number;
  chapterPauseMs: number;
  maxSegmentChars: number;
  normalizePolishText: boolean;
  cleanTextForSpeech: boolean;
  trimAudioSilence: boolean;
  remoteConcurrency?: number;
  defaultVoiceProfileId?: string | null;
  seriesId?: string | null;
  characterRoster?: AudiobookCharacterEntry[];
  pronunciationRules?: PronunciationRule[];
  exportPrefs?: AudiobookExportPrefs | null;
  chapters: AudiobookChapter[];
}

export interface AudiobookProjectSummary {
  id: string;
  title: string;
  author: string;
  sourceFormat: string;
  chapterCount: number;
  segmentCount: number;
  completedSegments: number;
  totalDurationSeconds: number;
  coverPath?: string | null;
  updatedAt: string;
}

export interface AudiobookImportOptions {
  maxSegmentChars?: number;
  defaultPauseMs?: number;
  chapterPauseMs?: number;
  titleOverride?: string;
  authorOverride?: string;
  languageOverride?: string;
}

export interface AudiobookGenerateSegmentRequest {
  projectId: string;
  chapterId: string;
  segment: AudiobookSegment;
  language?: string | null;
  voice?: string | null;
  model?: string | null;
  backend?: string | null;
  cleanTextForSpeech: boolean;
  normalizePolishText: boolean;
  trimAudioSilence: boolean;
  forceRegenerate: boolean;
  apiUrl?: string | null;
  apiKey?: string | null;
  speakerSettings?: TtsSpeakerSettings | null;
  ttsOptions?: DubbingTtsOptions | null;
  pronunciationRules?: PronunciationRule[];
}

export interface MossFormerEnhanceResult {
  outputPath: string;
  modelId: string;
  sampleRate: number;
}

export interface LocalLlmUnloadResult {
  unloaded: boolean;
  provider: string;
  message: string;
}

export interface LocalLlmRouterStatus {
  reachable: boolean;
  provider: string;
  runningModels: string[];
  message: string;
}

export interface LiveMcpBridgeStatus {
  running: boolean;
  host: string;
  port?: number | null;
  stateFile?: string | null;
}

export interface AudioCppVersionInfo {
  installed: boolean;
  binaryPath?: string | null;
  version?: string | null;
  recommendedVersion: string;
  outdated: boolean;
}

export interface AudioSpectrumResult {
  path: string;
  frames: number;
  bins: number;
  data: number[];
}

export interface SpeakerSimilarityResult {
  modelId: string;
  cosineSimilarity: number;
  similarityPct: number;
  embeddingDim: number;
}

export interface MossFormerStemOutput {
  name: string;
  path: string;
}

export interface CenterChannelExtractResult {
  outputPath: string;
  channels: number;
  layout: string;
}

export interface AudiobookGenerationPhaseEvent {
  projectId: string;
  chapterId: string;
  segmentId: string;
  phase: string;
  model: string;
  voice?: string | null;
  backend: string;
  message: string;
  progress?: number | null;
  modelLoaded?: boolean | null;
  detail?: string | null;
  chunkIndex?: number | null;
  chunkTotal?: number | null;
}

export interface AudiobookSfxCue {
  path: string;
  segmentId?: string | null;
  startMs?: number | null;
  volume?: number;
}

export interface AudiobookExportRequest {
  project: AudiobookProject;
  outputPath: string;
  format: AudiobookExportFormat;
  bitrateKbps?: number;
  sampleRate?: number;
  mono?: boolean;
  normalizeLoudness: boolean;
  targetLufs: number;
  includeChapters: boolean;
  includeCover: boolean;
  backgroundMusicPath?: string | null;
  musicVolume?: number;
  musicDuckPct?: number;
  sfxCues?: AudiobookSfxCue[];
  includeAiDisclosure?: boolean;
  masteringPreset?: AudiobookMasteringPreset;
}

export interface AudiobookExportProgressEvent {
  stage: string;
  current: number;
  total: number;
  progress: number;
  message: string;
}

export interface AudiobookExportResult {
  outputPath: string;
  format: string;
  chapterCount: number;
  segmentCount: number;
  totalDurationSeconds: number;
  fileSizeBytes: number;
}

export interface AudiobookCacheCleanupResult {
  deletedCount: number;
  freedBytes: number;
  remainingCount: number;
}

export interface SpeakerSegment {
  t0_ms: number;
  t1_ms: number;
  speaker_id: number;
  confidence?: number | null;
}

export interface TurnDetectionResult {
  probability: number;
  ended: boolean;
  threshold: number;
}

export type AppUpdatePhase =
  | 'not_installed'
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'available'
  | 'downloading'
  | 'preparing'
  | 'ready'
  | 'failed';

export interface AppUpdateState {
  phase: AppUpdatePhase;
  engine: 'velopack' | 'tauri' | 'none' | string;
  installed: boolean;
  is_portable: boolean;
  current_version: string;
  latest_version?: string | null;
  release_notes?: string | null;
  date?: string | null;
  progress?: number | null;
  channel: string;
  endpoint: string;
  error?: string | null;
  dismissed_version?: string | null;
  important?: boolean;
}

export interface AppUpdateInfo {
  status: 'unconfigured' | 'up_to_date' | 'available';
  current_version: string;
  latest_version?: string | null;
  release_notes?: string | null;
  date?: string | null;
  endpoint: string;
  engine?: string;
  phase?: AppUpdatePhase;
  installed?: boolean;
  is_portable?: boolean;
  progress?: number | null;
  channel?: string;
  important?: boolean;
}

export interface VoiceTrainingDatasetConfig {
  inputDir: string;
  inputPaths?: string[];
  outputDir: string;
  referenceAudioPath?: string | null;
  targetModel: string;
  runMeSeparation: boolean;
  runDenoiseLowSnr: boolean;
  runSpeakerFilter: boolean;
  runSpeakerSubwindowCheck?: boolean;
  speakerSimilarityThreshold: number;
  secondaryAsrModel?: string | null;
  dualAsrMaxWer?: number;
  minClipSec: number;
  maxClipSec: number;
  paddingMs: number;
  valRatio: number;
  language?: string | null;
  asrModel: string;
  speakerModel: string;
  stripBracketTags: boolean;
  commercialSafeMode?: boolean | null;
}

export interface VoiceTrainingClipMeta {
  path: string;
  text: string;
  durationSec: number;
  snrDb: number;
  speakerSimilarity?: number | null;
  split: string;
}

export interface VoiceTrainingDatasetProgressEvent {
  stage: string;
  fileIndex: number;
  totalFiles: number;
  keptClips: number;
  candidateSegments: number;
  percent: number;
  message: string;
}

export interface VoiceTrainingSetupProgressEvent {
  stage: string;
  percent: number;
  message: string;
}

export interface VoiceTrainingProgressEvent {
  state: string;
  step?: number | null;
  totalSteps?: number | null;
  epoch?: number | null;
  loss?: number | null;
  diffLoss?: number | null;
  valLoss?: number | null;
  logIntervalSec?: number | null;
  etaSec?: number | null;
  message: string;
}

export interface HostRuntimeInfo {
  gpuName?: string | null;
  gpuVramMb?: number | null;
  driverVersion?: string | null;
  maxCudaVersion?: string | null;
  recommendedProfile: string;
  os: string;
  detectionSource: string;
}

export interface TorchRuntimeProfileDescriptor {
  id: string;
  label: string;
  tier: string;
  torchVersion: string;
  torchaudioVersion: string;
  torchvisionVersion: string;
  cudaTag: string;
  minCudaVersion: string;
  transformersVersion: string;
  peftVersion: string;
  tritonWindows: boolean;
  indexUrl: string;
  notes: string;
}

export interface RuntimeProfileStatus {
  descriptor: TorchRuntimeProfileDescriptor;
  runtimeDir: string;
  venvReady: boolean;
  shimReady: boolean;
  compatibleWithHost: boolean;
}

export type TorchRuntimeProfileChoice = 'auto' | 'stable_cu128' | 'latest_cu132';

export interface VoiceTrainingCudaProbeResult {
  cudaAvailable: boolean;
  gpuName?: string | null;
  gpuVramMb?: number | null;
  recommendedPreset: string;
  torchProfile?: string | null;
  torchVersion?: string | null;
  cudaVersion?: string | null;
  tritonAvailable?: boolean | null;
  error?: string | null;
}

export interface VoiceTrainingDatasetReport {
  outputDir: string;
  trainJsonlPath: string;
  valJsonlPath: string;
  manifestPath: string;
  targetSampleRate: number;
  sourceFilesScanned: number;
  candidateSegments: number;
  keptClips: number;
  trainClips: number;
  valClips: number;
  totalDurationSec: number;
  rejectedDuration: number;
  rejectedClipping: number;
  rejectedSpeakerSim: number;
  rejectedSpeakerOverlap: number;
  rejectedAsrRate: number;
  rejectedDualAsr: number;
  rejectedEmptyText: number;
  bestReferencePath?: string | null;
  bestReferenceText?: string | null;
  warnings: string[];
}

export type VoiceTrainingPreset = 'balanced' | 'expressive' | 'low_vram';

export interface VoiceShowcaseSample {
  id: string;
  modelKey: string;
  mode: 'native' | 'clone' | 'lora' | string;
  label: string;
  audioPath: string;
  text: string;
  language?: string | null;
  durationSec?: number | null;
  werPct?: number | null;
  cerPct?: number | null;
  spkSimPct?: number | null;
  voiceGroup?: string | null;
  voiceName?: string | null;
  sentenceId?: string | null;
  sentenceLabel?: string | null;
  stage?: 'native' | 'zero-shot' | 'smoke' | 'pilot' | 'full' | string | null;
  datasetLabel?: string | null;
  datasetHours?: number | null;
  trainClips?: number | null;
  trainSteps?: number | null;
  epochs?: number | null;
  trainSec?: number | null;
  loraRank?: number | null;
  loraAlpha?: number | null;
  loraScale?: number | null;
  learningRate?: number | null;
  sampleRate?: number | null;
  createdAt?: string | null;
  createdAtMs?: number | null;
  note?: string | null;
}

export interface VoiceShowcaseManifest {
  dir: string;
  schemaVersion: number;
  title?: string | null;
  samples: VoiceShowcaseSample[];
  missingCount: number;
}

export interface VoiceTrainingEngineDescriptor {
  id: string;
  label: string;
  category?: string;
  license: string;
  sampleRate: number;
  scriptFilename: string;
  runtimeLoraSupported: boolean;
  runtimeLoraPrefix?: string | null;
  mergeLoraFamily?: string | null;
  commercialSafe: boolean;
  status: string;
  minVramGb: number;
  repoUrl: string;
  pinnedCommit?: string | null;
  supportsPolishNative?: boolean;
  supportsInAppInstall?: boolean;
  recommendedLoraScale?: number | null;
  recommendedLearningRate?: number | null;
  notes?: string | null;
}

export interface VoiceTrainingConfig {
  engineId?: string;
  runName: string;
  datasetDir: string;
  outputDir: string;
  baseModelPath?: string | null;
  preset: VoiceTrainingPreset;
  epochs: number;
  learningRate: number;
  loraRank: number;
  loraAlpha: number;
  batchSize: number;
  gradAccumSteps: number;
  validInterval: number;
  saveInterval: number;
  defaultLoraScale: number;
  voiceRightsConfirmed: boolean;
  trainScriptPath?: string | null;
  torchProfile?: string | null;
  commercialSafeMode?: boolean | null;
}

export interface VoiceTrainingEnvStatus {
  engineId?: string;
  uvAvailable: boolean;
  uvPath?: string | null;
  sidecarDir: string;
  engineDir?: string;
  sharedCacheDir?: string;
  pyprojectExists: boolean;
  scriptExists: boolean;
  scriptPath: string;
  venvReady: boolean;
  audiocppInstalled: boolean;
  audiocppVersion?: string | null;
  audiocppSupportsCuration?: boolean;
  targetSampleRate: number;
  cudaAvailable?: boolean | null;
  gpuName?: string | null;
  gpuVramMb?: number | null;
  recommendedPreset?: string | null;
  torchProfile?: string | null;
  resolvedTorchProfile?: string | null;
  torchRuntimeDir?: string | null;
  torchRuntimeReady?: boolean;
  compatShimReady?: boolean;
  hostRuntime?: HostRuntimeInfo | null;
  availableRuntimeProfiles?: RuntimeProfileStatus[];
}

export interface VoiceTrainingStatus {
  state: string;
  runName?: string | null;
  outputDir?: string | null;
  yamlPath?: string | null;
  step?: number | null;
  totalSteps?: number | null;
  epoch?: number | null;
  loss?: number | null;
  diffLoss?: number | null;
  valLoss?: number | null;
  logIntervalSec?: number | null;
  etaSec?: number | null;
  logTail: string[];
  lastError?: string | null;
  exitCode?: number | null;
}

export interface VoiceTrainingQaSample {
  expectedText: string;
  transcribedText: string;
  durationSec: number;
  speakerSimilarity: number;
  acousticScore?: number | null;
}

export interface VoiceTrainingQaCandidateInput {
  id: string;
  loraPath: string;
  loraScale: number;
  samples: VoiceTrainingQaSample[];
  baseAcousticScore?: number | null;
}

export interface VoiceTrainingQaCandidateScore {
  id: string;
  loraPath: string;
  loraScale: number;
  werClip: number;
  werTail: number;
  completionRate: number;
  avgSpeakerSimilarity: number;
  avgAcousticScore?: number | null;
  compositeScore: number;
  passedHardGate: boolean;
  gateReasons: string[];
}

export interface VoiceTrainingQaSweepRequest {
  outputDir: string;
  modelId?: string;
  language?: string | null;
  referenceAudioPath?: string | null;
  referenceText?: string | null;
  loraScales?: number[];
  asrModel?: string;
  speakerModel?: string;
  testSentences?: string[];
  maxAdapters?: number | null;
  includeBaseline?: boolean;
}

export interface VoiceTrainingQaSweepCandidateResult {
  score: VoiceTrainingQaCandidateScore;
  previewAudioPath?: string | null;
  previewAudioBase64?: string | null;
  warnings: string[];
}

export interface ActivateLoraProfileRequest {
  name: string;
  loraPath: string;
  loraScale: number;
  model?: string | null;
  referenceAudioPath?: string | null;
  referenceText?: string | null;
  stylePrompt?: string | null;
}

export interface MergedGgufExportRequest {
  loraPath: string;
  baseModelPath: string;
  mergeScriptPath: string;
  audiocppGgufBin: string;
  outputGgufPath: string;
  quantType: string;
  family?: string | null;
}

export interface MergedGgufExportResult {
  outputGgufPath: string;
  logTail: string[];
}

export interface CloudBundleRequest {
  config: VoiceTrainingConfig;
  provider: 'runpod' | 'modal';
  outputDir: string;
}

export interface CloudBundleResult {
  bundleDir: string;
  configPath: string;
  scriptPath: string;
  pyprojectPath: string;
  jobManifestPath: string;
}


