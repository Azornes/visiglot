import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateHybridPipelineComboWithContext,
  evaluateRecommendedE2eCombo,
  getTopEnginesForUseCaseWithContext,
  runLocalBenchmarkSuiteWithContext,
  buildEngineDrilldownReportWithContext,
  buildLanguageDomainHeatmapWithContext,
  buildHeadToHeadDiffReportWithContext,
  type BenchmarkAnalyticsContext,
} from './benchmarkAnalytics.ts';
import type {
  OcrEngineBenchmarkProfile,
  TranslatorEngineBenchmarkProfile,
  TranslationBenchmarkSample,
  UserMeasuredBenchmarksStore,
  VisualOverlayEvaluation,
} from './benchmarkTypes.ts';
import { VISUAL_BENCHMARK_SCENES } from '../benchmarkCatalogData.ts';
import {
  CROSS_LANG_TRANSLATION_SAMPLES,
  EMPTY_FRAME_BENCHMARK_SCENES,
  REAL_WORLD_BENCHMARK_SCENES,
} from '../benchmarkCredibility.ts';
import { changeLanguage, DEFAULT_LOCALE } from '../../i18n/index.ts';

before(async () => {
  await changeLanguage('en');
});

after(async () => {
  await changeLanguage(DEFAULT_LOCALE);
});

function makeOcrProfile(
  overrides: Partial<OcrEngineBenchmarkProfile> & Pick<OcrEngineBenchmarkProfile, 'id'>
): OcrEngineBenchmarkProfile {
  return {
    name: overrides.id,
    category: 'offline',
    deviceBucket: 'cpu',
    badge: 'LOCAL',
    role: 'ocr',
    tested: true,
    avgLatencyMs: 200,
    p95LatencyMs: 260,
    p99LatencyMs: 280,
    warmP50Ms: 180,
    warmP95Ms: 240,
    coldStartMs: null,
    hasColdStartOutlier: false,
    vramOrDiskMb: 0,
    supportsWordBoxes: true,
    hasGeometryData: true,
    overallScore: 80,
    scores: {
      textAccuracy: 90,
      boundsIoU: 85,
      ghostingFree: 88,
      layoutFit: 84,
      cjkSupport: 80,
      darkUiSmallText: 82,
      stylizedShadowText: 78,
      speedScore: 80,
    },
    bboxProfile: {
      padX: 0,
      padY: 0,
      jitterPx: 1,
      baseCer: 0.1,
      cjkCer: 0.2,
      shadowCer: 0.22,
    },
    bestFor: ['HUD'],
    weaknesses: [],
    testedScenesCount: VISUAL_BENCHMARK_SCENES.length,
    totalScenesCount: VISUAL_BENCHMARK_SCENES.length,
    ...overrides,
  };
}

function makeTranslatorProfile(
  overrides: Partial<TranslatorEngineBenchmarkProfile> & Pick<TranslatorEngineBenchmarkProfile, 'id'>
): TranslatorEngineBenchmarkProfile {
  const baseScores = {
    contextualQuality: 85,
    domainTerminology: 82,
    hudLengthFit: 80,
    formattingPreservation: 95,
    asianLanguages: 78,
    europeanSlavicLanguages: 88,
    speedScore: 82,
    reliabilityScore: 95,
  };
  const useCases = {
    inplace_game_hud: 84,
    manga_ja: 78,
    manhua_zh: 75,
    manhwa_ko: 74,
    dark_ui_buttons: 82,
    ghosting_3d_shadows: 80,
    subtitles_srt_ass: 86,
    rpg_items_tech: 83,
    offline_privacy: 0,
    nordic_arabic_slavic: 85,
  };
  return {
    name: overrides.id,
    category: 'web_free',
    role: 'translator',
    badge: 'FREE',
    specialization: 'General',
    tested: true,
    avgLatencyMs: 250,
    p95LatencyMs: 350,
    p99LatencyMs: 380,
    warmP50Ms: 220,
    warmP95Ms: 310,
    coldStartMs: null,
    hasColdStartOutlier: false,
    avgLengthExpansionRatio: 1.05,
    overallScore: 82,
    supportedQualityScore: 84,
    scores: baseScores,
    useCaseScores: useCases,
    bestFor: ['General'],
    weaknesses: [],
    ...overrides,
  };
}

