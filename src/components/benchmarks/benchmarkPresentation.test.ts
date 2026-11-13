import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampSplitPercent,
  computeActiveVsRecommendedDelta,
  formatAccuracyVerdict,
  formatGhostingVerdict,
  formatSpeedVerdict,
  resolveCanonicalActiveOcrId,
  resolveCanonicalActiveTranslatorId,
  resolveDefaultComparedIds,
  splitEnginesByTested,
} from './benchmarkPresentation.ts';

test('resolveDefaultComparedIds backfills up to 3 tested engines when default selection has 0 or 1 match', () => {
  const ranked = ['GoogleFree', 'BingFree', 'Lingva', 'MyMemory'];
  assert.deepEqual(resolveDefaultComparedIds(ranked, ['GoogleFree', 'DeepL'], 3), [
    'GoogleFree',
    'BingFree',
    'Lingva',
  ]);

  assert.deepEqual(resolveDefaultComparedIds(ranked, ['DeepL'], 3), [
    'GoogleFree',
    'BingFree',
    'Lingva',
  ]);

  // Respects user explicit multi-selection when >= 2 tested engines are chosen
  assert.deepEqual(resolveDefaultComparedIds(ranked, ['BingFree', 'MyMemory'], 3), [
    'BingFree',
    'MyMemory',
  ]);
});

test('computeActiveVsRecommendedDelta computes accurate score and speed differences', () => {
  const delta = computeActiveVsRecommendedDelta({
    activeOcrId: 'tesseract',
    activeTranslatorId: 'BingFree',
    ocrRanked: [
      { id: 'windows_ocr', taskScore: 92, latencyMs: 65 },
      { id: 'tesseract', taskScore: 78, latencyMs: 145 },
    ],
    translatorRanked: [
      { id: 'GoogleFree', taskScore: 90, latencyMs: 85 },
      { id: 'BingFree', taskScore: 84, latencyMs: 125 },
    ],
  });

  assert.ok(delta);
  assert.equal(delta.isAlreadyOptimal, false);
  assert.equal(delta.recommendedCombinedScore, 91);
  assert.equal(delta.activeCombinedScore, 81);
  assert.equal(delta.scoreDelta, 10);
  assert.equal(delta.recommendedTotalLatencyMs, 150);
  assert.equal(delta.activeTotalLatencyMs, 270);
  assert.equal(delta.latencyDeltaMs, -120);
});

test('computeActiveVsRecommendedDelta marks optimal when active matches #1 and handles untested active', () => {
  const optimal = computeActiveVsRecommendedDelta({
    activeOcrId: 'pp_ocrv6:small',
    activeTranslatorId: 'GoogleFree',
    ocrRanked: [{ id: 'pp_ocrv6:small', taskScore: 94, latencyMs: 55 }],
    translatorRanked: [{ id: 'GoogleFree', taskScore: 90, latencyMs: 80 }],
  });
  assert.equal(optimal?.isAlreadyOptimal, true);
  assert.equal(optimal?.scoreDelta, 0);

  const untested = computeActiveVsRecommendedDelta({
    activeOcrId: 'mirage_ocr',
    activeTranslatorId: 'GoogleFree',
    ocrRanked: [{ id: 'windows_ocr', taskScore: 90, latencyMs: 70 }],
    translatorRanked: [{ id: 'GoogleFree', taskScore: 90, latencyMs: 80 }],
  });
  assert.equal(untested?.activeOcrTested, false);
  assert.equal(untested?.activeTranslatorTested, true);
  assert.equal(untested?.scoreDelta, null);
});

test('canonical engine IDs, verdicts, split clamp, and partition helpers behave predictably', () => {
  assert.equal(resolveCanonicalActiveOcrId('pp_ocrv6', 'medium'), 'pp_ocrv6:medium');
  assert.equal(resolveCanonicalActiveOcrId(undefined, undefined), 'windows_ocr');
  assert.equal(resolveCanonicalActiveTranslatorId('dynamic:DeepL'), 'DeepL');

  assert.equal(formatSpeedVerdict(95).tier, 'instant');
  assert.equal(formatSpeedVerdict(310).tier, 'fast');
  assert.equal(formatSpeedVerdict(900).tier, 'medium');
  assert.equal(formatSpeedVerdict(2100).tier, 'slow');
  assert.equal(formatSpeedVerdict(null).tier, 'unknown');

  assert.equal(formatAccuracyVerdict(91).tier, 'high');
  assert.equal(formatAccuracyVerdict(78).tier, 'good');
  assert.equal(formatAccuracyVerdict(60).tier, 'fair');
  assert.equal(formatAccuracyVerdict(40).tier, 'low');

  assert.equal(formatGhostingVerdict(1.2).tier, 'clean');
  assert.equal(formatGhostingVerdict(5.0).tier, 'slight');
  assert.equal(formatGhostingVerdict(12.4).tier, 'bleed');

  assert.equal(clampSplitPercent(-10), 5);
  assert.equal(clampSplitPercent(120), 95);
  assert.equal(clampSplitPercent(Number.NaN), 50);

  const split = splitEnginesByTested([
    { id: 'a', tested: true },
    { id: 'b', tested: false },
    { id: 'c', tested: true },
  ]);
  assert.equal(split.tested.length, 2);
  assert.equal(split.pending.length, 1);
});
