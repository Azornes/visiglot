import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  findBestPlainTextMatch,
  findBestPlainTextAccuracy,
  buildOcrProfilesFromStore,
} from './ocrProfileBuilder.ts';
import type { RawMeasuredOcrEngine, UserMeasuredBenchmarksStore } from './benchmarkTypes.ts';
import { VISUAL_BENCHMARK_SCENES } from '../benchmarkCatalogData.ts';
import {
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

function buildPerfectSceneEntry(scene: (typeof VISUAL_BENCHMARK_SCENES)[number], durationMs = 120) {
  return {
    success: true,
    durationMs,
    recognizedText: scene.blocks.map((b) => b.sourceText).join('\n'),
    lines: scene.blocks.map((b) => ({
      text: b.sourceText,
      x: b.tightBounds.x,
      y: b.tightBounds.y,
      width: b.tightBounds.w,
      height: b.tightBounds.h,
      tight_bounds: b.tightBounds,
      safe_bounds: b.safeBounds,
    })),
  };
}

test('findBestPlainTextMatch handles empty, exact slice casing, multi-line span, window match, and >250 word guard', () => {
  assert.deepEqual(findBestPlainTextMatch('   ', ['abc'], 'abc'), { bestAcc: 0, bestText: '' });

  const exact = findBestPlainTextMatch(
    'start game',
    ['Press Enter'],
    'Menu: START GAME Now'
  );
  assert.equal(exact.bestAcc, 100);
  assert.equal(exact.bestText, 'START GAME');

  const multi = findBestPlainTextMatch(
    'Hello\nWorld',
    ['Noise', 'Hello', 'World', 'Footer'],
    'Noise Hello World Footer'
  );
  assert.equal(multi.bestAcc, 100);

  const approx = findBestPlainTextMatch(
    'Inventory Full',
    ['Status:'],
    'Status: lnventory Full warning'
  );
  assert.ok(approx.bestAcc >= 85 && approx.bestAcc < 100);
  assert.equal(approx.bestAcc, findBestPlainTextAccuracy('Inventory Full', ['Status:'], 'Status: lnventory Full warning'));

  // Over 250 words skips sliding word window; falls back to line spans only
  const filler = Array.from({ length: 260 }, (_, i) => `tok${i}`).join(' ');
  const longTextRes = findBestPlainTextMatch('Alpha Beta', [filler], `${filler} Alphe Beta`);
  assert.equal(longTextRes.bestAcc, 0);
});

test('buildOcrProfilesFromStore reports untested metadata, failed local runs, and dynamic merges', () => {
  const store: UserMeasuredBenchmarksStore = {
    translators: {},
    ocr: {
      windows_ocr: {
        id: 'windows_ocr',
        tested: false,
        testedInEnvironment: 'user_pc_live',
        errorReason: 'Missing WinRT pack',
        successCount: 0,
        totalScenes: 1,
        avgLatencyMs: null,
        p95LatencyMs: null,
        scenes: {},
      },
      ocr_space: {
        id: 'ocr_space',
        tested: true,
        testedInEnvironment: 'user_pc_live',
        successCount: 1,
        totalScenes: 1,
        avgLatencyMs: 320,
        p95LatencyMs: 400,
        scenes: {
          [VISUAL_BENCHMARK_SCENES[0].id]: buildPerfectSceneEntry(VISUAL_BENCHMARK_SCENES[0], 320),
        },
      },
      custom_unknown_ocr: {
        id: 'custom_unknown_ocr',
        name: 'My Custom OCR',
        tested: false,
        successCount: 0,
        totalScenes: 0,
        avgLatencyMs: null,
        p95LatencyMs: null,
        scenes: {},
      },
    },
  };

  const userOcr: Record<string, RawMeasuredOcrEngine> = {
    ocr_space: store.ocr.ocr_space,
    custom_unknown_ocr: store.ocr.custom_unknown_ocr,
  };

  const profiles = buildOcrProfilesFromStore(
    store,
    [
      {
        id: 'new_dyn_ocr',
        name: 'New Dyn OCR',
        version: '2.1',
        description: 'Dynamic OCR',
        enabled: true,
        bestFor: ['Web HUD'],
      },
    ],
    userOcr
  );

  const win = profiles.find((p) => p.id === 'windows_ocr');
  assert.ok(win);
  assert.equal(win.tested, false);
  assert.equal(win.failedOnUserPc, true);
  assert.equal(win.pendingReason, 'Missing WinRT pack');
  assert.equal(win.deviceBucket, 'cpu');

  const ocrSpace = profiles.find((p) => p.id === 'ocr_space');
  assert.ok(ocrSpace);
  assert.equal(ocrSpace.tested, true);
  assert.equal(ocrSpace.deviceBucket, 'cloud');
  assert.equal(ocrSpace.isSimulated, false);

  const dyn = profiles.find((p) => p.id === 'new_dyn_ocr');
  assert.ok(dyn);
  assert.equal(dyn.badge, 'JS v2.1');
  assert.deepEqual(dyn.bestFor, ['Web HUD']);

  const unknown = profiles.find((p) => p.id === 'custom_unknown_ocr');
  assert.ok(unknown);
  assert.equal(unknown.name, 'My Custom OCR');
  assert.equal(unknown.badge, 'MODUŁ');
});

test('buildOcrProfilesFromStore computes geometry, plain-text, pixel audit, real-world, empty-frame, sim, and similarity metrics', () => {
  const visual0 = VISUAL_BENCHMARK_SCENES[0];
  const visual1 = VISUAL_BENCHMARK_SCENES[1];
  const visual2 = VISUAL_BENCHMARK_SCENES[2];
  const visual3 = VISUAL_BENCHMARK_SCENES[3];
  const rw0 = REAL_WORLD_BENCHMARK_SCENES[0];
  const empty0 = EMPTY_FRAME_BENCHMARK_SCENES[0];

  const scenesBoxed = {
    [visual0.id]: buildPerfectSceneEntry(visual0, 100),
    [visual1.id]: buildPerfectSceneEntry(visual1, 140),
    [visual2.id]: buildPerfectSceneEntry(visual2, 110),
    [visual3.id]: buildPerfectSceneEntry(visual3, 130),
    [rw0.id]: {
      success: true,
      durationMs: 130,
      recognizedText: rw0.blocks.map((b) => b.sourceText).join('\n'),
      lines: rw0.blocks.map((b) => ({
        text: b.sourceText,
        x: b.tightBounds.x,
        y: b.tightBounds.y,
        width: b.tightBounds.w,
        height: b.tightBounds.h,
      })),
    },
    [empty0.id]: {
      success: true,
      durationMs: 50,
      recognizedText: 'spurious text',
      lines: [{ text: 'spurious text', x: 0, y: 0, width: 40, height: 12 }],
    },
  };

  const store: UserMeasuredBenchmarksStore = {
    translators: {},
    ocr: {
      pp_ocrv6: {
        id: 'pp_ocrv6',
        tested: true,
        testedInEnvironment: 'user_pc_live',
        successCount: 4,
        totalScenes: 4,
        avgLatencyMs: 120,
        p95LatencyMs: 160,
        warmLatencies: [100, 120, 140],
        scenes: scenesBoxed,
      },
      rapid_ocr: {
        id: 'rapid_ocr',
        tested: true,
        testedInEnvironment: 'browser_polyfill_sim',
        successCount: 4,
        totalScenes: 4,
        avgLatencyMs: 125,
        p95LatencyMs: 170,
        scenes: scenesBoxed,
      },
      tesseract: {
        id: 'tesseract',
        tested: true,
        testedInEnvironment: 'user_pc_live',
        successCount: 1,
        totalScenes: 1,
        avgLatencyMs: 400,
        p95LatencyMs: 500,
        scenes: {
          [visual0.id]: {
            success: true,
            durationMs: 400,
            recognizedText: visual0.blocks.map((b) => b.sourceText).join('\n'),
            lines: [],
          },
        },
      },
    },
    pixelInpaintReports: {
      'pp_ocrv6::s0': {
        ocrEngineId: 'pp_ocrv6',
        sceneId: visual0.id,
        cleanScore100: 60,
        psnrDb: 28.44,
        ssimPct: 91.26,
        totalBlocks: 1,
        cleanBlocksCount: 1,
        ghostingRatioPct: 5,
        haloEdgeErrorPct: 3,
      } as unknown as NonNullable<UserMeasuredBenchmarksStore['pixelInpaintReports']>[string],
    },
  };

  const profiles = buildOcrProfilesFromStore(store, [], store.ocr);

  const pp = profiles.find((p) => p.id === 'pp_ocrv6');
  assert.ok(pp);
  assert.equal(pp.tested, true);
  assert.equal(pp.hasGeometryData, true);
  assert.equal(pp.deviceBucket, 'gpu');
  assert.equal(pp.realWorldTestedCount, 1);
  assert.equal(pp.emptyFrameTestedCount, 1);
  assert.equal(pp.falsePositiveCount, 1);
  assert.equal(pp.pixelAuditScenesCount, 1);
  assert.equal(pp.avgPixelCleanScore100, 60);
  assert.equal(pp.avgPixelPsnrDb, 28.4);
  assert.equal(pp.avgPixelSsimPct, 91.3);
  assert.ok(pp.scoreAttribution);

  const rapid = profiles.find((p) => p.id === 'rapid_ocr');
  assert.ok(rapid);
  assert.equal(rapid.isSimulated, true);
  assert.ok(rapid.weaknesses.some((w) => w.includes('symulacji')));
  // Identical 4+ scene_* entries trigger similarity detection (pp_ocrv6 has higher canonical priority)
  assert.equal(pp.similarToOcrId, null);
  assert.equal(rapid.similarToOcrId, 'pp_ocrv6');
  assert.equal(rapid.ocrSimilarityPct, 100);
  assert.ok(rapid.weaknesses.some((w) => w.includes('pp_ocrv6')));

  const tess = profiles.find((p) => p.id === 'tesseract');
  assert.ok(tess);
  assert.equal(tess.hasGeometryData, false);
  assert.equal(tess.scores.boundsIoU, 0);
  assert.equal(tess.scores.layoutFit, 0);
  assert.equal(tess.separationScore, 0);
});
