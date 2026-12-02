import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeCer,
  computeBoundingBoxIoU,
  computeRectOverflowPct,
  computeChrfScore,
  evaluateTranslationSample,
  evaluateOverlayAndGhosting,
  getTopEnginesForUseCase,
  getRecommendedEnginesForUseCase,
  runLocalBenchmarkSuite,
  saveUserMeasuredTranslatorEngine,
  saveUserMeasuredOcrEngine,
  isBenchmarkConfigError,
  classifyBenchmarkError,
  registerDynamicExtensionMetadata,
  OCR_ENGINE_BENCHMARKS,
  TRANSLATOR_ENGINE_BENCHMARKS,
  VISUAL_BENCHMARK_SCENES,
  TRANSLATION_BENCHMARK_CORPUS,
  SUBTITLE_CHUNK_BENCHMARK_PACKS,
  NOISY_OCR_E2E_SAMPLES,
  saveUserHybridPipelineResult,
  exportAllMeasuredBenchmarksJson,
  hydrateUserMeasuredBenchmarksFromJson,
  REAL_WORLD_BENCHMARK_SCENES,
  EMPTY_FRAME_BENCHMARK_SCENES,
  SCALE_STRESS_BENCHMARK_SCENES,
  ALL_VISUAL_BENCHMARK_SCENES,
  CROSS_LANG_TRANSLATION_SAMPLES,
  DICTIONARY_BENCHMARK_SAMPLES,
  classifyOcrDeviceBucket,
  saveUserPixelInpaintReport,
  evaluateRecommendedE2eCombo,
  saveUserE2ePipelineRun,
  getMergedEmpiricalStore,
  normalizeEmpiricalStore,
  saveUserDubbingBenchmark,
  saveUserGlossaryComplianceResult,
  ensureMeasuredBenchmarkDataLoaded,
  isMeasuredBenchmarkDataLoaded,
  getTranslatorBenchmarkById,
  getOcrBenchmarkById,
} from './benchmarkEngine.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../../');

function loadBundledManifests(subdir: string) {
  const dir = path.join(rootDir, 'extensions', subdir);
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results = [];
  for (const ent of entries) {
    if (ent.isDirectory()) {
      const manifestPath = path.join(dir, ent.name, 'manifest.json');
      if (fs.existsSync(manifestPath)) {
        try {
          const json = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
          results.push(json);
        } catch {
          // ignore invalid manifest in test
        }
      }
    }
  }
  return results;
}

// Hydrate lazy-loaded measured benchmark JSON datasets before assertions
assert.equal(isMeasuredBenchmarkDataLoaded(), false);
await ensureMeasuredBenchmarkDataLoaded();
assert.equal(isMeasuredBenchmarkDataLoaded(), true);

// Capture catalog state immediately after empirical baseline hydration (before any IPC/bootstrap call)
const INITIAL_TRANSLATOR_IDS_ON_LOAD = TRANSLATOR_ENGINE_BENCHMARKS.map((e) => e.id);
const INITIAL_PENDING_TRANSLATOR_IDS_ON_LOAD = getTopEnginesForUseCase('inplace_game_hud').translatorPending.map((e) => e.id);
const INITIAL_OCR_IDS_ON_LOAD = OCR_ENGINE_BENCHMARKS.map((e) => e.id);

// Bootstrap benchmark catalog with dynamic extensions from manifests
registerDynamicExtensionMetadata(
  loadBundledManifests('translators'),
  loadBundledManifests('ocr')
);

test('benchmarkEngine mathematical metrics (CER, WER, IoU, Overflow, chrF)', () => {
  assert.equal(computeCer('CHRONICLES OF AETHERIA', 'CHRONICLES OF AETHERIA'), 0);
  const cerWithErrors = computeCer('CHR0N1CLES OF AETHERIA', 'CHRONICLES OF AETHERIA');
  assert.ok(cerWithErrors > 0 && cerWithErrors < 20);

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
  assert.equal(windowsOcr.tested, true);
  assert.ok(windowsOcr.overallScore > 0);
  assert.ok(windowsOcr.avgLatencyMs > 0);
  const untestedOcr = OCR_ENGINE_BENCHMARKS.find((e) => !e.tested && e.pendingReason?.includes('Oczekuje na przetestowanie'))!;
  assert.ok(untestedOcr);
  assert.equal(untestedOcr.tested, false);
  assert.equal(untestedOcr.overallScore, 0);
  assert.equal(untestedOcr.avgLatencyMs, 0);
  assert.ok(untestedOcr.pendingReason?.includes('Oczekuje na przetestowanie'));

  // 2. Check Translator engines: 12 live-tested engines vs pending engines
  const testedTranslators = TRANSLATOR_ENGINE_BENCHMARKS.filter((e) => e.tested);
  assert.ok(testedTranslators.length >= 12);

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
  assert.ok(deepl.pendingReason && deepl.pendingReason.length > 0);
});

