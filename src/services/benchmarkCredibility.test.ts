import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeCer, computeChrfScore } from './benchmark/pureMetrics.ts';
import {
  REAL_WORLD_BENCHMARK_SCENES,
  EMPTY_FRAME_BENCHMARK_SCENES,
  CONTEXTUAL_DIALOGUE_PACKS,
  CONTRASTIVE_TRANSLATION_PAIRS,
  evaluateEmptyFrameFalsePositives,
  aggregateEmptyFrameStats,
  evaluateE2ePipelineRun,
  evaluateContextualDialoguePack,
  evaluateContrastivePairs,
  buildLlmJudgePrompt,
  parseLlmJudgeResponse,
  buildPairwiseLlmJudgePrompt,
  parsePairwiseLlmJudgeResponse,
  evaluatePairwiseSwapConsistency,
  computeSplitTranslatorScores,
  classifyExecutionProvenance,
  filterTrustedProfiles,
  analyzeTranslatorCloneOverlap,
} from './benchmarkCredibility.ts';
import {
  matchOcrLinesToBlocks,
  resolveSceneOcrLang,
  detectStubOrEchoTranslation,
  matchesTermBoundary,
  detectPolarityMismatch,
} from './benchmarkMetrics.ts';
import { computePixelInpaintingQuality } from './benchmarkAdvanced.ts';
import {
  VISUAL_BENCHMARK_SCENES,
  ALL_VISUAL_BENCHMARK_SCENES,
  SCALE_STRESS_BENCHMARK_SCENES,
  DIACRITICS_RTL_OCR_SCENES,
  OCR_ENGINE_BENCHMARKS,
  TRANSLATOR_ENGINE_BENCHMARKS,
  evaluateOverlayAndGhosting,
  getTopEnginesForUseCase,
  ensureMeasuredBenchmarkDataLoaded,
} from './benchmarkEngine.ts';

await ensureMeasuredBenchmarkDataLoaded();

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
  assert.equal(computeCer('hello', 'hello'), 0);
  assert.ok(computeChrfScore('Złam pieczęć', 'Złam obsydianową pieczęć') > 40);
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
  assert.ok(keigoBad.turns.some((t) => t.issues.some((i) => /rejestr|register/i.test(i))));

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

test('Anti-stub, anti-echo, and baseline cleanup reject placeholders and mark Grok/opus_mt untested', () => {
  assert.equal(detectStubOrEchoTranslation('', 'Hello world').reason, 'empty');
  assert.equal(detectStubOrEchoTranslation('MOCK_TRANSLATION', 'Hello world').reason, 'stub_placeholder');
  assert.equal(detectStubOrEchoTranslation('[Not implemented]', 'Hello world').reason, 'stub_placeholder');
  assert.equal(detectStubOrEchoTranslation('[opus_mt_not_loaded]', 'Hello world').reason, 'stub_placeholder');
  assert.equal(detectStubOrEchoTranslation('Error: API key missing', 'Hello world').reason, 'error_string');
  assert.equal(
    detectStubOrEchoTranslation('Open the sealed gate now.', 'Open the sealed gate now.', 'en', 'pl').reason,
    'source_echo'
  );
  assert.equal(
    detectStubOrEchoTranslation('Otwórz zapieczętowaną bramę teraz.', 'Open the sealed gate now.', 'en', 'pl').isStubOrEcho,
    false
  );

  const grok = TRANSLATOR_ENGINE_BENCHMARKS.find((t) => t.id === 'Grok');
  const opus = TRANSLATOR_ENGINE_BENCHMARKS.find((t) => t.id === 'opus_mt');
  assert.ok(grok, 'Expected Grok metadata entry');
  assert.ok(opus, 'Expected opus_mt metadata entry');
  assert.equal(grok.tested, false);
  // opus_mt has now been live-measured on user PC with real Marian ONNX weights
  assert.equal(opus.tested, true);
  assert.ok((opus.testedSamplesCount ?? 0) > 0, 'Measured opus_mt must have real samples');
  assert.ok(opus.overallScore > 0, 'Measured opus_mt must have non-zero score');
});

