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
  saveUserMeasuredTranslatorEngine,
  saveUserMeasuredOcrEngine,
  isBenchmarkConfigError,
  OCR_ENGINE_BENCHMARKS,
  TRANSLATOR_ENGINE_BENCHMARKS,
  VISUAL_BENCHMARK_SCENES,
  TRANSLATION_BENCHMARK_CORPUS,
} from './benchmarkEngine.ts';

test('benchmarkEngine mathematical metrics (CER, WER, IoU, Overflow, chrF)', () => {
  assert.equal(computeCer('CHRONICLES OF AETHERIA', 'CHRONICLES OF AETHERIA'), 0);
  const cerWithErrors = computeCer('CHR0N1CLES OF AETHERIA', 'CHRONICLES OF AETHERIA');
  assert.ok(cerWithErrors > 0 && cerWithErrors < 20);

  assert.equal(computeWer('Continue Campaign', 'Continue Campaign'), 0);
  assert.equal(computeWer('Continue Game', 'Continue Campaign'), 50);

  const boxA = { x: 100, y: 100, w: 200, h: 40 };
  assert.equal(computeBoundingBoxIoU(boxA, boxA), 100);
  const boxClipped = { x: 104, y: 102, w: 190, h: 34 };
  const iou = computeBoundingBoxIoU(boxA, boxClipped);
  assert.ok(iou > 70 && iou < 95);

  const safe = { x: 100, y: 100, w: 200, h: 40 };
  const inside = { x: 110, y: 105, w: 180, h: 30 };
  assert.equal(computeRectOverflowPct(inside, safe), 0);

  const overflowing = { x: 100, y: 100, w: 250, h: 40 };
  assert.equal(computeRectOverflowPct(overflowing, safe), 20);

  assert.equal(computeChrfScore('LISTA ŻYCZEŃ NA STEAM', 'LISTA ŻYCZEŃ NA STEAM'), 100);
  const partialChrf = computeChrfScore('LISTA ŻYCZEŃ NA STEAMIE', 'LISTA ŻYCZEŃ NA STEAM');
  assert.ok(partialChrf > 65 && partialChrf < 100);
});

test('evaluateTranslationSample evaluates real measured translator outputs accurately', () => {
  const assSample = TRANSLATION_BENCHMARK_CORPUS.find((s) => s.id === 'smp_subtitles_ass_tags')!;
  assert.ok(assSample);

  // Real output from Lara Translate (preserves 1. and {\an8})
  const laraEval = evaluateTranslationSample(
    assSample.engineOutputs.lara,
    assSample,
    'lara'
  );
  assert.equal(laraEval.tagPreservationPct, 100);
  assert.ok(laraEval.compositeScore > 75);

  // Real output from iTranslate (corrupted {\an8} into slashes and translated 'ambush' as 'kamienicy')
  const itranslateEval = evaluateTranslationSample(
    assSample.engineOutputs.itranslate,
    assSample,
    'itranslate'
  );
  assert.ok(
    itranslateEval.tagPreservationPct < 100,
    'iTranslate corrupted {\\an8} tag in real live test'
  );
  assert.ok(
    itranslateEval.compositeScore < laraEval.compositeScore,
    'Lara must score significantly higher than iTranslate on ASS subtitles'
  );
});

