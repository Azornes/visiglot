import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveBlockTranslationWithProvenanceWithContext,
  evaluateOverlayAndGhostingWithContext,
  type OverlayEvaluatorContext,
} from './overlayEvaluator.ts';
import type {
  GroundTruthBlock,
  OcrEngineBenchmarkProfile,
  TranslatorEngineBenchmarkProfile,
  UserMeasuredBenchmarksStore,
  VisualBenchmarkScene,
} from './benchmarkTypes.ts';
import { changeLanguage, DEFAULT_LOCALE } from '../../i18n/index.ts';

before(async () => {
  await changeLanguage('en');
});

after(async () => {
  await changeLanguage(DEFAULT_LOCALE);
});

function makeBlock(overrides: Partial<GroundTruthBlock> = {}): GroundTruthBlock {
  return {
    id: 'blk_1',
    sourceText: 'PLAY GAME',
    lang: 'en',
    tightBounds: { x: 40, y: 40, w: 120, h: 24 },
    safeBounds: { x: 30, y: 32, w: 180, h: 40 },
    fontSize: 18,
    isBold: true,
    lineCount: 1,
    blockKind: 'single_line_widget',
    alignment: 'center',
    textColor: '#ffffff',
    bgColor: '#111111',
    translations: {
      GoogleFree: 'ZAGRAJ',
      DeepL: 'ROZPOCZNIJ GRĘ',
    },
    ...overrides,
  };
}

function makeScene(overrides: Partial<VisualBenchmarkScene> = {}): VisualBenchmarkScene {
  return {
    id: 'sc_test',
    title: 'Overlay Test Scene',
    categoryLabel: 'HUD',
    description: 'Unit test scene',
    width: 640,
    height: 360,
    backgroundKind: 'dark_ui_cards',
    primaryBgHex: '#101010',
    secondaryBgHex: '#202020',
    accentHex: '#38bdf8',
    blocks: [makeBlock()],
    ...overrides,
  };
}

function makeOcr(overrides: Partial<OcrEngineBenchmarkProfile> = {}): OcrEngineBenchmarkProfile {
  return {
    id: 'pp_ocrv6',
    name: 'PP-OCRv6',
    category: 'offline',
    deviceBucket: 'gpu',
    badge: 'LOCAL',
    tested: true,
    avgLatencyMs: 120,
    p95LatencyMs: 160,
    warmP50Ms: 100,
    warmP95Ms: 140,
    coldStartMs: null,
    hasColdStartOutlier: false,
    vramOrDiskMb: 0,
    supportsWordBoxes: true,
    hasGeometryData: true,
    overallScore: 90,
    scores: {
      textAccuracy: 95,
      boundsIoU: 90,
      ghostingFree: 80,
      layoutFit: 90,
      cjkSupport: 90,
      darkUiSmallText: 88,
      stylizedShadowText: 86,
      speedScore: 88,
    },
    bboxProfile: { padX: 4, padY: 2, jitterPx: 1, baseCer: 0.05, cjkCer: 0.1, shadowCer: 0.14 },
    bestFor: [],
    weaknesses: [],
    ...overrides,
  };
}

function makeTranslator(
  overrides: Partial<TranslatorEngineBenchmarkProfile> = {}
): TranslatorEngineBenchmarkProfile {
  return {
    id: 'DeepL',
    name: 'DeepL',
    category: 'api_key',
    badge: 'API',
    specialization: 'General',
    tested: true,
    avgLatencyMs: 180,
    p95LatencyMs: 240,
    warmP50Ms: 160,
    warmP95Ms: 220,
    coldStartMs: null,
    hasColdStartOutlier: false,
    avgLengthExpansionRatio: 1.05,
    overallScore: 90,
    supportedQualityScore: 90,
    scores: {
      contextualQuality: 90,
      domainTerminology: 90,
      hudLengthFit: 90,
      formattingPreservation: 95,
      asianLanguages: 80,
      europeanSlavicLanguages: 92,
      speedScore: 85,
      reliabilityScore: 95,
    },
    useCaseScores: {
      inplace_game_hud: 90,
      manga_ja: 80,
      manhua_zh: 75,
      manhwa_ko: 75,
      dark_ui_buttons: 88,
      ghosting_3d_shadows: 86,
      subtitles_srt_ass: 90,
      rpg_items_tech: 88,
      offline_privacy: 0,
      nordic_arabic_slavic: 90,
    },
    bestFor: [],
    weaknesses: [],
    ...overrides,
  };
}

