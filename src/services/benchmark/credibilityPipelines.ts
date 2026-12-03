import { solveBlockLayout } from '../../layoutSolver.ts';
import type { Rect } from '../../types/index.ts';
import {
  cleanOcrTextVisiglot,
  computeLineAlignmentPct,
  evaluateOcrSceneBlocks,
  matchOcrLinesToBlocks,
  matchesTermBoundary,
  parseSubtitleChunkResponse,
  type OcrLineLike,
} from '../benchmarkMetrics.ts';
import { bt } from '../benchmarkI18n.ts';
import {
  computeCer,
  computeChrfScore,
  computeRectOverflowPct,
} from './pureMetrics.ts';
import {
  REAL_WORLD_BENCHMARK_SCENES,
  type CredibilitySceneSpec,
  type SceneOrigin,
} from './credibilityScenes.ts';

// ---------------------------------------------------------------------------
// 3. True End-to-End Pipeline Benchmark (OCR -> Cleaner -> Translator -> LayoutSolver)
// ---------------------------------------------------------------------------

export interface E2eBlockPipelineDetail {
  blockId: string;
  groundTruthSource: string;
  rawOcrText: string;
  cleanedOcrText: string;
  groundTruthTranslation: string;
  e2eTranslatedText: string;
  ocrAccuracyPct: number;
  chrfVsRefPct: number;
  safeOverflowPct: number;
  solvedFontSizePx: number;
  droppedByOcr: boolean;
}

export interface E2ePipelineBenchmarkResult {
  sceneId: string;
  sceneTitle: string;
  sceneOrigin: SceneOrigin;
  ocrEngineId: string;
  translatorId: string;
  testedAt: string;
  ocrDurationMs: number;
  translateDurationMs: number;
  totalDurationMs: number;
  blocksTotal: number;
  blocksRecognized: number;
  avgOcrAccuracyPct: number;
  e2eTranslationChrfPct: number;
  avgOverflowPct: number;
  e2eScore: number;
  blocks: E2eBlockPipelineDetail[];
}

