import assert from 'node:assert/strict';
import test from 'node:test';
import type { VoiceShowcaseSample } from '../types/index.ts';
import {
  buildNestedShowcaseSections,
  filterShowcaseSamples,
  formatCompactLearningRate,
  formatDatasetSummary,
  formatSampleRateKhz,
  formatTrainDuration,
  getAvailableShowcaseLanguages,
  getAvailableShowcaseStages,
  getAvailableShowcaseVoices,
  groupShowcaseSamples,
  resolveShowcaseStage,
} from './voiceShowcaseGrouping.ts';

const SAMPLES: VoiceShowcaseSample[] = [
  {
    id: 'cv3-full-s2',
    modelKey: 'cosyvoice3',
    mode: 'lora',
    stage: 'full',
    label: 'LoRA 1.21h S2',
    audioPath: '/a/cv3_full_s2.wav',
    text: 'Czy w roku dwa tysiące dwudziestym szóstym...',
    language: 'pl',
    voiceGroup: 'lektor-pl',
    voiceName: 'Lektor PL',
    sentenceId: 'pl-s2',
    sentenceLabel: 'PL S2 · łamaniec',
    durationSec: 5.24,
    datasetHours: 1.21,
    trainClips: 533,
    trainSteps: 1066,
    epochs: 2,
    trainSec: 185.4,
    werPct: 43.8,
    cerPct: 26.5,
    spkSimPct: 78.0,
  },
  {
    id: 'cv3-native-fallback',
    modelKey: 'cosyvoice3',
    mode: 'native',
    label: 'Natywny',
    audioPath: '/a/cv3_native.wav',
    text: 'Wieczorem...',
    language: 'pl',
  },
  {
    id: 'q3-pilot-s1',
    modelKey: 'qwen3-tts-1.7b-base',
    mode: 'lora',
    stage: 'pilot',
    label: 'LoRA pilot S1',
    audioPath: '/a/q3_pilot_s1.wav',
    text: 'Wieczorem...',
    language: 'pl',
    voiceGroup: 'lektor-pl',
    voiceName: 'Lektor PL',
    sentenceId: 'pl-s1',
    sentenceLabel: 'PL S1 · proste',
    trainClips: 106,
    trainSteps: 212,
    learningRate: 2e-6,
    werPct: 11.1,
  },
  {
    id: 'cv3-smoke-s1',
    modelKey: 'cosyvoice3',
    mode: 'lora',
    label: 'LoRA smoke S1',
    audioPath: '/a/cv3_smoke_s1.wav',
    text: 'Wieczorem...',
    language: 'pl',
    trainClips: 20,
    trainSteps: 40,
    werPct: 111.1,
  },
];

test('infers stages cleanly for both v1 and v2 manifests', () => {
  assert.equal(resolveShowcaseStage(SAMPLES[0]), 'full');
  assert.equal(resolveShowcaseStage(SAMPLES[1]), 'native');
  assert.equal(resolveShowcaseStage(SAMPLES[2]), 'pilot');
  assert.equal(resolveShowcaseStage(SAMPLES[3]), 'smoke');

  assert.deepEqual(getAvailableShowcaseStages(SAMPLES), ['native', 'smoke', 'pilot', 'full']);
});

test('groups by model, voice, and sentence with progression ordering', () => {
  const byModel = groupShowcaseSamples(SAMPLES, 'model', {
    getModelLabel: (k) => (k === 'cosyvoice3' ? 'CosyVoice 3' : k),
  });
  assert.equal(byModel.length, 2);
  assert.equal(byModel[0].label, 'CosyVoice 3');
  assert.deepEqual(
    byModel[0].samples.map((s) => s.id),
    ['cv3-native-fallback', 'cv3-smoke-s1', 'cv3-full-s2']
  );

  const byVoice = groupShowcaseSamples(SAMPLES, 'voice', {
    fallbackNativeVoice: 'Głos natywny',
    fallbackClonedVoice: 'Klon',
  });
  assert.equal(byVoice[0].key, 'lektor-pl');
  assert.equal(byVoice[byVoice.length - 1].key, 'native');

  const bySentence = groupShowcaseSamples(SAMPLES, 'sentence');
  assert.equal(bySentence[0].key, 'pl-s1');
  assert.equal(bySentence[1].key, 'pl-s2');
});

test('filters by stage and voice group accurately', () => {
  const fullOnly = filterShowcaseSamples(SAMPLES, { stage: 'full' });
  assert.deepEqual(
    fullOnly.map((s) => s.id),
    ['cv3-full-s2']
  );
  const lektorPilot = filterShowcaseSamples(SAMPLES, {
    stage: 'pilot',
    voiceGroup: 'lektor-pl',
  });
  assert.deepEqual(
    lektorPilot.map((s) => s.id),
    ['q3-pilot-s1']
  );
});

test('formats learning rate, sample rate, dataset, and train duration cleanly', () => {
  assert.equal(formatCompactLearningRate(2e-6), '2e-6');
  assert.equal(formatCompactLearningRate(1e-4), '1e-4');
  assert.equal(formatCompactLearningRate(0.002), '0.002');
  assert.equal(formatSampleRateKhz(44100), '44.1 kHz');
  assert.equal(formatSampleRateKhz(24000), '24 kHz');
  assert.equal(formatDatasetSummary(SAMPLES[0]), '1.21 h · 533');
  assert.equal(formatTrainDuration(65.1), '65 s');
  assert.equal(formatTrainDuration(185.4), '3m 05s');
});

test('builds nested voice + language + LoRA track hierarchy and filters by language', () => {
  const mixed: VoiceShowcaseSample[] = [
    ...SAMPLES,
    {
      id: 'cv3-en-clone',
      modelKey: 'cosyvoice3',
      mode: 'clone',
      stage: 'zero-shot',
      label: 'Klon EN',
      audioPath: '/a/cv3_en_clone.wav',
      text: 'In the evening...',
      language: 'en',
      voiceGroup: 'lektor-pl',
      voiceName: 'Lektor PL',
    },
  ];

  assert.deepEqual(getAvailableShowcaseLanguages(mixed), ['PL', 'EN']);
  const voices = getAvailableShowcaseVoices(mixed, 'Natywny', 'Klon');
  assert.deepEqual(
    voices.map((v) => v.key),
    ['lektor-pl', 'cloned', 'native']
  );

  const enOnly = filterShowcaseSamples(mixed, { language: 'en' });
  assert.deepEqual(
    enOnly.map((s) => s.id),
    ['cv3-en-clone']
  );

  const nestedByModel = buildNestedShowcaseSections(mixed, 'model', {
    getModelLabel: (k) => k,
    fallbackNativeVoice: 'Natywny',
    fallbackClonedVoice: 'Klon',
  });
  const cv3 = nestedByModel.find((g) => g.key === 'cosyvoice3');
  assert.ok(cv3);
  assert.deepEqual(
    cv3.subgroups.map((sg) => `${sg.voiceKey}:${sg.language}`),
    ['lektor-pl:PL', 'lektor-pl:EN', 'cloned:PL', 'native:PL']
  );
  const lektorPl = cv3.subgroups[0];
  assert.deepEqual(
    lektorPl.buckets.map((b) => b.track),
    ['lora-full']
  );

  const nestedByLang = buildNestedShowcaseSections(mixed, 'language', {
    getModelLabel: (k) => k,
    fallbackNativeVoice: 'Natywny',
    fallbackClonedVoice: 'Klon',
  });
  assert.deepEqual(
    nestedByLang.map((g) => g.key),
    ['PL', 'EN']
  );
});
