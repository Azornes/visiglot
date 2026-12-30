import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeOcrSimilarityOverlap,
  buildOcrScoreAttribution,
  buildTranslatorScoreAttribution,
  classifyPendingActionBucket,
  computeHudFrameBudget,
  computeTailLatencyStability,
  extractCloneMatchEvidence,
  groupPendingEnginesByAction,
} from './benchmarkInsights.ts';
import {
  buildEngineDrilldownReport,
  buildHeadToHeadDiffReport,
  buildLanguageDomainHeatmap,
  OCR_ENGINE_BENCHMARKS,
  TRANSLATOR_ENGINE_BENCHMARKS,
  ensureMeasuredBenchmarkDataLoaded,
} from './benchmarkEngine.ts';

await ensureMeasuredBenchmarkDataLoaded();

test('computeTailLatencyStability classifies volatile, elevated, and stable tail latencies', () => {
  const volatile = computeTailLatencyStability(51, 2030);
  assert.equal(volatile.isTailUnstable, true);
  assert.equal(volatile.severity, 'volatile');
  assert.equal(volatile.tailRatio, 39.8);
  assert.match(volatile.label, /Niestabilny P95/i);

  const elevated = computeTailLatencyStability(120, 620);
  assert.equal(elevated.isTailUnstable, true);
  assert.equal(elevated.severity, 'elevated');

  const stable = computeTailLatencyStability(180, 310);
  assert.equal(stable.isTailUnstable, false);
  assert.equal(stable.severity, 'stable');
  assert.equal(stable.tailRatio, 1.7);
});

test('buildOcrScoreAttribution and buildTranslatorScoreAttribution explain formula and bottlenecks', () => {
  const ocrAttr = buildOcrScoreAttribution({
    overallScore: 84,
    syntheticScore: 86,
    realWorldScore: 91,
    realWorldTestedCount: 4,
    hasGeometryData: true,
    textAccuracy: 92,
    boundsIoU: 58,
    ghostingFree: 79,
    falsePositiveRatePct: 2,
    emptyFrameTestedCount: 3,
    emptyFrameCleanScore: 98,
    testedScenesCount: 12,
    totalScenesCount: 12,
    warmP50Ms: 140,
    p95LatencyMs: 260,
    pixelAuditScenesCount: 0,
  });
  assert.match(ocrAttr.formulaSummary, /55%×86 \+ 45%×91.*= 84 pkt/);
  assert.ok(ocrAttr.components.some((c) => c.label.includes('Audyt pikselowy')));
  assert.match(ocrAttr.bottleneckHint || '', /IoU 58%/);

  const trAttr = buildTranslatorScoreAttribution({
    overallScore: 76,
    supportedQualityScore: 89,
    avgSampleComposite: 88,
    testedCount: 18,
    totalCount: 24,
    speedScore: 82,
    warmP50Ms: 95,
    p95LatencyMs: 1100,
    reliabilityScore: 75,
    cloneOfEngineId: 'GoogleFree',
    cloneOverlapPct: 96,
  });
  assert.match(trAttr.formulaSummary, /= 76 pkt/);
  assert.match(trAttr.bottleneckHint || '', /89 pkt.*76/);
  assert.ok(trAttr.components.some((c) => c.value === '96%'));
});

