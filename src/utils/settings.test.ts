import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DUB_EXPORT_SETTINGS,
  DEFAULT_LLM_SETTINGS,
  DEFAULT_TTS_SETTINGS,
  UI_SETTINGS_CACHE_KEY,
  createDefaultAppSettings,
  createInitialSettingsWithCachedUi,
  hydrateAppSettingsForm,
  loadCachedUiSettings,
  resolveDubExportDefaults,
  saveCachedUiSettings,
  setSettingField,
  switchLlmProvider,
  resetLlmProviderToDefault,
  extractLlmProfile,
  DEFAULT_LLM_PROVIDER_PROFILES,
  DEFAULT_MULTI_OCR_ENGINES,
  resolveSelectedMultiOcrEngines,
  syncOcrSettingsForSingleEngine,
  syncOcrSettingsForMultiEngines,
  type SettingsStorageLike,
} from './settings.ts';
import type { AppSettings } from '../types/index.ts';

const mockSettings: AppSettings = {
  ocr: {
    active_engine: 'windows_ocr',
    source_language: 'auto',
    target_language: 'pl',
    tesseract_exe_path: '',
    capture2text_exe_path: '',
    baidu_app_id: '',
    baidu_api_key: '',
    baidu_secret_key: '',
    google_vision_creds_path: '',
    auto_clipboard: false,
    auto_translate: true,
    save_history: true,
    last_ocr_x: 0,
    last_ocr_y: 0,
    last_ocr_x2: 0,
    last_ocr_y2: 0,
    last_ocr_area_mode: 'saved',
    is_multi_engine: false,
    selected_multi_engines: [],
    text_clean: {
      enabled: true,
      remove_empty_lines: true,
      trim_symbols_noise: true,
      remove_duplicate_chars: false,
      max_duplicate_chars: 2,
      remove_dialogue_brackets: false,
      custom_rules: [],
    },
  },
  translation: {
    active_provider: 'GoogleFree',
    source_language: 'auto',
    target_language: 'pl',
    deepl_api_key: '',
    openai_api_key: '',
    openai_api_url: '',
    openai_model: '',
    grok_browser_type: 'chrome',
    grok_chrome_path: '',
    grok_port: 9222,
    grok_web_url: '',
    auto_clipboard_watcher: false,
    clipboard_target_lang: 'pl',
    results_to_clipboard: false,
    prompt_profile: 'General',
    custom_system_prompt: '',
    chunk_size_tokens: 1000,
    chunk_overlap_lines: 2,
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
    active_engine: 'GoogleFree',
    source_language: 'auto',
    target_language: 'pl',
    max_chunk_tokens: 1500,
    overlap_lines: 2,
    prompt_profile: 'Anime',
    custom_prompt: '',
    merge_dual: false,
    secondary_on_top: false,
    secondary_scale: 75,
    secondary_alpha: 80,
    line_char_limit: 42,
  },
  speech: {
    active_provider: 'GroqWhisper',
    chrome_process_mode: 'reuse',
    groq_api_key: '',
    openai_api_key: '',
    custom_endpoint: '',
    custom_model: '',
    default_microphone_id: '',
    transcription_language: 'auto',
    auto_paste_into_active_window: false,
  },
  tts: {
    active_provider: 'web_speech',
    voice: 'default',
    speed: 1.0,
    pitch: 1.0,
    volume: 1.0,
    auto_read_ocr: false,
    auto_read_translation: false,
    auto_read_clipboard: false,
  },
  ui: {
    theme: 'dark',
    font_size: 14,
    sidebar_collapsed: false,
    hotkey_ocr_screen: 'F2',
    hotkey_ocr_saved_area: 'F3',
    hotkey_selection_translate: 'F4',
    hotkey_speech_to_text: 'F8',
    sound_effects_enabled: true,
    sidebar_width: 280,
  },
};

test('setSettingField immutably updates ocr field without mutating previous state', () => {
  const updated = setSettingField(mockSettings, 'ocr', 'tesseract_exe_path', 'C:\\tesseract.exe');
  assert.equal(updated.ocr.tesseract_exe_path, 'C:\\tesseract.exe');
  assert.equal(mockSettings.ocr.tesseract_exe_path, '');
  assert.equal(updated.translation, mockSettings.translation);
});

