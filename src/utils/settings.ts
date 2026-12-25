import type {
  AppSettings,
  LlmProviderProfile,
  LlmSettings,
  OcrSettings,
  SubtitleSettings,
  TtsSettings,
} from '../types';
import { canonicalizeOcrId } from './engineCategories.ts';

export const DEFAULT_LLM_SETTINGS: Readonly<LlmSettings> = {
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
  providers: {},
};

export const DEFAULT_TTS_SETTINGS: Readonly<TtsSettings> = {
  active_provider: 'web_speech',
  voice: 'default',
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
  piper_voice: 'pl_PL-gosia-medium',
  piper_models_dir: '',
  pocket_tier: '18.2m',
  pocket_models_dir: '',
  model: '',
  gemini_api_url: 'https://generativelanguage.googleapis.com',
  gemini_api_key: '',
  gemini_model: 'gemini-2.5-flash-preview-tts',
  gemini_voice: 'Kore',
  use_gpu: true,
  gpu_device: null,
  audiocpp_backend: 'cuda',
  audiocpp_max_loaded_models: 2,
  audiocpp_idle_unload_sec: 300,
  prefer_audiocpp: true,
  cpu_expert_layers: 0,
  auto_release_models: true,
  reference_audio_path: '',
  reference_text: '',
  style_prompt: '',
  style: '',
  pace: '',
  accent: '',
  verify_with_whisper: false,
  verify_speaker_similarity: false,
  speaker_similarity_threshold: 0.55,
  seed: null,
  temperature: 0.8,
  top_p: 0.8,
  top_k: 30,
  voice_profiles: [],
  model_profiles: [],
  pronunciation_rules: [],
  quality_preset: 'balanced',
  gemini_language_code: '',
  dots_num_steps: 4,
  dots_guidance_scale: 1.2,
  dots_speaker_scale: 1.0,
  dots_ode_method: 'euler',
  dots_template_name: 'tts',
  dots_language: '',
  dots_normalize_text: true,
  fish_use_local: true,
  fish_api_url: 'http://127.0.0.1:8080',
  fish_reference_id: '',
  fish_latency: 'normal',
  fish_chunk_length: 300,
  fish_max_new_tokens: 1024,
  fish_repetition_penalty: 1.1,
  fish_use_memory_cache: false,
  fish_extra_references: [],
  voxcpm_cfg_value: 2.0,
  voxcpm_inference_timesteps: 10,
  voxcpm_denoise: false,
  voxcpm_retry_badcase: true,
  voxcpm_normalize_text: true,
  voxcpm_cloning_mode: 'continuation',
  use_torch_compile: false,
  auto_repair_audio: true,
  trim_audio_silence: false,
  defer_postprocess: true,
  remote_generation_concurrency: 3,
};

/**
 * Hydrates AppSettings for form editing/resetting with canonical LLM/TTS defaults
 * and legacy `translation.openai_*` fallbacks.
 */
export function hydrateAppSettingsForm(settings: AppSettings): AppSettings {
  return {
    ...settings,
    llm: {
      ...DEFAULT_LLM_SETTINGS,
      ...(settings.llm || {}),
      api_url: settings.llm?.api_url || settings.translation?.openai_api_url || DEFAULT_LLM_SETTINGS.api_url,
      api_key: settings.llm?.api_key || settings.translation?.openai_api_key || '',
      model: settings.llm?.model || settings.translation?.openai_model || DEFAULT_LLM_SETTINGS.model,
      translation_model:
        settings.llm?.translation_model ||
        settings.translation?.openai_model ||
        DEFAULT_LLM_SETTINGS.translation_model,
      providers: { ...(settings.llm?.providers || {}) },
    },
    tts: {
      ...DEFAULT_TTS_SETTINGS,
      ...(settings.tts || {}),
    },
    plugin_configs: settings.plugin_configs || {},
  };
}

export interface DefaultAppSettingsOverrides {
  ocr?: Partial<AppSettings['ocr']>;
  translation?: Partial<AppSettings['translation']>;
  llm?: Partial<AppSettings['llm']>;
  subtitles?: Partial<AppSettings['subtitles']>;
  speech?: Partial<AppSettings['speech']>;
  tts?: Partial<AppSettings['tts']>;
  ui?: Partial<AppSettings['ui']>;
}

/**
 * Creates a fresh default AppSettings object as the single frontend baseline
 * before backend settings finish loading or when running in browser polyfill mode.
 */