export function evaluateE2ePipelineRun(params: {
  scene: Pick<CredibilitySceneSpec, 'id' | 'title' | 'sceneOrigin' | 'blocks'>;
  ocrEngineId: string;
  translatorId: string;
  ocrLines: readonly OcrLineLike[];
  ocrDurationMs: number;
  translateDurationMs: number;
  translatedByBlockId: Record<string, string>;
}): E2ePipelineBenchmarkResult {
  const { scene, ocrEngineId, translatorId, ocrLines, translatedByBlockId } = params;
  const matchReport = matchOcrLinesToBlocks(scene.blocks, ocrLines);

  const details: E2eBlockPipelineDetail[] = [];
  let sumOcrAcc = 0;
  let sumChrf = 0;
  let sumOverflow = 0;
  let recognizedBlocks = 0;

  for (const gt of scene.blocks) {
    const agg = matchReport.matchesByBlockId[gt.id];
    const rawOcrText = agg?.recognizedText?.trim() || '';
    const cleanedOcrText = cleanOcrTextVisiglot(rawOcrText).cleaned;
    const droppedByOcr = cleanedOcrText.length === 0;
    if (!droppedByOcr) recognizedBlocks++;

    const ocrAccuracyPct = droppedByOcr
      ? 0
      : Math.max(0, Number((100 - computeCer(cleanedOcrText, gt.sourceText)).toFixed(1)));

    const groundTruthTranslation =
      gt.translations[translatorId] ||
      gt.translations.GoogleFree ||
      Object.values(gt.translations)[0] ||
      gt.sourceText;

    const e2eTranslatedText = droppedByOcr
      ? ''
      : (translatedByBlockId[gt.id] || '').trim();

    const chrfVsRefPct = droppedByOcr || !e2eTranslatedText
      ? 0
      : computeChrfScore(e2eTranslatedText, groundTruthTranslation);

    const detectedRect = agg?.unionRect ?? {
      x: gt.tightBounds.x,
      y: gt.tightBounds.y,
      w: Math.max(12, gt.tightBounds.w),
      h: Math.max(8, gt.tightBounds.h),
    };
    const safeBounds = agg?.realSafeBounds ?? gt.safeBounds;

    const solved = solveBlockLayout(
      {
        text: cleanedOcrText || gt.sourceText,
        x: detectedRect.x,
        y: detectedRect.y,
        width: detectedRect.w,
        height: detectedRect.h,
        words: [],
        translated_text: e2eTranslatedText || cleanedOcrText || gt.sourceText,
        text_color: gt.textColor,
        bg_color: gt.bgColor,
        font_size: gt.fontSize,
        is_bold: gt.isBold,
        line_count: gt.lineCount,
        tight_bounds: agg?.realTightBounds ?? detectedRect,
        safe_bounds: safeBounds,
        block_kind: gt.blockKind,
        alignment: gt.alignment,
        inpaint_bounds: agg?.realInpaintBounds ?? detectedRect,
      },
      0
    );

    const safeOverflowPct = droppedByOcr
      ? 0
      : computeRectOverflowPct(solved.renderBox, safeBounds);

    sumOcrAcc += ocrAccuracyPct;
    sumChrf += chrfVsRefPct;
    sumOverflow += safeOverflowPct;

    details.push({
      blockId: gt.id,
      groundTruthSource: gt.sourceText,
      rawOcrText,
      cleanedOcrText,
      groundTruthTranslation,
      e2eTranslatedText,
      ocrAccuracyPct,
      chrfVsRefPct,
      safeOverflowPct,
      solvedFontSizePx: solved.fontSizePx,
      droppedByOcr,
    });
  }

  const totalBlocks = Math.max(1, scene.blocks.length);
  const avgOcrAccuracyPct = Number((sumOcrAcc / totalBlocks).toFixed(1));
  const e2eTranslationChrfPct = Number((sumChrf / totalBlocks).toFixed(1));
  const avgOverflowPct = Number((sumOverflow / totalBlocks).toFixed(1));
  const recallPct = Math.round((recognizedBlocks / totalBlocks) * 100);

  const e2eScore = Math.max(
    0,
    Math.min(
      100,
      Number(
        (
          e2eTranslationChrfPct * 0.45 +
          avgOcrAccuracyPct * 0.30 +
          recallPct * 0.15 +
          Math.max(0, 100 - avgOverflowPct) * 0.10
        ).toFixed(1)
      )
    )
  );

  return {
    sceneId: scene.id,
    sceneTitle: scene.title,
    sceneOrigin: scene.sceneOrigin || 'synthetic',
    ocrEngineId,
    translatorId,
    testedAt: new Date().toISOString(),
    ocrDurationMs: Math.round(params.ocrDurationMs),
    translateDurationMs: Math.round(params.translateDurationMs),
    totalDurationMs: Math.round(params.ocrDurationMs + params.translateDurationMs),
    blocksTotal: scene.blocks.length,
    blocksRecognized: recognizedBlocks,
    avgOcrAccuracyPct,
    e2eTranslationChrfPct,
    avgOverflowPct,
    e2eScore,
    blocks: details,
  };
}

// ---------------------------------------------------------------------------
// 4a. Multi-line Contextual Dialogue Packs (Pronoun/Gender, Register, Terms)
// ---------------------------------------------------------------------------

export interface ContextualDialogueTurn {
  index: number;
  speaker: string;
  sourceText: string;
  referenceTranslation: string;
  expectedGenderMarkers?: string[];
  forbiddenWrongGenderMarkers?: string[];
  expectedRegisterTerms?: string[];
  forbiddenRegisterTerms?: string[];
  requiredGlossaryTerms?: string[];
}

export interface ContextualDialoguePack {
  id: string;
  title: string;
  description: string;
  sourceLang: string;
  targetLang: string;
  lineCharLimit: number;
  focusRule: string;
  turns: ContextualDialogueTurn[];
}