function makeStubOverlayEval(
  sceneId: string,
  ocrId: string,
  translatorId: string,
  score = 86,
  cerPct = 4
): VisualOverlayEvaluation {
  return {
    sceneId,
    ocrEngineId: ocrId,
    translatorEngineId: translatorId,
    hasRealOcrSceneData: true,
    hasRealOcrBoundingBoxes: true,
    hasRealTranslatorData: true,
    overallVisualScore: score,
    avgCerPct: cerPct,
    avgBboxIoUPct: 82,
    avgGhostingBleedPct: 3,
    avgSafeOverflowPct: 2,
    collisionCount: 0,
    separationScore: 95,
    overMergeCount: 0,
    avgTypographyScore: 88,
    avgInpaintingCleanliness: 94,
    estimatedTotalLatencyMs: 450,
    estimatedWarmTotalLatencyMs: 400,
    blocks: [],
  };
}

function makeSample(overrides: Partial<TranslationBenchmarkSample> = {}): TranslationBenchmarkSample {
  return {
    id: 'smp_en_hud',
    rawSampleKey: 'sample_en_hud',
    domain: 'inplace_game_hud',
    domainLabel: 'HUD',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: 'Do not open the gate',
    referenceTranslation: 'Nie otwieraj bramy',
    requiredTerms: ['bram'],
    maxHudLengthRatio: 1.4,
    engineOutputs: {
      GoogleFree: 'Nie otwieraj bramy',
      DeepL: 'Nie otwieraj tej bramy',
    },
    ...overrides,
  };
}

function makeContext(
  partial: Partial<BenchmarkAnalyticsContext> & { store?: UserMeasuredBenchmarksStore }
): BenchmarkAnalyticsContext {
  const store = partial.store ?? { translators: {}, ocr: {} };
  return {
    ocrBenchmarks: partial.ocrBenchmarks ?? [],
    translatorBenchmarks: partial.translatorBenchmarks ?? [],
    translationCorpus: partial.translationCorpus ?? [],
    getMergedStore: partial.getMergedStore ?? (() => store),
    rebuildCatalogs: partial.rebuildCatalogs ?? (() => {}),
    evaluateOverlayAndGhosting:
      partial.evaluateOverlayAndGhosting ??
      ((scene, ocrId, trId) => makeStubOverlayEval(scene.id, ocrId, trId)),
    findBestPlainTextAccuracy:
      partial.findBestPlainTextAccuracy ??
      ((gt, lines, full) => (full.includes(gt) || lines.some((l) => l.includes(gt)) ? 100 : 40)),
  };
}

test('evaluateHybridPipelineComboWithContext caps detector latency, falls back, and returns null when empty', () => {
  assert.equal(
    evaluateHybridPipelineComboWithContext(
      { ocrBenchmarks: [makeOcrProfile({ id: 'pp_doclayout', role: 'layout_detector', tested: true })] },
      'pp_doclayout',
      'manga_ja'
    ),
    null
  );

  const fallback = evaluateHybridPipelineComboWithContext(
    {
      ocrBenchmarks: [
        makeOcrProfile({ id: 'pp_doclayout', role: 'layout_detector', warmP50Ms: 500 }),
        makeOcrProfile({ id: 'rapid_ocr', warmP50Ms: 100, separationScore: 80, scores: { ...makeOcrProfile({ id: 'x' }).scores, boundsIoU: 80, ghostingFree: 85 } }),
      ],
    },
    'missing_engine',
    'manga_ja'
  );
  assert.ok(fallback);
  assert.equal(fallback.recognizerId, 'rapid_ocr');
  // Detector latency capped at 240ms -> round(240 * 0.35 + 100) = 184
  assert.equal(fallback.estimatedWarmMs, 184);
  assert.equal(fallback.projectedSeparationScore, 93);
  assert.equal(fallback.projectedBoundsIoU, 88);
  assert.equal(fallback.projectedGhostingFree, 90);
});