export const DEFAULT_DUB_EXPORT_SETTINGS = {
  dub_export_smart_placement: true,
  dub_export_allow_tail_overlap: true,
  dub_export_max_speedup: 1.35 as number | null,
  dub_export_normalize_loudness: true,
  dub_export_target_lufs: -16,
  dub_export_normalize_per_clip: true,
  dub_export_clip_fade_ms: 15,
  dub_export_audio_mix_mode: 'duck' as 'duck' | 'mix' | 'replace',
  dub_export_original_volume: 0.75,
  dub_export_duck_attenuation_pct: 75,
  dub_export_preserve_surround: true,
};

export function resolveDubExportDefaults(subtitles?: Partial<SubtitleSettings>) {
  const mixRaw = subtitles?.dub_export_audio_mix_mode;
  const audioMixMode: 'duck' | 'mix' | 'replace' =
    mixRaw === 'mix' || mixRaw === 'replace' ? mixRaw : 'duck';
  const maxSpeedupRaw = subtitles?.dub_export_max_speedup;
  const maxSpeedup =
    maxSpeedupRaw === null
      ? null
      : typeof maxSpeedupRaw === 'number' && Number.isFinite(maxSpeedupRaw) && maxSpeedupRaw >= 1
        ? maxSpeedupRaw
        : DEFAULT_DUB_EXPORT_SETTINGS.dub_export_max_speedup;

  return {
    smartPlacement:
      subtitles?.dub_export_smart_placement ?? DEFAULT_DUB_EXPORT_SETTINGS.dub_export_smart_placement,
    allowTailOverlap:
      subtitles?.dub_export_allow_tail_overlap ??
      DEFAULT_DUB_EXPORT_SETTINGS.dub_export_allow_tail_overlap,
    maxSpeedup,
    normalizeLoudness:
      subtitles?.dub_export_normalize_loudness ??
      DEFAULT_DUB_EXPORT_SETTINGS.dub_export_normalize_loudness,
    targetLufs:
      typeof subtitles?.dub_export_target_lufs === 'number' &&
      Number.isFinite(subtitles.dub_export_target_lufs)
        ? subtitles.dub_export_target_lufs
        : DEFAULT_DUB_EXPORT_SETTINGS.dub_export_target_lufs,
    normalizePerClip:
      subtitles?.dub_export_normalize_per_clip ??
      DEFAULT_DUB_EXPORT_SETTINGS.dub_export_normalize_per_clip,
    clipFadeMs:
      typeof subtitles?.dub_export_clip_fade_ms === 'number' &&
      Number.isFinite(subtitles.dub_export_clip_fade_ms)
        ? Math.max(0, subtitles.dub_export_clip_fade_ms)
        : DEFAULT_DUB_EXPORT_SETTINGS.dub_export_clip_fade_ms,
    audioMixMode,
    originalAudioVolume:
      typeof subtitles?.dub_export_original_volume === 'number' &&
      Number.isFinite(subtitles.dub_export_original_volume)
        ? Math.max(0, Math.min(2, subtitles.dub_export_original_volume))
        : DEFAULT_DUB_EXPORT_SETTINGS.dub_export_original_volume,
    duckAttenuationPercent:
      typeof subtitles?.dub_export_duck_attenuation_pct === 'number' &&
      Number.isFinite(subtitles.dub_export_duck_attenuation_pct)
        ? Math.max(0, Math.min(100, subtitles.dub_export_duck_attenuation_pct))
        : DEFAULT_DUB_EXPORT_SETTINGS.dub_export_duck_attenuation_pct,
    preserveSurroundChannels:
      subtitles?.dub_export_preserve_surround ??
      DEFAULT_DUB_EXPORT_SETTINGS.dub_export_preserve_surround,
  };
}

