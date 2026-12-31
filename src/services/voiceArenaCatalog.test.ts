import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { VoiceTrainingEngineDescriptor } from '../types';
import {
  buildVoiceArenaExportJson,
  buildVoiceArenaModels,
  evaluateModeCompatibility,
  filterVoiceArenaModels,
  type CatalogModelLite,
} from './voiceArenaCatalog.ts';

const MOCK_TRAINING_ENGINES: VoiceTrainingEngineDescriptor[] = [
  {
    id: 'voxcpm2',
    label: 'VoxCPM 2 (LoRA, PL, 16->48 kHz)',
    category: 'tts',
    license: 'Apache-2.0',
    sampleRate: 16000,
    scriptFilename: 'train_voxcpm_finetune.py',
    runtimeLoraSupported: true,
    runtimeLoraPrefix: 'voxcpm2',
    mergeLoraFamily: 'voxcpm2',
    commercialSafe: true,
    status: 'ready',
    minVramGb: 12,
    repoUrl: 'https://github.com/OpenBMB/VoxCPM',
    supportsPolishNative: true,
    supportsInAppInstall: true,
    recommendedLoraScale: 0.75,
    recommendedLearningRate: 1e-4,
  },
  {
    id: 'fish-drama3',
    label: 'Fish Audio Drama 3 (Tower LoRA, 44.1 kHz)',
    category: 'tts',
    license: 'Fish Audio Community v1.0 (<$500k/yr, no API)',
    sampleRate: 44100,
    scriptFilename: 'train.py',
    runtimeLoraSupported: true,
    runtimeLoraPrefix: 'fish_drama3',
    commercialSafe: false,
    status: 'experimental',
    minVramGb: 24,
    repoUrl: 'https://github.com/fishaudio/fish-speech',
    supportsPolishNative: true,
    supportsInAppInstall: false,
    recommendedLoraScale: 1.0,
    recommendedLearningRate: 1e-4,
  },
  {
    id: 'chatterbox',
    label: 'Chatterbox (Low-VRAM LoRA)',
    category: 'tts',
    license: 'MIT',
    sampleRate: 16000,
    scriptFilename: 'train.py',
    runtimeLoraSupported: false,
    commercialSafe: true,
    status: 'experimental',
    minVramGb: 8,
    repoUrl: 'https://github.com/gokhaneraslan/chatterbox-finetuning',
    supportsPolishNative: true,
    supportsInAppInstall: false,
    recommendedLoraScale: 1.0,
    recommendedLearningRate: 1e-4,
  },
  {
    id: 'qwen3-asr',
    label: 'Qwen3-ASR (PEFT LoRA, PL, 16 kHz)',
    category: 'asr',
    license: 'Apache-2.0',
    sampleRate: 16000,
    scriptFilename: 'train_qwen3_asr_lora.py',
    runtimeLoraSupported: true,
    runtimeLoraPrefix: 'qwen3_asr',
    commercialSafe: true,
    status: 'experimental',
    minVramGb: 12,
    repoUrl: 'https://github.com/QwenLM/Qwen3-ASR',
    supportsPolishNative: true,
    supportsInAppInstall: false,
  },
];

const MOCK_CATALOG: CatalogModelLite[] = [
  {
    value: 'openbmb/VoxCPM2',
    label: 'VoxCPM 2 — 48 kHz',
    license: 'Apache-2.0',
    estimatedVramGb: 6,
    estimatedSizeBytes: 5_000_000_000,
    backend: 'voxcpm',
    languages: ['pl', 'en'],
  },
  {
    value: 'drama-3',
    label: 'Fish Audio Drama 3 — 44.1 kHz',
    license: 'Fish Audio Community License (<$500k/yr)',
    estimatedVramGb: 16,
    estimatedSizeBytes: 17_050_000_000,
    backend: 'audiocpp',
    languages: ['pl', 'en'],
  },
  {
    value: 'chatterbox',
    label: 'Chatterbox Multilingual',
    license: 'MIT',
    estimatedVramGb: 4,
    estimatedSizeBytes: 2_090_000_000,
    backend: 'audiocpp',
    languages: ['pl', 'en'],
  },
  {
    value: 'kokoro-82m-multilingual',
    label: 'Kokoro 82M',
    license: 'Apache-2.0',
    estimatedVramGb: 1.5,
    estimatedSizeBytes: 930_000_000,
    backend: 'audiocpp',
    languages: ['en', 'es'],
  },
  {
    value: 'dbs-tiger-dnr',
    label: 'DBS Tiger DNR',
    license: 'Apache-2.0',
    backend: 'audiocpp',
  },
];