test('evaluateRecommendedE2eCombo models latency penalty and blends measured E2E + noisy resilience', () => {
  assert.equal(evaluateRecommendedE2eCombo([], [], { translators: {}, ocr: {} }), null);

  const fastOcr = makeOcrProfile({ id: 'ocr_fast', warmP50Ms: 200 });
  const slowTr = makeTranslatorProfile({ id: 'tr_slow', warmP50Ms: 2500 });
  const modeled = evaluateRecommendedE2eCombo(
    [{ engine: fastOcr, taskScore: 90 }],
    [{ engine: slowTr, taskScore: 90 }],
    { translators: {}, ocr: {} }
  );
  assert.ok(modeled);
  assert.equal(modeled.source, 'modeled_pipeline');
  assert.equal(modeled.estimatedWarmLatencyMs, 2700);
  // 2700 - 1500 = 1200ms -> penalty = 1.2 * 4 = 4.8 -> 90 - 4.8 = 85.2
  assert.equal(modeled.combinedScore, 85.2);
  assert.equal(modeled.ocrCleanerResiliencePct, null);

  const measuredStore: UserMeasuredBenchmarksStore = {
    ocr: {},
    translators: {},
    e2eRuns: {
      'ocr_fast+tr_slow::rw_rpg_quest_hud': {
        sceneId: 'rw_rpg_quest_hud',
        sceneTitle: 'RPG',
        sceneOrigin: 'real_world',
        ocrEngineId: 'ocr_fast',
        translatorId: 'tr_slow',
        testedAt: '2026-01-01T00:00:00Z',
        ocrDurationMs: 200,
        translateDurationMs: 400,
        totalDurationMs: 600,
        blocksTotal: 1,
        blocksRecognized: 1,
        avgOcrAccuracyPct: 100,
        e2eTranslationChrfPct: 90,
        avgOverflowPct: 0,
        e2eScore: 100,
        blocks: [],
      },
    },
    noisyOcrRuns: {
      'tr_slow::s1': {
        sampleId: 's1',
        translatorId: 'tr_slow',
        testedAt: '2026-01-01T00:00:00Z',
        rawOcrText: 'raw',
        cleanedOcrText: 'clean',
        translatedRaw: 'a',
        translatedCleaned: 'b',
        rawCompositeScore: 60,
        cleanedCompositeScore: 84,
        deltaScore: 24,
      },
    },
  };
  const measured = evaluateRecommendedE2eCombo(
    [{ engine: fastOcr, taskScore: 90 }],
    [{ engine: slowTr, taskScore: 90 }],
    measuredStore
  );
  assert.ok(measured);
  assert.equal(measured.source, 'measured_e2e');
  assert.equal(measured.measuredE2eScenesCount, 1);
  assert.equal(measured.ocrCleanerResiliencePct, 84);
  // 85.2 * 0.55 + 100 * 0.45 = 91.86 -> 91.9
  assert.equal(measured.combinedScore, 91.9);
});

test('getTopEnginesForUseCaseWithContext filters simulated, separates roles, and adjusts real-world/empty penalties', () => {
  const ctx = makeContext({
    ocrBenchmarks: [
      makeOcrProfile({ id: 'ocr_boxed', category: 'offline', overallScore: 88, realWorldTestedCount: 2, realWorldScore: 92, emptyFrameTestedCount: 2, emptyFrameCleanScore: 80 }),
      makeOcrProfile({ id: 'ocr_plain', category: 'web_free', hasGeometryData: false, supportsWordBoxes: false, overallScore: 76 }),
      makeOcrProfile({ id: 'ocr_sim', category: 'offline', isSimulated: true, overallScore: 99 }),
      makeOcrProfile({ id: 'pp_doclayout', role: 'layout_detector', tested: true }),
      makeOcrProfile({ id: 'ocr_pending', tested: false }),
    ],
    translatorBenchmarks: [
      makeTranslatorProfile({ id: 'tr_good', category: 'web_free' }),
      makeTranslatorProfile({ id: 'tr_dict', role: 'dictionary' }),
      makeTranslatorProfile({ id: 'tr_pending', tested: false }),
    ],
  });

  const strict = getTopEnginesForUseCaseWithContext(ctx, 'inplace_game_hud');
  assert.deepEqual(strict.ocrRanked.map((x) => x.engine.id), ['ocr_boxed', 'ocr_plain']);
  assert.equal(strict.layoutDetectors.length, 1);
  assert.equal(strict.dictionaryEngines.length, 1);
  assert.equal(strict.ocrPending.length, 1);
  assert.equal(strict.translatorPending.length, 1);
  assert.ok(strict.recommendedE2eCombo);

  const withSim = getTopEnginesForUseCaseWithContext(ctx, 'offline_privacy', { includeSimulated: true });
  assert.ok(withSim.ocrRanked.some((x) => x.engine.id === 'ocr_sim'));
  assert.ok(!withSim.ocrRanked.some((x) => x.engine.id === 'ocr_plain'));
});