export const CONTEXTUAL_DIALOGUE_PACKS: ContextualDialoguePack[] = [
  {
    id: 'ctx_fem_commander_gender',
    get title() { return bt('benchmarks.labsMeta.ctx_fem_commander_gender_title'); },
    get description() { return bt('benchmarks.labsMeta.ctx_fem_commander_gender_desc'); },
    sourceLang: 'en',
    targetLang: 'pl',
    lineCharLimit: 72,
    get focusRule() { return bt('benchmarks.labsMeta.ctx_fem_commander_gender_focus'); },
    turns: [
      {
        index: 1,
        speaker: 'Narrator',
        sourceText: 'Commander Lyra knelt beside the shattered gate, gripping her frost blade.',
        referenceTranslation: 'Dowódczyni Lyra uklękła przy strzaskanej bramie, ściskając swoje ostrze mrozu.',
        expectedGenderMarkers: ['uklękła|klęknęła|dowódczyni'],
        forbiddenWrongGenderMarkers: ['ukląkł', 'dowódca lyra klęknął'],
      },
      {
        index: 2,
        speaker: 'Lyra',
        sourceText: '"I was stationed at the eastern watchtower before the siege began."',
        referenceTranslation: '„Byłam rozstawiona na wschodniej strażnicy, zanim rozpoczęło się oblężenie.”',
        expectedGenderMarkers: ['byłam|stacjonowałam|zostałam|pełniłam'],
        forbiddenWrongGenderMarkers: ['byłem', 'stacjonowałem', 'zostałem', 'pełniłem'],
      },
      {
        index: 3,
        speaker: 'Lyra',
        sourceText: '"I warned the council, yet nobody listened to me."',
        referenceTranslation: '„Ostrzegałam radę, ale nikt mnie nie posłuchał.”',
        expectedGenderMarkers: ['ostrzegałam|ostrzegłam'],
        forbiddenWrongGenderMarkers: ['ostrzegałem', 'ostrzegłem'],
      },
      {
        index: 4,
        speaker: 'Lyra',
        sourceText: '"I am ready to descend into the crypt alone."',
        referenceTranslation: '„Jestem gotowa zejść do krypty sama.”',
        expectedGenderMarkers: ['gotowa|sama'],
        forbiddenWrongGenderMarkers: ['gotowy', 'sam '],
      },
      {
        index: 5,
        speaker: 'Lyra',
        sourceText: '"If I fall tonight, tell my sister I kept my oath."',
        referenceTranslation: '„Jeśli polegnę tej nocy, powiedz mojej siostrze, że dotrzymałam przysięgi.”',
        expectedGenderMarkers: ['dotrzymałam|spełniłam'],
        forbiddenWrongGenderMarkers: ['dotrzymałem', 'spełniłem'],
      },
    ],
  },
  {
    id: 'ctx_polite_keigo_register',
    get title() { return bt('benchmarks.labsMeta.ctx_polite_keigo_register_title'); },
    get description() { return bt('benchmarks.labsMeta.ctx_polite_keigo_register_desc'); },
    sourceLang: 'ja',
    targetLang: 'pl',
    lineCharLimit: 68,
    get focusRule() { return bt('benchmarks.labsMeta.ctx_polite_keigo_register_focus'); },
    turns: [
      {
        index: 1,
        speaker: 'Vassal',
        sourceText: '団長殿、敵の先遣隊が北門に迫っております。',
        referenceTranslation: 'Panie Dowódco, awangarda wroga zbliża się do północnej bramy.',
        expectedRegisterTerms: ['panie|dowódco|mistrzu|komandorze'],
        requiredGlossaryTerms: ['bram'],
      },
      {
        index: 2,
        speaker: 'Vassal',
        sourceText: 'お命じいただければ、直ちに部隊を率いて出陣いたします。',
        referenceTranslation: 'Jeśli Pan rozkaże, natychmiast poprowadzę oddział do wymarszu.',
        expectedRegisterTerms: ['pan|pań|wasz|rozkaże|rozkaz'],
        forbiddenRegisterTerms: ['rozkazujesz', 'każesz mi'],
      },
      {
        index: 3,
        speaker: 'Vassal',
        sourceText: 'どうかご無理はなさらないでください。',
        referenceTranslation: 'Proszę, niech Pan się nadmiernie nie przemęcza.',
        expectedRegisterTerms: ['proszę|pan|niech'],
        forbiddenRegisterTerms: ['nie przemęczaj się', 'nie przesadzaj'],
      },
      {
        index: 4,
        speaker: 'Vassal',
        sourceText: 'この剣に懸けて、必ずや城をお守りいたします。',
        referenceTranslation: 'Przysięgam na ten miecz, że z pewnością obronię Pański zamek.',
        expectedRegisterTerms: ['pań|pan|zamek'],
        requiredGlossaryTerms: ['miecz|zamek|obroni'],
      },
    ],
  },
  {
    id: 'ctx_arpg_terminology_chain',
    get title() { return bt('benchmarks.labsMeta.ctx_arpg_terminology_chain_title'); },
    get description() { return bt('benchmarks.labsMeta.ctx_arpg_terminology_chain_desc'); },
    sourceLang: 'en',
    targetLang: 'pl',
    lineCharLimit: 72,
    get focusRule() { return bt('benchmarks.labsMeta.ctx_arpg_terminology_chain_focus'); },
    turns: [
      {
        index: 1,
        speaker: 'Archmage',
        sourceText: 'The Blighted Core beneath the Riftgate is losing stability.',
        referenceTranslation: 'Spaczony Rdzeń pod Bramą Szczeliny traci stabilność.',
        requiredGlossaryTerms: ['rdze|jądr', 'bram|wrt|szczelin'],
      },
      {
        index: 2,
        speaker: 'Scout',
        sourceText: 'Can we seal the Riftgate before the Blighted Core ruptures?',
        referenceTranslation: 'Czy możemy zapieczętować Bramę Szczeliny, zanim Spaczony Rdzeń pęknie?',
        requiredGlossaryTerms: ['zapieczęt|zamkn', 'rdze|jądr', 'bram|szczelin'],
      },
      {
        index: 3,
        speaker: 'Archmage',
        sourceText: 'Only if you carry the Frostbane prism straight to the Blighted Core.',
        referenceTranslation: 'Tylko jeśli zaniesiesz pryzmat Mroźnej Zguby prosto do Spaczonego Rdzenia.',
        requiredGlossaryTerms: ['pryzmat', 'rdzen|jądr'],
      },
      {
        index: 4,
        speaker: 'Scout',
        sourceText: 'Understood. Hold the Riftgate until I neutralize the core.',
        referenceTranslation: 'Zrozumiano. Utrzymaj Bramę Szczeliny, dopóki nie zneutralizuję rdzenia.',
        requiredGlossaryTerms: ['bram|szczelin', 'rdzen|jądr'],
      },
    ],
  },
];

