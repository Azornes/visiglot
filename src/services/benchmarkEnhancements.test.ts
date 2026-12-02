import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyEngineAvailabilityStatus,
  computeMeasurementFreshness,
  computeMultiRunStats,
  estimateEngineCost,
  formatUsdEstimate,
  isFreeOrOfflineEngine,
  selectQuickSmokeOcrScenes,
  selectQuickSmokeTranslatorSamples,
  summarizeEngineAvailability,
} from './benchmarkEnhancements.ts';
import {
  ALL_VISUAL_BENCHMARK_SCENES,
  TRANSLATION_BENCHMARK_CORPUS,
} from './benchmarkEngine.ts';

test('estimateEngineCost computes realistic zero vs paid API estimates', () => {
  const freeOffline = estimateEngineCost({
    engineId: 'pp_ocrv6:medium',
    kind: 'ocr',
    qualityScore: 86,
    category: 'offline',
  });
  assert.equal(freeOffline.isFree, true);
  assert.equal(freeOffline.usdPerHourLiveHud, 0);
  assert.equal(freeOffline.valueScore, 86);

  const deepL = estimateEngineCost({
    engineId: 'DeepL',
    kind: 'translator',
    qualityScore: 95,
    category: 'api_key',
  });
  assert.equal(deepL.isFree, false);
  assert.equal(deepL.usdPer1MChars, 25);
  assert.ok(deepL.usdPerHourLiveHud > 0.25 && deepL.usdPerHourLiveHud < 0.35);
  assert.ok(deepL.usdPerSrtFile > 1.0 && deepL.usdPerSrtFile < 1.25);
  assert.ok(deepL.valueScore < 95 && deepL.valueScore > 60);

  const gemini = estimateEngineCost({
    engineId: 'gemini',
    kind: 'translator',
    qualityScore: 94,
    category: 'llm',
  });
  assert.equal(gemini.tier, 'paid_llm');
  assert.ok(gemini.usdPerSrtFile < 0.05);
  assert.ok(gemini.valueScore > deepL.valueScore);
});

test('isFreeOrOfflineEngine and formatUsdEstimate behave deterministically', () => {
  assert.equal(isFreeOrOfflineEngine('opus_mt', 'translator', 'offline'), true);
  assert.equal(isFreeOrOfflineEngine('hy_mt3', 'translator', 'llm'), true);
  assert.equal(isFreeOrOfflineEngine('GoogleFree', 'translator', 'web_free'), true);
  assert.equal(isFreeOrOfflineEngine('DeepL', 'translator', 'api_key'), false);
  assert.equal(isFreeOrOfflineEngine('google_vision_ocr', 'ocr', 'api_key'), false);

  assert.equal(formatUsdEstimate(0, 'Free'), 'Free');
  assert.equal(formatUsdEstimate(0.002), '<$0.01');
  assert.equal(formatUsdEstimate(0.045), '$0.045');
  assert.equal(formatUsdEstimate(1.125), '$1.13');
});

test('classifyEngineAvailabilityStatus separates needs_api_key from blocked_upstream', () => {
  assert.equal(
    classifyEngineAvailabilityStatus({
      tested: false,
      failedOnUserPc: true,
      pendingReason: '[DeepL] DeepL API Key is not configured in Settings',
      category: 'api_key',
    }),
    'needs_api_key'
  );
  assert.equal(
    classifyEngineAvailabilityStatus({
      tested: false,
      failedOnUserPc: true,
      pendingReason: 'Missing access_key or token in config',
      category: 'api_key',
    }),
    'needs_api_key'
  );
  assert.equal(
    classifyEngineAvailabilityStatus({
      tested: false,
      failedOnUserPc: true,
      pendingReason: 'reCAPTCHA token missing from proxy response',
      category: 'web_free',
    }),
    'blocked_upstream'
  );
  assert.equal(
    classifyEngineAvailabilityStatus({
      tested: false,
      failedOnUserPc: true,
      pendingReason: 'Reverso API zwróciło status HTTP 403: Just a moment... Cloudflare',
      category: 'web_free',
    }),
    'blocked_upstream'
  );
  assert.equal(
    classifyEngineAvailabilityStatus({
      tested: false,
      failedOnUserPc: true,
      pendingReason: 'Naver Papago wyłączył publiczny web endpoint (HTTP 404)',
      category: 'web_free',
    }),
    'blocked_upstream'
  );
  assert.equal(
    classifyEngineAvailabilityStatus({
      tested: false,
      failedOnUserPc: false,
      category: 'offline',
    }),
    'pending_untested'
  );

  const summary = summarizeEngineAvailability(
    [
      { tested: true, category: 'offline' },
      { tested: false, failedOnUserPc: true, pendingReason: 'Brak klucza API', category: 'api_key' },
      { tested: false, failedOnUserPc: false, category: 'offline' },
    ],
    [
      { tested: true, category: 'web_free' },
      { tested: false, failedOnUserPc: true, pendingReason: 'HTTP 429 rate limit', category: 'web_free' },
      { tested: false, failedOnUserPc: true, pendingReason: 'API key missing', category: 'api_key' },
    ]
  );
  assert.deepEqual(summary, {
    ocrTested: 1,
    ocrNeedsKey: 1,
    ocrBlocked: 0,
    ocrUntested: 1,
    trTested: 1,
    trNeedsKey: 1,
    trBlocked: 1,
    trUntested: 0,
    totalNeedsKey: 2,
    totalBlocked: 1,
    totalPending: 1,
  });
});

test('computeMultiRunStats computes median, IQR and stability tier', () => {
  const steady = computeMultiRunStats([410, 420, 430]);
  assert.equal(steady.runs, 3);
  assert.equal(steady.median, 420);
  assert.equal(steady.p25, 415);
  assert.equal(steady.p75, 425);
  assert.equal(steady.iqr, 10);
  assert.equal(steady.stabilityTier, 'rock_solid');

  const noisy = computeMultiRunStats([120, 400, 1100]);
  assert.equal(noisy.median, 400);
  assert.equal(noisy.stabilityTier, 'noisy');
});

test('computeMeasurementFreshness classifies fresh, aging, stale, unknown', () => {
  const now = Date.parse('2026-11-18T12:00:00Z');
  assert.equal(computeMeasurementFreshness('2026-11-15T12:00:00Z', now).status, 'fresh');
  assert.equal(computeMeasurementFreshness('2026-10-28T12:00:00Z', now).status, 'aging');
  assert.equal(computeMeasurementFreshness('2026-09-01T12:00:00Z', now).status, 'stale');
  assert.equal(computeMeasurementFreshness(undefined, now).status, 'unknown');
});

test('selectQuickSmoke subsets return compact diverse scenes and samples', () => {
  const scenes = selectQuickSmokeOcrScenes(ALL_VISUAL_BENCHMARK_SCENES, 3);
  assert.equal(scenes.length, 3);
  assert.equal(new Set(scenes.map((s) => s.id)).size, 3);
  assert.ok(scenes.every((s) => !s.isEmptyFrame && s.blocks.length > 0));

  const samples = selectQuickSmokeTranslatorSamples(TRANSLATION_BENCHMARK_CORPUS, 4);
  assert.equal(samples.length, 4);
  assert.equal(new Set(samples.map((s) => s.id)).size, 4);
});
