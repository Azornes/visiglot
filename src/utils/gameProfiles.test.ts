import test from 'node:test';
import assert from 'node:assert/strict';
import type { AppSettings } from '../types/index.ts';
import {
  BUILTIN_GAME_PROFILES,
  createProfileFromSettings,
  applyProfileToSettings,
  upsertGameProfile,
  deleteGameProfile,
} from './gameProfiles.ts';

function createMockSettings(): AppSettings {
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
      last_ocr_area_mode: 'saved',
      last_ocr_x: 120,
      last_ocr_y: 680,
      last_ocr_x2: 1180,
      last_ocr_y2: 860,
      tesseract_exe_path: '',
      capture2text_exe_path: '',
      baidu_app_id: '',
      baidu_api_key: '',
      baidu_secret_key: '',
      google_vision_creds_path: '',
    },
    translation: {
      active_provider: 'DeepL',
      source_language: 'ja',
      target_language: 'pl',
      google_api_key: '',
      deepl_api_key: '',
      openai_api_key: '',
      openai_model: 'gpt-4o-mini',
      llm_provider: 'OpenAI',
      llm_base_url: '',
      llm_api_key: '',
      llm_model: '',
      llm_temperature: 0.2,
      custom_ai_prompt: '',
      results_to_clipboard: false,
      game_mode: true,
      game_hud_mode: 'inplace',
      glossary_enabled: true,
      glossary_entries: [
        { id: 'g1', source: 'Senpai', target: 'Senpai', enabled: true },
      ],
    },
    subtitles: {
      batch_size: 20,
      max_chars_per_line: 42,
      preserve_ass_tags: true,
    },
    ui: {
      theme: 'dark',
      auto_update_check: false,
      compact_mode: false,
      language: 'en',
      hotkey_capture: 'Ctrl+Shift+T',
    },
  };
}

test('createProfileFromSettings captures ROI bounds, engines, langs, and optional glossary snapshot', () => {
  const settings = createMockSettings();
  const profile = createProfileFromSettings('Persona 5 Royal', settings, {
    includeGlossarySnapshot: true,
  });

  assert.equal(profile.name, 'Persona 5 Royal');
  assert.equal(profile.sourceLang, 'ja');
  assert.equal(profile.targetLang, 'pl');
  assert.equal(profile.ocrEngine, 'windows_ocr');
  assert.equal(profile.translationProvider, 'DeepL');
  assert.equal(profile.roiMode, 'saved');
  assert.deepEqual(profile.roiBounds, { x: 120, y: 680, x2: 1180, y2: 860 });
  assert.equal(profile.glossarySnapshot?.length, 1);
});

test('applyProfileToSettings updates settings immutably without losing unrelated fields', () => {
  const settings = createMockSettings();
  const donghua = BUILTIN_GAME_PROFILES.find((p) => p.id === 'builtin-donghua-zh-pl');
  assert.ok(donghua);

  const next = applyProfileToSettings(settings, {
    ...donghua,
    roiBounds: { x: 10, y: 20, x2: 400, y2: 140 },
  });

  assert.equal(next.translation.source_language, 'zh');
  assert.equal(next.translation.target_language, 'pl');
  assert.equal(next.ocr.active_engine, 'pp_ocrv6');
  assert.equal(next.ocr.last_ocr_x, 10);
  assert.equal(next.ocr.last_ocr_y2, 140);
  // Original settings unchanged
  assert.equal(settings.translation.source_language, 'ja');
  assert.equal(settings.ocr.last_ocr_x, 120);
});

test('upsertGameProfile updates matching profile names case-insensitively and deleteGameProfile removes by id', () => {
  const settings = createMockSettings();
  const first = createProfileFromSettings('Baldur Gate 3', settings, { id: 'p-bg3' });
  const list1 = upsertGameProfile(BUILTIN_GAME_PROFILES, first);
  assert.equal(list1.length, BUILTIN_GAME_PROFILES.length + 1);

  const updated = createProfileFromSettings('baldur gate 3', {
    ...settings,
    translation: { ...settings.translation, source_language: 'en' },
  });
  const list2 = upsertGameProfile(list1, updated);
  assert.equal(list2.length, list1.length);
  const found = list2.find((p) => p.id === 'p-bg3');
  assert.ok(found);
  assert.equal(found.sourceLang, 'en');

  const afterDelete = deleteGameProfile(list2, 'p-bg3');
  assert.equal(afterDelete.length, BUILTIN_GAME_PROFILES.length);
});
