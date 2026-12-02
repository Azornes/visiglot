import test from 'node:test';
import assert from 'node:assert/strict';
import type { AppSettings } from '../types/index.ts';
import {
  SETTINGS_BACKUP_SCHEMA_VERSION,
  parseAndMergeSettingsBackup,
  redactSettingsSecrets,
  serializeSettingsBackup,
} from './settingsBackup.ts';

function makeSampleSettings(): AppSettings {
  return {
    ocr: {
      active_engine: 'windows_ocr',
      google_free: true,
      windows_local: true,
      tesseract: false,
      rapid_ocr: false,
      baidu: false,
      capture2text: false,
      google_api: false,
      last_ocr_area_mode: 'off',
      last_ocr_x: 0,
      last_ocr_y: 0,
      last_ocr_x2: 0,
      last_ocr_y2: 0,
      tesseract_exe_path: '',
      capture2text_exe_path: '',
      baidu_app_id: 'app-123',
      baidu_api_key: 'baidu-secret-key',
      baidu_secret_key: 'baidu-super-secret',
      google_vision_creds_path: '',
      text_clean: {
        enabled: true,
        remove_duplicate_chars: true,
        max_duplicate_chars: 2,
        trim_symbols_noise: true,
        remove_empty_lines: true,
        remove_dialogue_brackets: true,
        custom_rules: [
          { id: 'r1', name: 'Strip tags', pattern: '\\[.*?\\]', replacement: '', enabled: true },
        ],
      },
    },
    translation: {
      active_provider: 'DeepL',
      source_language: 'ja',
      target_language: 'pl',
      results_to_clipboard: true,
      window_mode: false,
      game_mode: false,
      deepl_api_key: 'deepl-key-xyz:fx',
      openai_api_key: 'sk-openai-trans',
      openai_api_url: 'https://api.openai.com/v1',
      openai_model: 'gpt-4o-mini',
      grok_chrome_path: '',
      grok_chromedriver_path: '',
      edge_gpt_cookies_path: '',
    },
    llm: {
      api_url: 'https://api.openai.com/v1',
      api_key: 'sk-llm-primary',
      model: 'gpt-4o-mini',
      translation_model: 'gpt-4o-mini',
      vision_model: 'gpt-4o',
      audio_model: 'whisper-1',
      tts_model: 'tts-1',
      chat_model: 'gpt-4o-mini',
      temperature: 0.25,
      max_tokens: 2048,
      system_prompt: 'Keep cultivation terms consistent.',
      provider_preset: 'openai',
      providers: {
        openai: {
          api_url: 'https://api.openai.com/v1',
          api_key: 'sk-provider-openai',
          model: 'gpt-4o-mini',
          translation_model: 'gpt-4o-mini',
          vision_model: 'gpt-4o',
          audio_model: 'whisper-1',
          tts_model: 'tts-1',
          chat_model: 'gpt-4o-mini',
          temperature: 0.25,
          max_tokens: 2048,
          system_prompt: 'Keep cultivation terms consistent.',
        },
      },
    },
    subtitles: {
      default_chunk_size: 80,
      auto_save_interval_mins: 3,
      prompt_profile: 'chinese_cultivation',
      custom_prompt: 'Translate Xianxia faithfully.',
      merge_dual_subs: true,
      secondary_on_top: false,
      secondary_scale: 0.85,
      secondary_alpha: 0.75,
      line_char_limit: 42,
    },
    speech: {
      active_provider: 'GroqWhisper',
      language: 'pl',
      groq_api_key: 'gsk_secret_groq',
      openai_api_key: 'sk-speech-openai',
      custom_endpoint: '',
      custom_model: '',
      auto_translate: true,
    },
    tts: {
      active_provider: 'web_speech',
      voice: 'default',
      speed: 1.1,
      pitch: 1.0,
      volume: 0.9,
      openai_api_key: 'sk-tts-openai',
    },
    ui: {
      theme: 'dark',
      scaling: '100%',
      global_hotkey: 'Control+Alt+Q',
      selection_hotkey: 'Control+Alt+T',
      replace_hotkey: 'Control+Alt+R',
      dictation_hotkey: 'Control+Alt+D',
      sound_cues_enabled: true,
    },
    global_models_dir: 'D:/AI/Models',
    extra_models_dirs: ['D:/Extra/Models'],
    huggingface_cache_dir: 'F:/Cache/huggingface/hub',
    disabled_plugins: ['baidu_ocr'],
    plugin_configs: {
      custom_ext: {
        endpoint: 'https://example.com/api',
        api_key: 'ext-secret-token',
        access_token: 'tok-999',
      },
    },
  };
}