test('setSettingField immutably updates translation field', () => {
  const updated = setSettingField(mockSettings, 'translation', 'active_provider', 'DeepL');
  assert.equal(updated.translation.active_provider, 'DeepL');
  assert.equal(mockSettings.translation.active_provider, 'GoogleFree');
});

test('setSettingField immutably updates speech boolean field', () => {
  const updated = setSettingField(mockSettings, 'speech', 'auto_paste_into_active_window', true);
  assert.equal(updated.speech.auto_paste_into_active_window, true);
  assert.equal(mockSettings.speech.auto_paste_into_active_window, false);
});

test('setSettingField immutably updates tts field', () => {
  const updated = setSettingField(mockSettings, 'tts', 'active_provider', 'piper_tts');
  assert.equal(updated.tts.active_provider, 'piper_tts');
  assert.equal(mockSettings.tts.active_provider, 'web_speech');
});

test('extractLlmProfile returns clean profile object', () => {
  const profile = extractLlmProfile(mockSettings.llm);
  assert.equal(profile.api_url, 'https://api.openai.com/v1');
  assert.equal(profile.model, 'gpt-4o-mini');
  assert.equal(profile.temperature, 0.3);
});

test('setSettingField immutably updates llm field', () => {
  const updated = setSettingField(mockSettings, 'llm', 'api_url', 'http://localhost:11434/v1');
  assert.equal(updated.llm.api_url, 'http://localhost:11434/v1');
  assert.equal(mockSettings.llm.api_url, 'https://api.openai.com/v1');
  // Also check that active provider profile was synced
  assert.equal(updated.llm.providers?.openai?.api_url, 'http://localhost:11434/v1');
});

test('switchLlmProvider preserves customizations across provider switches', () => {
  // Start with default OpenAI settings, customize API key and model
  let llm = { ...mockSettings.llm, api_key: 'sk-my-secret-key', model: 'gpt-4o' };

  // Switch to Ollama
  llm = switchLlmProvider(llm, 'ollama');
  assert.equal(llm.provider_preset, 'ollama');
  assert.equal(llm.api_url, 'http://localhost:11434/v1');
  assert.equal(llm.model, 'llama3.2');
  assert.equal(llm.api_key, '');

  // Verify OpenAI profile was saved in providers map
  assert.equal(llm.providers?.openai?.api_key, 'sk-my-secret-key');
  assert.equal(llm.providers?.openai?.model, 'gpt-4o');

  // Customize Ollama settings
  llm = { ...llm, model: 'mistral:latest', temperature: 0.7 };

  // Switch to Groq
  llm = switchLlmProvider(llm, 'groq');
  assert.equal(llm.provider_preset, 'groq');
  assert.equal(llm.api_url, 'https://api.groq.com/openai/v1');
  assert.equal(llm.model, 'llama-3.3-70b-versatile');

  // Verify Ollama profile was saved with custom model and temperature
  assert.equal(llm.providers?.ollama?.model, 'mistral:latest');
  assert.equal(llm.providers?.ollama?.temperature, 0.7);

  // Switch back to OpenAI - should restore 'sk-my-secret-key' and 'gpt-4o'
  llm = switchLlmProvider(llm, 'openai');
  assert.equal(llm.provider_preset, 'openai');
  assert.equal(llm.api_key, 'sk-my-secret-key');
  assert.equal(llm.model, 'gpt-4o');

  // Switch back to Ollama - should restore 'mistral:latest' and temperature 0.7
  llm = switchLlmProvider(llm, 'ollama');
  assert.equal(llm.provider_preset, 'ollama');
  assert.equal(llm.model, 'mistral:latest');
  assert.equal(llm.temperature, 0.7);
});

test('resetLlmProviderToDefault resets active provider to defaults without affecting other providers', () => {
  let llm = { ...mockSettings.llm, api_key: 'sk-openai-custom' };
  llm = switchLlmProvider(llm, 'ollama');
  llm = { ...llm, model: 'custom-ollama-model', temperature: 0.9 };

  // Reset Ollama back to defaults
  llm = resetLlmProviderToDefault(llm, 'ollama');
  assert.equal(llm.provider_preset, 'ollama');
  assert.equal(llm.model, DEFAULT_LLM_PROVIDER_PROFILES.ollama.model);
  assert.equal(llm.temperature, DEFAULT_LLM_PROVIDER_PROFILES.ollama.temperature);

  // OpenAI custom key is still intact
  assert.equal(llm.providers?.openai?.api_key, 'sk-openai-custom');
});