test('Unicode boundary matching and polarity parity catch false positives and temporal expletives cleanly', () => {
  // 'nie' must NOT match inside 'niebieski', 'sam' must NOT match inside 'sama'
  assert.equal(matchesTermBoundary('Niebieski kryształ lśni.', 'nie'), false);
  assert.equal(matchesTermBoundary('Nie otwieraj tej skrzyni.', 'nie'), true);
  assert.equal(matchesTermBoundary('Stała sama przed bramą.', 'sam'), false);
  assert.equal(matchesTermBoundary('Stał sam przed bramą.', 'sam'), true);

  // Negation dropped => mismatch
  const droppedNeg = detectPolarityMismatch('Do not open the obsidian gate.', 'Otwórz obsydianową bramę.', 'en');
  assert.equal(droppedNeg.mismatch, true);
  assert.equal(droppedNeg.sourceNegated, true);
  assert.equal(droppedNeg.hypothesisNegated, false);

  // Faithful negation => ok
  const keptNeg = detectPolarityMismatch('Do not open the obsidian gate.', 'Nie otwieraj obsydianowej bramy.', 'en');
  assert.equal(keptNeg.mismatch, false);

  // Polish temporal expletive negation ("until" -> "dopóki ... nie") must NOT trigger polarity mismatch
  const expletiveOk = detectPolarityMismatch('Attack until the barrier collapses.', 'Atakuj, dopóki bariera nie upadnie.', 'en');
  assert.equal(expletiveOk.mismatch, false);
});

test('Translator clone detector flags >=85% identical outputs relative to canonical engine', () => {
  const canonicalSamples: Record<string, string> = {
    s1: 'Naciśnij E, aby podnieść relikt.',
    s2: 'Zapisz postęp przed wejściem na arenę.',
    s3: 'Nie otwieraj bramy w trakcie zaćmienia.',
    s4: 'Tylko uzdrowiciele mogą przekroczyć próg.',
    s5: 'Pozostało pięć sekund do końca rundy.',
    s6: 'Poziom trudności został podniesiony.',
  };
  const overlap = analyzeTranslatorCloneOverlap([
    { id: 'GoogleFree', tested: true, samples: canonicalSamples },
    { id: 'CloneBot', tested: true, samples: { ...canonicalSamples } },
    {
      id: 'DeepL',
      tested: true,
      samples: {
        s1: 'Wciśnij [E], by zebrać artefakt.',
        s2: 'Zachowaj stan gry zanim wejdziesz na arenę.',
        s3: 'Wstrzymaj otwarcie wrót podczas zaćmienia.',
        s4: 'Wyłącznie medycy mają wstęp do sanktuarium.',
        s5: 'Pięć sekund do zamknięcia tury.',
        s6: 'Zwiększono stopień wyzwania.',
      },
    },
  ]);
  assert.ok(overlap['CloneBot']);
  assert.equal(overlap['CloneBot'].cloneOfEngineId, 'GoogleFree');
  assert.equal(overlap['CloneBot'].overlapPct, 100);
  assert.equal(overlap['DeepL'], undefined);
});

test('Environment provenance classifier separates native PC, baseline, and browser polyfill simulation', () => {
  const pcProv = classifyExecutionProvenance('user_pc_live', true);
  assert.equal(pcProv.kind, 'user_pc_live');
  assert.equal(pcProv.isSimulated, false);
  assert.equal(pcProv.isLocalPc, true);

  const simProv = classifyExecutionProvenance('browser_polyfill_sim', true);
  assert.equal(simProv.kind, 'browser_polyfill_sim');
  assert.equal(simProv.isSimulated, true);

  const mockProfiles = [
    { id: 'a', tested: true, testedInEnvironment: 'user_pc_live' },
    { id: 'b', tested: true, testedInEnvironment: 'browser_polyfill_sim' },
    { id: 'c', tested: false, testedInEnvironment: null },
  ];
  const strict = filterTrustedProfiles(mockProfiles, { includeSimulated: false });
  assert.deepEqual(strict.map((p) => p.id), ['a', 'c']);
  const withSim = filterTrustedProfiles(mockProfiles, { includeSimulated: true });
  assert.deepEqual(withSim.map((p) => p.id), ['a', 'b', 'c']);

  const rankingDefault = getTopEnginesForUseCase('inplace_game_hud');
  assert.ok(rankingDefault.ocrRanked.every((r) => !r.engine.isSimulated));
});