function makeContext(
  store: UserMeasuredBenchmarksStore = { translators: {}, ocr: {} },
  ocrProfile = makeOcr(),
  translatorProfile = makeTranslator()
): OverlayEvaluatorContext {
  const translators = [
    translatorProfile,
    makeTranslator({ id: 'GoogleFree', name: 'Google Translate', category: 'web_free' }),
  ];
  return {
    translatorBenchmarks: translators,
    getMergedStore: () => store,
    getOcrBenchmarkById: () => ocrProfile,
    getTranslatorBenchmarkById: (id) =>
      translators.find((t) => t.id === id) ?? translatorProfile,
    findBestPlainTextMatch: (gt, lines, full) => {
      const hit = lines.find((l) => l.toLowerCase().includes(gt.toLowerCase()));
      if (hit) return { bestText: gt, bestAcc: 100 };
      if (full.toLowerCase().includes(gt.toLowerCase())) return { bestText: gt, bestAcc: 100 };
      return { bestText: '', bestAcc: 0 };
    },
  };
}

test('resolveBlockTranslationWithProvenanceWithContext follows exact priority chain', () => {
  const block = makeBlock();
  const wishlistBlock = makeBlock({ id: 'blk_btn_wishlist', translations: { GoogleFree: 'NA LISTĘ' } });

  const store: UserMeasuredBenchmarksStore = {
    ocr: {},
    translators: {
      DeepL: {
        id: 'DeepL',
        tested: true,
        successCount: 1,
        totalSamples: 1,
        avgLatencyMs: 100,
        p95LatencyMs: 120,
        samples: {
          sample_hud_button: { success: true, translatedText: 'DODAJ DO ŻYCZEŃ', durationMs: 100 },
        },
      },
    },
    visualBlockTranslations: {
      DeepL: {
        sc_live: {
          blk_1: 'GRAJ TERAZ',
        },
      },
    },
  };
  const ctx = makeContext(store);

  // 1. Live block translation override (also works via alias deepl_translator -> DeepL)
  assert.deepEqual(
    resolveBlockTranslationWithProvenanceWithContext(ctx, block, 'deepl_translator', 'sc_live'),
    { text: 'GRAJ TERAZ', sourceEngineId: 'DeepL', isFallbackReference: false }
  );

  // 2. Hardcoded blk_btn_wishlist sample override
  assert.deepEqual(
    resolveBlockTranslationWithProvenanceWithContext(ctx, wishlistBlock, 'DeepL', 'other_scene'),
    { text: 'DODAJ DO ŻYCZEŃ', sourceEngineId: 'DeepL', isFallbackReference: false }
  );

  // 3. Direct block translation
  assert.deepEqual(
    resolveBlockTranslationWithProvenanceWithContext(ctx, block, 'DeepL', 'other_scene'),
    { text: 'ROZPOCZNIJ GRĘ', sourceEngineId: 'DeepL', isFallbackReference: false }
  );

  // 4. Fallback to GoogleFree
  assert.deepEqual(
    resolveBlockTranslationWithProvenanceWithContext(ctx, block, 'UnknownTR'),
    { text: 'ZAGRAJ', sourceEngineId: 'GoogleFree', isFallbackReference: true }
  );

  // 5. Fallback to first available translation when GoogleFree is missing
  const onlyCustom = makeBlock({ translations: { CustomLLM: 'URUCHOM' } });
  assert.deepEqual(
    resolveBlockTranslationWithProvenanceWithContext(ctx, onlyCustom, 'UnknownTR'),
    { text: 'URUCHOM', sourceEngineId: 'CustomLLM', isFallbackReference: true }
  );

  // 6. Fallback to source echo when translations map is empty
  const noTrans = makeBlock({ translations: {} });
  assert.deepEqual(
    resolveBlockTranslationWithProvenanceWithContext(ctx, noTrans, 'UnknownTR'),
    { text: 'PLAY GAME', sourceEngineId: 'source_echo', isFallbackReference: true }
  );
});

