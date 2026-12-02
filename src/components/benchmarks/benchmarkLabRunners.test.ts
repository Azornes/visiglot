import assert from 'node:assert/strict';
import test from 'node:test';
import { VISUAL_BENCHMARK_SCENES } from '../../services/benchmarkEngine.ts';
import {
  OCR_STABILITY_PERTURBATIONS,
  runOcrFrameStabilityCheck,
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
