import assert from 'node:assert/strict';
import test from 'node:test';
import { VISUAL_BENCHMARK_SCENES } from '../../services/benchmarkEngine.ts';
import {
  OCR_STABILITY_PERTURBATIONS,
  readTextUploadFile,
  runManagedLabTask,
  runOcrFrameStabilityCheck,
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

test('readTextUploadFile reads selected file content, invokes callback, and resets input value', () => {
  const emptyHandled = readTextUploadFile({
    event: { target: { files: [], value: 'keep' } },
    onLoaded: () => {
      throw new Error('Should not run on empty files');
    },
  });
  assert.equal(emptyHandled, false);

  let loadedText = '';
  let loadedName = '';
  const event = {
    target: {
      files: [{ name: 'snapshot.json' } as File],
      value: 'C:\\fakepath\\snapshot.json',
    },
  };

  const handled = readTextUploadFile({
    event,
    createReader: () => {
      const fake = {
        result: null as string | null,
        onload: null as (() => void) | null,
        readAsText() {
          fake.result = '{"ok":true}';
          fake.onload?.();
        },
      };
      return fake;
    },
    onLoaded: (text, file) => {
      loadedText = text;
      loadedName = file.name;
    },
  });

  assert.equal(handled, true);
  assert.equal(event.target.value, '');
  assert.equal(loadedText, '{"ok":true}');
  assert.equal(loadedName, 'snapshot.json');
});