test('empirical integrity: tested engines have real scores, untested engines have tested=false and zero fake numbers', () => {
  // 1. Check OCR engines: only ocr_space was tested in Linux Chromium; Windows .dll engines are pending
  const ocrSpace = OCR_ENGINE_BENCHMARKS.find((e) => e.id === 'ocr_space')!;
  assert.ok(ocrSpace);
  assert.equal(ocrSpace.tested, true);
  assert.ok(ocrSpace.avgLatencyMs > 0);
  assert.ok(ocrSpace.overallScore > 0);

  const windowsOcr = OCR_ENGINE_BENCHMARKS.find((e) => e.id === 'windows_ocr')!;
  assert.ok(windowsOcr);
  assert.equal(windowsOcr.tested, false);
  assert.equal(windowsOcr.overallScore, 0);
  assert.equal(windowsOcr.avgLatencyMs, 0);
  assert.ok(windowsOcr.pendingReason?.includes('Oczekuje na przetestowanie'));

  // 2. Check Translator engines: 12 live-tested engines vs pending engines
  const testedTranslators = TRANSLATOR_ENGINE_BENCHMARKS.filter((e) => e.tested);
  assert.equal(testedTranslators.length, 12);

  for (const tr of testedTranslators) {
    assert.ok(tr.avgLatencyMs > 0, `${tr.id} must have real measured latency`);
    assert.ok(tr.overallScore > 0, `${tr.id} must have computed score`);
  }

  // TartuNLP returned Estonian for target='pl' in live test, so its Polish score must naturally be lower than Lara/ModernMT
  const lara = TRANSLATOR_ENGINE_BENCHMARKS.find((e) => e.id === 'lara')!;
  const tartu = TRANSLATOR_ENGINE_BENCHMARKS.find((e) => e.id === 'tartunlp')!;
  assert.ok(lara.overallScore > tartu.overallScore);

  // Untested translator (e.g. DeepL without API key) must be marked tested=false with 0 fake scores
  const deepl = TRANSLATOR_ENGINE_BENCHMARKS.find((e) => e.id === 'DeepL')!;
  assert.equal(deepl.tested, false);
  assert.equal(deepl.overallScore, 0);
  assert.equal(deepl.avgLatencyMs, 0);
  assert.ok(deepl.pendingReason?.includes('Oczekuje na przetestowanie'));
});

test('evaluateOverlayAndGhosting uses real OCR bounding boxes for ocr_space on scene_game_main_menu', () => {
  const menuScene = VISUAL_BENCHMARK_SCENES.find((s) => s.id === 'scene_game_main_menu')!;
  const evalOcrSpace = evaluateOverlayAndGhosting(menuScene, 'ocr_space', 'GoogleFree', 0);

  assert.equal(evalOcrSpace.hasRealOcrSceneData, true);
  assert.equal(evalOcrSpace.hasRealTranslatorData, true);
  assert.equal(evalOcrSpace.blocks.length, menuScene.blocks.length);
  assert.ok(evalOcrSpace.blocks.every((b) => b.isRealOcrMeasurement === true));
});

test('user PC live measurement dynamically promotes a pending engine to tested=true', () => {
  const rankingBefore = getTopEnginesForUseCase('inplace_game_hud');
  assert.ok(rankingBefore.translatorPending.some((e) => e.id === 'DeepL'));

  // Simulate user completing a real test of DeepL on their PC
  saveUserMeasuredTranslatorEngine({
    id: 'DeepL',
    tested: true,
    testedInEnvironment: 'user_pc_live',
    testedAt: new Date().toISOString(),
    successCount: 2,
    totalSamples: 8,
    avgLatencyMs: 142,
    p95LatencyMs: 190,
    errorReason: null,
    samples: {
      sample_hud_button: {
        success: true,
        translatedText: 'LISTA ŻYCZEŃ NA STEAM',
        durationMs: 135,
      },
      sample_dark_ui_action: {
        success: true,
        translatedText: 'Przywróć domyślne skróty klawiszowe',
        durationMs: 149,
      },
    },
  });

  const deeplAfter = TRANSLATOR_ENGINE_BENCHMARKS.find((e) => e.id === 'DeepL')!;
  assert.equal(deeplAfter.tested, true);
  assert.equal(deeplAfter.avgLatencyMs, 142);
  assert.ok(deeplAfter.overallScore > 60);

  const summary = runLocalBenchmarkSuite('GoogleFree');
  assert.ok(summary.totalScenesEvaluated >= VISUAL_BENCHMARK_SCENES.length);
  assert.equal(VISUAL_BENCHMARK_SCENES.length, 12);
  assert.equal(TRANSLATION_BENCHMARK_CORPUS.length, 24);
});