test('evaluateOverlayAndGhostingWithContext handles empty frames (unmeasured, clean, hallucinated)', () => {
  const emptyScene = makeScene({ id: 'sc_empty', isEmptyFrame: true, blocks: [] });

  const unmeasured = evaluateOverlayAndGhostingWithContext(
    makeContext(),
    emptyScene,
    'pp_ocrv6',
    'DeepL'
  );
  assert.equal(unmeasured.hasRealOcrSceneData, false);
  assert.equal(unmeasured.overallVisualScore, 100);
  assert.equal(unmeasured.avgCerPct, 0);

  const clean = evaluateOverlayAndGhostingWithContext(
    makeContext({
      translators: {},
      ocr: {
        pp_ocrv6: {
          id: 'pp_ocrv6',
          tested: true,
          successCount: 1,
          totalScenes: 1,
          avgLatencyMs: 50,
          p95LatencyMs: 60,
          scenes: {
            sc_empty: { success: true, durationMs: 50, recognizedText: '', lines: [] },
          },
        },
      },
    }),
    emptyScene,
    'pp_ocrv6',
    'DeepL'
  );
  assert.equal(clean.hasRealOcrSceneData, true);
  assert.equal(clean.overallVisualScore, 100);

  const hallucinated = evaluateOverlayAndGhostingWithContext(
    makeContext({
      translators: {},
      ocr: {
        pp_ocrv6: {
          id: 'pp_ocrv6',
          tested: true,
          successCount: 1,
          totalScenes: 1,
          avgLatencyMs: 50,
          p95LatencyMs: 60,
          scenes: {
            sc_empty: {
              success: true,
              durationMs: 50,
              recognizedText: 'Phantom text',
              lines: [{ text: 'Phantom text', x: 10, y: 10, width: 80, height: 16 }],
            },
          },
        },
      },
    }),
    emptyScene,
    'pp_ocrv6',
    'DeepL'
  );
  assert.equal(hallucinated.hasRealOcrSceneData, true);
  assert.equal(hallucinated.avgCerPct, 100);
  assert.ok(hallucinated.overallVisualScore < 100);
});