test('getTopEnginesForUseCaseWithContext breaks ties by stability, cleanliness, and speed', () => {
  const ctx = makeContext({
    ocrBenchmarks: [
      makeOcrProfile({
        id: 'ocr_unstable_dirty_slow',
        category: 'offline',
        overallScore: 86,
        warmP50Ms: 444,
        isTailUnstable: true,
        scores: {
          textAccuracy: 93,
          ghostingFree: 77,
          boundsIoU: 90,
          speedScore: 80,
          layoutFit: 88,
          cjkSupport: 85,
          darkUiSmallText: 85,
          stylizedShadowText: 85,
        },
      }),
      makeOcrProfile({
        id: 'ocr_stable_clean_fast',
        category: 'offline',
        overallScore: 86,
        warmP50Ms: 324,
        isTailUnstable: false,
        scores: {
          textAccuracy: 93,
          ghostingFree: 85,
          boundsIoU: 90,
          speedScore: 80,
          layoutFit: 88,
          cjkSupport: 85,
          darkUiSmallText: 85,
          stylizedShadowText: 85,
        },
      }),
    ],
    translatorBenchmarks: [
      makeTranslatorProfile({
        id: 'tr_spiky',
        category: 'offline',
        warmP50Ms: 51,
        isTailUnstable: true,
        useCaseScores: {
          inplace_game_hud: 95,
          manga_ja: 95,
          manhua_zh: 95,
          manhwa_ko: 95,
          dark_ui_buttons: 95,
          ghosting_3d_shadows: 95,
          subtitles_srt_ass: 95,
          rpg_items_tech: 95,
          offline_privacy: 95,
          nordic_arabic_slavic: 95,
        },
      }),
      makeTranslatorProfile({
        id: 'tr_stable',
        category: 'offline',
        warmP50Ms: 79,
        isTailUnstable: false,
        useCaseScores: {
          inplace_game_hud: 95,
          manga_ja: 95,
          manhua_zh: 95,
          manhwa_ko: 95,
          dark_ui_buttons: 95,
          ghosting_3d_shadows: 95,
          subtitles_srt_ass: 95,
          rpg_items_tech: 95,
          offline_privacy: 95,
          nordic_arabic_slavic: 95,
        },
      }),
    ],
  });

  const ranked = getTopEnginesForUseCaseWithContext(ctx, 'offline_privacy');
  assert.equal(ranked.ocrRanked[0].engine.id, 'ocr_stable_clean_fast');
  assert.equal(ranked.translatorRanked[0].engine.id, 'tr_stable');
  assert.equal(ranked.recommendedE2eCombo?.ocrId, 'ocr_stable_clean_fast');
  assert.equal(ranked.recommendedE2eCombo?.translatorId, 'tr_stable');
});

test('runLocalBenchmarkSuiteWithContext summarizes visual scenes and corpus evaluations', () => {
  let rebuilt = 0;
  const ctx = makeContext({
    ocrBenchmarks: [makeOcrProfile({ id: 'ocr_a' }), makeOcrProfile({ id: 'ocr_untested', tested: false })],
    translationCorpus: [makeSample()],
    rebuildCatalogs: () => {
      rebuilt++;
    },
    evaluateOverlayAndGhosting: (scene, ocrId, trId) => makeStubOverlayEval(scene.id, ocrId, trId, 90, 2),
  });

  const summary = runLocalBenchmarkSuiteWithContext(ctx, 'GoogleFree');
  assert.equal(rebuilt, 1);
  assert.equal(summary.totalScenesEvaluated, VISUAL_BENCHMARK_SCENES.length);
  assert.equal(summary.totalCorpusSamplesEvaluated, 2);
  assert.equal(summary.engineSceneScores.ocr_a.visualScore, 90);
  assert.equal(summary.engineSceneScores.ocr_a.typographyScore, 88);
  assert.equal(summary.engineSceneScores.ocr_untested, undefined);
});