export function createDefaultAppSettings(
  overrides: DefaultAppSettingsOverrides = {}
): AppSettings {
  return {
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
      one_ocr: false,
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
      one_ocr_models_dir: '',
      one_ocr_dll_path: '',
      one_ocr_model_path: '',
      ...overrides.ocr,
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
      grok_profile_dir: '',
      edge_gpt_cookies_path: '',
      opus_models_dir: '',
      glossary_enabled: false,
      glossary_entries: [],
      ...overrides.translation,
    },
    llm: {
      ...DEFAULT_LLM_SETTINGS,
      ...overrides.llm,
      providers: { ...(overrides.llm?.providers || {}) },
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
      smart_cleanup_enabled: true,
      learned_cleanup_rules: [],
      ...DEFAULT_DUB_EXPORT_SETTINGS,
      ...overrides.subtitles,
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
      whisper_model_tier: 'small',
      whisper_device: 'gpu',
      speech_trigger_mode: 'push_to_talk',
      native_capture_enabled: true,
      vad_backend: 'auto',
      restore_clipboard_after_paste: true,
      mute_while_recording: false,
      airpods_mode: false,
      translate_to_english: false,
      custom_words: [],
      word_correction_threshold: 0.18,
      filler_word_removal_enabled: true,
      custom_filler_words: null,
      collapse_stutters_enabled: true,
      local_asr_device: 'auto',
      local_asr_models_dir: '',
      hold_threshold_ms: 350,
      extra_recording_buffer_ms: 0,
      runtime_model: '',
      aligner_backend: 'qwen3-forced-aligner',
      use_gpu: true,
      gpu_device: null,
      auto_release_models: true,
      whisper_compute_type: 'auto',
      whisper_vad_filter: true,
      transcription_mode: 'verbatim',
      forced_aligner_language: '',
      crisper_whisper_mode: 'verbatim',
      whisper_initial_prompt: '',
      whisper_neighbor_matching: true,
      always_on_microphone: false,
      lazy_stream_close: true,
      microphone_channel: null,
      local_asr_device_index: null,
      preferred_languages: [],
      llm_post_process_enabled: false,
      llm_post_process_prompt: '',
      paste_method: 'ctrl_v',
      auto_submit_after_paste: false,
      dictation_overlay_enabled: true,
      dictation_overlay_position: 'bottom',
      cancel_dictation_on_escape: true,
      model_unload_timeout_secs: 300,
      save_recordings_history: true,
      recording_retention: '30d',
      chinese_script_mode: 'auto',
      sound_theme: 'builtin',
      audio_feedback_volume: 1.0,
      sound_custom_start_path: '',
      sound_custom_stop_path: '',
      ...overrides.speech,
    },
    tts: {
      ...DEFAULT_TTS_SETTINGS,
      ...overrides.tts,
    },
    ui: {
      theme: 'dark',
      scaling: '100%',
      global_hotkey: 'Control+Alt+Q',
      selection_hotkey: 'Control+Alt+T',
      replace_hotkey: 'Control+Alt+R',
      dictation_hotkey: 'Control+Alt+D',
      dictation_post_process_hotkey: '',
      sound_cues_enabled: true,
      theme_preset: 'coral',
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
      sidebar_show_language: true,
      sidebar_show_theme_toggle: true,
      sidebar_show_logs: true,
      minimize_to_tray: true,
      autostart_enabled: false,
      start_minimized: false,
      default_full_window: false,
      confirm_before_exit: true,
      repaste_last_hotkey: '',
      app_language: 'en',
      ...overrides.ui,
    },
    global_models_dir: '',
    extra_models_dirs: [],
    huggingface_cache_dir: '',
    disabled_plugins: [],
    plugin_configs: {},
  };
}

export const DEFAULT_LLM_PROVIDER_PROFILES: Record<string, LlmProviderProfile> = {
  openai: {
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
  },
  ollama: {
    api_url: 'http://localhost:11434/v1',
    api_key: '',
    model: 'llama3.2',
    translation_model: 'llama3.2',
    vision_model: 'minicpm-v',
    audio_model: 'whisper',
    tts_model: '',
    chat_model: 'llama3.2',
    temperature: 0.3,
    max_tokens: 2048,
    system_prompt: '',
  },
  lm_studio: {
    api_url: 'http://localhost:1234/v1',
    api_key: '',
    model: 'local-model',
    translation_model: 'local-model',
    vision_model: 'local-model',
    audio_model: '',
    tts_model: '',
    chat_model: 'local-model',
    temperature: 0.3,
    max_tokens: 2048,
    system_prompt: '',
  },
  groq: {
    api_url: 'https://api.groq.com/openai/v1',
    api_key: '',
    model: 'llama-3.3-70b-versatile',
    translation_model: 'llama-3.3-70b-versatile',
    vision_model: 'llama-3.2-11b-vision-preview',
    audio_model: 'whisper-large-v3-turbo',
    tts_model: '',
    chat_model: 'llama-3.3-70b-versatile',
    temperature: 0.3,
    max_tokens: 2048,
    system_prompt: '',
  },
  openrouter: {
    api_url: 'https://openrouter.ai/api/v1',
    api_key: '',
    model: 'google/gemini-2.0-flash-001',
    translation_model: 'google/gemini-2.0-flash-001',
    vision_model: 'google/gemini-2.0-flash-001',
    audio_model: 'openai/whisper-large-v3',
    tts_model: '',
    chat_model: 'anthropic/claude-3.5-sonnet',
    temperature: 0.3,
    max_tokens: 2048,
    system_prompt: '',
  },
  deepseek: {
    api_url: 'https://api.deepseek.com/v1',
    api_key: '',
    model: 'deepseek-chat',
    translation_model: 'deepseek-chat',
    vision_model: 'deepseek-chat',
    audio_model: '',
    tts_model: '',
    chat_model: 'deepseek-chat',
    temperature: 0.3,
    max_tokens: 2048,
    system_prompt: '',
  },
  custom: {
    api_url: '',
    api_key: '',
    model: '',
    translation_model: '',
    vision_model: '',
    audio_model: '',
    tts_model: '',
    chat_model: '',
    temperature: 0.3,
    max_tokens: 2048,
    system_prompt: '',
  },
};

