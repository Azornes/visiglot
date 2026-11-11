import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCer,
  computeWer,
  computeBoundingBoxIoU,
  computeRectOverflowPct,
  computeChrfScore,
  evaluateTranslationSample,
  evaluateOverlayAndGhosting,
  getTopEnginesForUseCase,
  runLocalBenchmarkSuite,
  OCR_ENGINE_BENCHMARKS,
  TRANSLATOR_ENGINE_BENCHMARKS,
  VISUAL_BENCHMARK_SCENES,
  TRANSLATION_BENCHMARK_CORPUS,
} from './benchmarkEngine.ts';

test('benchmarkEngine mathematical metrics (CER, WER, IoU, Overflow, chrF)', () => {
  // CER & WER
  assert.equal(computeCer('WISHLIST ON STEAM', 'WISHLIST ON STEAM'), 0);
  assert.equal(computeWer('WISHLIST ON STEAM', 'WISHLIST ON STEAM'), 0);
  assert.ok(computeCer('W1SHL1ST ON STEAM', 'WISHLIST ON STEAM') > 0);
  assert.ok(computeCer('W1SHL1ST ON STEAM', 'WISHLIST ON STEAM') < 25);

  // Bounding Box IoU
  const boxA = { x: 100, y: 100, w: 200, h: 40 };
  assert.equal(computeBoundingBoxIoU(boxA, boxA), 100);
  const clippedBox = { x: 100, y: 100, w: 180, h: 36 };
  const iou = computeBoundingBoxIoU(boxA, clippedBox);
  assert.ok(iou > 75 && iou < 95, `Expected IoU between 75 and 95, got ${iou}`);

  // Overflow percentage
  const safe = { x: 90, y: 90, w: 220, h: 60 };
  assert.equal(computeRectOverflowPct(boxA, safe), 0);
  const overflowing = { x: 90, y: 90, w: 440, h: 60 };
  assert.equal(computeRectOverflowPct(overflowing, safe), 50);

  // chrF score
  assert.equal(computeChrfScore('LISTA ŻYCZEŃ STEAM', 'LISTA ŻYCZEŃ STEAM'), 100);
  const partialChrf = computeChrfScore('LISTA ŻYCZEŃ NA STEAM', 'LISTA ŻYCZEŃ STEAM');
  assert.ok(partialChrf > 70, `Expected high chrF for near-synonym, got ${partialChrf}`);
});

test('evaluateOverlayAndGhosting differentiates high-precision ONNX OCR vs legacy CLI OCR on 3D shadows', () => {
  const menuScene = VISUAL_BENCHMARK_SCENES[0];
  const ppEval = evaluateOverlayAndGhosting(menuScene, 'pp_ocrv6', 'DeepL', 0);
  const tessEval = evaluateOverlayAndGhosting(menuScene, 'tesseract', 'DeepL', 0);

  assert.ok(
    ppEval.avgBboxIoUPct > tessEval.avgBboxIoUPct,
    `PP-OCRv6 IoU (${ppEval.avgBboxIoUPct}) should exceed Tesseract IoU (${tessEval.avgBboxIoUPct})`
  );
  assert.ok(
    ppEval.avgGhostingBleedPct < tessEval.avgGhostingBleedPct,
    `PP-OCRv6 Ghosting (${ppEval.avgGhostingBleedPct}%) should be lower than Tesseract Ghosting (${tessEval.avgGhostingBleedPct}%)`
  );
  assert.ok(
    ppEval.overallVisualScore > tessEval.overallVisualScore,
    `PP-OCRv6 visual score (${ppEval.overallVisualScore}) should beat Tesseract (${tessEval.overallVisualScore})`
  );

  // Verbose LLM translation should have lower typography score on compact buttons than concise DeepL
  const verboseEval = evaluateOverlayAndGhosting(menuScene, 'pp_ocrv6', 'CustomLLM', 0);
  assert.ok(
    ppEval.avgTypographyScore >= verboseEval.avgTypographyScore,
    `Concise DeepL typography score (${ppEval.avgTypographyScore}) should be >= verbose LLM (${verboseEval.avgTypographyScore})`
  );
});

test('evaluateTranslationSample scores domain terminology, ASS tags, and HUD fit', () => {
  const assSample = TRANSLATION_BENCHMARK_CORPUS.find((s) => s.id === 'smp_subtitles_ass_tags')!;
  const goodEval = evaluateTranslationSample(assSample.engineOutputs.DeepL, assSample, 'DeepL');
  assert.equal(goodEval.tagPreservationPct, 100);
  assert.equal(goodEval.termHitRatePct, 100);
  assert.ok(goodEval.compositeScore > 75);

  const brokenTagEval = evaluateTranslationSample(
    'Przestań gadać bzdury! Wchodzimy w pułapkę!',
    assSample,
    'broken'
  );
  assert.equal(brokenTagEval.tagPreservationPct, 0);
  assert.ok(brokenTagEval.compositeScore < goodEval.compositeScore);
});

test('getTopEnginesForUseCase and runLocalBenchmarkSuite return valid rankings and metrics', () => {
  assert.ok(OCR_ENGINE_BENCHMARKS.length >= 10);
  assert.ok(TRANSLATOR_ENGINE_BENCHMARKS.length >= 20);

  const mangaRanking = getTopEnginesForUseCase('manga_ja');
  assert.equal(mangaRanking.translatorRanked[0].engine.id, 'papago');

  const xianxiaRanking = getTopEnginesForUseCase('manhua_zh');
  assert.equal(xianxiaRanking.translatorRanked[0].engine.id, 'transmart');

  const offlineRanking = getTopEnginesForUseCase('offline_privacy');
  assert.ok(offlineRanking.ocrRanked.every((r) => r.engine.category === 'offline'));

  const summary = runLocalBenchmarkSuite('DeepL');
  assert.ok(summary.totalScenesEvaluated >= VISUAL_BENCHMARK_SCENES.length * OCR_ENGINE_BENCHMARKS.length);
  assert.ok(summary.totalCorpusSamplesEvaluated > 0);
  assert.ok(summary.engineSceneScores.pp_ocrv6.visualScore > 80);
});