test('redactSettingsSecrets clears all API keys and plugin tokens without mutating input', () => {
  const original = makeSampleSettings();
  const { sanitized, redactedCount } = redactSettingsSecrets(original);

  assert.equal(sanitized.translation.deepl_api_key, '');
  assert.equal(sanitized.translation.openai_api_key, '');
  assert.equal(sanitized.llm.api_key, '');
  assert.equal(sanitized.llm.providers?.openai?.api_key, '');
  assert.equal(sanitized.ocr.baidu_api_key, '');
  assert.equal(sanitized.ocr.baidu_secret_key, '');
  assert.equal(sanitized.speech.groq_api_key, '');
  assert.equal(sanitized.speech.openai_api_key, '');
  assert.equal(sanitized.tts.openai_api_key, '');
  assert.equal(sanitized.plugin_configs?.custom_ext?.api_key, '');
  assert.equal(sanitized.plugin_configs?.custom_ext?.access_token, '');
  assert.equal(sanitized.plugin_configs?.custom_ext?.endpoint, 'https://example.com/api');
  assert.equal(redactedCount, 11);

  // Original remains intact
  assert.equal(original.translation.deepl_api_key, 'deepl-key-xyz:fx');
  assert.equal(original.llm.api_key, 'sk-llm-primary');
});

test('serializeSettingsBackup redacts secrets by default and preserves non-secret profile fields', () => {
  const original = makeSampleSettings();
  const presets = [{ id: 'ja-pl', label: 'Japanese → PL', from: 'ja', to: 'pl' }];
  const res = serializeSettingsBackup(original, {
    languagePresets: presets,
    exportedAt: '2026-11-18T12:00:00.000Z',
  });

  assert.equal(res.redactedSecrets, true);
  assert.equal(res.redactedCount, 11);
  assert.equal(res.backup.app, 'visiglot');
  assert.equal(res.backup.schemaVersion, SETTINGS_BACKUP_SCHEMA_VERSION);
  assert.equal(res.backup.settings.subtitles.custom_prompt, 'Translate Xianxia faithfully.');
  assert.equal(res.backup.settings.ocr.text_clean?.custom_rules.length, 1);
  assert.deepEqual(res.backup.languagePresets, presets);
});

test('parseAndMergeSettingsBackup merges profile and preserves local secrets when importing redacted backup', () => {
  const localCurrent = makeSampleSettings();
  const incomingSource = makeSampleSettings();
  incomingSource.subtitles.default_chunk_size = 120;
  incomingSource.subtitles.custom_prompt = 'Updated prompt from desktop';
  incomingSource.ui.global_hotkey = 'Control+Shift+O';
  incomingSource.ocr.text_clean!.custom_rules.push({
    id: 'r2',
    name: 'Remove quotes',
    pattern: '"',
    replacement: '',
    enabled: true,
  });

  const exported = serializeSettingsBackup(incomingSource, {
    includeSecrets: false,
    languagePresets: [{ id: 'zh-en', label: 'ZH → EN', from: 'zh', to: 'en' }],
  });

  const restored = parseAndMergeSettingsBackup(exported.json, localCurrent);

  assert.equal(restored.wasRedacted, true);
  assert.equal(restored.settings.subtitles.default_chunk_size, 120);
  assert.equal(restored.settings.subtitles.custom_prompt, 'Updated prompt from desktop');
  assert.equal(restored.settings.ui.global_hotkey, 'Control+Shift+O');
  assert.equal(restored.settings.ocr.text_clean?.custom_rules.length, 2);
  assert.deepEqual(restored.settings.extra_models_dirs, ['D:/Extra/Models']);
  assert.equal(restored.settings.huggingface_cache_dir, 'F:/Cache/huggingface/hub');
  assert.deepEqual(restored.languagePresets, [{ id: 'zh-en', label: 'ZH → EN', from: 'zh', to: 'en' }]);

  // Local secrets are preserved because backup was redacted
  assert.equal(restored.settings.translation.deepl_api_key, 'deepl-key-xyz:fx');
  assert.equal(restored.settings.llm.api_key, 'sk-llm-primary');
  assert.equal(restored.settings.speech.groq_api_key, 'gsk_secret_groq');
  assert.equal(restored.preservedSecretsCount, 11);
});

test('parseAndMergeSettingsBackup overwrites secrets when backup includes explicit keys', () => {
  const localCurrent = makeSampleSettings();
  const incomingSource = makeSampleSettings();
  incomingSource.translation.deepl_api_key = 'new-deepl-key';
  incomingSource.llm.api_key = 'sk-new-llm-key';

  const exported = serializeSettingsBackup(incomingSource, { includeSecrets: true });
  const restored = parseAndMergeSettingsBackup(exported.json, localCurrent);

  assert.equal(restored.wasRedacted, false);
  assert.equal(restored.settings.translation.deepl_api_key, 'new-deepl-key');
  assert.equal(restored.settings.llm.api_key, 'sk-new-llm-key');
  assert.equal(restored.preservedSecretsCount, 0);
});

test('parseAndMergeSettingsBackup rejects malformed JSON and unrecognized payloads', () => {
  const current = makeSampleSettings();
  assert.throws(() => parseAndMergeSettingsBackup('{bad json', current), /INVALID_JSON/);
  assert.throws(() => parseAndMergeSettingsBackup('[]', current), /INVALID_BACKUP_FORMAT/);
  assert.throws(() => parseAndMergeSettingsBackup('{"foo": 123}', current), /UNRECOGNIZED_BACKUP_PAYLOAD/);
});