/**
 * Extracts pure LlmProviderProfile fields from active LlmSettings.
 */
export function extractLlmProfile(llm?: Partial<LlmSettings>): LlmProviderProfile {
  return {
    api_url: llm?.api_url ?? 'https://api.openai.com/v1',
    api_key: llm?.api_key ?? '',
    model: llm?.model ?? 'gpt-4o-mini',
    translation_model: llm?.translation_model ?? 'gpt-4o-mini',
    vision_model: llm?.vision_model ?? 'gpt-4o',
    audio_model: llm?.audio_model ?? 'whisper-1',
    tts_model: llm?.tts_model ?? 'tts-1',
    chat_model: llm?.chat_model ?? 'gpt-4o-mini',
    temperature: llm?.temperature ?? 0.3,
    max_tokens: llm?.max_tokens ?? 2048,
    system_prompt: llm?.system_prompt ?? '',
  };
}

/**
 * Switches the active LLM provider preset while preserving the customized profile
 * of the previous preset, and restoring the target preset's saved profile (or defaults).
 */
const VALID_LLM_PRESETS: ReadonlySet<NonNullable<LlmSettings['provider_preset']>> = new Set([
  'openai',
  'ollama',
  'lm_studio',
  'groq',
  'openrouter',
  'deepseek',
  'custom',
]);

function normalizeLlmProviderPreset(preset: string): NonNullable<LlmSettings['provider_preset']> {
  return VALID_LLM_PRESETS.has(preset as NonNullable<LlmSettings['provider_preset']>)
    ? (preset as NonNullable<LlmSettings['provider_preset']>)
    : 'custom';
}

export function switchLlmProvider(llm: LlmSettings, nextPreset: string): LlmSettings {
  const currentPreset = llm.provider_preset || 'openai';
  const currentProfile = extractLlmProfile(llm);

  const updatedProviders: Record<string, LlmProviderProfile> = {
    ...(llm.providers || {}),
    [currentPreset]: currentProfile,
  };

  const targetProfile: LlmProviderProfile =
    updatedProviders[nextPreset] ||
    DEFAULT_LLM_PROVIDER_PROFILES[nextPreset] ||
    DEFAULT_LLM_PROVIDER_PROFILES.custom;

  updatedProviders[nextPreset] = targetProfile;

  return {
    ...llm,
    ...targetProfile,
    provider_preset: normalizeLlmProviderPreset(nextPreset),
    providers: updatedProviders,
  };
}

/**
 * Resets a given provider preset (or current preset) to factory default profile.
 */
export function resetLlmProviderToDefault(llm: LlmSettings, preset?: string): LlmSettings {
  const targetPreset = preset || llm.provider_preset || 'openai';
  const defaultProfile =
    DEFAULT_LLM_PROVIDER_PROFILES[targetPreset] || DEFAULT_LLM_PROVIDER_PROFILES.custom;

  const updatedProviders: Record<string, LlmProviderProfile> = {
    ...(llm.providers || {}),
    [targetPreset]: { ...defaultProfile },
  };

  if (targetPreset === (llm.provider_preset || 'openai')) {
    return {
      ...llm,
      ...defaultProfile,
      providers: updatedProviders,
    };
  }

  return {
    ...llm,
    providers: updatedProviders,
  };
}