test('failed user_pc_live measurement shows local error without stale cloud container reason', () => {
  saveUserMeasuredTranslatorEngine({
    id: 'gemini',
    tested: false,
    testedInEnvironment: 'user_pc_live',
    testedAt: new Date().toISOString(),
    successCount: 0,
    totalSamples: 8,
    avgLatencyMs: null,
    p95LatencyMs: null,
    errorReason: '[gemini] Brak klucza API Google Gemini — wpisz go w Ustawieniach wtyczki',
    samples: {},
  });

  const gem = TRANSLATOR_ENGINE_BENCHMARKS.find((e) => e.id === 'gemini')!;
  assert.equal(gem.tested, false);
  assert.equal(gem.failedOnUserPc, true);
  assert.ok(gem.pendingReason?.includes('Brak klucza API Google Gemini'));
  assert.equal(gem.pendingReason?.includes('Oczekuje na przetestowanie'), false);
  assert.equal(isBenchmarkConfigError(gem.pendingReason), true);
  assert.equal(isBenchmarkConfigError('Alibaba HTTP 403 WAF CAPTCHA'), false);
  assert.equal(
    isBenchmarkConfigError('Nie znaleziono pliku tesseract.exe pod ścieżką: C:\\Program Files\\Tesseract-OCR\\tesseract.exe'),
    true
  );
});

test('plain-text OCR engine without bounding boxes (capture2text) measures textAccuracy with 0 fake IoU', () => {
  const menuScene = VISUAL_BENCHMARK_SCENES.find((s) => s.id === 'scene_game_main_menu')!;
  const recognizedText = menuScene.blocks.map((b) => b.sourceText).join('\n');

  saveUserMeasuredOcrEngine({
    id: 'capture2text',
    tested: true,
    testedInEnvironment: 'user_pc_live',
    testedAt: new Date().toISOString(),
    successCount: 1,
    totalScenes: VISUAL_BENCHMARK_SCENES.length,
    avgLatencyMs: 320,
    p95LatencyMs: 320,
    errorReason: null,
    scenes: {
      [menuScene.id]: {
        success: true,
        durationMs: 320,
        recognizedText,
        lines: [],
      },
    },
  });

  const c2t = OCR_ENGINE_BENCHMARKS.find((e) => e.id === 'capture2text')!;
  assert.equal(c2t.tested, true);
  assert.equal(c2t.avgLatencyMs, 320);
  assert.equal(c2t.scores.textAccuracy, 100);
  assert.equal(c2t.scores.boundsIoU, 0);
  assert.equal(c2t.scores.ghostingFree, 0);
  assert.ok(c2t.overallScore > 30 && c2t.overallScore < 65);
});
test('expanded 24-sample corpus covers 8 domains (3 samples each) and 9 source languages with real measured outputs', () => {
  assert.equal(TRANSLATION_BENCHMARK_CORPUS.length, 24);
  assert.equal(VISUAL_BENCHMARK_SCENES.length, 12);

  const domains = new Map<string, number>();
  const langs = new Set<string>();
  for (const sample of TRANSLATION_BENCHMARK_CORPUS) {
    domains.set(sample.domain, (domains.get(sample.domain) ?? 0) + 1);
    langs.add(sample.sourceLang);
    assert.ok(
      Object.keys(sample.engineOutputs).length >= 7,
      `Sample ${sample.id} must have real measured outputs from live engines`
    );
  }

  assert.equal(domains.size, 8);
  for (const [domain, count] of domains.entries()) {
    assert.equal(count, 3, `Domain ${domain} must have 3 diverse samples`);
  }
  assert.equal(langs.size, 9, 'Corpus must cover 9 source languages (EN, DE, FR, JA, ZH, KO, RU, UK, AR)');

  // Verify new scenes 9-12 evaluate cleanly through solveBlockLayout & ghosting detector
  for (const sceneId of [
    'scene_arpg_loot_drops',
    'scene_manhwa_system_window',
    'scene_fps_tactical_hud',
    'scene_table_patch_notes',
  ]) {
    const scene = VISUAL_BENCHMARK_SCENES.find((s) => s.id === sceneId)!;
    assert.ok(scene, `Scene ${sceneId} must exist`);
    const ev = evaluateOverlayAndGhosting(scene, 'ocr_space', 'modernmt', 0);
    assert.equal(ev.blocks.length, scene.blocks.length);
    assert.ok(ev.overallVisualScore > 0);
  }
});