test('analyzeOcrSimilarityOverlap flags >=92% identical OCR outputs while keeping canonical priority', () => {
  const scenesA = {
    scene_1: { success: true, recognizedText: 'Press SHIFT to sprint\nHP 120/120' },
    scene_2: { success: true, recognizedText: 'Legendary Sword of Dawn' },
    scene_3: { success: true, recognizedText: 'Inventory full (24/24)' },
    scene_4: { success: true, recognizedText: 'Quest completed: Shadow Valley' },
  };
  const scenesClone = {
    scene_1: { success: true, recognizedText: 'press shift to sprint\nhp 120/120' },
    scene_2: { success: true, recognizedText: 'Legendary Sword of Dawn' },
    scene_3: { success: true, recognizedText: 'Inventory full (24/24)' },
    scene_4: { success: true, recognizedText: 'Quest completed: Shadow Valley' },
  };
  const scenesDifferent = {
    scene_1: { success: true, recognizedText: 'Nacisnij aby biec' },
    scene_2: { success: true, recognizedText: 'Miecz Switu' },
    scene_3: { success: true, recognizedText: 'Brak miejsca w plecaku' },
    scene_4: { success: true, recognizedText: 'Zadanie ukonczone' },
  };

  const overlaps = analyzeOcrSimilarityOverlap([
    { id: 'custom_ocr_wrapper', tested: true, scenes: scenesClone },
    { id: 'pp_ocrv6:medium', tested: true, scenes: scenesA },
    { id: 'windows_ocr', tested: true, scenes: scenesDifferent },
  ]);

  assert.equal(overlaps['pp_ocrv6:medium'], undefined);
  assert.ok(overlaps['custom_ocr_wrapper']);
  assert.equal(overlaps['custom_ocr_wrapper'].similarToEngineId, 'pp_ocrv6:medium');
  assert.ok(overlaps['custom_ocr_wrapper'].similarityPct >= 95);
  assert.equal(overlaps['windows_ocr'], undefined);
});

test('extractCloneMatchEvidence produces ranked sample comparisons for identical outputs', () => {
  const evidence = extractCloneMatchEvidence({
    suspectSamples: {
      s1: { success: true, translatedText: 'Naciśnij SHIFT, aby biec' },
      s2: { success: true, translatedText: 'Krytyczne trafienie!' },
    },
    canonicalSamples: {
      s1: { success: true, translatedText: 'Naciśnij SHIFT, aby biec' },
      s2: { success: true, translatedText: 'Trafienie krytyczne!' },
    },
    corpusItems: [
      { rawSampleKey: 's1', id: 's1', sourceText: 'Press SHIFT to sprint' },
      { rawSampleKey: 's2', id: 's2', sourceText: 'Critical hit!' },
    ],
  });

  assert.equal(evidence.length, 2);
  assert.equal(evidence[0].sampleKey, 's1');
  assert.equal(evidence[0].exactMatch, true);
  assert.equal(evidence[0].similarityPct, 100);
});

test('classifyPendingActionBucket and groupPendingEnginesByAction sort pending engines into 3 buckets', () => {
  assert.equal(
    classifyPendingActionBucket({
      id: 'DemoWebSession',
      category: 'free',
      pendingReason: 'Zaloguj się w sesji WebView',
    }),
    'needs_web_session'
  );
  assert.equal(
    classifyPendingActionBucket({
      id: 'DeepL',
      category: 'api_key',
      pendingReason: 'Brak klucza API DeepL',
      errorCategory: 'missing_config',
    }),
    'needs_user_config'
  );
  assert.equal(
    classifyPendingActionBucket({
      id: 'Papago',
      category: 'free',
      pendingReason: 'Bramka Cloudflare / HTTP 403',
      errorCategory: 'waf_blocked',
    }),
    'upstream_blocked'
  );
  assert.equal(
    classifyPendingActionBucket({
      id: 'BingFree',
      pendingReason: 'HTTP 429 Too Many Requests',
    }),
    'upstream_blocked'
  );
  assert.equal(
    classifyPendingActionBucket({
      id: 'TurnstileSite',
      pendingReason: 'Turnstile challenge detected',
    }),
    'upstream_blocked'
  );
  assert.equal(
    classifyPendingActionBucket({
      id: 'CustomApi',
      pendingReason: 'HTTP 401 Unauthorized',
    }),
    'needs_user_config'
  );

  const grouped = groupPendingEnginesByAction([
    { id: 'DemoWebSession', pendingReason: 'Zaloguj w WebView' },
    { id: 'OpenAI', category: 'api_key', pendingReason: 'Brak API key', errorCategory: 'missing_config' },
    { id: 'SomeWafScraper', pendingReason: 'Cloudflare CAPTCHA', errorCategory: 'waf_blocked' },
  ]);
  assert.equal(grouped.needs_web_session.length, 1);
  assert.equal(grouped.needs_user_config.length, 1);
  assert.equal(grouped.upstream_blocked.length, 1);
});