test('setSettingField with provider_preset delegates to switchLlmProvider', () => {
  let s = setSettingField(mockSettings, 'llm', 'api_key', 'sk-test-123');
  assert.equal(s.llm.api_key, 'sk-test-123');

  // Switch preset via setSettingField
  s = setSettingField(s, 'llm', 'provider_preset', 'deepseek');
  assert.equal(s.llm.provider_preset, 'deepseek');
  assert.equal(s.llm.api_url, 'https://api.deepseek.com/v1');
  assert.equal(s.llm.model, 'deepseek-chat');

  // Switch back to openai
  s = setSettingField(s, 'llm', 'provider_preset', 'openai');
  assert.equal(s.llm.provider_preset, 'openai');
  assert.equal(s.llm.api_key, 'sk-test-123');
});

test('setSettingField updates non-LLM sections immutably without altering unrelated keys', () => {
  const updatedUi = setSettingField(mockSettings, 'ui', 'theme', 'light');
  assert.equal(updatedUi.ui.theme, 'light');
  assert.equal(mockSettings.ui.theme, 'dark');
  assert.equal(updatedUi.translation.active_provider, 'GoogleFree');

  const updatedOcr = setSettingField(updatedUi, 'ocr', 'active_engine', 'pp_ocrv6');
  assert.equal(updatedOcr.ocr.active_engine, 'pp_ocrv6');
  assert.equal(updatedUi.ocr.active_engine, 'windows_ocr');
});

test('createDefaultAppSettings returns fresh instances and applies overrides cleanly', () => {
  const first = createDefaultAppSettings({
    ui: { theme: 'light', theme_preset: 'nord' },
  });
  const second = createDefaultAppSettings();

  assert.equal(first.ui.theme, 'light');
  assert.equal(first.ui.theme_preset, 'nord');
  assert.equal(second.ui.theme, 'dark');
  assert.equal(second.ui.theme_preset, 'coral');

  // Ensure nested objects and arrays are not shared across instances
  first.ocr.selected_multi_engines?.push('tesseract');
  assert.deepEqual(second.ocr.selected_multi_engines, ['google_free']);
  first.disabled_plugins?.push('test_plugin');
  assert.deepEqual(second.disabled_plugins, []);
});

test('createDefaultAppSettings matches canonical Rust TTS and LLM defaults', () => {
  const defaults = createDefaultAppSettings();
  assert.equal(defaults.tts.active_provider, DEFAULT_TTS_SETTINGS.active_provider);
  assert.equal(defaults.tts.voice, 'default');
  assert.equal(defaults.tts.piper_voice, 'pl_PL-gosia-medium');
  assert.equal(defaults.tts.pocket_tier, '18.2m');
  assert.equal(defaults.llm.api_url, DEFAULT_LLM_SETTINGS.api_url);
  assert.equal(defaults.llm.model, 'gpt-4o-mini');
  assert.deepEqual(defaults.llm.providers, {});

  // Ensure nested providers map is not shared between instances
  const another = createDefaultAppSettings();
  assert.notEqual(defaults.llm.providers, another.llm.providers);
});

test('hydrateAppSettingsForm fills missing llm/tts/plugin_configs and applies legacy openai_* fallbacks', () => {
  const partial = {
    ...mockSettings,
    translation: {
      ...mockSettings.translation,
      openai_api_url: 'https://legacy.example/v1',
      openai_api_key: 'sk-legacy',
      openai_model: 'gpt-4-turbo',
    },
    llm: {
      ...mockSettings.llm,
      api_url: '',
      api_key: '',
      model: '',
      translation_model: '',
    },
    tts: undefined as unknown as AppSettings['tts'],
    plugin_configs: undefined,
  };

  const hydrated = hydrateAppSettingsForm(partial);
  assert.equal(hydrated.llm.api_url, 'https://legacy.example/v1');
  assert.equal(hydrated.llm.api_key, 'sk-legacy');
  assert.equal(hydrated.llm.model, 'gpt-4-turbo');
  assert.equal(hydrated.llm.translation_model, 'gpt-4-turbo');
  assert.equal(hydrated.tts.piper_voice, 'pl_PL-gosia-medium');
  assert.equal(hydrated.tts.pocket_tier, '18.2m');
  assert.equal(hydrated.tts.voice, 'default');
  assert.deepEqual(hydrated.plugin_configs, {});

  // Explicit llm values must not be overwritten by legacy translation fields
  const explicit = hydrateAppSettingsForm({
    ...partial,
    llm: {
      ...mockSettings.llm,
      api_url: 'https://explicit.example/v1',
      api_key: 'sk-explicit',
      model: 'gpt-4o',
      translation_model: 'gpt-4o-mini',
    },
  });
  assert.equal(explicit.llm.api_url, 'https://explicit.example/v1');
  assert.equal(explicit.llm.api_key, 'sk-explicit');
  assert.equal(explicit.llm.model, 'gpt-4o');
  assert.equal(explicit.llm.translation_model, 'gpt-4o-mini');
});

