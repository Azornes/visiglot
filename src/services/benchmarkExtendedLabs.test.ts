import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HUD_BATCH_BENCHMARK_PACKS,
  evaluateHudBatchTranslation,
  DIACRITICS_RTL_OCR_SCENES,
  evaluateDiacriticsAndRtlOcr,
  DEGRADATION_SWEEP_STAGES,
  evaluateDegradationSweep,
  ASS_SRT_AUDIT_PACKS,
  evaluateAssSrtDeepAudit,
  GLOSSARY_COMPLIANCE_PACKS,
  buildGlossaryPrompt,
  evaluateGlossaryCompliance,
  FUZZY_CACHE_SCENARIOS,
  evaluateFuzzyCacheHitRate,
  LAYOUT_SETTINGS_PRESETS,
  evaluateLayoutSettingsAb,
  buildMarkdownBenchmarkReport,
} from './benchmarkExtendedLabs.ts';
import { VISUAL_BENCHMARK_SCENES } from './benchmarkEngine.ts';

test('1. HUD Multi-Block Batching evaluator checks 1-to-N line alignment, placeholders, and latency reduction', () => {
  const pack = HUD_BATCH_BENCHMARK_PACKS[0];
  const perfectRaw = pack.blocks.map((b) => `${b.index}. ${b.referenceTranslation}`).join('\n');

  const goodRun = evaluateHudBatchTranslation({
    pack,
    translatorId: 'DeepL',
    rawResponse: perfectRaw,
    batchDurationMs: 420,
    singleBlockAvgMs: 300,
  });

  assert.equal(goodRun.blocksExpected, 6);
  assert.equal(goodRun.blocksParsed, 6);
  assert.equal(goodRun.batchIntegrityPct, 100);
  assert.equal(goodRun.placeholderPreservationPct, 100);
  assert.ok(goodRun.latencyReductionPct > 70);
  assert.ok(goodRun.compositeScore >= 95);
  assert.equal(goodRun.alignmentError, null);

  const misalignedRaw = [
    '1. PRZYTRZYMAJ ABY OTWORZYĆ',
    '2. +18% Szansy na Trafienie Krytyczne',
    '3. Aktualizacja zadania: Brama Cytadeli',
    '4. Naciśnij dla Ekwipunku',
  ].join('\n');

  const brokenRun = evaluateHudBatchTranslation({
    pack,
    translatorId: 'BrokenMT',
    rawResponse: misalignedRaw,
    batchDurationMs: 950,
    singleBlockAvgMs: 300,
  });

  assert.ok(brokenRun.batchIntegrityPct < 100);
  assert.ok(brokenRun.placeholderPreservationPct < 100);
  assert.ok(brokenRun.compositeScore < goodRun.compositeScore);
  assert.ok(brokenRun.alignmentError !== null);
});

test('2. Diacritics PL/DE/FR, Cyrillic RU/UK & Arabic RTL OCR evaluator detects ASCII-folding and preserves RTL glyphs', () => {
  const cleanSceneEvals = DIACRITICS_RTL_OCR_SCENES.map((scene) => ({
    blocks: scene.blocks,
    recognizedLines: scene.blocks.map((b) => ({
      text: b.sourceText.replace(/\n/g, ' '),
      x: b.tightBounds.x,
      y: b.tightBounds.y,
      width: b.tightBounds.w,
      height: b.tightBounds.h,
    })),
  }));

  const perfectReport = evaluateDiacriticsAndRtlOcr({
    ocrEngineId: 'windows_ocr',
    sceneEvaluations: cleanSceneEvals,
  });

  assert.equal(perfectReport.diacriticAccuracyPct, 100);
  assert.equal(perfectReport.cyrillicArabicAccuracyPct, 100);
  assert.equal(perfectReport.diacriticLostSamples.length, 0);
  assert.ok(perfectReport.compositeScore >= 95);

  const degradedSceneEvals = DIACRITICS_RTL_OCR_SCENES.map((scene) => ({
    blocks: scene.blocks,
    recognizedLines: scene.blocks.map((b) => ({
      text: b.sourceText
        .replace(/\n/g, ' ')
        .replace(/ł/g, 'l')
        .replace(/ó/g, 'o')
        .replace(/ź/g, 'z')
        .replace(/ż/g, 'z')
        .replace(/ß/g, 'B')
        .replace(/[\u0600-\u06FF]/g, '?'),
      x: b.tightBounds.x,
      y: b.tightBounds.y,
      width: b.tightBounds.w,
      height: b.tightBounds.h,
    })),
  }));

  const asciiFoldedReport = evaluateDiacriticsAndRtlOcr({
    ocrEngineId: 'tesseract_cli',
    sceneEvaluations: degradedSceneEvals,
  });

  assert.ok(asciiFoldedReport.diacriticAccuracyPct < 80);
  assert.ok(asciiFoldedReport.cyrillicArabicAccuracyPct < 80);
  assert.ok(asciiFoldedReport.diacriticLostSamples.length > 0);
  assert.ok(asciiFoldedReport.compositeScore < perfectReport.compositeScore);
});

