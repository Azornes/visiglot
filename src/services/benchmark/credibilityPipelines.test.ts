import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateE2ePipelineRun,
  CONTEXTUAL_DIALOGUE_PACKS,
  evaluateContextualDialoguePack,
  computeSplitTranslatorScores,
  evaluateRealWorldOcrSceneScores,
} from './credibilityPipelines.ts';
import { REAL_WORLD_BENCHMARK_SCENES } from './credibilityScenes.ts';
import { computeBoundingBoxIoU } from './pureMetrics.ts';
import { changeLanguage, DEFAULT_LOCALE } from '../../i18n/index.ts';

before(async () => {
  await changeLanguage('en');
});

after(async () => {
  await changeLanguage(DEFAULT_LOCALE);
});

test('evaluateE2ePipelineRun scores perfect OCR, dropped blocks, and translation fallbacks', () => {
  const scene = {
    id: 'e2e_test_scene',
    title: 'E2E Test',
    sceneOrigin: 'real_world' as const,
    blocks: [
      {
        id: 'b1',
        sourceText: 'PLAY GAME',
        lang: 'en',
        tightBounds: { x: 20, y: 20, w: 120, h: 24 },
        safeBounds: { x: 10, y: 12, w: 180, h: 40 },
        fontSize: 18,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget' as const,
        alignment: 'center' as const,
        textColor: '#ffffff',
        bgColor: '#111111',
        translations: {
          GoogleFree: 'ZAGRAJ',
        },
      },
      {
        id: 'b2',
        sourceText: 'OPTIONS',
        lang: 'en',
        tightBounds: { x: 20, y: 80, w: 100, h: 24 },
        safeBounds: { x: 10, y: 72, w: 180, h: 40 },
        fontSize: 18,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget' as const,
        alignment: 'center' as const,
        textColor: '#ffffff',
        bgColor: '#111111',
        translations: {
          CustomRef: 'USTAWIENIA',
        },
      },
    ],
  };

  const perfect = evaluateE2ePipelineRun({
    scene,
    ocrEngineId: 'pp_ocrv6',
    translatorId: 'DeepL',
    ocrLines: [
      { text: 'PLAY GAME', x: 20, y: 20, width: 120, height: 24 },
      { text: 'OPTIONS', x: 20, y: 80, width: 100, height: 24 },
    ],
    ocrDurationMs: 120.4,
    translateDurationMs: 80.6,
    translatedByBlockId: {
      b1: 'ZAGRAJ',
      b2: 'USTAWIENIA',
    },
  });

  assert.equal(perfect.blocksRecognized, 2);
  assert.equal(perfect.avgOcrAccuracyPct, 100);
  assert.equal(perfect.e2eTranslationChrfPct, 100);
  assert.equal(perfect.totalDurationMs, 201);
  assert.equal(perfect.blocks[0].groundTruthTranslation, 'ZAGRAJ');
  assert.equal(perfect.blocks[1].groundTruthTranslation, 'USTAWIENIA');
  assert.ok(perfect.e2eScore >= 95);

  const droppedAll = evaluateE2ePipelineRun({
    scene,
    ocrEngineId: 'empty_ocr',
    translatorId: 'GoogleFree',
    ocrLines: [],
    ocrDurationMs: 10,
    translateDurationMs: 0,
    translatedByBlockId: { b1: 'ZAGRAJ', b2: 'USTAWIENIA' },
  });
  assert.equal(droppedAll.blocksRecognized, 0);
  assert.equal(droppedAll.avgOcrAccuracyPct, 0);
  assert.equal(droppedAll.e2eTranslationChrfPct, 0);
  assert.equal(droppedAll.blocks.every((b) => b.droppedByOcr && b.e2eTranslatedText === ''), true);
  // Documents current scoring formula: safeOverflowPct=0 contributes 10 pts even when 0 blocks recognized
  assert.equal(droppedAll.e2eScore, 10);
});