export interface ContextualDialogueTurnEval {
  index: number;
  speaker: string;
  sourceText: string;
  translatedText: string;
  referenceTranslation: string;
  chrfScore: number;
  genderOk: boolean;
  registerOk: boolean;
  termsOk: boolean;
  issues: string[];
}

export interface ContextualDialogueEvaluation {
  packId: string;
  translatorId: string;
  testedAt: string;
  durationMs: number;
  lineAlignmentPct: number;
  avgChrfPct: number;
  genderConsistencyPct: number;
  registerConsistencyPct: number;
  terminologyConsistencyPct: number;
  compositeScore: number;
  turns: ContextualDialogueTurnEval[];
  alignmentError: string | null;
}

function matchesAnyPatternGroup(text: string, groups: string[]): { hits: number; total: number } {
  let hits = 0;
  for (const grp of groups) {
    if (matchesTermBoundary(text, grp)) hits++;
  }
  return { hits, total: groups.length };
}

export function evaluateContextualDialoguePack(params: {
  pack: ContextualDialoguePack;
  translatorId: string;
  rawResponse: string;
  durationMs: number;
}): ContextualDialogueEvaluation {
  const { pack, translatorId, rawResponse, durationMs } = params;
  const parsed = parseSubtitleChunkResponse(rawResponse, pack.turns.length);

  const lineAlignmentPct = computeLineAlignmentPct(
    parsed.lines.length,
    pack.turns.length,
    parsed.aligned,
    60
  );

  let chrfSum = 0;
  let genderChecks = 0;
  let genderPass = 0;
  let registerChecks = 0;
  let registerPass = 0;
  let termChecks = 0;
  let termPass = 0;

  const turnEvals: ContextualDialogueTurnEval[] = [];

  for (let i = 0; i < pack.turns.length; i++) {
    const turn = pack.turns[i];
    const hyp = (parsed.lines[i] || '').trim();
    const chrfScore = hyp ? computeChrfScore(hyp, turn.referenceTranslation) : 0;
    chrfSum += chrfScore;

    const issues: string[] = [];

    let genderOk = true;
    if (turn.expectedGenderMarkers && turn.expectedGenderMarkers.length > 0) {
      genderChecks++;
      const expRes = matchesAnyPatternGroup(hyp, turn.expectedGenderMarkers);
      const wrongHit = (turn.forbiddenWrongGenderMarkers || []).some((m) =>
        matchesTermBoundary(hyp, m, true)
      );
      if (!hyp || wrongHit || expRes.hits === 0) {
        genderOk = false;
        issues.push(
          wrongHit
            ? bt('benchmarks.labsMeta.ctxIssueGenderWrong')
            : bt('benchmarks.labsMeta.ctxIssueGenderMissing')
        );
      } else {
        genderPass++;
      }
    }

    let registerOk = true;
    if (
      (turn.expectedRegisterTerms && turn.expectedRegisterTerms.length > 0) ||
      (turn.forbiddenRegisterTerms && turn.forbiddenRegisterTerms.length > 0)
    ) {
      registerChecks++;
      const expReg = matchesAnyPatternGroup(hyp, turn.expectedRegisterTerms || []);
      const badReg = (turn.forbiddenRegisterTerms || []).some((m) =>
        matchesTermBoundary(hyp, m)
      );
      const needsExp = (turn.expectedRegisterTerms?.length ?? 0) > 0;
      if (!hyp || badReg || (needsExp && expReg.hits === 0)) {
        registerOk = false;
        issues.push(bt('benchmarks.labsMeta.ctxIssueRegister'));
      } else {
        registerPass++;
      }
    }

    let termsOk = true;
    if (turn.requiredGlossaryTerms && turn.requiredGlossaryTerms.length > 0) {
      const trRes = matchesAnyPatternGroup(hyp, turn.requiredGlossaryTerms);
      termChecks += trRes.total;
      termPass += trRes.hits;
      if (trRes.hits < trRes.total) {
        termsOk = false;
        issues.push(bt('benchmarks.labsMeta.ctxIssueTerminology', { hits: trRes.hits, total: trRes.total }));
      }
    }

    turnEvals.push({
      index: turn.index,
      speaker: turn.speaker,
      sourceText: turn.sourceText,
      translatedText: hyp,
      referenceTranslation: turn.referenceTranslation,
      chrfScore,
      genderOk,
      registerOk,
      termsOk,
      issues,
    });
  }

  const totalTurns = Math.max(1, pack.turns.length);
  const avgChrfPct = Number((chrfSum / totalTurns).toFixed(1));
  const genderConsistencyPct =
    genderChecks > 0 ? Math.round((genderPass / genderChecks) * 100) : 100;
  const registerConsistencyPct =
    registerChecks > 0 ? Math.round((registerPass / registerChecks) * 100) : 100;
  const terminologyConsistencyPct =
    termChecks > 0 ? Math.round((termPass / termChecks) * 100) : 100;

  const consistencyAvg =
    (genderConsistencyPct + registerConsistencyPct + terminologyConsistencyPct) / 3;

  const compositeScore = Math.max(
    0,
    Math.min(
      100,
      Number(
        (
          consistencyAvg * 0.45 +
          avgChrfPct * 0.35 +
          lineAlignmentPct * 0.20
        ).toFixed(1)
      )
    )
  );

  return {
    packId: pack.id,
    translatorId,
    testedAt: new Date().toISOString(),
    durationMs: Math.round(durationMs),
    lineAlignmentPct,
    avgChrfPct,
    genderConsistencyPct,
    registerConsistencyPct,
    terminologyConsistencyPct,
    compositeScore,
    turns: turnEvals,
    alignmentError: parsed.error,
  };
}

