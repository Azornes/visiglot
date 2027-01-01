import assert from 'node:assert/strict';
import test from 'node:test';
import type { VoiceShowcaseSample } from '../types/index.ts';
import {
  buildNestedShowcaseSections,
  buildShowcaseMatrix,
  defaultSortDirForKey,
  filterShowcaseSamples,
  formatCompactLearningRate,
  formatDatasetSummary,
  formatSampleRateKhz,
  formatShortTimestamp,
  formatTrainDuration,
  getAvailableShowcaseLanguages,
  getAvailableShowcaseSentences,
  getAvailableShowcaseStages,
  getAvailableShowcaseVoices,
  groupShowcaseSamples,
  isShowcaseStageSupported,
  resolveShowcaseStage,
  sortNestedShowcaseGroups,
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

test('sorts showcase groups by size, date, WER, and SPK_SIM with nulls last', () => {
  const rows: VoiceShowcaseSample[] = [
    {
      id: 'big',
      modelKey: 'drama-3',
      mode: 'lora',
      stage: 'smoke',
      label: 'Drama',
      audioPath: '/a/d.wav',
      text: 'x',
      language: 'pl',
      werPct: 0.0,
      spkSimPct: 72.8,
      createdAtMs: 2000,
    },
    {
      id: 'small',
      modelKey: 'zonos3-mini',
      mode: 'lora',
      stage: 'smoke',
      label: 'Zonos',
      audioPath: '/a/z.wav',
      text: 'x',
      language: 'pl',
      werPct: 11.1,
      spkSimPct: 74.1,
      createdAtMs: 5000,
    },
    {
      id: 'unscored',
      modelKey: 'irodori-tts-v5',
      mode: 'lora',
      stage: 'smoke',
      label: 'Irodori',
      audioPath: '/a/i.wav',
      text: 'x',
      language: 'ja',
      createdAtMs: 1000,
    },
  ];
  const meta: Record<string, { diskGb: number | null; vramGb: number | null }> = {
    'drama-3': { diskGb: 17.05, vramGb: 16 },
    'zonos3-mini': { diskGb: 1.16, vramGb: 3.5 },
    'irodori-tts-v5': { diskGb: null, vramGb: 12 },
  };
  const nested = buildNestedShowcaseSections(rows, 'model', {
    getModelLabel: (k) => k,
  });

  assert.equal(defaultSortDirForKey('spk'), 'desc');
  assert.equal(defaultSortDirForKey('wer'), 'asc');
  assert.equal(defaultSortDirForKey('date'), 'desc');
  assert.ok(formatShortTimestamp(1798754820000).length > 5);

  const bySizeAsc = sortNestedShowcaseGroups(nested, 'model-size', 'asc', (k) => meta[k]);
  assert.deepEqual(
    bySizeAsc.map((g) => g.key),
    ['zonos3-mini', 'irodori-tts-v5', 'drama-3']
  );

  const byDateDesc = sortNestedShowcaseGroups(nested, 'date', 'desc', (k) => meta[k]);
  assert.deepEqual(
    byDateDesc.map((g) => g.key),
    ['zonos3-mini', 'drama-3', 'irodori-tts-v5']
  );

  const byWerAsc = sortNestedShowcaseGroups(nested, 'wer', 'asc', (k) => meta[k]);
  assert.deepEqual(
    byWerAsc.map((g) => g.key),
    ['drama-3', 'zonos3-mini', 'irodori-tts-v5']
  );

  const bySpkDesc = sortNestedShowcaseGroups(nested, 'spk', 'desc', (k) => meta[k]);
  assert.deepEqual(
    bySpkDesc.map((g) => g.key),
    ['zonos3-mini', 'drama-3', 'irodori-tts-v5']
  );
});

test('builds Model x Stage matrix with WER delta and sentence filter', () => {
  const rows: VoiceShowcaseSample[] = [
    {
      id: 'cv3-zs',
      modelKey: 'cosyvoice3',
      mode: 'clone',
      stage: 'zero-shot',
      label: 'Klon PL',
      audioPath: '/a/zs.wav',
      text: 'Wieczorem...',
      language: 'pl',
      sentenceId: 'pl-s1',
      sentenceLabel: 'PL S1 · proste',
      werPct: 100.0,
    },
    {
      id: 'cv3-full',
      modelKey: 'cosyvoice3',
      mode: 'lora',
      stage: 'full',
      label: 'LoRA 1.21h',
      audioPath: '/a/full.wav',
      text: 'Wieczorem...',
      language: 'pl',
      sentenceId: 'pl-s1',
      sentenceLabel: 'PL S1 · proste',
      werPct: 11.1,
    },
    {
      id: 'cv3-en',
      modelKey: 'cosyvoice3',
      mode: 'clone',
      stage: 'zero-shot',
      label: 'Klon EN',
      audioPath: '/a/en.wav',
      text: 'In the evening...',
      language: 'en',
      sentenceId: 'en-s1',
      sentenceLabel: 'EN · proste',
      werPct: 0.0,
    },
  ];

  assert.deepEqual(
    getAvailableShowcaseSentences(rows).map((s) => s.key),
    ['pl-s1', 'en-s1']
  );

  const matrix = buildShowcaseMatrix(rows, 'wer', 'asc', {
    getModelLabel: (k) => (k === 'cosyvoice3' ? 'CosyVoice 3' : k),
    sentenceFilter: 'pl-s1',
  });
  assert.deepEqual(matrix.stages, ['zero-shot', 'full']);
  assert.equal(matrix.rows.length, 1);
  assert.equal(matrix.rows[0].modelLabel, 'CosyVoice 3');
  assert.equal(matrix.rows[0].werDeltaPp, -88.9);
  assert.equal(matrix.rows[0].cells.full.length, 1);

  const bySentenceFilter = filterShowcaseSamples(rows, { sentenceId: 'en-s1' });
  assert.deepEqual(
    bySentenceFilter.map((s) => s.id),
    ['cv3-en']
  );

  const matrixDelta = buildShowcaseMatrix(
    [
      ...rows,
      {
        id: 'cb-zs',
        modelKey: 'chatterbox',
        mode: 'clone',
        stage: 'zero-shot',
        label: 'cb zs',
        audioPath: '/a/cbz.wav',
        text: 'Wieczorem...',
        language: 'pl',
        sentenceId: 'pl-s1',
        werPct: 77.8,
      },
      {
        id: 'cb-p',
        modelKey: 'chatterbox',
        mode: 'lora',
        stage: 'pilot',
        label: 'cb p',
        audioPath: '/a/cbp.wav',
        text: 'Wieczorem...',
        language: 'pl',
        sentenceId: 'pl-s1',
        werPct: 44.4,
      },
    ],
    'delta',
    'asc',
    { getModelLabel: (k) => k, sentenceFilter: 'pl-s1' }
  );
  assert.deepEqual(
    matrixDelta.rows.map((r) => r.modelKey),
    ['cosyvoice3', 'chatterbox']
  );

  // Regression guard: F5-TTS (EN zero-shot 0%, PL zero-shot 111.1%, PL LoRA 111.1%)
  // must report 0.0 pp, NOT +111.1 pp from cross-language comparison.
  const crossLang = buildShowcaseMatrix(
    [
      {
        id: 'f5-en-zs',
        modelKey: 'f5-tts',
        mode: 'clone',
        stage: 'zero-shot',
        label: 'Klon EN',
        audioPath: '/a/f5e.wav',
        text: 'In the evening...',
        language: 'en',
        sentenceId: 'en-s1',
        werPct: 0.0,
      },
      {
        id: 'f5-pl-zs',
        modelKey: 'f5-tts',
        mode: 'clone',
        stage: 'zero-shot',
        label: 'Klon PL',
        audioPath: '/a/f5p.wav',
        text: 'Wieczorem...',
        language: 'pl',
        sentenceId: 'pl-s1',
        werPct: 111.1,
      },
      {
        id: 'f5-pl-lora',
        modelKey: 'f5-tts',
        mode: 'lora',
        stage: 'smoke',
        label: 'LoRA PL',
        audioPath: '/a/f5l.wav',
        text: 'Wieczorem...',
        language: 'pl',
        sentenceId: 'pl-s1',
        werPct: 111.1,
      },
    ],
    'default',
    'asc'
  );
  assert.equal(crossLang.rows[0].werDeltaPp, 0.0);
});

test('distinguishes unsupported stages from supported-but-unrendered stages', () => {
  const cloneOnlyModel = {
    supportsNativeVoice: false,
    supportsZeroShotClone: true,
    supportsLora: true,
  };
  assert.equal(isShowcaseStageSupported('native', cloneOnlyModel), false);
  assert.equal(isShowcaseStageSupported('native', cloneOnlyModel, true), true);
  assert.equal(isShowcaseStageSupported('zero-shot', cloneOnlyModel), true);
  assert.equal(isShowcaseStageSupported('pilot', cloneOnlyModel), true);

  const presetOnlyModel = {
    supportsNativeVoice: true,
    supportsZeroShotClone: false,
    supportsLora: false,
  };
  assert.equal(isShowcaseStageSupported('native', presetOnlyModel), true);
  assert.equal(isShowcaseStageSupported('zero-shot', presetOnlyModel), false);
  assert.equal(isShowcaseStageSupported('smoke', presetOnlyModel), false);
  assert.equal(isShowcaseStageSupported('full', presetOnlyModel), false);

  assert.equal(isShowcaseStageSupported('native', undefined), true);
});