describe('voiceArenaCatalog', () => {
  it('merges training engines and catalog TTS entries without duplicates or utility models', () => {
    const models = buildVoiceArenaModels(MOCK_TRAINING_ENGINES, MOCK_CATALOG, ['drama-3', 'chatterbox']);
    assert.equal(models.filter((m) => m.key === 'openbmb/VoxCPM2').length, 1);
    assert.equal(models.filter((m) => m.key === 'drama-3').length, 1);
    assert.equal(models.some((m) => m.key === 'dbs-tiger-dnr'), false);

    const drama = models.find((m) => m.key === 'drama-3')!;
    assert.equal(drama.installed, true);
    assert.equal(drama.supportsRuntimeLora, true);
    assert.equal(drama.loraPrefix, 'fish_drama3');
    assert.equal(drama.commercialSafe, false);
    assert.equal(drama.polishNative, true);

    const kokoro = models.find((m) => m.key === 'kokoro-82m-multilingual')!;
    assert.equal(kokoro.supportsZeroShotClone, false);
    assert.equal(kokoro.supportsNativeVoice, true);
    assert.equal(kokoro.polishNative, false);
    assert.equal(kokoro.commercialSafe, true);
  });

  it('evaluates compatibility accurately across native, upload, profile, and lora modes', () => {
    const models = buildVoiceArenaModels(MOCK_TRAINING_ENGINES, MOCK_CATALOG, ['drama-3']);
    const drama = models.find((m) => m.key === 'drama-3')!;
    const chatterbox = models.find((m) => m.key === 'chatterbox')!;
    const kokoro = models.find((m) => m.key === 'kokoro-82m-multilingual')!;
    const asr = models.find((m) => m.key === 'qwen3-asr')!;

    assert.deepEqual(
      evaluateModeCompatibility(drama, 'lora', { hasRefAudio: false, hasLoraPath: true, language: 'pl' }),
      { status: 'ready', reasonKey: 'ok' }
    );
    assert.deepEqual(
      evaluateModeCompatibility(chatterbox, 'lora', { hasRefAudio: false, hasLoraPath: true, language: 'pl' }),
      { status: 'unsupported', reasonKey: 'mergeOnlyLora' }
    );
    assert.deepEqual(
      evaluateModeCompatibility(kokoro, 'upload', { hasRefAudio: true, hasLoraPath: false, language: 'en' }),
      { status: 'unsupported', reasonKey: 'noZeroShotClone' }
    );
    assert.deepEqual(
      evaluateModeCompatibility(kokoro, 'native', { hasRefAudio: false, hasLoraPath: false, language: 'pl' }),
      { status: 'warn', reasonKey: 'nonPolishBase' }
    );
    assert.deepEqual(
      evaluateModeCompatibility(asr, 'native', { hasRefAudio: false, hasLoraPath: false, language: 'pl' }),
      { status: 'unsupported', reasonKey: 'nonTtsCategory' }
    );
    assert.deepEqual(
      evaluateModeCompatibility(drama, 'lora', { hasRefAudio: false, hasLoraPath: false, language: 'pl' }),
      { status: 'warn', reasonKey: 'missingLoraPath' }
    );
  });

  it('filters by category, license, Polish, runtime LoRA, clone, installed, and search', () => {
    const models = buildVoiceArenaModels(MOCK_TRAINING_ENGINES, MOCK_CATALOG, ['chatterbox']);
    assert.equal(
      filterVoiceArenaModels(models, {
        category: 'tts',
        search: '',
        commercialSafeOnly: true,
        polishOnly: true,
        runtimeLoraOnly: false,
        cloneOnly: false,
        installedOnly: false,
      }).length,
      2
    );
    assert.equal(
      filterVoiceArenaModels(models, {
        category: 'all',
        search: 'qwen',
        commercialSafeOnly: true,
        polishOnly: true,
        runtimeLoraOnly: true,
        cloneOnly: false,
        installedOnly: false,
      }).length,
      1
    );
    assert.equal(
      filterVoiceArenaModels(models, {
        category: 'tts',
        search: '',
        commercialSafeOnly: false,
        polishOnly: false,
        runtimeLoraOnly: false,
        cloneOnly: false,
        installedOnly: true,
      }).map((m) => m.key)[0],
      'chatterbox'
    );
  });

  it('exports strictly measured results with null placeholders for unrun models', () => {
    const models = buildVoiceArenaModels(MOCK_TRAINING_ENGINES, MOCK_CATALOG, ['drama-3']);
    const raw = buildVoiceArenaExportJson({
      mode: 'lora',
      language: 'pl',
      promptText: 'Test',
      referenceAudioPath: '',
      loraPath: 'D:/loras/drama3',
      loraScale: 1.0,
      seed: 42,
      verifyWithWhisper: true,
      measureSpeakerSimilarity: true,
      models,
      results: {
        'drama-3': {
          status: 'ok',
          mode: 'lora',
          wallMs: 1234,
          durationSec: 2.5,
          rtf: 0.49,
          snrDb: 28,
          acousticScore: 4.3,
          asrSimilarity: 0.94,
          werPct: 6,
          speakerSimilarityPct: 87.2,
        },
      },
      blindVotes: [],
    });
    const parsed = JSON.parse(raw);
    const dramaRow = parsed.models.find((m: { key: string }) => m.key === 'drama-3');
    const voxRow = parsed.models.find((m: { key: string }) => m.key === 'openbmb/VoxCPM2');
    assert.equal(dramaRow.speakerSimilarityPct, 87.2);
    assert.equal(dramaRow.werPct, 6);
    assert.equal(voxRow.status, 'not_run');
    assert.equal(voxRow.wallMs, null);
  });
});