test('evaluateContextualDialoguePack validates gender, keigo register, glossary terms, and alignment', () => {
  assert.equal(CONTEXTUAL_DIALOGUE_PACKS.length, 3);
  for (const pack of CONTEXTUAL_DIALOGUE_PACKS) {
    assert.ok(pack.title.length > 0);
    assert.ok(pack.description.length > 0);
    assert.ok(pack.focusRule.length > 0);
    assert.ok(pack.turns.length >= 4);
  }

  const genderPack = CONTEXTUAL_DIALOGUE_PACKS.find((p) => p.id === 'ctx_fem_commander_gender')!;
  const femEval = evaluateContextualDialoguePack({
    pack: genderPack,
    translatorId: 'DeepL',
    rawResponse: [
      '1. Dowódczyni Lyra uklękła przy bramie.',
      '2. „Byłam rozstawiona na wschodniej strażnicy.”',
      '3. „Ostrzegałam radę, ale nikt mnie nie posłuchał.”',
      '4. „Jestem gotowa zejść do krypty sama.”',
      '5. „Jeśli polegnę, dotrzymałam przysięgi.”',
    ].join('\n'),
    durationMs: 300,
  });
  assert.equal(femEval.genderConsistencyPct, 100);
  assert.equal(femEval.lineAlignmentPct, 100);
  assert.equal(femEval.alignmentError, null);
  assert.ok(femEval.compositeScore >= 85);

  const mascEval = evaluateContextualDialoguePack({
    pack: genderPack,
    translatorId: 'WeakTR',
    rawResponse: [
      '1. Dowódca Lyra ukląkł przy bramie.',
      '2. „Byłem rozstawiony na strażnicy.”',
      '3. „Ostrzegałem radę.”',
      '4. „Jestem gotowy zejść sam.”',
      '5. „Dotrzymałem przysięgi.”',
    ].join('\n'),
    durationMs: 250,
  });
  assert.equal(mascEval.genderConsistencyPct, 0);
  assert.ok(mascEval.turns.every((turn) => !turn.genderOk && turn.issues.length > 0));

  const keigoPack = CONTEXTUAL_DIALOGUE_PACKS.find((p) => p.id === 'ctx_polite_keigo_register')!;
  const informalEval = evaluateContextualDialoguePack({
    pack: keigoPack,
    translatorId: 'InformalTR',
    rawResponse: [
      '1. Wróg idzie pod bramę.',
      '2. Jeśli rozkazujesz, pójdę.',
      '3. Nie przemęczaj się.',
      '4. Obronię mieczem ten zamek.',
    ].join('\n'),
    durationMs: 180,
  });
  assert.ok(informalEval.registerConsistencyPct < 50);

  const termPack = CONTEXTUAL_DIALOGUE_PACKS.find((p) => p.id === 'ctx_arpg_terminology_chain')!;
  const misaligned = evaluateContextualDialoguePack({
    pack: termPack,
    translatorId: 'TruncatedTR',
    rawResponse: '1. Tylko jedna linia bez terminów.',
    durationMs: 90,
  });
  assert.ok(misaligned.lineAlignmentPct < 100);
  assert.ok(misaligned.terminologyConsistencyPct < 50);
  assert.ok(misaligned.alignmentError);
});

test('computeSplitTranslatorScores handles empties, non-finite values, rounding, and clamping', () => {
  assert.deepEqual(
    computeSplitTranslatorScores({ compositeScores: [], testedCount: 0, totalCount: 0 }),
    { supportedQualityScore: 0, completenessPct: 0, testedCount: 0, totalCount: 0 }
  );

  assert.deepEqual(
    computeSplitTranslatorScores({
      compositeScores: [80, 90.5, Number.NaN, Number.POSITIVE_INFINITY],
      testedCount: 15,
      totalCount: 10,
    }),
    { supportedQualityScore: 85.3, completenessPct: 100, testedCount: 15, totalCount: 10 }
  );

  assert.deepEqual(
    computeSplitTranslatorScores({ compositeScores: [70, 80, 90], testedCount: 3, totalCount: 12 }),
    { supportedQualityScore: 80, completenessPct: 25, testedCount: 3, totalCount: 12 }
  );
});

test('evaluateRealWorldOcrSceneScores handles empty, boxed, and plain-text-only scenes', () => {
  const deps = {
    computeIoU: computeBoundingBoxIoU,
    findPlainAcc: (gtText: string, _lines: string[], fullText: string) =>
      fullText.includes(gtText) ? 100 : 0,
  };

  assert.deepEqual(evaluateRealWorldOcrSceneScores(undefined, deps), {
    testedCount: 0,
    realWorldScore: 0,
    avgTextAccuracy: 0,
    avgIoU: 0,
  });

  const sc = REAL_WORLD_BENCHMARK_SCENES[0];
  assert.deepEqual(
    evaluateRealWorldOcrSceneScores(
      { [sc.id]: { success: false, recognizedText: '', lines: [] } },
      deps
    ),
    { testedCount: 0, realWorldScore: 0, avgTextAccuracy: 0, avgIoU: 0 }
  );

  const boxed = evaluateRealWorldOcrSceneScores(
    {
      [sc.id]: {
        success: true,
        recognizedText: sc.blocks.map((b) => b.sourceText).join('\n'),
        lines: sc.blocks.map((b) => ({
          text: b.sourceText,
          x: b.tightBounds.x,
          y: b.tightBounds.y,
          width: b.tightBounds.w,
          height: b.tightBounds.h,
        })),
      },
    },
    deps
  );
  assert.equal(boxed.testedCount, 1);
  assert.equal(boxed.avgTextAccuracy, 100);
  assert.equal(boxed.avgIoU, 100);
  assert.equal(boxed.realWorldScore, 100);

  const plainOnly = evaluateRealWorldOcrSceneScores(
    {
      [sc.id]: {
        success: true,
        recognizedText: sc.blocks.map((b) => b.sourceText).join('\n'),
        lines: [],
      },
    },
    deps
  );
  assert.equal(plainOnly.testedCount, 1);
  assert.equal(plainOnly.avgTextAccuracy, 100);
  assert.equal(plainOnly.avgIoU, 0);
  assert.equal(plainOnly.realWorldScore, 88);
});