export type SettingsSectionKey =
  | 'ocr'
  | 'translation'
  | 'llm'
  | 'subtitles'
  | 'speech'
  | 'tts'
  | 'ui';

/**
 * Immutably updates a field within a top-level section of AppSettings.
 * When updating fields in 'llm', automatically synchronizes the value
 * into the active provider profile within llm.providers.
 */
export function setSettingField<S extends SettingsSectionKey, K extends keyof AppSettings[S]>(
  prev: AppSettings,
  section: S,
  key: K,
  value: AppSettings[S][K]
): AppSettings {
  if (section === 'llm') {
    const currentLlm = (prev.llm || {}) as LlmSettings;

    if (key === 'provider_preset') {
      return {
        ...prev,
        llm: switchLlmProvider(currentLlm, value as string),
      };
    }

    if (key !== 'providers') {
      const activePreset = currentLlm.provider_preset || 'openai';
      const existingProfile =
        currentLlm.providers?.[activePreset] || extractLlmProfile(currentLlm);

      const updatedProfile: LlmProviderProfile = {
        ...existingProfile,
        [key]: value,
      };

      const updatedProviders: Record<string, LlmProviderProfile> = {
        ...(currentLlm.providers || {}),
        [activePreset]: updatedProfile,
      };

      return {
        ...prev,
        llm: {
          ...currentLlm,
          [key]: value,
          providers: updatedProviders,
        },
      };
    }
  }

  return {
    ...prev,
    [section]: {
      ...prev[section],
      [key]: value,
    },
  };
}

export type SettingsStorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export const UI_SETTINGS_CACHE_KEY = 'ocr_ui_settings_cache_v1';

function getBrowserUiStorage(): SettingsStorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadCachedUiSettings(
  storage: SettingsStorageLike | null = getBrowserUiStorage()
): Partial<AppSettings['ui']> | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(UI_SETTINGS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Partial<AppSettings['ui']>;
      }
    }

    const reconstructed: Partial<AppSettings['ui']> = {};
    let hasAny = false;
    const theme = storage.getItem('ocr_theme');
    if (theme === 'light' || theme === 'dark' || theme === 'system') {
      reconstructed.theme = theme;
      hasAny = true;
    }
    const preset = storage.getItem('ocr_theme_preset');
    if (preset) {
      reconstructed.theme_preset = preset === 'paper' || preset === 'visiglot' ? 'coral' : preset;
      hasAny = true;
    }
    const accent = storage.getItem('ocr_accent');
    if (accent) {
      reconstructed.accent_color = accent;
      hasAny = true;
    }
    const bg = storage.getItem('ocr_bg');
    if (bg) {
      reconstructed.bg_color = bg;
      hasAny = true;
    }
    const fg = storage.getItem('ocr_fg');
    if (fg) {
      reconstructed.fg_color = fg;
      hasAny = true;
    }
    const fontFamily = storage.getItem('ocr_font_family');
    if (fontFamily) {
      reconstructed.font_family = fontFamily;
      hasAny = true;
    }
    const uiFontSize = Number(storage.getItem('ocr_ui_font_size'));
    if (Number.isFinite(uiFontSize) && uiFontSize >= 10 && uiFontSize <= 32) {
      reconstructed.ui_font_size = uiFontSize;
      hasAny = true;
    }
    const codeFontSize = Number(storage.getItem('ocr_code_font_size'));
    if (Number.isFinite(codeFontSize) && codeFontSize >= 10 && codeFontSize <= 32) {
      reconstructed.code_font_size = codeFontSize;
      hasAny = true;
    }
    const reduceMotion = storage.getItem('ocr_reduce_motion');
    if (reduceMotion === 'system' || reduceMotion === 'enabled' || reduceMotion === 'disabled') {
      reconstructed.reduce_motion = reduceMotion;
      hasAny = true;
    }
    const translucent = storage.getItem('ocr_translucent_sidebar');
    if (translucent === 'true' || translucent === 'false') {
      reconstructed.translucent_sidebar = translucent === 'true';
      hasAny = true;
    }
    const contrast = Number(storage.getItem('ocr_contrast'));
    if (Number.isFinite(contrast) && contrast >= 20 && contrast <= 100) {
      reconstructed.contrast = contrast;
      hasAny = true;
    }
    const scaling = storage.getItem('ocr_ui_scale');
    if (scaling) {
      reconstructed.scaling = scaling;
      hasAny = true;
    }
    return hasAny ? reconstructed : null;
  } catch {
    return null;
  }
}