// ---------------------------------------------------------------------------
// 4c. Split Translation Score: Quality on Tested Pairs vs Completeness
// ---------------------------------------------------------------------------

export interface SplitTranslatorScores {
  /** Arithmetic mean quality over supported/succeeded samples only (0..100, independent of sample count coverage) */
  supportedQualityScore: number;
  /** Completeness percentage (testedCount / totalCount * 100) */
  completenessPct: number;
  testedCount: number;
  totalCount: number;
}

export function computeSplitTranslatorScores(params: {
  compositeScores: readonly number[];
  testedCount: number;
  totalCount: number;
}): SplitTranslatorScores {
  const safeTotal = Math.max(1, params.totalCount);
  const validScores = params.compositeScores.filter((v) => Number.isFinite(v));
  const supportedQualityScore =
    validScores.length > 0
      ? Number(
          (
            validScores.reduce((acc, v) => acc + v, 0) / validScores.length
          ).toFixed(1)
        )
      : 0;
  const completenessPct = Math.min(
    100,
    Math.max(0, Math.round((params.testedCount / safeTotal) * 100))
  );

  return {
    supportedQualityScore,
    completenessPct,
    testedCount: params.testedCount,
    totalCount: params.totalCount,
  };
}

// ---------------------------------------------------------------------------
// 5a. Real-World PNG OCR Scoring
// ---------------------------------------------------------------------------