test('3. Degradation sweep computes 4 stages with scale normalization and detects breakingPointStageId < 85%', () => {
  const sampleBlocks = VISUAL_BENCHMARK_SCENES[0].blocks.slice(0, 2);

  const sweep = evaluateDegradationSweep({
    ocrEngineId: 'rapidocr',
    sceneId: VISUAL_BENCHMARK_SCENES[0].id,
    blocks: sampleBlocks,
    rawStages: DEGRADATION_SWEEP_STAGES.map((stage, idx) => ({
      stage,
      durationMs: 120 + idx * 35,
      recognizedText: sampleBlocks.map((b) => b.sourceText).join('\n'),
      lines: sampleBlocks.map((b) => ({
        text:
          stage.id === 'noisy_alpha'
            ? 'X#@GARBAGE_NOISE_999'
            : stage.id === 'downscale_075'
              ? b.sourceText.slice(0, Math.max(4, Math.floor(b.sourceText.length * 0.6)))
              : b.sourceText,
        x: b.tightBounds.x * stage.scale,
        y: b.tightBounds.y * stage.scale,
        width: b.tightBounds.w * stage.scale,
        height: b.tightBounds.h * stage.scale,
      })),
    })),
  });

  assert.equal(sweep.stages.length, 4);
  assert.equal(sweep.stages[0].cerAccuracyPct, 100);
  assert.equal(sweep.stages[0].retentionVsNativePct, 100);
  assert.equal(sweep.breakingPointStageId, 'downscale_075');
  assert.ok(sweep.stages[3].cerAccuracyPct < 50);
  assert.ok(sweep.resilienceScore100 < 90);
});

test('4. Deep ASS/SRT audit checks \\pos, \\p1..\\p0 vectors, \\N breaks, and enforces <= 20 CPS ceiling', () => {
  const pack = ASS_SRT_AUDIT_PACKS[0];

  const validRaw = [
    '1. {\\pos(640,95)}Zostań tutaj!\\NNie ruszaj się!',
    '2. {\\an8\\c&H00FFFF&}Uwaga: Sektor Siedem zablokowany',
    '3. {\\p1}m 0 0 l 24 0 l 24 24{\\p0} Sprawdź pieczęć!',
    '4. {\\i1}Uciekaj teraz\\Nzanim nastanie świt.{\\i0}',
  ].join('\n');

  const goodAudit = evaluateAssSrtDeepAudit({
    pack,
    translatorId: 'DeepL',
    rawResponse: validRaw,
    durationMs: 390,
  });

  assert.equal(goodAudit.lineAlignmentPct, 100);
  assert.equal(goodAudit.tagPreservationPct, 100);
  assert.equal(goodAudit.newlineBreakPreservationPct, 100);
  assert.equal(goodAudit.cpsViolationsCount, 0);
  assert.equal(goodAudit.cpsCompliancePct, 100);
  assert.ok(goodAudit.maxObservedCps <= 20);
  assert.equal(goodAudit.compositeScore, 100);

  const verboseBrokenRaw = [
    '1. Pozostań dokładnie w tym samym punkcie bez żadnego ruchu przez cały czas trwania alarmu!',
    '2. Ostrzeżenie systemowe wysokiego priorytetu: Sektor numer siedem został właśnie całkowicie odcięty!',
    '3. Proszę bardzo dokładnie zweryfikować integralność magicznej pieczęci ochronnej na drzwiach!',
    '4. Uciekaj natychmiast zanim nastanie bardzo jasny świt nad horyzontem.',
  ].join('\n');

  const badAudit = evaluateAssSrtDeepAudit({
    pack,
    translatorId: 'VerboseMT',
    rawResponse: verboseBrokenRaw,
    durationMs: 410,
  });

  assert.equal(badAudit.tagPreservationPct, 0);
  assert.equal(badAudit.newlineBreakPreservationPct, 0);
  assert.ok(badAudit.cpsViolationsCount >= 3);
  assert.ok(badAudit.maxObservedCps > 20);
  assert.ok(badAudit.compositeScore < 50);
});

