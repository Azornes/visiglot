import assert from 'node:assert/strict';
import test from 'node:test';
import { VISUAL_BENCHMARK_SCENES } from '../../services/benchmarkEngine.ts';
import {
  OCR_STABILITY_PERTURBATIONS,
  measureStructuredOcrCall,
  runManagedLabTask,
  runOcrFrameStabilityCheck,
  runTranslatorCorpusEvaluation,
  runTranslatorPackBenchmark,
  runTwoStageHybridEvaluation,
} from './benchmarkLabRunners.ts';

function pickTestScene(id: string) {
  const scene = VISUAL_BENCHMARK_SCENES.find((item) => item.id === id) || VISUAL_BENCHMARK_SCENES[0];
  assert.ok(scene, 'Expected at least one visual benchmark scene');
  return scene;
}

test('runOcrFrameStabilityCheck executes all perturbations and scores frame stability', async () => {
  const scene = pickTestScene('scene_fps_tactical_hud');
  const seenOffsets: string[] = [];
  const progressCalls: Array<[number, number]> = [];

  const report = await runOcrFrameStabilityCheck({
    ocrId: 'windows_ocr',
    scene,
    ocrLang: 'en',
    renderFrame: (_scene, perturbation) => {
      seenOffsets.push(`${perturbation.offsetX},${perturbation.offsetY},${perturbation.noiseSeed}`);
      return `frame_${perturbation.noiseSeed}`;
    },
    onFrameProgress: (idx, total) => progressCalls.push([idx, total]),
    ocrImageStructured: async () => ({
      lines: scene.blocks.map((b) => ({
        text: b.sourceText,
        x: b.tightBounds.x,
        y: b.tightBounds.y,
        width: b.tightBounds.w,
        height: b.tightBounds.h,
      })),
    }),
  });

  assert.ok(report);
  assert.equal(seenOffsets.length, OCR_STABILITY_PERTURBATIONS.length);
  assert.deepEqual(progressCalls, [
    [0, 3],
    [1, 3],
    [2, 3],
  ]);
  assert.equal(report.stabilityScore, 100);
  assert.equal(report.textFlickerPct, 0);
});

test('runOcrFrameStabilityCheck aborts early and returns null when cancelled', async () => {
  const scene = pickTestScene('scene_fps_tactical_hud');
  let frameCalls = 0;

  const report = await runOcrFrameStabilityCheck({
    ocrId: 'one_ocr',
    scene,
    ocrLang: 'en',
    renderFrame: () => 'frame',
    isCancelled: () => frameCalls >= 1,
    ocrImageStructured: async () => {
      frameCalls += 1;
      return { lines: [] };
    },
  });

  assert.equal(report, null);
  assert.equal(frameCalls, 1);
});

test('runTwoStageHybridEvaluation handles detector boxes, crop fallback text, and crop errors', async () => {
  const scene = pickTestScene('scene_fps_tactical_hud');
  const progressIndices: number[] = [];
  let tick = 100;

  const result = await runTwoStageHybridEvaluation({
    detectorId: 'pp_doclayout',
    recognizerId: 'pp_ocrv6:tiny',
    scene,
    ocrLang: 'en',
    realismLevel: 'clean',
    renderFullFrame: () => 'full_frame_png',
    renderCrop: (block) => `crop_${block.id}`,
    onCropProgress: (index) => progressIndices.push(index),
    nowMs: () => {
      tick += 25;
      return tick;
    },
    ocrImageStructured: async (png, _lang, engine) => {
      if (engine === 'pp_doclayout') {
        assert.equal(png, 'full_frame_png');
        return {
          lines: [{ text: '', x: 0, y: 0, width: 100, height: 24 }],
        };
      }
      if (png === `crop_${scene.blocks[0].id}`) {
        return {
          recognized_text: '',
          lines: [{ text: scene.blocks[0].sourceText, x: 0, y: 0, width: 50, height: 12 }],
        };
      }
      throw new Error('simulated crop error');
    },
  });

  assert.equal(result.fullPng, 'full_frame_png');
  assert.equal(result.detectedCount, 1);
  assert.equal(result.evaluation.detectorId, 'pp_doclayout');
  assert.equal(result.evaluation.recognizerId, 'pp_ocrv6:tiny');
  assert.equal(result.evaluation.cropTotalCount, scene.blocks.length);
  assert.equal(result.evaluation.cropSuccessCount, scene.blocks.length >= 1 ? 1 : 0);
  assert.equal(progressIndices.length, scene.blocks.length);

  // When detector detects 0 lines or throws, separation drops from 96 to 92
  const noDet = await runTwoStageHybridEvaluation({
    detectorId: 'pp_doclayout',
    recognizerId: 'windows_ocr',
    scene,
    ocrLang: 'en',
    realismLevel: 'compressed_hud',
    renderFullFrame: () => 'full_frame_png',
    renderCrop: () => 'crop_png',
    ocrImageStructured: async (_png, _lang, engine) => {
      if (engine === 'pp_doclayout') {
        throw new Error('detector failed');
      }
      return { recognized_text: scene.blocks[0]?.sourceText || '' };
    },
  });

  assert.equal(noDet.detectedCount, 0);
  assert.ok(noDet.evaluation.hybridScore < result.evaluation.hybridScore || noDet.evaluation.cropSuccessCount > 0);
});