test('evaluateOverlayAndGhosting uses real OCR bounding boxes for windows_ocr on scene_game_main_menu', () => {
  const menuScene = VISUAL_BENCHMARK_SCENES.find((s) => s.id === 'scene_game_main_menu')!;
  const evalWindowsOcr = evaluateOverlayAndGhosting(menuScene, 'windows_ocr', 'GoogleFree', 0);

  assert.equal(evalWindowsOcr.hasRealOcrSceneData, true);
  assert.equal(evalWindowsOcr.hasRealTranslatorData, true);
  assert.equal(evalWindowsOcr.blocks.length, menuScene.blocks.length);
  assert.ok(evalWindowsOcr.blocks.every((b) => b.isRealOcrMeasurement === true));
  assert.ok(evalWindowsOcr.blocks.every((b) => Number.isFinite(b.typographyScore) && b.typographyScore >= 0 && b.typographyScore <= 100));
  assert.ok(evalWindowsOcr.blocks.every((b) => Number.isFinite(b.ghostingBleedPct) && b.ghostingBleedPct >= 0 && b.ghostingBleedPct <= 100));
  assert.ok(Number.isFinite(evalWindowsOcr.avgTypographyScore));
  assert.ok(Number.isFinite(evalWindowsOcr.avgInpaintingCleanliness));
  assert.ok(Number.isFinite(evalWindowsOcr.overallVisualScore));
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

test('classifyBenchmarkError categorizes config, cloudflare/captcha, rate limits, script bugs, and runtime failures', () => {
  // 1. Missing Config / API Key
  const cfgErr1 = classifyBenchmarkError('Klucz API Google Cloud Vision nie został skonfigurowany w Ustawieniach', true);
  assert.equal(cfgErr1.category, 'missing_config');
  assert.equal(cfgErr1.iconName, 'key');

  const cfgErr2 = classifyBenchmarkError('Brak skonfigurowanego klucza API Key lub Secret Key', true);
  assert.equal(cfgErr2.category, 'missing_config');

  const cfgErr3 = classifyBenchmarkError('Baidu Fanyi: HTTP 200 - {"errno":1022,"errmsg":"token expired"}', true);
  assert.equal(cfgErr3.category, 'missing_config');

  // 2. Cloudflare / CAPTCHA / Anti-bot
  const cfErr = classifyBenchmarkError('Reverso API zwróciło status HTTP 403: <!DOCTYPE html><html lang="en-US"><head><title>Just a moment...</title>', true);
  assert.equal(cfErr.category, 'cloudflare_captcha');
  assert.equal(cfErr.iconName, 'shield');

  const captchaErr = classifyBenchmarkError('Błąd wykonania skryptu OCR: Error: Brak ważnego tokenu reCAPTCHA dla Google Free Vision. Kliknij ikonę tarczy...', true);
  assert.equal(captchaErr.category, 'cloudflare_captcha');

  // 3. Rate Limit HTTP 429
  const rateErr = classifyBenchmarkError('Nie udało się pobrać widgetu Yandex (HTTP 429) at getSid (provider.js:19:72)', true);
  assert.equal(rateErr.category, 'rate_limit');
  assert.equal(rateErr.iconName, 'hourglass');

  // 4. Script Bug / Scraper format changed / 404
  const bug404 = classifyBenchmarkError('ByteDance Volcano: HTTP 404 - <html><head><title>404 Not Found</title></head>', true);
  assert.equal(bug404.category, 'script_bug');
  assert.equal(bug404.iconName, 'bug');

  const bugField = classifyBenchmarkError('Brak pola translation w odpowiedzi Youdao at translate (provider.js:93:19)', true);
  assert.equal(bugField.category, 'script_bug');

  const bugHeader = classifyBenchmarkError('Brak nagłówka x-vqd-4 w odpowiedzi DuckDuckGo status at genVqd (provider.js:25:19)', true);
  assert.equal(bugHeader.category, 'script_bug');

  // 5. Runtime / Empty output
  const runtimeEmpty = classifyBenchmarkError('Silnik OCR nie zwrócił żadnych linii tekstu', true);
  assert.equal(runtimeEmpty.category, 'runtime_error');
  assert.equal(runtimeEmpty.iconName, 'alert');

  // 6. Pending
  const pendingState = classifyBenchmarkError('Oczekuje na przetestowanie na Twoim PC — ultralekki model ONNX', false);
  assert.equal(pendingState.category, 'pending');
  assert.equal(pendingState.iconName, 'clock');

  // 7. QuickJS stack traces from upstream outages / unsupported pairs / dict misses must NOT misclassify as script_bug
  const ddgChallenge = classifyBenchmarkError(
    '[duckduckgo] Błąd wykonania skryptu tłumacza: Error: DuckDuckGo AI wymaga teraz weryfikacji przeglądarkowej (x-vqd-hash-1) niedostępnej w QuickJS\n    at getVqd (provider.js:33:19)',
    true
  );
  assert.equal(ddgChallenge.category, 'cloudflare_captcha');

  const ltConfig = classifyBenchmarkError(
    '[libretranslate] Błąd wykonania skryptu tłumacza: Error: Brak działającej publicznej instancji LibreTranslate — skonfiguruj własny adres serwera lub klucz API\n    at translate (provider.js:83:19)',
    true
  );
  assert.equal(ltConfig.category, 'missing_config');

  const lingva503 = classifyBenchmarkError(
    '[lingva] Błąd wykonania skryptu tłumacza: Error: Lingva HTTP 503: {"error": {"code": "503"}}\n    at translate (provider.js:34:82)',
    true
  );
  assert.equal(lingva503.category, 'runtime_error');

  const transmartNet = classifyBenchmarkError(
    '[transmart] Błąd wykonania skryptu tłumacza: Error: Błąd sieci fetch: error sending request for url (https://transmart.qq.com/api/imt)\n    at translate (provider.js:51:34)',
    true
  );
  assert.equal(transmartNet.category, 'runtime_error');

  const youdao102 = classifyBenchmarkError(
    '[youdao] Błąd wykonania skryptu tłumacza: Error: Youdao API errorCode 102 (para en -> pl nie jest obsługiwana przez darmowy endpoint demo)\n    at translate (provider.js:50:88)',
    true
  );
  assert.equal(youdao102.category, 'runtime_error');

  const lingueeMiss = classifyBenchmarkError(
    '[linguee] Błąd wykonania skryptu tłumacza: Error: Linguee nie znalazło pasujących haseł słownikowych dla podanego zapytania\n    at translate (provider.js:68:19)',
    true
  );
  assert.equal(lingueeMiss.category, 'runtime_error');

  const templateConfig = classifyBenchmarkError(
    "[example-template] Wtyczka tłumacza 'Przykładowy Szablon wtyczki' jest wyłączona",
    true
  );
  assert.equal(templateConfig.category, 'missing_config');

  const volcConfig = classifyBenchmarkError(
    '[volcengine] Błąd wykonania skryptu tłumacza: Error: Brak klucza API ByteDance Volcano — wpisz AccessKey ID i Secret w Ustawieniach wtyczki (volcengine.com)',
    true
  );
  assert.equal(volcConfig.category, 'missing_config');

  const pons = TRANSLATOR_ENGINE_BENCHMARKS.find((e) => e.id === 'pons')!;
  assert.ok(pons);
  assert.equal(pons.tested, true);
  assert.ok(pons.avgLatencyMs > 0);
  assert.ok(pons.overallScore > 60);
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

test('getRecommendedEnginesForUseCase dynamically merges extension manifest recommendations', () => {
  const hud = getRecommendedEnginesForUseCase('inplace_game_hud');
  assert.ok(hud.ocrIds.includes('windows_ocr'));
  assert.ok(hud.ocrIds.includes('ocr_space'));
  assert.ok(hud.translatorIds.includes('GoogleFree'));
  assert.ok(hud.translatorIds.includes('modernmt'));
  assert.ok(hud.translatorIds.includes('fallback'));

  const manhwa = getRecommendedEnginesForUseCase('manhwa_ko');
  assert.ok(manhwa.translatorIds.includes('lara'));
  assert.ok(manhwa.translatorIds.includes('fallback'));
});

test('all bundled dynamic translators and OCR engines are present immediately on load and never drop to 3', () => {
  assert.ok(
    INITIAL_TRANSLATOR_IDS_ON_LOAD.length >= 34,
    `Expected >=34 translators on initial load, got ${INITIAL_TRANSLATOR_IDS_ON_LOAD.length}`
  );
  assert.ok(
    INITIAL_PENDING_TRANSLATOR_IDS_ON_LOAD.length >= 10,
    `Expected >=10 pending translators on initial load (not 3), got ${INITIAL_PENDING_TRANSLATOR_IDS_ON_LOAD.length}`
  );
  for (const expectedId of ['DeepL', 'CustomLLM', 'GrokWeb', 'baidu', 'papago', 'niutrans', 'yandex', 'gemini', 'hy_mt3']) {
    assert.ok(
      INITIAL_PENDING_TRANSLATOR_IDS_ON_LOAD.includes(expectedId),
      `Missing pending translator ${expectedId} on initial load`
    );
  }
  assert.ok(
    INITIAL_TRANSLATOR_IDS_ON_LOAD.includes('alibaba'),
    'Expected alibaba translator in initial catalog'
  );
  assert.ok(
    INITIAL_OCR_IDS_ON_LOAD.includes('ocr_space') && INITIAL_OCR_IDS_ON_LOAD.includes('google_vision_free'),
    'Expected dynamic OCR engines on initial load'
  );

  // Calling registerDynamicExtensionMetadata with empty arrays must never wipe existing catalogs
  registerDynamicExtensionMetadata([], []);
  const pendingAfterEmpty = getTopEnginesForUseCase('inplace_game_hud').translatorPending.map((e) => e.id);
  assert.ok(
    pendingAfterEmpty.length >= 10,
    `Empty registerDynamicExtensionMetadata([], []) must not drop translators to 3 (got ${pendingAfterEmpty.length})`
  );
});

test('multi-reference chrF++, LLM chatty/leakage penalties, Rust inpaint_bounds, and profileConsistency work end-to-end', () => {
  const stealthSample = TRANSLATION_BENCHMARK_CORPUS.find((s) => s.id === 'smp_hud_stealth_prompt')!;
  assert.ok(stealthSample.referenceTranslations && stealthSample.referenceTranslations.length > 0);

  // Alternative natural wording from LLM ("DODAJ DO LISTY ŻYCZEŃ NA STEAM") hits 100% chrF++ via referenceTranslations
  const altRefSample = TRANSLATION_BENCHMARK_CORPUS.find((s) => s.id === 'smp_hud_wishlist')!;
  const cleanAltEval = evaluateTranslationSample('DODAJ DO LISTY ŻYCZEŃ NA STEAM', altRefSample, 'CustomLLM');
  assert.equal(cleanAltEval.chrfScore, 100);
  assert.equal(cleanAltEval.chattyPenalty, 0);

  // Chatty LLM preamble + markdown fence is heavily penalized
  const chattyEval = evaluateTranslationSample(
    'Oto tłumaczenie:\n```DODAJ DO LISTY ŻYCZEŃ NA STEAM```',
    altRefSample,
    'CustomLLM'
  );
  assert.equal(chattyEval.hasChattyPreamble, true);
  assert.ok((chattyEval.chattyPenalty ?? 0) >= 25);
  assert.ok(chattyEval.compositeScore < cleanAltEval.compositeScore - 20);

  // CJK leakage in JA->PL gets untranslatedPenalty
  const jaSample = TRANSLATION_BENCHMARK_CORPUS.find((s) => s.id === 'smp_manga_keigo')!;
  const leakedJaEval = evaluateTranslationSample(
    'Senpai, 無茶な戦い方をしたら命 nie przeżyjesz!',
    jaSample,
    'CustomLLM'
  );
  assert.ok((leakedJaEval.untranslatedPenalty ?? 0) >= 8);

  // Refreshed 12/12 OCR engine vs partial 6/12 OCR engine profileConsistency checks
  const ppFull = OCR_ENGINE_BENCHMARKS.find((e) => e.id === 'pp_ocrv6')!;
  assert.equal(ppFull.tested, true);
  assert.equal(ppFull.testedScenesCount, 12);
  assert.equal(ppFull.profileConsistency?.hasWarning, false);

  const ocrCompleted = OCR_ENGINE_BENCHMARKS.find((e) => e.id === 'windows_ocr')!;
  assert.equal(ocrCompleted.tested, true);
  assert.equal(ocrCompleted.testedScenesCount, 12);
  assert.equal(ocrCompleted.profileConsistency?.hasWarning, false);

  // Simulated partial 6/12 OCR engine still raises missingCount=6 consistency warning
  const partialScenes: Record<string, any> = {};
  VISUAL_BENCHMARK_SCENES.slice(0, 6).forEach((sc) => {
    partialScenes[sc.id] = {
      success: true,
      durationMs: 250,
      recognizedText: sc.blocks.map((b) => b.sourceText).join('\n'),
      lines: [],
    };
  });
  saveUserMeasuredOcrEngine({
    id: 'baidu',
    tested: true,
    testedInEnvironment: 'user_pc_live',
    testedAt: new Date().toISOString(),
    datasetVersion: '2026.11.v2',
    successCount: 6,
    totalScenes: VISUAL_BENCHMARK_SCENES.length,
    avgLatencyMs: 250,
    p95LatencyMs: 250,
    errorReason: null,
    scenes: partialScenes,
  });
  const baiduPartial = OCR_ENGINE_BENCHMARKS.find((e) => e.id === 'baidu')!;
  assert.equal(baiduPartial.profileConsistency?.hasWarning, true);
  assert.equal(baiduPartial.profileConsistency?.missingCount, 6);

  // Rust inpaint_bounds & safe_bounds from ocrImageStructured propagate through evaluateOverlayAndGhosting
  const menuScene = VISUAL_BENCHMARK_SCENES[0];
  const firstBlock = menuScene.blocks[0];
  const customInpaint = {
    x: firstBlock.tightBounds.x - 10,
    y: firstBlock.tightBounds.y - 8,
    w: firstBlock.tightBounds.w + 20,
    h: firstBlock.tightBounds.h + 16,
  };
  saveUserMeasuredOcrEngine({
    id: 'rapid_ocr',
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
        recognizedText: firstBlock.sourceText,
        lines: [
          {
            text: firstBlock.sourceText,
            x: firstBlock.tightBounds.x,
            y: firstBlock.tightBounds.y,
            width: firstBlock.tightBounds.w,
            height: firstBlock.tightBounds.h,
            inpaint_bounds: customInpaint,
            safe_bounds: firstBlock.safeBounds,
          },
        ],
      },
    },
  });

  const overlayEval = evaluateOverlayAndGhosting(menuScene, 'rapid_ocr', 'GoogleFree', 0);
  assert.equal(overlayEval.usesRustLayoutGeometry, true);
  assert.deepEqual(overlayEval.blocks[0].inpaintBounds, customInpaint);
});

test('layout detector role exclusion, placeholder preservation, and specialized benchmark scenarios', () => {
  // 1. PP-DocLayout-S must never compete on text-recognition OCR podium; separated into layoutDetectors
  const hudRanking = getTopEnginesForUseCase('inplace_game_hud');
  assert.equal(
    hudRanking.ocrRanked.some((item) => item.engine.id === 'pp_doclayout'),
    false,
    'Layout detector should not be ranked among text recognition OCR engines'
  );
  assert.equal(
    hudRanking.layoutDetectors.some((eng) => eng.id === 'pp_doclayout'),
    true,
    'Tested layout detector should be returned in layoutDetectors'
  );

  // 2. Placeholder & keybind preservation penalty in evaluateTranslationSample
  const keybindSample = {
    id: 'test_keybind_sample',
    sourceText: 'Hold [SHIFT] + [E] to open Vault (%s sec, +15% speed)',
    referenceTranslation: 'Przytrzymaj [SHIFT] + [E], aby otworzyć Kryptę (%s s, +15% prędkości)',
    requiredTerms: ['krypt'],
    maxHudLengthRatio: 1.4,
    sourceLang: 'en',
    targetLang: 'pl',
  };
  const preservedEval = evaluateTranslationSample(
    'Przytrzymaj [SHIFT] + [E], aby otworzyć Kryptę (%s s, +15% prędkości)',
    keybindSample,
    'DeepL'
  );
  assert.equal(preservedEval.placeholderPreservationPct, 100);
  assert.deepEqual(preservedEval.missingPlaceholders, []);

  const mangledEval = evaluateTranslationSample(
    'Przytrzymaj Shift + E, aby otworzyć Kryptę (kilka sekund, premia prędkości)',
    keybindSample,
    'BadTranslator'
  );
  assert.ok((mangledEval.placeholderPreservationPct ?? 100) < 50);
  assert.ok((mangledEval.missingPlaceholders?.length ?? 0) >= 3);
  assert.ok(mangledEval.compositeScore < preservedEval.compositeScore - 10);

  // 3. Verify gender context pack & noisy HUD keybind sample exist with expected structure
  const genderPack = SUBTITLE_CHUNK_BENCHMARK_PACKS.find((p) => p.id === 'pack_rpg_gender_context');
  assert.ok(genderPack);
  assert.equal(genderPack.lines.length, 5);

  const noisyKeybind = NOISY_OCR_E2E_SAMPLES.find((s) => s.id === 'noisy_hud_keybind_scramble');
  assert.ok(noisyKeybind);
  assert.ok(noisyKeybind.dirtyOcrInput.includes('[SHIFT]'));

  // 4. Hybrid pipeline run persistence round-trip
  saveUserHybridPipelineResult({
    detectorId: 'pp_doclayout',
    recognizerId: 'pp_ocrv6:tiny',
    sceneId: 'scene_manga_vertical_ja',
    testedAt: '2026-11-13T10:00:00.000Z',
    detectorMs: 95,
    recognizerMs: 140,
    totalWarmMs: 235,
    cropTotalCount: 3,
    cropSuccessCount: 3,
    croppedTextAccuracyPct: 92,
    separationScore: 96,
    hybridScore: 93,
  });
  const exportedJson = exportAllMeasuredBenchmarksJson();
  const parsed = JSON.parse(exportedJson);
  assert.ok(parsed.hybridRuns['pp_doclayout+pp_ocrv6:tiny::scene_manga_vertical_ja']);
  assert.equal(
    parsed.hybridRuns['pp_doclayout+pp_ocrv6:tiny::scene_manga_vertical_ja'].hybridScore,
    93
  );
  assert.equal(hydrateUserMeasuredBenchmarksFromJson(exportedJson), true);
});

test('text-only OCR engines (lines=[], recognizedText non-empty) mark hasRealOcrSceneData=true without boxes and compute real CER', () => {
  const menuScene = VISUAL_BENCHMARK_SCENES[0];
  saveUserMeasuredOcrEngine({
    id: 'tesseract',
    tested: true,
    testedInEnvironment: 'user_pc_live',
    testedAt: new Date().toISOString(),
    successCount: 1,
    totalScenes: VISUAL_BENCHMARK_SCENES.length,
    avgLatencyMs: 600,
    p95LatencyMs: 600,
    errorReason: null,
    scenes: {
      [menuScene.id]: {
        success: true,
        durationMs: 600,
        recognizedText: 'CHRONICLES OF AETHERIA\nCONTINUE CAMPAIGN',
        lines: [],
      },
    },
  });

  const evalTesseract = evaluateOverlayAndGhosting(menuScene, 'tesseract', 'GoogleFree', 0);
  assert.equal(evalTesseract.hasRealOcrSceneData, true);
  assert.equal(evalTesseract.hasRealOcrBoundingBoxes, false);
  assert.equal(evalTesseract.avgBboxIoUPct, 0);
  assert.equal(evalTesseract.blocks[0].recognizedText, 'CHRONICLES OF AETHERIA');
  assert.equal(evalTesseract.blocks[0].isRealOcrMeasurement, true);
  // Blocks absent from recognizedText should report real missing CER instead of faked 0%
  const lastBlock = evalTesseract.blocks[evalTesseract.blocks.length - 1];
  assert.equal(lastBlock.recognizedText, '');
  assert.ok(lastBlock.cerPct >= 90);
});

test('credibility improvements #1-#5: RW/FP scoring, pixel PSNR/SSIM blend, E2E combo, dictionary exclusion, device buckets, scale stress', () => {
  // #5a. Device bucket classification & 2 scale stress scenes appended to ALL without changing core 12
  assert.equal(VISUAL_BENCHMARK_SCENES.length, 12);
  assert.equal(SCALE_STRESS_BENCHMARK_SCENES.length, 2);
  assert.ok(
    SCALE_STRESS_BENCHMARK_SCENES.every((sc) =>
      ALL_VISUAL_BENCHMARK_SCENES.some((allSc) => allSc.id === sc.id)
    )
  );
  assert.equal(
    classifyOcrDeviceBucket({ id: 'pp_ocrv6:small', category: 'offline', executionProfile: null }),
    'gpu'
  );
  assert.equal(
    classifyOcrDeviceBucket({ id: 'windows_ocr', category: 'offline', executionProfile: { device: 'cpu' } }),
    'cpu'
  );
  assert.equal(
    classifyOcrDeviceBucket({ id: 'ocr_space', category: 'web_free', executionProfile: null }),
    'cloud'
  );

  // #4. Dedicated dictionary exclusion + extended cross_lang/dictionary corpora
  const ranking = getTopEnginesForUseCase('inplace_game_hud');
  assert.equal(
    ranking.translatorRanked.some((r) => r.engine.id === 'cambridge' || r.engine.id === 'linguee'),
    false,
    'Dictionary engines must not rank in main MT podium'
  );
  assert.equal(
    ranking.translatorPending.some((p) => p.id === 'cambridge' || p.id === 'linguee'),
    false,
    'Dictionary engines must not clutter main MT pending list'
  );
  assert.ok(ranking.dictionaryEngines.some((d) => d.id === 'cambridge'));
  assert.ok(ranking.dictionaryEngines.some((d) => d.id === 'linguee'));
  assert.equal(CROSS_LANG_TRANSLATION_SAMPLES.length, 4);
  assert.equal(DICTIONARY_BENCHMARK_SAMPLES.length, 5);

  const crossSample = CROSS_LANG_TRANSLATION_SAMPLES[0];
  const crossEval = evaluateTranslationSample(
    crossSample.referenceTranslation,
    {
      ...crossSample,
      domain: 'general_web',
      domainLabel: 'Cross-Lang',
      engineOutputs: {},
    },
    'GoogleFree'
  );
  assert.equal(crossEval.chrfScore, 100);
  assert.ok(crossEval.compositeScore >= 85);

  // #2. Pixel inpaint report persistence + idempotency + ghostingFree blend
  const beforeRapid = OCR_ENGINE_BENCHMARKS.find((e) => e.id === 'rapid_ocr')!;
  const prevGhosting = beforeRapid.scores.ghostingFree;
  const savedFirst = saveUserPixelInpaintReport('rapid_ocr', VISUAL_BENCHMARK_SCENES[0].id, {
    psnrDb: 48.5,
    ssimPct: 97.2,
    perimeterDeltaE: 1.4,
    cleanScore100: 98,
    evaluatedPixels: 1400,
    verdictLabel: 'Czysty',
  });
  assert.equal(savedFirst, true);
  const savedDuplicate = saveUserPixelInpaintReport('rapid_ocr', VISUAL_BENCHMARK_SCENES[0].id, {
    psnrDb: 48.5,
    ssimPct: 97.2,
    perimeterDeltaE: 1.4,
    cleanScore100: 98,
    evaluatedPixels: 1400,
    verdictLabel: 'Czysty',
  });
  assert.equal(savedDuplicate, false);
  const afterRapid = OCR_ENGINE_BENCHMARKS.find((e) => e.id === 'rapid_ocr')!;
  assert.ok(afterRapid.avgPixelPsnrDb && afterRapid.avgPixelPsnrDb >= 48);
  assert.ok(afterRapid.avgPixelSsimPct && afterRapid.avgPixelSsimPct >= 97);
  assert.ok(afterRapid.scores.ghostingFree >= Math.min(prevGhosting, 90));

  // #1. Real-world PNG score & empty-frame FP hallucination penalty adjust OCR score
  const rwTestScenes: Record<string, any> = {};
  VISUAL_BENCHMARK_SCENES.slice(0, 2).forEach((sc) => {
    rwTestScenes[sc.id] = {
      success: true,
      durationMs: 240,
      recognizedText: sc.blocks.map((b) => b.sourceText).join('\n'),
      lines: sc.blocks.map((b) => ({
        text: b.sourceText,
        x: b.tightBounds.x,
        y: b.tightBounds.y,
        width: b.tightBounds.w,
        height: b.tightBounds.h,
      })),
    };
  });
  saveUserMeasuredOcrEngine({
    id: 'baidu',
    tested: true,
    testedInEnvironment: 'user_pc_live',
    testedAt: new Date().toISOString(),
    successCount: 2,
    totalScenes: VISUAL_BENCHMARK_SCENES.length,
    avgLatencyMs: 240,
    p95LatencyMs: 240,
    errorReason: null,
    scenes: rwTestScenes,
  });
  const baseBaidu = OCR_ENGINE_BENCHMARKS.find((e) => e.id === 'baidu')!.overallScore;

  // Now record heavy hallucination on empty frame -> score drops
  rwTestScenes[EMPTY_FRAME_BENCHMARK_SCENES[0].id] = {
    success: true,
    durationMs: 220,
    recognizedText: 'HALLUCINATED TEXT LINES FROM RADAR UI ARTIFACTS',
    lines: [{ text: 'HALLUCINATED TEXT LINES FROM RADAR UI ARTIFACTS', x: 10, y: 10, width: 200, height: 20 }],
  };
  rwTestScenes[REAL_WORLD_BENCHMARK_SCENES[0].id] = {
    success: true,
    durationMs: 260,
    recognizedText: '',
    lines: [],
  };
  saveUserMeasuredOcrEngine({
    id: 'baidu',
    tested: true,
    testedInEnvironment: 'user_pc_live',
    testedAt: new Date().toISOString(),
    successCount: 2,
    totalScenes: VISUAL_BENCHMARK_SCENES.length,
    avgLatencyMs: 240,
    p95LatencyMs: 240,
    errorReason: null,
    scenes: rwTestScenes,
  });
  const penalizedBaidu = OCR_ENGINE_BENCHMARKS.find((e) => e.id === 'baidu')!;
  assert.equal(penalizedBaidu.emptyFrameTestedCount, 1);
  assert.ok((penalizedBaidu.emptyFrameCleanScore ?? 100) < 60);
  assert.ok(penalizedBaidu.overallScore < baseBaidu);

  // #3. Joint E2E combo ranking transitions from modeled_pipeline -> measured_e2e
  const topBefore = evaluateRecommendedE2eCombo(
    ranking.ocrRanked,
    ranking.translatorRanked,
    getMergedEmpiricalStore()
  );
  assert.ok(topBefore !== null);
  saveUserE2ePipelineRun({
    sceneId: VISUAL_BENCHMARK_SCENES[0].id,
    sceneTitle: VISUAL_BENCHMARK_SCENES[0].title,
    sceneOrigin: 'synthetic',
    ocrEngineId: ranking.ocrRanked[0].engine.id,
    translatorId: ranking.translatorRanked[0].engine.id,
    testedAt: new Date().toISOString(),
    ocrDurationMs: 210,
    translateDurationMs: 140,
    totalDurationMs: 350,
    blocksTotal: 4,
    blocksRecognized: 4,
    avgOcrAccuracyPct: 95,
    e2eTranslationChrfPct: 91,
    avgOverflowPct: 0,
    e2eScore: 94,
    blocks: [],
  });
  const afterE2e = getTopEnginesForUseCase('inplace_game_hud').recommendedE2eCombo;
  assert.ok(afterE2e !== null);
  assert.equal(afterE2e?.source, 'measured_e2e');
  assert.ok((afterE2e?.measuredE2eScenesCount ?? 0) >= 1);
});

test('profile builders merge dynamic extension metadata and record untested user_pc_live errors consistently', () => {
  registerDynamicExtensionMetadata(
    [
      {
        id: 'custom_dyn_tr',
        name: 'Custom Dyn Translator',
        version: '2.3.0',
        description: 'Custom test translator',
        author: 'Test',
        enabled: true,
        executionType: 'llm',
        specialization: 'Custom LLM Spec',
        bestFor: ['Dialogue'],
        weaknesses: ['Rate limit'],
      },
    ],
    [
      {
        id: 'custom_dyn_ocr',
        name: 'Custom Dyn OCR',
        version: '1.4.0',
        description: 'Custom test OCR',
        author: 'Test',
        enabled: true,
        bestFor: ['Manga'],
        weaknesses: ['Slow'],
      },
    ]
  );

  saveUserMeasuredOcrEngine({
    id: 'custom_dyn_ocr',
    tested: false,
    testedInEnvironment: 'user_pc_live',
    testedAt: new Date().toISOString(),
    successCount: 0,
    totalScenes: VISUAL_BENCHMARK_SCENES.length,
    avgLatencyMs: null,
    p95LatencyMs: null,
    errorReason: '[custom_dyn_ocr] Brak klucza API testowego',
    scenes: {},
  });

  const dynTr = TRANSLATOR_ENGINE_BENCHMARKS.find((e) => e.id === 'custom_dyn_tr');
  assert.ok(dynTr);
  assert.equal(dynTr.badge, 'JS v2.3.0');
  assert.equal(dynTr.category, 'llm');
  assert.equal(dynTr.tested, false);

  const dynOcr = OCR_ENGINE_BENCHMARKS.find((e) => e.id === 'custom_dyn_ocr');
  assert.ok(dynOcr);
  assert.equal(dynOcr.badge, 'JS v1.4.0');
  assert.equal(dynOcr.tested, false);
  assert.equal(dynOcr.failedOnUserPc, true);
  assert.equal(dynOcr.errorCategory, 'missing_config');
  assert.ok(dynOcr.pendingReason?.includes('Brak klucza API testowego'));
});

test('getTranslatorBenchmarkById resolves legacy aliases and prefixed plugin IDs', () => {
  assert.equal(getTranslatorBenchmarkById('google').id, 'GoogleFree');
  assert.equal(getTranslatorBenchmarkById('google_free_translator').id, 'GoogleFree');
  assert.equal(getTranslatorBenchmarkById('plugin:deepl_translator').id, 'DeepL');
  assert.equal(getTranslatorBenchmarkById('custom_llm').id, 'CustomLLM');
  assert.equal(getTranslatorBenchmarkById('custom_llm_translator').id, 'CustomLLM');
  assert.equal(getTranslatorBenchmarkById('opus_mt_translator').id, 'opus_mt');
  assert.equal(getTranslatorBenchmarkById('Grok').id, 'Grok');
  assert.equal(getTranslatorBenchmarkById('GrokWeb').id, 'GrokWeb');
  assert.equal(getTranslatorBenchmarkById('grok_translator').id, 'Grok');
  assert.equal(getTranslatorBenchmarkById('grok').id, 'Grok');
  assert.equal(getTranslatorBenchmarkById('deepl').id, 'DeepL');
  assert.equal(getTranslatorBenchmarkById('googlefree').id, 'GoogleFree');
  assert.equal(getTranslatorBenchmarkById('opus').id, 'opus_mt');
  assert.equal(getTranslatorBenchmarkById('grok_web_translator').id, 'GrokWeb');
  assert.equal(getTranslatorBenchmarkById('grokweb').id, 'GrokWeb');
});

test('getOcrBenchmarkById resolves canonical and aliased OCR IDs', () => {
  assert.equal(getOcrBenchmarkById('windows_ocr').id, 'windows_ocr');
  assert.equal(getOcrBenchmarkById('windows_local').id, 'windows_ocr');
  assert.equal(getOcrBenchmarkById('pp_ocrv6').id, 'pp_ocrv6');
  assert.equal(getOcrBenchmarkById('pp_ocrv6:tiny').id, 'pp_ocrv6:tiny');
  assert.equal(getOcrBenchmarkById('ppocrv6:base').id, 'pp_ocrv6:medium');
  assert.equal(getOcrBenchmarkById('google_free').id, 'google_vision_free');
  assert.equal(getOcrBenchmarkById('google_vision_free').id, 'google_vision_free');
});

test('hydrateUserMeasuredBenchmarksFromJson and getMergedEmpiricalStore merge and preserve store sections', () => {
  const ok = hydrateUserMeasuredBenchmarksFromJson(
    JSON.stringify({
      subtitleChunks: {
        'DeepL::pack1': {
          packId: 'pack1',
          translatorId: 'DeepL',
          testedAt: '2026-06-01T00:00:00.000Z',
          durationMs: 100,
          lineAlignmentPct: 100,
          tagPreservationPct: 100,
          glossaryAdherencePct: 100,
          chrfScore: 90,
          compositeScore: 95,
          lineCount: 2,
          aligned: true,
        },
      },
      blindAbMatches: [
        {
          id: 'ab-1',
          createdAt: '2026-06-01T00:00:00.000Z',
          sampleId: 'smp1',
          leftEngineId: 'DeepL',
          rightEngineId: 'GoogleFree',
          winner: 'left',
        },
      ],
      hardwareSnapshot: {
        platform: 'win32',
        arch: 'x64',
        cpuModel: 'TestCPU',
        cpuCores: 8,
        totalRamMb: 16384,
      },
    })
  );
  assert.equal(ok, true);
  const merged = getMergedEmpiricalStore();
  assert.equal(merged.subtitleChunks?.['DeepL::pack1']?.compositeScore, 95);
  assert.ok(merged.blindAbMatches?.some((m) => m.id === 'ab-1'));
  assert.equal(merged.hardwareSnapshot?.cpuModel, 'TestCPU');

  const empty = normalizeEmpiricalStore(null);
  assert.deepEqual(empty.dubbingRuns, {});
  assert.deepEqual(empty.glossaryRuns, {});
  assert.deepEqual(empty.blindAbMatches, []);

  saveUserDubbingBenchmark({
    engineId: 'gemini-tts',
    asrEngineId: 'whisper',
    testedAt: '2026-06-01T00:00:00.000Z',
    durationMs: 250,
    expectedText: 'Hello',
    transcribedText: 'Hello',
    wordSimilarityPct: 100,
    ttsSpeedRealtime: 2.0,
    compositeScore: 98,
  });
  saveUserGlossaryComplianceResult({
    packId: 'g1',
    translatorId: 'DeepL',
    testedAt: '2026-06-01T00:00:00.000Z',
    durationMs: 120,
    glossaryAdherencePct: 100,
    termsExpected: 1,
    termsMatched: 1,
    consistentTermsPct: 100,
    violations: [],
    compositeScore: 100,
  });
  const afterSave = getMergedEmpiricalStore();
  assert.equal(afterSave.dubbingRuns?.['gemini-tts+whisper']?.compositeScore, 98);
  assert.equal(afterSave.glossaryRuns?.['DeepL::g1']?.compositeScore, 100);
});




