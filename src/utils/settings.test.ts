import test from 'node:test';
import assert from 'node:assert/strict';
import { setSettingField } from './settings.ts';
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

test('setSettingField immutably updates llm field', () => {
  const updated = setSettingField(mockSettings, 'llm', 'api_url', 'http://localhost:11434/v1');
  assert.equal(updated.llm.api_url, 'http://localhost:11434/v1');
  assert.equal(mockSettings.llm.api_url, 'https://api.openai.com/v1');
});