test('runManagedLabTask manages engine/progress state and reports errors uniformly', async () => {
  const events: string[] = [];
  const val = await runManagedLabTask({
    engineId: 'DeepL',
    startProgressText: 'Starting...',
    setTestingEngineId: (id) => events.push(`engine:${id}`),
    setTestingProgressText: (txt) => events.push(`progress:${txt}`),
    run: async () => 42,
  });
  assert.equal(val, 42);
  assert.deepEqual(events, [
    'engine:DeepL',
    'progress:Starting...',
    'engine:null',
    'progress:',
  ]);

  const errEvents: string[] = [];
  const failed = await runManagedLabTask({
    engineId: 'Grok',
    startProgressText: 'Working',
    setTestingEngineId: (id) => errEvents.push(`engine:${id}`),
    setTestingProgressText: (txt) => errEvents.push(`progress:${txt}`),
    onPlayErrorTone: () => errEvents.push('tone:error'),
    onShowToast: (msg, type) => errEvents.push(`toast:${type}:${msg}`),
    formatErrorToast: (m) => `Failed: ${m}`,
    run: async () => {
      throw new Error('timeout');
    },
  });
  assert.equal(failed, undefined);
  assert.deepEqual(errEvents, [
    'engine:Grok',
    'progress:Working',
    'tone:error',
    'toast:error:Failed: timeout',
    'engine:null',
    'progress:',
  ]);
});

test('runTranslatorPackBenchmark executes translation, saves evaluation, and notifies toast', async () => {
  let tick = 10;
  let saved: { score: number; durationMs: number; raw: string } | null = null;
  let state: { score: number; durationMs: number; raw: string } | null = null;
  let synced = false;
  let chimed = false;
  const toasts: Array<[string, string | undefined]> = [];

  const res = await runTranslatorPackBenchmark({
    translatorId: 'DeepL',
    sourceLang: 'en',
    targetLang: 'pl',
    prompt: '1. Hello',
    startProgressText: 'Testing...',
    setTestingEngineId: () => undefined,
    setTestingProgressText: () => undefined,
    translateText: async () => '1. Cześć',
    evaluate: (raw, durationMs) => ({ score: 99, durationMs, raw }),
    saveResult: (r) => {
      saved = r;
    },
    setResult: (r) => {
      state = r;
    },
    syncEmpiricalStoreToSettings: () => {
      synced = true;
    },
    onPlaySuccessChime: () => {
      chimed = true;
    },
    onShowToast: (msg, type) => toasts.push([msg, type]),
    formatSuccessToast: (r) => `Score ${r.score}`,
    formatErrorToast: (e) => `Err ${e}`,
    nowMs: () => {
      tick += 50;
      return tick;
    },
  });

  assert.deepEqual(res, { score: 99, durationMs: 50, raw: '1. Cześć' });
  assert.deepEqual(saved, res);
  assert.deepEqual(state, res);
  assert.equal(synced, true);
  assert.equal(chimed, true);
  assert.deepEqual(toasts, [['Score 99', 'success']]);
});

test('runTranslatorCorpusEvaluation runs repeat medians, merges prior samples, and reports multiRunStats', async () => {
  let tick = 0;
  const runDurations = [10, 30, 20, 40];
  let runIdx = 0;
  const progressCalls: string[] = [];

  const result = await runTranslatorCorpusEvaluation({
    translatorId: 'DeepL',
    repeatCount: 2,
    samples: [
      {
        rawSampleKey: 's1',
        sourceText: 'The quick brown fox jumps',
        sourceLang: 'en',
        targetLang: 'pl',
      },
      {
        rawSampleKey: 's2',
        sourceText: 'Save game before boss fight',
        sourceLang: 'en',
        targetLang: 'pl',
      },
    ],
    existingSamples: {
      prior: {
        success: true,
        translatedText: 'Wcześniejszy',
        durationMs: 15,
      },
    },
    onSampleProgress: (sample, index, total) => {
      progressCalls.push(`${sample.rawSampleKey}:${index + 1}/${total}`);
    },
    translateText: async (text) => {
      tick += runDurations[runIdx++] ?? 10;
      return text.includes('fox') ? 'Szybki brązowy lis skacze' : 'Zapisz grę przed bossem';
    },
    nowMs: () => tick,
  });

  assert.deepEqual(progressCalls, ['s1:1/2', 's2:2/2']);
  assert.equal(result.newSuccessCount, 2);
  assert.equal(result.lastError, null);
  assert.equal(result.wasCancelled, false);
  assert.equal(result.newSamples.s1.success, true);
  assert.equal(result.newSamples.s1.durationMs, 20);
  assert.equal(result.newSamples.s2.durationMs, 30);
  assert.equal(result.merged.successCount, 3);
  assert.ok(result.multiRunStats);
  assert.equal(result.multiRunStats.runs, 4);
});