test('schema v2 backup serializes and restores gameProfiles, translationMemory, and history (stripping thumbnails)', () => {
  const current = makeSampleSettings();
  const res = serializeSettingsBackup(current, {
    gameProfiles: [
      {
        id: 'prof-1',
        name: 'Elden Ring',
        sourceLang: 'en',
        targetLang: 'pl',
        ocrEngine: 'windows_ocr',
        translationProvider: 'DeepL',
        roiMode: 'saved',
        gameMode: true,
        gameHudMode: 'inplace',
        glossaryEnabled: true,
        updatedAt: 1700000000000,
      },
    ],
    translationMemory: [
      {
        key: 'en|pl|deepl|no-gloss::hello',
        contextKey: 'en|pl|deepl|no-gloss',
        sourceText: 'Hello',
        normalizedSource: 'hello',
        translatedText: 'Cześć',
        provider: 'DeepL',
        sourceLang: 'en',
        targetLang: 'pl',
        hits: 3,
        updatedAt: 1700000000000,
      },
    ],
    history: [
      {
        id: 'h1',
        timestamp: '2026-11-20 12:00:00',
        type: 'ocr',
        source_text: 'Sword',
        translated_text: 'Miecz',
        provider: 'DeepL',
        source_lang: 'en',
        target_lang: 'pl',
        thumbnail_base64: 'data:image/jpeg;base64,AAA',
      },
    ],
  });

  assert.equal(res.backup.schemaVersion, 2);
  assert.equal(res.backup.gameProfiles?.length, 1);
  assert.equal(res.backup.translationMemory?.length, 1);
  assert.equal(res.backup.history?.length, 1);
  assert.equal(res.backup.history?.[0].thumbnail_base64, undefined);

  const restored = parseAndMergeSettingsBackup(res.json, current);
  assert.equal(restored.schemaVersion, 2);
  assert.equal(restored.gameProfiles?.[0].name, 'Elden Ring');
  assert.equal(restored.translationMemory?.[0].translatedText, 'Cześć');
  assert.equal(restored.history?.[0].translated_text, 'Miecz');
});

test('parseAndMergeSettingsBackup remains 100% backwards-compatible with v1 backups', () => {
  const current = makeSampleSettings();
  const v1Payload = JSON.stringify({
    app: 'visiglot',
    schemaVersion: 1,
    exportedAt: '2026-01-01T00:00:00.000Z',
    redactedSecrets: true,
    settings: {
      subtitles: { default_chunk_size: 64 },
    },
  });
  const restored = parseAndMergeSettingsBackup(v1Payload, current);
  assert.equal(restored.schemaVersion, 1);
  assert.equal(restored.settings.subtitles.default_chunk_size, 64);
  assert.equal(restored.gameProfiles, undefined);
  assert.equal(restored.translationMemory, undefined);
  assert.equal(restored.history, undefined);
});

test('redactSettingsSecrets and parseAndMergeSettingsBackup cover all 9 core secret fields including tts.gemini_api_key', () => {
  const local = makeSampleSettings();
  (local.tts as unknown as Record<string, unknown>).gemini_api_key = 'gm-tts-secret-key';

  const { sanitized, redactedCount } = redactSettingsSecrets(local);
  assert.equal((sanitized.tts as unknown as Record<string, unknown>).gemini_api_key, '');
  assert.equal(redactedCount, 12);

  const exported = serializeSettingsBackup(local, { includeSecrets: false });
  const restored = parseAndMergeSettingsBackup(exported.json, local);
  assert.equal(restored.preservedSecretsCount, 12);
  assert.equal((restored.settings.tts as unknown as Record<string, unknown>).gemini_api_key, 'gm-tts-secret-key');
});

test('schema v2 backup ignores malformed gameProfiles and translationMemory entries', () => {
  const current = makeSampleSettings();
  const rawPayload = JSON.stringify({
    app: 'visiglot',
    schemaVersion: 2,
    exportedAt: '2026-12-01T00:00:00.000Z',
    redactedSecrets: true,
    settings: { subtitles: { default_chunk_size: 50 } },
    gameProfiles: [
      { id: '', name: 'Missing ID' },
      { id: 'ok-1', name: 'Valid Game' },
    ],
    translationMemory: [
      { key: 'only-key' },
      {
        key: 'en|pl::hi',
        contextKey: 'en|pl',
        sourceText: 'Hi',
        normalizedSource: 'hi',
        translatedText: 'Cześć',
      },
    ],
  });

  const restored = parseAndMergeSettingsBackup(rawPayload, current);
  assert.equal(restored.gameProfiles?.length, 1);
  assert.equal(restored.gameProfiles?.[0].id, 'ok-1');
  assert.equal(restored.gameProfiles?.[0].name, 'Valid Game');
  assert.equal(restored.translationMemory?.length, 1);
  assert.equal(restored.translationMemory?.[0].translatedText, 'Cześć');
});

