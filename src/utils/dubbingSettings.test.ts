import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_TTS_SETTINGS, createDefaultAppSettings } from './settings.ts';
import {
  DEFAULT_RECOMMENDED_MAX_SPEEDUP,
  TTS_ENGINE_PRESETS,
  applyModelProfileToTtsSettings,
  applyQualityPresetToTtsSettings,
  applyTtsEnginePresetToTtsSettings,
  buildDubbingGenerationManifest,
  buildDubbingRowFingerprint,
  buildDubbingTtsOptions,
  buildForcedAlignRequest,
  createModelProfileFromTts,
  getActiveDubbingText,
  hasUpToDateDubbedAudio,
  isSpeedupAboveRecommended,
  resetActiveTtsBackendSettings,
  shouldAutoRepairDubbingEntry,
  validateDubbingGeneration,
  withDubbingManifest,
} from './dubbingSettings.ts';
import { insertSubtitleRow } from '../services/subtitleOperations.ts';
import type { SubtitleEntry } from '../types/index.ts';

function makeEntry(overrides: Partial<SubtitleEntry> = {}): SubtitleEntry {
  return {
    id: 'subtitle-1',
    index: 1,
    start_time: '00:00:01,000',
    end_time: '00:00:03,000',
    start_ms: 1000,
    end_ms: 3000,
    original_text: 'Hello world',
    translated_text: 'Witaj świecie',
    is_edited: false,
    is_translated: true,
    open_style: '',
    close_style: '',
    style_name: 'Default',
    ...overrides,
  };
}

test('applyQualityPresetToTtsSettings updates dots/voxcpm/fish/audiocpp parameters consistently', () => {
  const fast = applyQualityPresetToTtsSettings('fast', DEFAULT_TTS_SETTINGS);
  assert.equal(fast.quality_preset, 'fast');
  assert.equal(fast.dots_num_steps, 2);
  assert.equal(fast.fish_latency, 'balanced');
  assert.equal(fast.top_k, 20);

  const best = applyQualityPresetToTtsSettings('best', DEFAULT_TTS_SETTINGS);
  assert.equal(best.quality_preset, 'best');
  assert.equal(best.dots_num_steps, 8);
  assert.equal(best.voxcpm_inference_timesteps, 20);
  assert.equal(best.top_k, 40);
});

test('createModelProfileFromTts and applyModelProfileToTtsSettings round-trip settings cleanly', () => {
  const custom = {
    ...DEFAULT_TTS_SETTINGS,
    active_provider: 'voxcpm',
    model: 'openbmb/VoxCPM2',
    voice: 'Narrator',
    voxcpm_cfg_value: 2.3,
    voxcpm_denoise: true,
    use_torch_compile: true,
    top_k: 45,
  };
  const profile = createModelProfileFromTts('HQ Vox', custom);
  assert.equal(profile.backend, 'voxcpm');
  assert.equal(profile.name, 'HQ Vox');

  const restored = applyModelProfileToTtsSettings(profile, DEFAULT_TTS_SETTINGS);
  assert.equal(restored.active_provider, 'voxcpm');
  assert.equal(restored.voxcpm_cfg_value, 2.3);
  assert.equal(restored.voxcpm_denoise, true);
  assert.equal(restored.use_torch_compile, true);
  assert.equal(restored.top_k, 45);
});

test('buildDubbingTtsOptions and fingerprint detect setting or text mutations', () => {
  const settings = createDefaultAppSettings({
    tts: {
      ...DEFAULT_TTS_SETTINGS,
      active_provider: 'fish-speech',
      fish_chunk_length: 250,
      fish_extra_references: [{ audio_path: 'sample.wav', prompt_text: 'Sample' }],
    },
  });
  const entry = makeEntry();
  const opts = buildDubbingTtsOptions(settings.tts, entry, 'Polish', false);
  assert.equal(opts.chunkLength, 250);
  assert.equal(opts.extraReferences?.length, 1);

  const fp = buildDubbingRowFingerprint(entry, settings);
  const dubbedEntry = makeEntry({ audio_file: 'out.mp3', generation_fingerprint: fp });
  assert.equal(hasUpToDateDubbedAudio(dubbedEntry, settings), true);

  const modifiedEntry = makeEntry({
    ...dubbedEntry,
    translated_text: 'Zmieniony tekst',
  });
  assert.equal(hasUpToDateDubbedAudio(modifiedEntry, settings), false);
});

test('validateDubbingGeneration catches invalid engine, missing keys, and bad rows', () => {
  const settings = createDefaultAppSettings({
    tts: { ...DEFAULT_TTS_SETTINGS, active_provider: 'gemini-tts', gemini_api_key: '' },
  });
  const badRow = makeEntry({ original_text: '', translated_text: '', start_ms: 3000, end_ms: 1000 });
  const errors = validateDubbingGeneration([badRow], [1], settings);
  assert.ok(errors.some((e) => e.includes('empty text')));
  assert.ok(errors.some((e) => e.includes('invalid timestamps')));
  assert.ok(errors.some((e) => e.includes('API key')));
});