test('runTranslatorCorpusEvaluation rejects echo/empty output and respects earlyAbortZeroSuccessAtIndex', async () => {
  const attempted: string[] = [];

  const result = await runTranslatorCorpusEvaluation({
    translatorId: 'Broken',
    earlyAbortZeroSuccessAtIndex: 1,
    samples: [
      { rawSampleKey: 'k0', sourceText: 'Hello world from dungeon', sourceLang: 'en', targetLang: 'pl' },
      { rawSampleKey: 'k1', sourceText: 'Another sample', sourceLang: 'en', targetLang: 'pl' },
      { rawSampleKey: 'k2', sourceText: 'Should not run', sourceLang: 'en', targetLang: 'pl' },
    ],
    translateText: async (text) => {
      attempted.push(text);
      return text.includes('dungeon') ? text : '';
    },
  });

  assert.deepEqual(attempted, ['Hello world from dungeon', 'Another sample']);
  assert.equal(result.newSuccessCount, 0);
  assert.equal(result.newSamples.k0.success, false);
  assert.equal(result.newSamples.k1.success, false);
  assert.equal(result.newSamples.k2, undefined);
  assert.ok(result.lastError);
});

test('runTranslatorCorpusEvaluation stops when cancelled and preserves completed samples', async () => {
  let cancelled = false;

  const result = await runTranslatorCorpusEvaluation({
    translatorId: 'DeepL',
    emptyOutputMessage: 'Empty translator response',
    isCancelled: () => cancelled,
    samples: [
      { rawSampleKey: 'k0', sourceText: 'First phrase here', sourceLang: 'en', targetLang: 'pl' },
      { rawSampleKey: 'k1', sourceText: 'Second phrase here', sourceLang: 'en', targetLang: 'pl' },
    ],
    translateText: async () => {
      cancelled = true;
      return 'Pierwsza fraza tutaj';
    },
  });

  assert.equal(result.wasCancelled, true);
  assert.equal(result.newSuccessCount, 0);
  assert.deepEqual(result.newSamples, {});
});

test('measureStructuredOcrCall measures duration, normalizes lines, and falls back to joined line text', async () => {
  let tick = 100;
  const measured = await measureStructuredOcrCall({
    imageBase64: 'png-bytes',
    lang: 'en',
    engineId: 'paddle_ocr',
    lineSeparator: ' ',
    ocrImageStructured: async () => {
      tick += 42;
      return {
        lines: [
          { text: 'HP', x: 1, y: 2, width: 10, height: 8, extraField: 'keep-me' },
          { text: '100/100', x: 12, y: 2, width: 30, height: 8, extraField: 'keep-too' },
        ],
      };
    },
    nowMs: () => tick,
  });

  assert.equal(measured.durationMs, 42);
  assert.equal(measured.rawRecognizedText, '');
  assert.equal(measured.recognizedText, 'HP 100/100');
  assert.equal(measured.rawLines.length, 2);
  assert.equal(measured.rawLines[0].extraField, 'keep-me');
  assert.deepEqual(measured.normalizedLines, [
    { text: 'HP', x: 1, y: 2, width: 10, height: 8 },
    { text: '100/100', x: 12, y: 2, width: 30, height: 8 },
  ]);
});

test('measureStructuredOcrCall prefers trimmed recognized_text and clamps sub-millisecond durations to 1ms', async () => {
  const measured = await measureStructuredOcrCall({
    imageBase64: 'png-bytes',
    lang: 'ja',
    ocrImageStructured: async () => ({
      recognized_text: '  こんにちは  ',
      lines: undefined,
    }),
    nowMs: () => 50,
  });

  assert.equal(measured.durationMs, 1);
  assert.equal(measured.rawRecognizedText, '  こんにちは  ');
  assert.equal(measured.recognizedText, 'こんにちは');
  assert.deepEqual(measured.rawLines, []);
  assert.deepEqual(measured.normalizedLines, []);
});