test('Plain-text OCR engines set hasGeometryData=false with Real-World vs Synthetic split preserved', () => {
  const plainTextOcr = OCR_ENGINE_BENCHMARKS.filter((o) => o.tested && !o.hasGeometryData);
  const geomOcr = OCR_ENGINE_BENCHMARKS.filter((o) => o.tested && o.hasGeometryData);
  assert.ok(geomOcr.length > 0);
  for (const g of geomOcr) {
    assert.ok(Number.isFinite(g.syntheticScore));
    assert.ok(g.scores.boundsIoU > 0);
  }
  for (const p of plainTextOcr) {
    assert.equal(p.scores.boundsIoU, 0);
    assert.ok(p.overallScore > 0, `Plain-text OCR ${p.id} should not collapse overallScore to 0`);
  }
});

test('evaluateOverlayAndGhosting distinguishes direct/live translations from GoogleFree fallback', () => {
  const scene = VISUAL_BENCHMARK_SCENES[0];
  const blk = scene.blocks[0];
  const directEval = evaluateOverlayAndGhosting(scene, 'windows_ocr', 'GoogleFree');
  assert.equal(directEval.blocks[0].isTranslationFallback, false);
  assert.equal(directEval.blocks[0].translationSourceEngineId, 'GoogleFree');
  assert.ok(directEval.blocks[0].translatedText.length > 0);

  const missingEval = evaluateOverlayAndGhosting(scene, 'windows_ocr', 'non_existent_translator_xyz');
  if (blk.translations.GoogleFree) {
    assert.equal(missingEval.blocks[0].translationSourceEngineId, 'GoogleFree');
    assert.equal(missingEval.blocks[0].isTranslationFallback, true);
  }
});

test('Contrastive minimal pairs validate reference variants and fail inverted polarity or duplicate outputs', () => {
  assert.equal(CONTRASTIVE_TRANSLATION_PAIRS.length, 6);
  const goodResponses: Record<string, { outA: string; outB: string }> = {};
  for (const p of CONTRASTIVE_TRANSLATION_PAIRS) {
    goodResponses[p.id] = {
      outA: p.variantA.referenceTranslation,
      outB: p.variantB.referenceTranslation,
    };
  }
  const passRes = evaluateContrastivePairs({
    translatorId: 'DeepL',
    durationMs: 250,
    responses: goodResponses,
  });
  assert.equal(passRes.passedPairs, 6);
  assert.equal(passRes.scorePct, 100);

  const brokenResponses = {
    ...goodResponses,
    ctr_negation_flip: {
      outA: 'Otwórz obsydianową bramę podczas zaćmienia.',
      outB: 'Otwórz obsydianową bramę podczas zaćmienia.',
    },
  };
  const failRes = evaluateContrastivePairs({
    translatorId: 'BrokenMT',
    durationMs: 200,
    responses: brokenResponses,
  });
  assert.equal(failRes.passedPairs, 5);
  assert.equal(failRes.pairs[0].passed, false);
});

test('Blind Pairwise LLM Judge swap consistency preserves agreed winners and invalidates position bias', () => {
  const prompt = buildPairwiseLlmJudgePrompt({
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: 'Hold [F] to parry incoming strikes.',
    referenceTranslation: 'Przytrzymaj [F], aby parować nadchodzące ciosy.',
    candidateA: 'Przytrzymaj [F], aby sparować ciosy.',
    candidateB: 'Naciśnij F na strzały.',
  });
  assert.ok(prompt.includes('Kandydat A') && prompt.includes('Kandydat B'));

  const parsed = parsePairwiseLlmJudgeResponse('```json\n{"winner":"A","reason":"Lepiej zachowany sens"}\n```');
  assert.equal(parsed.winner, 'a');

  // Consistent: Pass 1 says A, Pass 2 (after swapping candidates) says B => both favor engineA
  const consistent = evaluatePairwiseSwapConsistency({
    sampleId: 'sample_1',
    engineA: 'DeepL',
    engineB: 'GoogleFree',
    judgeModel: 'gpt-4o-mini',
    rawPass1: '{"winner":"A","reason":"DeepL naturalniejszy"}',
    rawPass2Swapped: '{"winner":"B","reason":"Drugi wariant naturalniejszy"}',
  });
  assert.equal(consistent.positionBiasDetected, false);
  assert.equal(consistent.finalWinner, 'a');

  // Position bias: Judge always picks slot A regardless of swap => invalidated as tie
  const biased = evaluatePairwiseSwapConsistency({
    sampleId: 'sample_2',
    engineA: 'DeepL',
    engineB: 'GoogleFree',
    judgeModel: 'gpt-4o-mini',
    rawPass1: '{"winner":"A","reason":"Pierwszy brzmi lepiej"}',
    rawPass2Swapped: '{"winner":"A","reason":"Pierwszy brzmi lepiej"}',
  });
  assert.equal(biased.positionBiasDetected, true);
  assert.equal(biased.finalWinner, 'tie');
  assert.ok(biased.confidenceNote.includes('bias'));
});

