import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultAppSettings,
  setSettingField,
  switchLlmProvider,
  resetLlmProviderToDefault,
  extractLlmProfile,
  DEFAULT_LLM_PROVIDER_PROFILES,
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
  assert.equal(second.ui.theme_preset, 'visiglot');

  // Ensure nested objects and arrays are not shared across instances
  first.ocr.selected_multi_engines?.push('tesseract');
  assert.deepEqual(second.ocr.selected_multi_engines, ['google_free']);
  first.disabled_plugins?.push('test_plugin');
  assert.deepEqual(second.disabled_plugins, []);
});
