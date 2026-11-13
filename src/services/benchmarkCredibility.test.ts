import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  calcCerPct,
  calcChrfPct,
  REAL_WORLD_BENCHMARK_SCENES,
  EMPTY_FRAME_BENCHMARK_SCENES,
  CONTEXTUAL_DIALOGUE_PACKS,
  evaluateEmptyFrameFalsePositives,
  aggregateEmptyFrameStats,
  evaluateE2ePipelineRun,
  evaluateContextualDialoguePack,
  buildLlmJudgePrompt,
  parseLlmJudgeResponse,
  computeSplitTranslatorScores,
} from './benchmarkCredibility.ts';
import { matchOcrLinesToBlocks, resolveSceneOcrLang } from './benchmarkMetrics.ts';
import {
  VISUAL_BENCHMARK_SCENES,
  ALL_VISUAL_BENCHMARK_SCENES,
  SCALE_STRESS_BENCHMARK_SCENES,
  DIACRITICS_RTL_OCR_SCENES,
  TRANSLATOR_ENGINE_BENCHMARKS,
  evaluateOverlayAndGhosting,
} from './benchmarkEngine.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../../');

test('Real-World PNG pack and combined visual scenes satisfy structure and PNG integrity on disk', () => {
  assert.equal(VISUAL_BENCHMARK_SCENES.length, 12);
  assert.equal(REAL_WORLD_BENCHMARK_SCENES.length, 3);
  assert.equal(EMPTY_FRAME_BENCHMARK_SCENES.length, 2);
  assert.equal(SCALE_STRESS_BENCHMARK_SCENES.length, 2);
  assert.equal(DIACRITICS_RTL_OCR_SCENES.length, 2);
  assert.equal(ALL_VISUAL_BENCHMARK_SCENES.length, 23);

  for (const scene of REAL_WORLD_BENCHMARK_SCENES) {
    assert.equal(scene.sceneOrigin, 'real_world');
    assert.ok(scene.assetUrl && scene.assetUrl.startsWith('/benchmarks/'));
    const diskPath = path.join(rootDir, 'public', scene.assetUrl.replace(/^\//, ''));
    assert.ok(fs.existsSync(diskPath), `Missing real-world PNG asset: ${diskPath}`);
    const buf = fs.readFileSync(diskPath);
    assert.ok(buf.length > 1024, `PNG asset too small: ${diskPath}`);
    // Verify PNG signature bytes
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    // Verify IHDR dimensions are crisp >= 760x420 raster PNG matching ~1.81 aspect ratio
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    assert.ok(width >= 760 && width <= 1920, `Unexpected PNG width: ${width}`);
    assert.ok(height >= 420 && height <= 1080, `Unexpected PNG height: ${height}`);
  }
});

test('Empty-frame anti-hallucination evaluator awards 100 on 0 text and penalizes false positives', () => {
  const cleanEval = evaluateEmptyFrameFalsePositives({
    sceneId: 'empty_hud_chrome_notext',
    sceneTitle: 'FP-1',
    lines: [],
    recognizedText: '   ',
  });
  assert.equal(cleanEval.falsePositiveDetected, false);
  assert.equal(cleanEval.hallucinatedLinesCount, 0);
  assert.equal(cleanEval.hallucinatedCharsCount, 0);
  assert.equal(cleanEval.falsePositiveScore, 100);

  const hallucinatedEval = evaluateEmptyFrameFalsePositives({
    sceneId: 'empty_manga_halftone_notext',
    sceneTitle: 'FP-2',
    lines: [{ text: 'III' }, { text: '00/10' }],
    recognizedText: 'III\n00/10',
  });
  assert.equal(hallucinatedEval.falsePositiveDetected, true);
  assert.equal(hallucinatedEval.hallucinatedLinesCount, 2);
  assert.equal(hallucinatedEval.hallucinatedCharsCount, 8);
  assert.ok(hallucinatedEval.falsePositiveScore < 100 && hallucinatedEval.falsePositiveScore >= 0);

  const fallbackTextEval = evaluateEmptyFrameFalsePositives({
    sceneId: 'empty_hud_chrome_notext',
    sceneTitle: 'FP-1',
    lines: undefined,
    recognizedText: 'HP 999',
  });
  assert.equal(fallbackTextEval.falsePositiveDetected, true);
  assert.equal(fallbackTextEval.hallucinatedLinesCount, 1);

  const stats = aggregateEmptyFrameStats({
    empty_hud_chrome_notext: { success: true, lines: [], recognizedText: '' },
    empty_manga_halftone_notext: { success: true, lines: [{ text: 'NOISE' }], recognizedText: 'NOISE' },
  });
  assert.equal(stats.emptyFrameTestedCount, 2);
  assert.equal(stats.falsePositiveCount, 1);
  assert.equal(stats.falsePositiveRatePct, 50);
  assert.ok(stats.emptyFrameCleanScore !== null && stats.emptyFrameCleanScore < 100);
});

test('Zero-block empty frames do not produce NaN in matchOcrLinesToBlocks, resolveSceneOcrLang, or evaluateOverlayAndGhosting', () => {
  for (const emptyScene of EMPTY_FRAME_BENCHMARK_SCENES) {
    assert.equal(emptyScene.isEmptyFrame, true);
    assert.equal(emptyScene.blocks.length, 0);

    const lang = resolveSceneOcrLang(emptyScene);
    assert.ok(lang === 'ja' || lang === 'eng' || lang === 'auto');

    const match = matchOcrLinesToBlocks([], [{ text: 'ghost', x: 10, y: 10, width: 40, height: 15 }]);
    assert.deepEqual(match.matchesByBlockId, {});
    assert.equal(match.separationScore, 100);

    const overlay = evaluateOverlayAndGhosting(
      emptyScene as unknown as (typeof VISUAL_BENCHMARK_SCENES)[number],
      'windows_ocr',
      'GoogleFree'
    );
    assert.equal(Number.isFinite(overlay.overallVisualScore), true);
    assert.equal(Number.isFinite(overlay.avgCerPct), true);
    assert.equal(Number.isFinite(overlay.avgSafeOverflowPct), true);
    assert.equal(overlay.collisionCount, 0);
  }
});

test('True End-to-End pipeline rewards accurate OCR over garbled or missed OCR blocks', () => {
  const scene = REAL_WORLD_BENCHMARK_SCENES[0];
  const perfectOcrLines = scene.blocks.map((blk) => ({
    text: blk.sourceText.replace(/\n/g, ' '),
    x: blk.tightBounds.x,
    y: blk.tightBounds.y,
    width: blk.tightBounds.w,
    height: blk.tightBounds.h,
  }));
  const perfectTranslations: Record<string, string> = {};
  for (const blk of scene.blocks) {
    perfectTranslations[blk.id] = blk.translations.GoogleFree;
  }

  const perfectRun = evaluateE2ePipelineRun({
    scene,
    ocrEngineId: 'windows_ocr',
    translatorId: 'GoogleFree',
    ocrLines: perfectOcrLines,
    ocrDurationMs: 210,
    translateDurationMs: 340,
    translatedByBlockId: perfectTranslations,
  });

  // Degraded run: block 1 garbled, block 2 dropped completely, block 3 broken
  const degradedRun = evaluateE2ePipelineRun({
    scene,
    ocrEngineId: 'tesseract_cli',
    translatorId: 'GoogleFree',
    ocrLines: [
      {
        text: 'ACT lV: ClTADEl 0F A5HES',
        x: scene.blocks[0].tightBounds.x,
        y: scene.blocks[0].tightBounds.y,
        width: scene.blocks[0].tightBounds.w,
        height: scene.blocks[0].tightBounds.h,
      },
      {
        text: 'H0LD F TRCK QST',
        x: scene.blocks[2].tightBounds.x,
        y: scene.blocks[2].tightBounds.y,
        width: scene.blocks[2].tightBounds.w,
        height: scene.blocks[2].tightBounds.h,
      },
    ],
    ocrDurationMs: 750,
    translateDurationMs: 340,
    translatedByBlockId: {
      [scene.blocks[0].id]: 'AKT lV: cytadel popiolu',
      [scene.blocks[2].id]: 'trzymaj f track',
    },
  });

  assert.equal(perfectRun.blocksTotal, 3);
  assert.equal(perfectRun.blocksRecognized, 3);
  assert.equal(degradedRun.blocksRecognized, 2);
  assert.equal(degradedRun.blocks[1].droppedByOcr, true);
  assert.ok(perfectRun.e2eScore > degradedRun.e2eScore);
  assert.ok(perfectRun.e2eTranslationChrfPct > degradedRun.e2eTranslationChrfPct);
  assert.ok(perfectRun.avgOcrAccuracyPct > degradedRun.avgOcrAccuracyPct);
  assert.equal(calcCerPct('hello', 'hello'), 0);
  assert.ok(calcChrfPct('Złam pieczęć', 'Złam obsydianową pieczęć') > 40);
});

test('Multi-line contextual dialogue packs check gender continuity, polite register, and terminology consistency', () => {
  const genderPack = CONTEXTUAL_DIALOGUE_PACKS.find((p) => p.id === 'ctx_fem_commander_gender')!;
  const femConsistentRaw = genderPack.turns.map((t) => `${t.index}. ${t.referenceTranslation}`).join('\n');
  const femGood = evaluateContextualDialoguePack({
    pack: genderPack,
    translatorId: 'DeepL',
    rawResponse: femConsistentRaw,
    durationMs: 420,
  });
  assert.equal(femGood.lineAlignmentPct, 100);
  assert.equal(femGood.genderConsistencyPct, 100);
  assert.ok(femGood.compositeScore >= 90);

  const mascDriftRaw = [
    '1. Dowódca Lyra klęknął przy strzaskanej bramie, ściskając swoje ostrze mrozu.',
    '2. Byłem rozstawiony na wschodniej strażnicy, zanim rozpoczęło się oblężenie.',
    '3. Ostrzegałem radę, ale nikt mnie nie posłuchał.',
    '4. Jestem gotowy zejść do krypty sam .',
    '5. Jeśli polegnę tej nocy, powiedz mojej siostrze, że dotrzymałem przysięgi.',
  ].join('\n');
  const femDrift = evaluateContextualDialoguePack({
    pack: genderPack,
    translatorId: 'WeakMT',
    rawResponse: mascDriftRaw,
    durationMs: 380,
  });
  assert.equal(femDrift.genderConsistencyPct, 0);
  assert.ok(femDrift.compositeScore < femGood.compositeScore);

  const keigoPack = CONTEXTUAL_DIALOGUE_PACKS.find((p) => p.id === 'ctx_polite_keigo_register')!;
  const casualLeakRaw = [
    '1. Panie Dowódco, awangarda wroga zbliża się do bramy.',
    '2. Jeśli rozkazujesz mi, od razu poprowadzę oddział.',
    '3. Nie przemęczaj się za bardzo.',
    '4. Obronię Pański zamek tym mieczem.',
  ].join('\n');
  const keigoBad = evaluateContextualDialoguePack({
    pack: keigoPack,
    translatorId: 'CasualMT',
    rawResponse: casualLeakRaw,
    durationMs: 310,
  });
  assert.ok(keigoBad.registerConsistencyPct < 100);
  assert.ok(keigoBad.turns.some((t) => t.issues.some((i) => i.includes('rejestr'))));

  const termPack = CONTEXTUAL_DIALOGUE_PACKS.find((p) => p.id === 'ctx_arpg_terminology_chain')!;
  const termConsistentRaw = termPack.turns.map((t) => `${t.index}. ${t.referenceTranslation}`).join('\n');
  const termGood = evaluateContextualDialoguePack({
    pack: termPack,
    translatorId: 'DeepL',
    rawResponse: termConsistentRaw,
    durationMs: 300,
  });
  assert.equal(termGood.terminologyConsistencyPct, 100);
});

test('LLM-as-a-Judge prompt builder & JSON response parser handle fenced JSON, clamping, penalties, and errors', () => {
  const prompt = buildLlmJudgePrompt({
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: 'Do NOT open the sealed gate!',
    referenceTranslation: 'NIE otwieraj zapieczętowanej bramy!',
    candidateTranslation: 'Otwórz zapieczętowaną bramę!',
    engineId: 'TestEngine',
  });
  assert.ok(prompt.includes('Do NOT open the sealed gate!'));
  assert.ok(prompt.includes('TestEngine'));
  assert.ok(prompt.includes('NIE otwieraj'));

  const fencedJson = 'Oto ocena:\n```json\n{"fidelity": 9, "naturalness": 0, "criticalErrors": ["Odwrócenie przeczenia (otwórz zamiast nie otwieraj)", "Błąd 2"], "verdict": "Poważne odwrócenie sensu."}\n```';
  const parsed = parseLlmJudgeResponse(fencedJson, {
    sampleId: 'sample_1',
    engineId: 'TestEngine',
    judgeModel: 'gpt-4o-mini',
  });
  assert.equal(parsed.fidelityScore, 5); // clamped 9 -> 5
  assert.equal(parsed.naturalnessScore, 1); // clamped 0 -> 1
  assert.equal(parsed.criticalErrors.length, 2);
  assert.ok(parsed.judgeScore100 < 50); // penalized by 2 * 14 = 28 pts

  assert.throws(() =>
    parseLlmJudgeResponse('   ', { sampleId: 's', engineId: 'e', judgeModel: 'm' })
  );
  assert.throws(() =>
    parseLlmJudgeResponse('Brak poprawnego JSON w odpowiedzi', { sampleId: 's', engineId: 'e', judgeModel: 'm' })
  );
});

test('Split translator scores keep supportedQualityScore independent of coverage completeness and populate catalog', () => {
  const split = computeSplitTranslatorScores({
    compositeScores: [92, 90, 91, 89, 93, 91, 91],
    testedCount: 7,
    totalCount: 24,
  });
  assert.equal(split.completenessPct, 29);
  assert.equal(split.supportedQualityScore, 91);

  assert.ok(TRANSLATOR_ENGINE_BENCHMARKS.length > 0);
  for (const profile of TRANSLATOR_ENGINE_BENCHMARKS) {
    assert.equal(Number.isFinite(profile.supportedQualityScore), true);
    assert.ok(profile.supportedQualityScore >= 0 && profile.supportedQualityScore <= 100);
  }
});