test('UI settings cache reconstructs legacy ocr_* keys and avoids Visiglot hex overrides on presets', () => {
  const store = new Map<string, string>();
  const mockStorage: SettingsStorageLike = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };

  assert.equal(loadCachedUiSettings(mockStorage), null);

  mockStorage.setItem('ocr_theme', 'light');
  mockStorage.setItem('ocr_theme_preset', 'nord');
  mockStorage.setItem('ocr_contrast', '75');
  mockStorage.setItem('ocr_ui_scale', '110%');

  const initialFromLegacy = createInitialSettingsWithCachedUi(mockStorage);
  assert.equal(initialFromLegacy.ui.theme, 'light');
  assert.equal(initialFromLegacy.ui.theme_preset, 'nord');
  assert.equal(initialFromLegacy.ui.accent_color, '');
  assert.equal(initialFromLegacy.ui.bg_color, '');
  assert.equal(initialFromLegacy.ui.fg_color, '');
  assert.equal(initialFromLegacy.ui.contrast, 75);
  assert.equal(initialFromLegacy.ui.scaling, '110%');

  saveCachedUiSettings(
    {
      theme: 'dark',
      theme_preset: 'catppuccin',
      accent_color: '#cba6f7',
      separate_light_dark: true,
      contrast: 80,
    },
    mockStorage
  );
  assert.equal(Boolean(mockStorage.getItem(UI_SETTINGS_CACHE_KEY)), true);
  const initialFromFull = createInitialSettingsWithCachedUi(mockStorage);
  assert.equal(initialFromFull.ui.theme_preset, 'catppuccin');
  assert.equal(initialFromFull.ui.accent_color, '#cba6f7');
  assert.equal(initialFromFull.ui.separate_light_dark, true);
  assert.equal(initialFromFull.ui.contrast, 80);
});

test('createDefaultAppSettings includes tray, autostart, recording history, sound theme, and Chinese script defaults', () => {
  const defaults = createDefaultAppSettings();
  assert.equal(defaults.ui.minimize_to_tray, true);
  assert.equal(defaults.ui.autostart_enabled, false);
  assert.equal(defaults.ui.start_minimized, false);
  assert.equal(defaults.ui.default_full_window, false);
  assert.equal(defaults.ui.confirm_before_exit, true);
  assert.equal(defaults.ui.repaste_last_hotkey, '');
  assert.equal(defaults.ui.dictation_post_process_hotkey, '');
  assert.equal(defaults.ui.app_language, 'en');

  assert.equal(defaults.speech.save_recordings_history, true);
  assert.equal(defaults.speech.recording_retention, '30d');
  assert.equal(defaults.speech.chinese_script_mode, 'auto');
  assert.equal(defaults.speech.sound_theme, 'builtin');
  assert.equal(defaults.speech.sound_custom_start_path, '');
  assert.equal(defaults.speech.sound_custom_stop_path, '');
});