test('buildEngineDrilldownReportWithContext covers unknown, translator issues/failures/clones, and OCR scenes/empty frames', () => {
  const sample = makeSample();
  const rwScene = REAL_WORLD_BENCHMARK_SCENES[0];
  const emptyScene = EMPTY_FRAME_BENCHMARK_SCENES[0];
  const visualScene = VISUAL_BENCHMARK_SCENES[0];
  const crossSample = CROSS_LANG_TRANSLATION_SAMPLES[0];

  const store: UserMeasuredBenchmarksStore = {
    translators: {
      tr_suspect: {
        id: 'tr_suspect',
        tested: true,
        successCount: 2,
        totalSamples: 2,
        avgLatencyMs: 200,
        p95LatencyMs: 300,
        samples: {
          [sample.rawSampleKey]: { success: true, translatedText: 'Otwieraj bramę', durationMs: 120 },
          [crossSample.rawSampleKey]: { success: false, translatedText: '', durationMs: 50, error: 'timeout' },
        },
      },
      tr_canon: {
        id: 'tr_canon',
        tested: true,
        successCount: 1,
        totalSamples: 1,
        avgLatencyMs: 150,
        p95LatencyMs: 200,
        samples: {
          [sample.rawSampleKey]: { success: true, translatedText: 'Otwieraj bramę', durationMs: 100 },
        },
      },
    },
    ocr: {
      ocr_a: {
        id: 'ocr_a',
        tested: true,
        successCount: 3,
        totalScenes: 3,
        avgLatencyMs: 100,
        p95LatencyMs: 150,
        scenes: {
          [visualScene.id]: { success: true, durationMs: 90, recognizedText: 'Detected', lines: [] },
          [rwScene.id]: { success: true, durationMs: 110, recognizedText: 'Detected RW', lines: [] },
          [emptyScene.id]: { success: true, durationMs: 40, recognizedText: 'Ghost text', lines: [{ text: 'Ghost text', x: 0, y: 0, width: 20, height: 10 }] },
        },
      },
      ocr_b: {
        id: 'ocr_b',
        tested: true,
        successCount: 1,
        totalScenes: 1,
        avgLatencyMs: 100,
        p95LatencyMs: 150,
        scenes: {
          [visualScene.id]: { success: true, durationMs: 85, recognizedText: 'Detected', lines: [] },
        },
      },
    },
  };

  const ctx = makeContext({
    store,
    translationCorpus: [sample],
    translatorBenchmarks: [
      makeTranslatorProfile({ id: 'tr_suspect', cloneOfEngineId: 'tr_canon', cloneOverlapPct: 100 }),
      makeTranslatorProfile({ id: 'tr_canon' }),
    ],
    ocrBenchmarks: [
      makeOcrProfile({ id: 'ocr_a', hasGeometryData: false, similarToOcrId: 'ocr_b', ocrSimilarityPct: 100 }),
      makeOcrProfile({ id: 'ocr_b' }),
    ],
    evaluateOverlayAndGhosting: (scene, ocrId, trId) => makeStubOverlayEval(scene.id, ocrId, trId, 60, 20),
  });

  assert.equal(buildEngineDrilldownReportWithContext(ctx, 'translator', 'nope'), null);
  assert.equal(buildEngineDrilldownReportWithContext(ctx, 'ocr', 'nope'), null);

  const trReport = buildEngineDrilldownReportWithContext(ctx, 'translator', 'tr_suspect');
  assert.ok(trReport);
  assert.equal(trReport.worstSamples[0].score, 0);
  assert.equal(trReport.cloneOfEngineId, 'tr_canon');
  assert.ok(trReport.cloneEvidence && trReport.cloneEvidence.length === 1);
  const scoredItem = trReport.bestSamples.find((s) => s.id === sample.id);
  assert.ok(scoredItem?.issues.some((i) => i.includes('negacji')));

  const ocrReport = buildEngineDrilldownReportWithContext(ctx, 'ocr', 'ocr_a');
  assert.ok(ocrReport);
  assert.equal(ocrReport.similarToOcrId, 'ocr_b');
  assert.ok(ocrReport.cloneEvidence && ocrReport.cloneEvidence.length === 1);
  const emptyItem = ocrReport.worstSamples.find((s) => s.id === emptyScene.id);
  assert.ok(emptyItem?.issues.some((i) => i.includes('Halucynacja')));
});