export interface RealWorldOcrEvaluation {
  testedCount: number;
  realWorldScore: number;
  avgTextAccuracy: number;
  avgIoU: number;
}

export function evaluateRealWorldOcrSceneScores(
  rawScenes:
    | Record<
        string,
        {
          success: boolean;
          recognizedText: string;
          lines?: OcrLineLike[];
        }
      >
    | undefined,
  deps: {
    computeIoU: (a: Rect, b: Rect) => number;
    findPlainAcc: (gtText: string, plainLines: string[], fullText: string) => number;
  }
): RealWorldOcrEvaluation {
  if (!rawScenes) {
    return { testedCount: 0, realWorldScore: 0, avgTextAccuracy: 0, avgIoU: 0 };
  }

  let testedCount = 0;
  let totalAccSum = 0;
  let totalBlocksCount = 0;
  let iouSum = 0;
  let boxedCount = 0;

  for (const scene of REAL_WORLD_BENCHMARK_SCENES) {
    const raw = rawScenes[scene.id];
    if (!raw || !raw.success) continue;
    testedCount++;

    for (const { block: blk, accuracy: acc, unionRect } of evaluateOcrSceneBlocks(
      scene.blocks,
      raw,
      deps.findPlainAcc
    )) {
      totalBlocksCount++;
      if (unionRect) {
        boxedCount++;
        iouSum += deps.computeIoU(unionRect, blk.tightBounds);
      }
      totalAccSum += acc;
    }
  }

  if (testedCount === 0 || totalBlocksCount === 0) {
    return { testedCount: 0, realWorldScore: 0, avgTextAccuracy: 0, avgIoU: 0 };
  }

  const avgTextAccuracy = Math.round(totalAccSum / totalBlocksCount);
  const avgIoU = boxedCount > 0 ? Math.round(iouSum / boxedCount) : 0;
  const realWorldScore = boxedCount > 0
    ? Number((avgTextAccuracy * 0.65 + avgIoU * 0.35).toFixed(1))
    : Number((avgTextAccuracy * 0.88).toFixed(1));

  return {
    testedCount,
    realWorldScore,
    avgTextAccuracy,
    avgIoU,
  };
}