test('buildDubbingGenerationManifest omits secrets and shouldAutoRepairDubbingEntry flags issues', () => {
  const settings = createDefaultAppSettings({
    tts: {
      ...DEFAULT_TTS_SETTINGS,
      active_provider: 'gemini-tts',
      gemini_api_key: 'secret-never-export',
      style: 'dramatic narrator',
      pace: 'dynamic',
      accent: 'Polish',
    },
  });
  const entry = makeEntry({
    audio_file: 'clip.mp3',
    audio_duration: 1.5,
    audio_lufs: -16.0,
    audio_quality: 'warning',
  });
  const manifest = buildDubbingGenerationManifest(entry, settings, 'abcd1234');
  assert.equal(JSON.stringify(manifest).includes('secret-never-export'), false);
  assert.equal(manifest.speakerSettings.style, 'dramatic narrator');
  assert.equal(shouldAutoRepairDubbingEntry(entry), true);
  assert.equal(shouldAutoRepairDubbingEntry({ ...entry, audio_quality: 'good', verification_score: 0.92 }), false);
  assert.equal(
    shouldAutoRepairDubbingEntry({ ...entry, audio_quality: 'good', verification_score: 0.92, speaker_similarity: 0.42 }, 0.55),
    true
  );
  assert.equal(
    shouldAutoRepairDubbingEntry({ ...entry, audio_quality: 'good', verification_score: 0.92, speaker_similarity: 0.72 }, 0.55),
    false
  );
});

test('insertSubtitleRow inserts above and below with clean 1-based reindexing', () => {
  const initial = [makeEntry({ index: 1 }), makeEntry({ index: 2, start_ms: 3000, end_ms: 5000 })];
  const above = insertSubtitleRow(initial, 1, true, 'Kore');
  assert.equal(above.entries.length, 3);
  assert.equal(above.insertedIndex, 1);
  assert.equal(above.entries[2].index, 3);

  const below = insertSubtitleRow(initial, 1, false, 'Kore');
  assert.equal(below.insertedIndex, 2);
  assert.equal(below.entries[1].index, 2);
});

test('TTS_ENGINE_PRESETS and resetActiveTtsBackendSettings apply and reset backend defaults cleanly', () => {
  assert.ok(TTS_ENGINE_PRESETS.some((p) => p.value === 'audiocpp-native'));
  const base = createDefaultAppSettings();
  const audiocppPatch = applyTtsEnginePresetToTtsSettings('audiocpp-native');
  assert.equal(audiocppPatch.active_provider, 'audiocpp');
  assert.equal(audiocppPatch.prefer_audiocpp, true);

  const opts = buildDubbingTtsOptions({ ...base.tts, prefer_audiocpp: false }, makeEntry(), 'pl');
  assert.equal(opts.preferAudiocpp, false);

  const resetDots = resetActiveTtsBackendSettings({ ...base.tts, active_provider: 'dots-tts', dots_num_steps: 12 });
  assert.equal(resetDots.dots_num_steps, 4);
});

test('validateDubbingGeneration and fingerprint fall back to original_text when translated_text is whitespace', () => {
  const settings = createDefaultAppSettings({
    tts: { ...DEFAULT_TTS_SETTINGS, active_provider: 'audiocpp' },
  });
  const whitespaceTranslated = makeEntry({
    is_translated: true,
    translated_text: '   \n ',
    original_text: 'Fallback source text',
  });
  const untranslated = makeEntry({
    is_translated: false,
    translated_text: 'Ignored text',
    original_text: 'Fallback source text',
  });
  assert.deepEqual(validateDubbingGeneration([whitespaceTranslated], [1], settings), []);
  assert.equal(
    buildDubbingRowFingerprint(whitespaceTranslated, settings),
    buildDubbingRowFingerprint(untranslated, settings)
  );
});

test('getActiveDubbingText, withDubbingManifest, and buildForcedAlignRequest behave consistently', () => {
  assert.equal(getActiveDubbingText(makeEntry()), 'Witaj świecie');
  assert.equal(
    getActiveDubbingText(makeEntry({ is_translated: false, translated_text: 'Ignored' })),
    'Hello world'
  );
  assert.equal(
    getActiveDubbingText(makeEntry({ is_translated: true, translated_text: '   ' })),
    'Hello world'
  );

  const settings = createDefaultAppSettings({
    tts: { ...DEFAULT_TTS_SETTINGS, active_provider: 'audiocpp' },
    translation: { ...createDefaultAppSettings().translation, target_language: 'Polish' },
  });
  const withoutAudio = withDubbingManifest(makeEntry({ audio_file: null }), settings);
  assert.ok(withoutAudio.generation_fingerprint);
  assert.equal(withoutAudio.generation_manifest, null);

  const withAudio = withDubbingManifest(makeEntry({ audio_file: 'line1.wav' }), settings);
  assert.ok(withAudio.generation_fingerprint);
  assert.ok(withAudio.generation_manifest);

  const alignReq = buildForcedAlignRequest('line1.wav', 'Witaj świecie', settings);
  assert.equal(alignReq.audioPath, 'line1.wav');
  assert.equal(alignReq.text, 'Witaj świecie');
  assert.equal(alignReq.backend, settings.speech.aligner_backend || 'qwen3-forced-aligner');
  assert.equal(
    alignReq.language,
    settings.speech.forced_aligner_language || settings.translation.target_language || null
  );

  assert.equal(DEFAULT_RECOMMENDED_MAX_SPEEDUP, 1.8);
  assert.equal(isSpeedupAboveRecommended(1.75), false);
  assert.equal(isSpeedupAboveRecommended(1.8), false);
  assert.equal(isSpeedupAboveRecommended(1.85), true);
});