test('buildLanguageDomainHeatmapWithContext and buildHeadToHeadDiffReportWithContext aggregate accurately', () => {
  const sampleEn = makeSample({ id: 's_en', rawSampleKey: 'k_en', sourceLang: 'en', domain: 'inplace_game_hud' });
  const sampleJa = makeSample({
    id: 's_ja',
    rawSampleKey: 'k_ja',
    sourceLang: 'ja',
    domain: 'subtitles_srt_ass',
    sourceText: '待て！',
    referenceTranslation: 'Czekaj!',
    requiredTerms: [],
  });
  const visualScene = VISUAL_BENCHMARK_SCENES[0];
  const emptyScene = EMPTY_FRAME_BENCHMARK_SCENES[0];

  const store: UserMeasuredBenchmarksStore = {
    translators: {
      tr_a: {
        id: 'tr_a',
        tested: true,
        successCount: 2,
        totalSamples: 2,
        avgLatencyMs: 100,
        p95LatencyMs: 120,
        samples: {
          k_en: { success: true, translatedText: 'Nie otwieraj bramy', durationMs: 100 },
          k_ja: { success: true, translatedText: 'Czekaj!', durationMs: 90 },
        },
      },
      tr_b: {
        id: 'tr_b',
        tested: true,
        successCount: 2,
        totalSamples: 2,
        avgLatencyMs: 150,
        p95LatencyMs: 180,
        samples: {
          k_en: { success: true, translatedText: 'Otwórz drzwi', durationMs: 140 },
          k_ja: { success: true, translatedText: 'Czekaj!', durationMs: 95 },
        },
      },
    },
    ocr: {
      ocr_a: {
        id: 'ocr_a',
        tested: true,
        successCount: 2,
        totalScenes: 2,
        avgLatencyMs: 90,
        p95LatencyMs: 120,
        scenes: {
          [visualScene.id]: {
            success: true,
            durationMs: 90,
            recognizedText: visualScene.blocks.map((b) => b.sourceText).join('\n'),
            lines: [],
          },
          [emptyScene.id]: { success: true, durationMs: 25, recognizedText: '', lines: [] },
        },
      },
      ocr_b: {
        id: 'ocr_b',
        tested: true,
        successCount: 2,
        totalScenes: 2,
        avgLatencyMs: 110,
        p95LatencyMs: 140,
        scenes: {
          [visualScene.id]: { success: true, durationMs: 110, recognizedText: 'wrong', lines: [] },
          [emptyScene.id]: { success: true, durationMs: 30, recognizedText: '', lines: [] },
        },
      },
    },
  };

  const ctx = makeContext({
    store,
    translationCorpus: [sampleEn, sampleJa],
    translatorBenchmarks: [
      makeTranslatorProfile({ id: 'tr_a' }),
      makeTranslatorProfile({ id: 'tr_b' }),
    ],
    ocrBenchmarks: [
      makeOcrProfile({ id: 'ocr_a', realWorldTestedCount: 1, realWorldScore: 91 }),
      makeOcrProfile({ id: 'ocr_b' }),
    ],
    evaluateOverlayAndGhosting: (scene, ocrId, trId) =>
      makeStubOverlayEval(scene.id, ocrId, trId, ocrId === 'ocr_a' ? 92 : 60, ocrId === 'ocr_a' ? 2 : 35),
  });

  const trHeat = buildLanguageDomainHeatmapWithContext(ctx, 'translator');
  assert.equal(trHeat.mode, 'translator');
  const rowA = trHeat.rows.find((r) => r.engineId === 'tr_a');
  assert.ok(rowA?.cells.en.score !== null);
  assert.ok(rowA?.cells.ja.score !== null);
  assert.ok(rowA?.cells.hud.score !== null);
  assert.ok(rowA?.cells.subs.score !== null);
  assert.equal(rowA?.cells.de.score, null);

  const ocrHeat = buildLanguageDomainHeatmapWithContext(ctx, 'ocr');
  const ocrRowA = ocrHeat.rows.find((r) => r.engineId === 'ocr_a');
  assert.equal(ocrRowA?.cells.rw_png.score, 91);
  assert.equal(ocrRowA?.cells.empty_fp.score, 100);
  assert.ok(ocrRowA?.cells.en_hud.count && ocrRowA.cells.en_hud.count > 0);

  assert.equal(buildHeadToHeadDiffReportWithContext(ctx, 'translator', 'tr_a', 'missing'), null);
  const trDiff = buildHeadToHeadDiffReportWithContext(ctx, 'translator', 'tr_a', 'tr_b');
  assert.ok(trDiff);
  assert.equal(trDiff.comparedCount, 2);
  assert.equal(trDiff.aWinsCount, 1);
  assert.equal(trDiff.tiesCount, 1);
  assert.equal(trDiff.bWinsCount, 0);

  const ocrDiff = buildHeadToHeadDiffReportWithContext(ctx, 'ocr', 'ocr_a', 'ocr_b');
  assert.ok(ocrDiff);
  assert.equal(ocrDiff.comparedCount, 2);
  assert.equal(ocrDiff.aWinsCount, 1);
  assert.equal(ocrDiff.tiesCount, 1);
});