test('syncOcrSettingsForSingleEngine synchronizes active_engine and all 10 boolean flags immutably', () => {
  const base = createDefaultAppSettings({
    ocr: {
      active_engine: 'windows_ocr',
      windows_local: true,
      google_free: true,
      one_ocr: true,
      pp_ocrv6: false,
      pp_doclayout: false,
    },
  });

  const next = syncOcrSettingsForSingleEngine(base.ocr, 'one_ocr');
  assert.equal(base.ocr.windows_local, true);
  assert.equal(next.active_engine, 'one_ocr');
  assert.equal(next.one_ocr, true);
  assert.equal(next.windows_local, false);
  assert.equal(next.google_free, false);
  assert.equal(next.tesseract, false);
  assert.equal(next.rapid_ocr, false);
  assert.equal(next.mirage_ocr, false);
  assert.equal(next.pp_ocrv6, false);
  assert.equal(next.pp_doclayout, false);
  assert.equal(next.baidu, false);
  assert.equal(next.capture2text, false);

  const ppNext = syncOcrSettingsForSingleEngine(next, 'pp_ocrv6:medium');
  assert.equal(ppNext.active_engine, 'pp_ocrv6:medium');
  assert.equal(ppNext.pp_ocrv6, true);
  assert.equal(ppNext.one_ocr, false);

  const gvfNext = syncOcrSettingsForSingleEngine(next, 'google_vision_free');
  assert.equal(gvfNext.google_free, true);
  assert.equal(gvfNext.windows_local, false);

  const winNext = syncOcrSettingsForSingleEngine(gvfNext, 'windows_local');
  assert.equal(winNext.windows_local, true);
  assert.equal(winNext.google_free, false);
});

test('syncOcrSettingsForMultiEngines synchronizes selected_multi_engines including pp_ocrv6, pp_doclayout, and one_ocr', () => {
  const base = createDefaultAppSettings();
  const next = syncOcrSettingsForMultiEngines(base.ocr, [
    'one_ocr',
    'pp_ocrv6',
    'pp_doclayout',
    'capture2text',
  ]);

  assert.deepEqual(next.selected_multi_engines, [
    'one_ocr',
    'pp_ocrv6',
    'pp_doclayout',
    'capture2text',
  ]);
  assert.equal(next.one_ocr, true);
  assert.equal(next.pp_ocrv6, true);
  assert.equal(next.pp_doclayout, true);
  assert.equal(next.capture2text, true);
  assert.equal(next.windows_local, false);
  assert.equal(next.google_free, false);
  assert.equal(next.tesseract, false);
  assert.equal(next.rapid_ocr, false);
  assert.equal(next.mirage_ocr, false);
  assert.equal(next.baidu, false);
});

test('resolveSelectedMultiOcrEngines falls back to DEFAULT_MULTI_OCR_ENGINES when empty or unset', () => {
  assert.deepEqual(resolveSelectedMultiOcrEngines(undefined), DEFAULT_MULTI_OCR_ENGINES);
  assert.deepEqual(resolveSelectedMultiOcrEngines([]), ['windows_ocr', 'google_free', 'rapid_ocr']);

  const custom = ['tesseract', 'rapid_ocr'];
  const resolved = resolveSelectedMultiOcrEngines(custom);
  assert.deepEqual(resolved, ['tesseract', 'rapid_ocr']);
  resolved.push('one_ocr');
  assert.deepEqual(custom, ['tesseract', 'rapid_ocr']);
});

test('resolveDubExportDefaults preserves persisted choices including unlimited null speedup and restores defaults cleanly', () => {
  const defaults = resolveDubExportDefaults(undefined);
  assert.equal(defaults.smartPlacement, true);
  assert.equal(defaults.allowTailOverlap, true);
  assert.equal(defaults.maxSpeedup, 1.35);
  assert.equal(defaults.audioMixMode, 'duck');
  assert.equal(defaults.duckAttenuationPercent, 75);
  assert.equal(defaults.preserveSurroundChannels, true);

  const customUnlimited = resolveDubExportDefaults({
    dub_export_smart_placement: false,
    dub_export_allow_tail_overlap: false,
    dub_export_max_speedup: null,
    dub_export_audio_mix_mode: 'mix',
    dub_export_original_volume: 1.25,
    dub_export_duck_attenuation_pct: 90,
    dub_export_preserve_surround: false,
  });
  assert.equal(customUnlimited.smartPlacement, false);
  assert.equal(customUnlimited.allowTailOverlap, false);
  assert.equal(customUnlimited.maxSpeedup, null);
  assert.equal(customUnlimited.audioMixMode, 'mix');
  assert.equal(customUnlimited.originalAudioVolume, 1.25);
  assert.equal(customUnlimited.duckAttenuationPercent, 90);
  assert.equal(customUnlimited.preserveSurroundChannels, false);

  const reset = resolveDubExportDefaults(DEFAULT_DUB_EXPORT_SETTINGS);
  assert.deepEqual(reset, defaults);
});