test('computeHudFrameBudget calculates splits and tiers cleanly', () => {
  const smooth = computeHudFrameBudget({ ocrWarmMs: 120, translatorWarmMs: 80, coldStartMs: 1400 });
  assert.equal(smooth.totalWarmMs, 200);
  assert.equal(smooth.ocrSharePct, 60);
  assert.equal(smooth.translatorSharePct, 40);
  assert.equal(smooth.ocrSharePct + smooth.translatorSharePct, 100);
  assert.equal(smooth.tier, 'smooth_hud');

  const readable = computeHudFrameBudget({ ocrWarmMs: 420, translatorWarmMs: 380 });
  assert.equal(readable.tier, 'readable_hud');

  const slow = computeHudFrameBudget({ ocrWarmMs: 700, translatorWarmMs: 600 });
  assert.equal(slow.tier, 'slow_hud');
});

test('buildEngineDrilldownReport, buildLanguageDomainHeatmap, and buildHeadToHeadDiffReport return real data from measured store', () => {
  const testedTranslator = TRANSLATOR_ENGINE_BENCHMARKS.find((t) => t.tested && t.role !== 'dictionary');
  const testedOcr = OCR_ENGINE_BENCHMARKS.find((o) => o.tested && o.role !== 'layout_detector');
  assert.ok(testedTranslator, 'Expected at least one tested translator');
  assert.ok(testedOcr, 'Expected at least one tested OCR');

  const trDrill = buildEngineDrilldownReport('translator', testedTranslator.id);
  assert.ok(trDrill);
  assert.ok(trDrill.worstSamples.length > 0 && trDrill.worstSamples.length <= 3);
  assert.ok(trDrill.bestSamples.length > 0 && trDrill.bestSamples.length <= 2);
  if (trDrill.worstSamples.length >= 2) {
    assert.ok(trDrill.worstSamples[0].score <= trDrill.worstSamples[1].score);
  }

  const ocrDrill = buildEngineDrilldownReport('ocr', testedOcr.id);
  assert.ok(ocrDrill);
  assert.ok(ocrDrill.worstSamples.length > 0 && ocrDrill.worstSamples.length <= 3);

  const trHeatmap = buildLanguageDomainHeatmap('translator');
  assert.ok(trHeatmap.columns.length >= 6);
  assert.ok(trHeatmap.rows.length > 0);
  const firstEnCell = trHeatmap.rows[0].cells.en;
  assert.ok(firstEnCell);

  const ocrHeatmap = buildLanguageDomainHeatmap('ocr');
  assert.ok(ocrHeatmap.columns.length >= 5);
  assert.ok(ocrHeatmap.rows.length > 0);

  const twoTranslators = TRANSLATOR_ENGINE_BENCHMARKS.filter(
    (t) => t.tested && t.role !== 'dictionary'
  );
  if (twoTranslators.length >= 2) {
    const diff = buildHeadToHeadDiffReport(
      'translator',
      twoTranslators[0].id,
      twoTranslators[1].id
    );
    assert.ok(diff);
    assert.ok(diff.comparedCount > 0);
    assert.equal(diff.aWinsCount + diff.bWinsCount + diff.tiesCount, diff.comparedCount);
  }

  const twoOcrEngines = OCR_ENGINE_BENCHMARKS.filter(
    (o) => o.tested && o.role !== 'layout_detector'
  );
  if (twoOcrEngines.length >= 2) {
    const ocrDiff = buildHeadToHeadDiffReport(
      'ocr',
      twoOcrEngines[0].id,
      twoOcrEngines[1].id
    );
    assert.ok(ocrDiff);
    assert.equal(ocrDiff.type, 'ocr');
    assert.ok(ocrDiff.comparedCount > 0);
    assert.equal(ocrDiff.aWinsCount + ocrDiff.bWinsCount + ocrDiff.tiesCount, ocrDiff.comparedCount);
  }
});