export function saveCachedUiSettings(
  ui: Partial<AppSettings['ui']> | null | undefined,
  storage: SettingsStorageLike | null = getBrowserUiStorage()
): void {
  if (!storage || !ui || typeof ui !== 'object') return;
  try {
    storage.setItem(UI_SETTINGS_CACHE_KEY, JSON.stringify(ui));
  } catch {
    // ignore storage quota errors
  }
}

export function createInitialSettingsWithCachedUi(
  storage: SettingsStorageLike | null = getBrowserUiStorage()
): AppSettings {
  const defaults = createDefaultAppSettings();
  const cachedUi = loadCachedUiSettings(storage);
  if (!cachedUi) return defaults;
  const mergedUi: AppSettings['ui'] = {
    ...defaults.ui,
    ...cachedUi,
  };
  // Normalize legacy preset IDs and prevent default Coral hex colors from overriding other presets
  if (mergedUi.theme_preset === 'visiglot' || mergedUi.theme_preset === 'paper') {
    mergedUi.theme_preset = 'coral';
  }
  if (cachedUi.theme_preset && cachedUi.theme_preset !== 'coral' && cachedUi.theme_preset !== 'visiglot') {
    if (!cachedUi.accent_color) mergedUi.accent_color = '';
    if (!cachedUi.bg_color) mergedUi.bg_color = '';
    if (!cachedUi.fg_color) mergedUi.fg_color = '';
  }
  return {
    ...defaults,
    ui: mergedUi,
  };
}

const OCR_BOOLEAN_FLAG_ENTRIES: ReadonlyArray<readonly [keyof OcrSettings, string]> = [
  ['windows_local', 'windows_ocr'],
  ['one_ocr', 'one_ocr'],
  ['google_free', 'google_free'],
  ['tesseract', 'tesseract'],
  ['rapid_ocr', 'rapid_ocr'],
  ['mirage_ocr', 'mirage_ocr'],
  ['pp_ocrv6', 'pp_ocrv6'],
  ['pp_doclayout', 'pp_doclayout'],
  ['baidu', 'baidu'],
  ['capture2text', 'capture2text'],
];

function buildOcrBooleanFlags(enabledIds: readonly string[]): Partial<OcrSettings> {
  const activeSet = new Set(
    enabledIds.map((id) => {
      const canonical = canonicalizeOcrId(id);
      return canonical.startsWith('pp_ocrv6:') ? 'pp_ocrv6' : canonical;
    })
  );
  const flags: Record<string, boolean> = {};
  for (const [field, engineId] of OCR_BOOLEAN_FLAG_ENTRIES) {
    flags[field] = activeSet.has(engineId);
  }
  return flags as Partial<OcrSettings>;
}

/**
 * Returns an updated `OcrSettings` snapshot with `active_engine` and all
 * engine boolean flags synchronized for single-engine OCR mode.
 */
export function syncOcrSettingsForSingleEngine(
  ocr: OcrSettings,
  engineId: string
): OcrSettings {
  return {
    ...ocr,
    active_engine: engineId,
    ...buildOcrBooleanFlags([engineId]),
  };
}

export const DEFAULT_MULTI_OCR_ENGINES: readonly string[] = [
  'windows_ocr',
  'google_free',
  'rapid_ocr',
];

/**
 * Returns the configured Multi-OCR engine pool, falling back to
 * `DEFAULT_MULTI_OCR_ENGINES` when empty or unset.
 */
export function resolveSelectedMultiOcrEngines(
  selected?: readonly string[] | null
): string[] {
  return selected && selected.length > 0
    ? [...selected]
    : [...DEFAULT_MULTI_OCR_ENGINES];
}

/**
 * Returns an updated `OcrSettings` snapshot with `selected_multi_engines` and
 * all engine boolean flags synchronized for multi-engine OCR mode.
 */
export function syncOcrSettingsForMultiEngines(
  ocr: OcrSettings,
  selectedIds: readonly string[]
): OcrSettings {
  const selected_multi_engines = [...selectedIds];
  return {
    ...ocr,
    selected_multi_engines,
    ...buildOcrBooleanFlags(selected_multi_engines),
  };
}