test('5. Glossary compliance prompt injection & adherence scoring catch term drift', () => {
  const pack = GLOSSARY_COMPLIANCE_PACKS[0];
  const prompt = buildGlossaryPrompt(pack);
  assert.ok(prompt.includes('[GLOSSARY:'));
  assert.ok(prompt.includes('Aetheria = Eteria'));
  assert.ok(prompt.includes('1. The Wardens protect Aetheria from Shadowveil.'));

  const adheringRaw = [
    '[GLOSSARY: Aetheria = Eteria; Wardens = Strażnicy; Shadowveil = Cienista Zasłona]',
    '1. Strażnicy chronią Eterię przed Cienistą Zasłoną.',
    '2. Tylko Strażnicy mogą przekroczyć Cienistą Zasłonę.',
    '3. Eteria pamięta pierwszych Strażników.',
    '4. Cienista Zasłona rozciąga się nad północną Eterią.',
    '5. Porozmawiaj ze Strażnikami przed wejściem w Cienistą Zasłonę.',
  ].join('\n');

  const perfect = evaluateGlossaryCompliance({
    pack,
    translatorId: 'DeepL',
    rawResponse: adheringRaw,
    durationMs: 360,
  });

  assert.equal(perfect.glossaryAdherencePct, 100);
  assert.equal(perfect.consistentTermsPct, 100);
  assert.equal(perfect.violations.length, 0);
  assert.equal(perfect.compositeScore, 100);

  const driftedRaw = [
    '1. Opiekunowie chronią Aetherię przed Zasłoną Cienia.',
    '2. Tylko Strażnicy mogą przekroczyć Mroczną Mgłę.',
    '3. Eteria pamięta pierwszych Obrońców.',
    '4. Cienista Zasłona rozciąga się nad północną Eterią.',
    '5. Porozmawiaj z Wartownikami przed wejściem w Mgłę.',
  ].join('\n');

  const drifted = evaluateGlossaryCompliance({
    pack,
    translatorId: 'DriftingMT',
    rawResponse: driftedRaw,
    durationMs: 320,
  });

  assert.ok(drifted.glossaryAdherencePct < 60);
  assert.ok(drifted.violations.length >= 4);
  assert.ok(drifted.compositeScore < perfect.compositeScore);
});

test('6. Fuzzy cache simulator with cleaner.rs cuts API calls with 0 false hits on RPG jitter frames', () => {
  const scenario = FUZZY_CACHE_SCENARIOS[0];
  const report = evaluateFuzzyCacheHitRate(scenario);

  assert.equal(report.totalFrames, 12);
  assert.equal(report.uniqueTruthCount, 3);
  assert.equal(report.falseHitCount, 0);
  assert.ok(report.cleanedFuzzyHitPct > report.exactCacheHitPct);
  assert.ok(report.cleanedFuzzyHitPct >= 95);
  assert.ok(report.apiCallsSavedPct >= 70);
  assert.ok(report.compositeScore >= 95);
});

test('7. Visiglot Settings A/B comparator and Markdown Benchmark Card generator produce valid comparative metrics', () => {
  const abReport = evaluateLayoutSettingsAb({
    scenes: VISUAL_BENCHMARK_SCENES,
    translatorId: 'GoogleFree',
    variantA: LAYOUT_SETTINGS_PRESETS[0], // default
    variantB: LAYOUT_SETTINGS_PRESETS[3], // solid_hud_mask (+5px pad, -1px font, +0.15 scrim)
  });

  assert.equal(abReport.scenesEvaluatedCount, VISUAL_BENCHMARK_SCENES.length);
  assert.ok(abReport.deltaGhostingPct <= 0);
  assert.ok(abReport.deltaPsnrDb >= 0);
  assert.ok(abReport.metricsB.avgGhostingPct <= abReport.metricsA.avgGhostingPct);

  const md = buildMarkdownBenchmarkReport({
    schemaVersion: 'v3.2-test',
    useCaseTitle: 'Gry w Czasie Rzeczywistym',
    hardwareLabel: 'GPU CUDA (RTX 4070)',
    topOcrs: [
      { name: 'RapidOCR PP-OCRv4', overallScore: 93.4, warmP50Ms: 48, deviceBucket: 'gpu' },
      { name: 'Windows OCR', overallScore: 86.1, warmP50Ms: 74, deviceBucket: 'cpu' },
    ],
    topTranslators: [
      { name: 'DeepL', overallScore: 95.2, warmP50Ms: 310, chrf: 94.1 },
    ],
    e2eSummary: {
      ocrName: 'RapidOCR PP-OCRv4',
      translatorName: 'DeepL',
      combinedScore: 94.3,
      estimatedWarmLatencyMs: 358,
    },
  });

  assert.ok(md.includes('## Visiglot Benchmark Card (v3.2-test)'));
  assert.ok(md.includes('| # | Silnik | Tryb | Wynik | Warm P50 |'));
  assert.ok(md.includes('RapidOCR PP-OCRv4'));
  assert.ok(md.includes('DeepL'));
  assert.ok(md.includes('94.3 pkt'));
});