test('Pixel inpainting evaluator tags referenceMode as true_clean_bg vs perimeter_estimate', () => {
  const w = 16;
  const h = 16;
  const rgba = new Uint8ClampedArray(w * h * 4).fill(180);
  const gtRes = computePixelInpaintingQuality(rgba, rgba, w, h, { x: 2, y: 2, w: 8, h: 8 }, 'true_clean_bg');
  assert.equal(gtRes.referenceMode, 'true_clean_bg');
  assert.equal(gtRes.cleanScore100, 100);

  const estRes = computePixelInpaintingQuality(rgba, rgba, w, h, { x: 2, y: 2, w: 8, h: 8 }, 'perimeter_estimate');
  assert.equal(estRes.referenceMode, 'perimeter_estimate');
});

test('parseLlmJudgeResponse and parsePairwiseLlmJudgeResponse handle fences, raw braces, empty, and malformed inputs', () => {
  const fenced = parseLlmJudgeResponse(
    '```json\n{"fidelity":5,"naturalness":4,"criticalErrors":[],"verdict":"OK"}\n```',
    { sampleId: 's1', engineId: 'DeepL', judgeModel: 'gpt-4o-mini' }
  );
  assert.equal(fenced.fidelityScore, 5);
  assert.equal(fenced.naturalnessScore, 4);
  assert.equal(fenced.verdict, 'OK');

  const wrapped = parseLlmJudgeResponse(
    'Here is my assessment: {"fidelity":4,"naturalness":4,"verdict":"Solid"} Done.',
    { sampleId: 's1', engineId: 'DeepL', judgeModel: 'gpt-4o-mini' }
  );
  assert.equal(wrapped.fidelityScore, 4);

  assert.throws(
    () => parseLlmJudgeResponse('   ', { sampleId: 's1', engineId: 'DeepL', judgeModel: 'm' }),
    /Pusta odpowiedź z modelu LLM-as-a-Judge/
  );
  assert.throws(
    () => parseLlmJudgeResponse('not valid json', { sampleId: 's1', engineId: 'DeepL', judgeModel: 'm' }),
    /Nie udało się sparsować odpowiedzi JSON sędziego LLM/
  );

  const pairWrapped = parsePairwiseLlmJudgeResponse('Analysis: {"winner":"candidate_b","reason":"Clearer"}');
  assert.equal(pairWrapped.winner, 'b');
  assert.equal(pairWrapped.reason, 'Clearer');

  assert.throws(
    () => parsePairwiseLlmJudgeResponse(''),
    /Pusta odpowiedź z modelu LLM w ocenie ślepej pary A\/B/
  );
  assert.throws(
    () => parsePairwiseLlmJudgeResponse('{broken'),
    /Nie udało się sparsować odpowiedzi JSON ślepego sędziego A\/B/
  );
});

test('evaluateContextualDialoguePack scales lineAlignmentPct by 60 on mismatched turn counts', () => {
  const pack = CONTEXTUAL_DIALOGUE_PACKS[0];
  const evalRes = evaluateContextualDialoguePack({
    pack,
    translatorId: 'DeepL',
    rawResponse: '1. Tylko jedna linia',
    durationMs: 120,
  });
  const expectedPct = Math.max(
    0,
    Math.round((1 - Math.abs(1 - pack.turns.length) / Math.max(1, pack.turns.length)) * 60)
  );
  assert.equal(evalRes.lineAlignmentPct, expectedPct);
});

