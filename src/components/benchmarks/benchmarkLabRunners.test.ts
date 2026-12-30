import assert from 'node:assert/strict';
import test from 'node:test';
import { VISUAL_BENCHMARK_SCENES } from '../../services/benchmarkEngine.ts';
import {
  OCR_STABILITY_PERTURBATIONS,
  mapRawOcrLines,
  measureStructuredOcrCall,
  runManagedLabTask,
  runOcrCorpusEvaluation,
  runOcrFrameStabilityCheck,
  runSequentialLabBenchmark,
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
    ocrId: 'windows_ocr',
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

  const rethrowEvents: string[] = [];
  await assert.rejects(
    runManagedLabTask({
      engineId: 'DeepL',
      setTestingEngineId: (id) => rethrowEvents.push(`engine:${id}`),
      setTestingProgressText: (txt) => rethrowEvents.push(`progress:${txt}`),
      onPlayErrorTone: () => rethrowEvents.push('tone:error'),
      run: async () => {
        throw new Error('fatal unhandled');
      },
    }),
    /fatal unhandled/
  );
  assert.deepEqual(rethrowEvents, ['engine:DeepL', 'engine:null', 'progress:']);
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

test('runSequentialLabBenchmark runs sequential trials with delays, progress updates, and persistence', async () => {
  const events: string[] = [];
  let tick = 100;
  const delays: number[] = [];
  let saved: { sum: number; elapsedMs: number } | null = null;
  let state: { sum: number; elapsedMs: number } | null = null;

  const res = await runSequentialLabBenchmark({
    engineId: 'DeepL',
    items: ['a', 'b', 'c'],
    startProgressText: 'Init...',
    setTestingEngineId: (id) => events.push(`engine:${id}`),
    setTestingProgressText: (txt) => events.push(`progress:${txt}`),
    formatItemProgress: (item, i, total) => `${item}:${i + 1}/${total}`,
    runItem: async (item, i) => {
      tick += 20;
      events.push(`run:${item}:${i}`);
      return (i + 1) * 10;
    },
    delayBetweenItemsMs: 150,
    waitMs: async (ms) => {
      delays.push(ms);
    },
    evaluate: (trials, elapsedMs) => ({
      sum: trials.reduce((acc, v) => acc + v, 0),
      elapsedMs,
    }),
    saveResult: (r) => {
      saved = r;
      events.push('save');
    },
    setResult: (r) => {
      state = r;
      events.push('set');
    },
    incrementCatalogRevision: () => events.push('catalog+1'),
    syncEmpiricalStoreToSettings: () => events.push('sync'),
    onPlaySuccessChime: () => events.push('chime'),
    onShowToast: (msg, type) => events.push(`toast:${type}:${msg}`),
    formatSuccessToast: (r) => ({ message: `Total ${r.sum}`, type: 'info' }),
    nowMs: () => tick,
  });

  assert.deepEqual(res, { sum: 60, elapsedMs: 60 });
  assert.deepEqual(saved, res);
  assert.deepEqual(state, res);
  assert.deepEqual(delays, [150, 150]);
  assert.deepEqual(events, [
    'engine:DeepL',
    'progress:Init...',
    'progress:a:1/3',
    'run:a:0',
    'progress:b:2/3',
    'run:b:1',
    'progress:c:3/3',
    'run:c:2',
    'save',
    'set',
    'catalog+1',
    'sync',
    'chime',
    'toast:info:Total 60',
    'engine:null',
    'progress:',
  ]);
});

test('runSequentialLabBenchmark forwards unhandled trial errors to formatErrorToast and resets state', async () => {
  const errEvents: string[] = [];
  const res = await runSequentialLabBenchmark({
    engineId: 'windows_ocr',
    items: [1, 2],
    setTestingEngineId: (id) => errEvents.push(`engine:${id}`),
    setTestingProgressText: (txt) => errEvents.push(`progress:${txt}`),
    runItem: async () => {
      throw new Error('capture failed');
    },
    evaluate: (trials) => trials,
    setResult: () => errEvents.push('unexpected-set'),
    onPlayErrorTone: () => errEvents.push('tone:error'),
    onError: (m) => errEvents.push(`log:${m}`),
    onShowToast: (msg, type) => errEvents.push(`toast:${type}:${msg}`),
    formatErrorToast: (m) => `Err:${m}`,
  });

  assert.equal(res, undefined);
  assert.deepEqual(errEvents, [
    'engine:windows_ocr',
    'tone:error',
    'log:capture failed',
    'toast:error:Err:capture failed',
    'engine:null',
    'progress:',
  ]);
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

test('mapRawOcrLines preserves geometry/color metadata and defaults words safely', () => {
  const mapped = mapRawOcrLines([
    {
      text: 'HP 100',
      x: 5,
      y: 10,
      width: 40,
      height: 16,
      inpaint_bounds: { x: 4, y: 9, w: 42, h: 18 },
      text_color: '#ffffff',
      bg_color: '#000000',
    },
  ]);

  assert.deepEqual(mapped, [
    {
      text: 'HP 100',
      x: 5,
      y: 10,
      width: 40,
      height: 16,
      inpaint_bounds: { x: 4, y: 9, w: 42, h: 18 },
      text_color: '#ffffff',
      bg_color: '#000000',
      words: [],
    },
  ]);
});

test('runOcrCorpusEvaluation aggregates repeat medians, merges prior scenes, and computes multiRunStats', async () => {
  const s1 = pickTestScene('scene_fps_tactical_hud');
  const s2 = pickTestScene('scene_dark_ui_cards');
  const durations = [20, 40, 60, 10, 30, 50];
  let durIdx = 0;
  let tick = 0;
  const progressLog: string[] = [];

  const result = await runOcrCorpusEvaluation({
    engineId: 'windows_ocr',
    scenes: [s1, s2],
    existingScenes: {
      prior_scene: {
        success: true,
        durationMs: 12,
        recognizedText: 'Prior',
        lines: [],
      },
    },
    realismLevel: 'clean',
    repeatCount: 3,
    renderSceneBase64: (sc) => `png_${sc.id}`,
    onSceneProgress: (sc, idx, total) => progressLog.push(`${sc.id}:${idx + 1}/${total}`),
    ocrImageStructured: async (png) => {
      tick += durations[durIdx++] ?? 15;
      return {
        recognized_text: png,
        lines: [{ text: png, x: 1, y: 2, width: 10, height: 10 }],
      };
    },
    nowMs: () => tick,
  });

  assert.deepEqual(progressLog, [`${s1.id}:1/2`, `${s2.id}:2/2`]);
  assert.equal(result.newSuccessCount, 2);
  assert.equal(result.lastError, null);
  assert.equal(result.wasCancelled, false);
  assert.deepEqual(result.warmLatencies, [40, 30]);
  assert.equal(result.mergedScenes.prior_scene.durationMs, 12);
  assert.equal(result.mergedScenes[s1.id].durationMs, 40);
  assert.equal(result.mergedScenes[s2.id].durationMs, 30);
  assert.ok(result.multiRunStats);
  assert.equal(result.multiRunStats.runs, 6);
});

test('runOcrCorpusEvaluation allows empty-frame scenes, reports pp_doclayout empty error, and honours early fatal abort', async () => {
  const s1 = pickTestScene('scene_fps_tactical_hud');
  const emptyScene = { ...s1, id: 'empty_frame_1', isEmptyFrame: true };

  const emptyRes = await runOcrCorpusEvaluation({
    engineId: 'windows_ocr',
    scenes: [emptyScene],
    realismLevel: 'clean',
    renderSceneBase64: () => 'png',
    ocrImageStructured: async () => ({ recognized_text: '', lines: [] }),
  });
  assert.equal(emptyRes.newSuccessCount, 1);
  assert.equal(emptyRes.mergedScenes.empty_frame_1.success, true);

  let secondCalled = false;
  const fatalRes = await runOcrCorpusEvaluation({
    engineId: 'pp_doclayout',
    scenes: [s1, { ...s1, id: 'scene_2' }],
    realismLevel: 'clean',
    allowEarlyFatalAbort: true,
    isFatalError: (msg) => msg.includes('PP-DocLayout-S'),
    renderSceneBase64: () => 'png',
    ocrImageStructured: async (png) => {
      if (png !== 'png') secondCalled = true;
      return { recognized_text: '', lines: [] };
    },
  });
  assert.equal(fatalRes.newSuccessCount, 0);
  assert.equal(fatalRes.lastError, 'PP-DocLayout-S detected no layout regions on this scene');
  assert.equal(fatalRes.mergedScenes[s1.id].success, false);
  assert.equal(fatalRes.mergedScenes.scene_2, undefined);
  assert.equal(secondCalled, false);
});

test('runOcrCorpusEvaluation aborts cleanly on cancellation', async () => {
  const s1 = pickTestScene('scene_fps_tactical_hud');
  const s2 = pickTestScene('scene_dark_ui_cards');
  let cancelled = false;

  const result = await runOcrCorpusEvaluation({
    engineId: 'windows_ocr',
    scenes: [s1, s2],
    realismLevel: 'clean',
    isCancelled: () => cancelled,
    renderSceneBase64: () => 'png',
    ocrImageStructured: async () => {
      cancelled = true;
      return { recognized_text: 'ok', lines: [{ text: 'ok', x: 0, y: 0, width: 5, height: 5 }] };
    },
  });

  assert.equal(result.wasCancelled, true);
  assert.equal(result.newSuccessCount, 0);
  assert.equal(result.mergedScenes[s1.id], undefined);
});