test('evaluateOverlayAndGhostingWithContext handles boxed Rust geometry, plain-text mode, and synthetic fallback', () => {
  const scene = makeScene({
    blocks: [
      makeBlock({ id: 'b1', sourceText: 'PLAY GAME', tightBounds: { x: 40, y: 40, w: 120, h: 24 }, safeBounds: { x: 30, y: 32, w: 180, h: 40 } }),
      makeBlock({ id: 'b2', sourceText: 'QUIT', tightBounds: { x: 40, y: 120, w: 80, h: 24 }, safeBounds: { x: 30, y: 112, w: 120, h: 40 }, translations: { GoogleFree: 'WYJDŹ' } }),
    ],
  });

  // Boxed OCR with Rust geometry; b2 is missed
  const boxedStore: UserMeasuredBenchmarksStore = {
    translators: {},
    ocr: {
      pp_ocrv6: {
        id: 'pp_ocrv6',
        tested: true,
        successCount: 1,
        totalScenes: 1,
        avgLatencyMs: 120,
        p95LatencyMs: 160,
        scenes: {
          sc_test: {
            success: true,
            durationMs: 120,
            recognizedText: 'PLAY GAME',
            lines: [
              {
                text: 'PLAY GAME',
                x: 40,
                y: 40,
                width: 120,
                height: 24,
                tight_bounds: { x: 40, y: 40, w: 120, h: 24 },
                safe_bounds: { x: 30, y: 32, w: 180, h: 40 },
                inpaint_bounds: { x: 36, y: 36, w: 128, h: 32 },
              },
            ],
          },
        },
      },
    },
    visualBlockTranslations: {
      DeepL: { sc_test: { b1: 'GRAJ' } },
    },
  };
  const boxed = evaluateOverlayAndGhostingWithContext(
    makeContext(boxedStore),
    scene,
    'pp_ocrv6',
    'DeepL'
  );
  assert.equal(boxed.hasRealOcrSceneData, true);
  assert.equal(boxed.hasRealOcrBoundingBoxes, true);
  assert.equal(boxed.usesRustLayoutGeometry, true);
  assert.equal(boxed.usesLiveBlockTranslations, true);
  assert.equal(boxed.translationFallbackCount, 1);
  assert.equal(boxed.blocks[0].recognizedText, 'PLAY GAME');
  assert.equal(boxed.blocks[1].recognizedText, '');
  assert.equal(boxed.blocks[1].cerPct, 100);

  // Plain-text-only mode forces bboxIoUPct to 0
  const plainStore: UserMeasuredBenchmarksStore = {
    translators: {},
    ocr: {
      pp_ocrv6: {
        id: 'pp_ocrv6',
        tested: true,
        successCount: 1,
        totalScenes: 1,
        avgLatencyMs: 120,
        p95LatencyMs: 160,
        scenes: {
          sc_test: {
            success: true,
            durationMs: 120,
            recognizedText: 'PLAY GAME\nQUIT',
            lines: [],
          },
        },
      },
    },
  };
  const plain = evaluateOverlayAndGhostingWithContext(
    makeContext(plainStore),
    scene,
    'pp_ocrv6',
    'DeepL'
  );
  assert.equal(plain.hasRealOcrSceneData, true);
  assert.equal(plain.hasRealOcrBoundingBoxes, false);
  assert.equal(plain.avgBboxIoUPct, 0);
  assert.equal(plain.avgCerPct, 0);

  // Synthetic fallback when no raw scene exists (tested=true applies bboxProfile padding)
  const syntheticTested = evaluateOverlayAndGhostingWithContext(
    makeContext(),
    scene,
    'pp_ocrv6',
    'DeepL'
  );
  assert.equal(syntheticTested.hasRealOcrSceneData, false);
  assert.equal(syntheticTested.blocks[0].detectedTightBounds.w, 120 + 4 * 2);
  assert.equal(syntheticTested.estimatedWarmTotalLatencyMs, 100 + 160);
});

test('evaluateOverlayAndGhostingWithContext computes reading order for vertical-rl tategaki scenes', () => {
  const verticalScene = makeScene({
    id: 'sc_tategaki',
    sceneOrigin: 'tategaki_sfx',
    expectedReadingDirection: 'vertical-rl',
    blocks: [
      makeBlock({
        id: 'v1',
        sourceText: '待て',
        lang: 'ja',
        writingMode: 'vertical-rl',
        readingOrderIndex: 0,
        tightBounds: { x: 300, y: 40, w: 32, h: 90 },
        safeBounds: { x: 290, y: 30, w: 52, h: 110 },
        translations: { GoogleFree: 'Czekaj' },
      }),
      makeBlock({
        id: 'v2',
        sourceText: '止めろ',
        lang: 'ja',
        writingMode: 'vertical-rl',
        readingOrderIndex: 1,
        tightBounds: { x: 180, y: 40, w: 32, h: 90 },
        safeBounds: { x: 170, y: 30, w: 52, h: 110 },
        translations: { GoogleFree: 'Zatrzymaj' },
      }),
    ],
  });

  const store: UserMeasuredBenchmarksStore = {
    translators: {},
    ocr: {
      pp_ocrv6: {
        id: 'pp_ocrv6',
        tested: true,
        successCount: 1,
        totalScenes: 1,
        avgLatencyMs: 120,
        p95LatencyMs: 160,
        scenes: {
          sc_tategaki: {
            success: true,
            durationMs: 120,
            recognizedText: '待て\n止めろ',
            lines: [
              { text: '待て', x: 300, y: 40, width: 32, height: 90 },
              { text: '止めろ', x: 180, y: 40, width: 32, height: 90 },
            ],
          },
        },
      },
    },
  };

  const result = evaluateOverlayAndGhostingWithContext(
    makeContext(store),
    verticalScene,
    'pp_ocrv6',
    'GoogleFree'
  );
  assert.equal(result.readingOrderAccuracyPct, 100);
  assert.equal(result.readingOrderInversions, 0);
});
