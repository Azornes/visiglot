import {
  computeOcrCoverageAdjustedScore,
  detectStubOrEchoTranslation,
  evaluateOcrSceneBlocks,
} from '../benchmarkMetrics.ts';
import {
  CROSS_LANG_TRANSLATION_SAMPLES,
  EMPTY_FRAME_BENCHMARK_SCENES,
  REAL_WORLD_BENCHMARK_SCENES,
  evaluateEmptyFrameFalsePositives,
  filterTrustedProfiles,
} from '../benchmarkCredibility.ts';
import {
  computeTailLatencyStability,
  extractCloneMatchEvidence,
  type CloneMatchEvidence,
  type EngineDrilldownReport,
  type EngineDrilldownSampleItem,
  type HeadToHeadDiffItem,
  type HeadToHeadDiffReport,
  type HeatmapCell,
  type HeatmapColumn,
  type HeatmapMatrix,
  type HeatmapRow,
} from '../benchmarkInsights.ts';
import { evaluateTranslationSample } from '../benchmarkScoring.ts';
import { VISUAL_BENCHMARK_SCENES } from '../benchmarkCatalogData.ts';
import type {
  BenchmarkUseCaseId,
  LiveBenchmarkRunSummary,
  OcrEngineBenchmarkProfile,
  RawMeasuredOcrScene,
  RecommendedE2eCombo,
  TranslationBenchmarkSample,
  TranslatorEngineBenchmarkProfile,
  UserMeasuredBenchmarksStore,
  VisualBenchmarkScene,
  VisualOverlayEvaluation,
} from './benchmarkTypes.ts';
import type { HybridPipelineCombo } from './benchmarkDatasets.ts';

export interface BenchmarkAnalyticsContext {
  ocrBenchmarks: OcrEngineBenchmarkProfile[];
  translatorBenchmarks: TranslatorEngineBenchmarkProfile[];
  translationCorpus: TranslationBenchmarkSample[];
  getMergedStore: () => UserMeasuredBenchmarksStore;
  rebuildCatalogs: () => void;
  evaluateOverlayAndGhosting: (
    scene: VisualBenchmarkScene,
    ocrEngineId: string,
    translatorEngineId: string,
    paddingDeltaPx?: number
  ) => VisualOverlayEvaluation;
  findBestPlainTextAccuracy: (
    groundTruth: string,
    plainLines: string[],
    fullPlainText: string
  ) => number;
}

export function evaluateHybridPipelineComboWithContext(
  ctx: Pick<BenchmarkAnalyticsContext, 'ocrBenchmarks'>,
  recognizerOcrId: string,
  useCaseId: BenchmarkUseCaseId
): HybridPipelineCombo | null {
  const layoutProfile = ctx.ocrBenchmarks.find((e) => e.id === 'pp_doclayout');
  const recProfile =
    ctx.ocrBenchmarks.find((e) => e.id === recognizerOcrId && e.tested && e.role !== 'layout_detector') ||
    ctx.ocrBenchmarks.find((e) => e.tested && e.role !== 'layout_detector' && e.supportsWordBoxes);

  if (!recProfile) return null;

  const detectorWarmMs = layoutProfile?.tested
    ? Math.min(240, layoutProfile.warmP50Ms || layoutProfile.avgLatencyMs)
    : 180;
  const recWarmMs = recProfile.warmP50Ms || recProfile.avgLatencyMs;
  const estimatedWarmMs = Math.round(detectorWarmMs * 0.35 + recWarmMs);

  const baseSep = recProfile.separationScore ?? 78;
  const projectedSeparationScore = Math.min(98, Math.round(baseSep + (100 - baseSep) * 0.65));
  const projectedBoundsIoU = Math.min(
    96,
    Math.round(
      recProfile.scores.boundsIoU + (useCaseId.startsWith('mang') || useCaseId.startsWith('manh') ? 8 : 5)
    )
  );
  const projectedGhostingFree = Math.min(97, Math.round(recProfile.scores.ghostingFree + 5));

  return {
    layoutDetectorId: 'pp_doclayout',
    layoutDetectorName: layoutProfile?.name || 'PP-DocLayout-S (Układ i Dymki)',
    recognizerId: recProfile.id,
    recognizerName: recProfile.name,
    estimatedWarmMs,
    projectedSeparationScore,
    projectedBoundsIoU,
    projectedGhostingFree,
    recommendedUseCases: ['manga_ja', 'manhua_zh', 'manhwa_ko', 'rpg_items_tech', 'dark_ui_buttons'],
    rationale:
      'Etap 1 (PP-DocLayout-S) wycina dymki, kolumny i karty UI bez sklejania sąsiednich bloków; Etap 2 (' +
      recProfile.name +
      ') rozpoznaje czyste wiersze z mniejszą liczbą halucynacji.',
  };
}

export function evaluateRecommendedE2eCombo(
  ocrRanked: Array<{ engine: OcrEngineBenchmarkProfile; taskScore: number }>,
  translatorRanked: Array<{ engine: TranslatorEngineBenchmarkProfile; taskScore: number }>,
  store: UserMeasuredBenchmarksStore
): RecommendedE2eCombo | null {
  if (ocrRanked.length === 0 || translatorRanked.length === 0) return null;

  const topOcrs = ocrRanked.slice(0, 4);
  const topTranslators = translatorRanked.slice(0, 5);
  let best: RecommendedE2eCombo | null = null;

  for (const ocrItem of topOcrs) {
    for (const trItem of topTranslators) {
      const ocr = ocrItem.engine;
      const tr = trItem.engine;
      const ocrWarm = Math.max(0, ocr.warmP50Ms || ocr.avgLatencyMs);
      const trWarm = Math.max(0, tr.warmP50Ms || tr.avgLatencyMs);
      const estWarmLatencyMs = Math.round(ocrWarm + trWarm);
      const latencyPenalty =
        estWarmLatencyMs > 1500 ? Math.min(12, ((estWarmLatencyMs - 1500) / 1000) * 4) : 0;
      const modeledScore = ocrItem.taskScore * 0.5 + trItem.taskScore * 0.5 - latencyPenalty;

      const e2ePrefix = `${ocr.id}+${tr.id}::`;
      const matchingE2e = Object.entries(store.e2eRuns ?? {})
        .filter(([k]) => k.startsWith(e2ePrefix))
        .map(([, v]) => v);
      const noisyPrefix = `${tr.id}::`;
      const matchingNoisy = Object.entries(store.noisyOcrRuns ?? {})
        .filter(([k]) => k.startsWith(noisyPrefix))
        .map(([, v]) => v);

      const ocrCleanerResiliencePct =
        matchingNoisy.length > 0
          ? Math.round(
              matchingNoisy.reduce((s, r) => s + r.cleanedCompositeScore, 0) / matchingNoisy.length
            )
          : null;

      let combinedScore = modeledScore;
      let source: RecommendedE2eCombo['source'] = 'modeled_pipeline';
      if (matchingE2e.length > 0) {
        const avgE2e = matchingE2e.reduce((s, r) => s + r.e2eScore, 0) / matchingE2e.length;
        combinedScore = modeledScore * 0.55 + avgE2e * 0.45;
        source = 'measured_e2e';
      }
      const roundedScore = Number(Math.max(0, Math.min(100, combinedScore)).toFixed(1));

      const isPairStable = !ocr.isTailUnstable && !tr.isTailUnstable;
      const bestIsStable = best
        ? !topOcrs.find((o) => o.engine.id === best!.ocrId)?.engine.isTailUnstable &&
          !topTranslators.find((t) => t.engine.id === best!.translatorId)?.engine.isTailUnstable
        : false;
      const isBetterTie =
        best !== null &&
        roundedScore === best.combinedScore &&
        ((isPairStable && !bestIsStable) ||
          (isPairStable === bestIsStable && estWarmLatencyMs < best.estimatedWarmLatencyMs));

      if (!best || roundedScore > best.combinedScore || isBetterTie) {
        best = {
          ocrId: ocr.id,
          ocrName: ocr.name,
          translatorId: tr.id,
          translatorName: tr.name,
          combinedScore: roundedScore,
          estimatedWarmLatencyMs: estWarmLatencyMs,
          ocrCleanerResiliencePct,
          measuredE2eScenesCount: matchingE2e.length,
          source,
        };
      }
    }
  }

  return best;
}

export function getTopEnginesForUseCaseWithContext(
  ctx: Pick<BenchmarkAnalyticsContext, 'ocrBenchmarks' | 'translatorBenchmarks' | 'getMergedStore'>,
  useCaseId: BenchmarkUseCaseId,
  options?: { includeSimulated?: boolean }
): {
  ocrRanked: Array<{ engine: OcrEngineBenchmarkProfile; taskScore: number }>;
  layoutDetectors: OcrEngineBenchmarkProfile[];
  translatorRanked: Array<{ engine: TranslatorEngineBenchmarkProfile; taskScore: number }>;
  dictionaryEngines: TranslatorEngineBenchmarkProfile[];
  ocrPending: OcrEngineBenchmarkProfile[];
  translatorPending: TranslatorEngineBenchmarkProfile[];
  recommendedE2eCombo: RecommendedE2eCombo | null;
} {
  const applyRwAndEmptyAdjustment = (baseScore: number, e: OcrEngineBenchmarkProfile): number => {
    let adjusted = baseScore;
    if ((e.realWorldTestedCount ?? 0) > 0 && e.realWorldScore !== null && e.realWorldScore !== undefined) {
      adjusted = adjusted * 0.55 + e.realWorldScore * 0.45;
    }
    if (
      (e.emptyFrameTestedCount ?? 0) > 0 &&
      e.emptyFrameCleanScore !== null &&
      e.emptyFrameCleanScore !== undefined
    ) {
      adjusted -= ((100 - e.emptyFrameCleanScore) / 100) * 10;
    }
    return Math.round(Math.max(0, Math.min(100, adjusted)));
  };

  const scoreOcrForUseCase = (e: OcrEngineBenchmarkProfile): number => {
    if (!e.tested || e.role === 'layout_detector') return 0;
    const s = e.scores;
    if (!e.hasGeometryData) {
      let plainRaw = 0;
      switch (useCaseId) {
        case 'inplace_game_hud':
        case 'ghosting_3d_shadows':
          plainRaw = (s.textAccuracy * 0.55 + s.stylizedShadowText * 0.2 + s.speedScore * 0.25) * 0.72;
          break;
        case 'manga_ja':
        case 'manhua_zh':
        case 'manhwa_ko':
          plainRaw = s.cjkSupport * 0.55 + s.textAccuracy * 0.3 + s.speedScore * 0.15;
          break;
        case 'dark_ui_buttons':
          plainRaw = s.darkUiSmallText * 0.55 + s.textAccuracy * 0.3 + s.speedScore * 0.15;
          break;
        case 'offline_privacy':
          return e.category === 'offline' ? Math.round(e.overallScore) : 0;
        default:
          return Math.round(e.overallScore);
      }
      if (plainRaw <= 0) return 0;
      const baseCov = computeOcrCoverageAdjustedScore(
        plainRaw * 0.84,
        s.speedScore,
        e.testedScenesCount ?? 0,
        e.totalScenesCount ?? VISUAL_BENCHMARK_SCENES.length
      ).overallScore;
      return applyRwAndEmptyAdjustment(baseCov, e);
    }

    let raw = 0;
    switch (useCaseId) {
      case 'inplace_game_hud':
        raw =
          s.textAccuracy * 0.25 +
          s.ghostingFree * 0.25 +
          s.boundsIoU * 0.2 +
          s.speedScore * 0.15 +
          s.layoutFit * 0.15;
        break;
      case 'manga_ja':
      case 'manhua_zh':
      case 'manhwa_ko':
        raw =
          s.cjkSupport * 0.35 +
          s.textAccuracy * 0.2 +
          s.layoutFit * 0.25 +
          s.ghostingFree * 0.2;
        break;
      case 'dark_ui_buttons':
        raw =
          s.darkUiSmallText * 0.35 +
          s.textAccuracy * 0.2 +
          s.boundsIoU * 0.25 +
          s.layoutFit * 0.2;
        break;
      case 'ghosting_3d_shadows':
        raw =
          s.ghostingFree * 0.35 +
          s.stylizedShadowText * 0.3 +
          s.textAccuracy * 0.15 +
          s.boundsIoU * 0.2;
        break;
      case 'offline_privacy':
        return e.category === 'offline' ? Math.round(e.overallScore) : 0;
      default:
        return Math.round(e.overallScore);
    }
    if (raw <= 0) return 0;
    const baseCov = computeOcrCoverageAdjustedScore(
      raw * 0.84,
      s.speedScore,
      e.testedScenesCount ?? 0,
      e.totalScenesCount ?? VISUAL_BENCHMARK_SCENES.length
    ).overallScore;
    return applyRwAndEmptyAdjustment(baseCov, e);
  };

  const trustedOcr = filterTrustedProfiles(ctx.ocrBenchmarks, options);
  const trustedTranslators = filterTrustedProfiles(ctx.translatorBenchmarks, options);

  const ocrRanked = trustedOcr
    .filter((e) => e.tested && e.role !== 'layout_detector')
    .map((engine) => ({
      engine,
      taskScore: scoreOcrForUseCase(engine),
    }))
    .filter((item) => item.taskScore > 0)
    .sort((a, b) => {
      if (b.taskScore !== a.taskScore) return b.taskScore - a.taskScore;
      const stableA = a.engine.isTailUnstable ? 0 : 1;
      const stableB = b.engine.isTailUnstable ? 0 : 1;
      if (stableB !== stableA) return stableB - stableA;
      const cleanA = a.engine.scores.ghostingFree ?? 0;
      const cleanB = b.engine.scores.ghostingFree ?? 0;
      if (cleanB !== cleanA) return cleanB - cleanA;
      const latA = a.engine.warmP50Ms || a.engine.avgLatencyMs || Number.MAX_SAFE_INTEGER;
      const latB = b.engine.warmP50Ms || b.engine.avgLatencyMs || Number.MAX_SAFE_INTEGER;
      return latA - latB;
    });

  const layoutDetectors = trustedOcr.filter((e) => e.tested && e.role === 'layout_detector');
  const ocrPending = ctx.ocrBenchmarks.filter((e) => !e.tested);
  const dictionaryEngines = trustedTranslators.filter((e) => e.role === 'dictionary');

  const translatorRanked = trustedTranslators
    .filter((e) => e.tested && e.role !== 'dictionary')
    .map((engine) => ({
      engine,
      taskScore: engine.useCaseScores[useCaseId] ?? 0,
    }))
    .filter((item) => item.taskScore > 0)
    .sort((a, b) => {
      if (b.taskScore !== a.taskScore) return b.taskScore - a.taskScore;
      const stableA = a.engine.isTailUnstable ? 0 : 1;
      const stableB = b.engine.isTailUnstable ? 0 : 1;
      if (stableB !== stableA) return stableB - stableA;
      const latA = a.engine.warmP50Ms || a.engine.avgLatencyMs || Number.MAX_SAFE_INTEGER;
      const latB = b.engine.warmP50Ms || b.engine.avgLatencyMs || Number.MAX_SAFE_INTEGER;
      return latA - latB;
    });

  const translatorPending = ctx.translatorBenchmarks.filter(
    (e) => !e.tested && e.role !== 'dictionary'
  );

  const recommendedE2eCombo = evaluateRecommendedE2eCombo(
    ocrRanked,
    translatorRanked,
    ctx.getMergedStore()
  );

  return {
    ocrRanked,
    layoutDetectors,
    translatorRanked,
    dictionaryEngines,
    ocrPending,
    translatorPending,
    recommendedE2eCombo,
  };
}

export function runLocalBenchmarkSuiteWithContext(
  ctx: Pick<
    BenchmarkAnalyticsContext,
    'ocrBenchmarks' | 'translationCorpus' | 'rebuildCatalogs' | 'evaluateOverlayAndGhosting'
  >,
  activeTranslatorId = 'GoogleFree'
): LiveBenchmarkRunSummary {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  ctx.rebuildCatalogs();

  const engineSceneScores: LiveBenchmarkRunSummary['engineSceneScores'] = {};
  let layoutCalls = 0;

  const testedOcrEngines = ctx.ocrBenchmarks.filter((o) => o.tested);
  for (const ocr of testedOcrEngines) {
    let sumVisual = 0;
    let sumGhosting = 0;
    let sumIoU = 0;
    let sumTypo = 0;

    for (const scene of VISUAL_BENCHMARK_SCENES) {
      const ev = ctx.evaluateOverlayAndGhosting(scene, ocr.id, activeTranslatorId, 0);
      sumVisual += ev.overallVisualScore;
      sumGhosting += ev.avgGhostingBleedPct;
      sumIoU += ev.avgBboxIoUPct;
      sumTypo += ev.avgTypographyScore;
      layoutCalls += scene.blocks.length;
    }

    const n = VISUAL_BENCHMARK_SCENES.length;
    engineSceneScores[ocr.id] = {
      visualScore: Number((sumVisual / n).toFixed(1)),
      ghostingBleedPct: Number((sumGhosting / n).toFixed(1)),
      bboxIoUPct: Number((sumIoU / n).toFixed(1)),
      typographyScore: Math.round(sumTypo / n),
    };
  }

  let corpusEvaluations = 0;
  for (const sample of ctx.translationCorpus) {
    for (const [engineId, output] of Object.entries(sample.engineOutputs)) {
      evaluateTranslationSample(output, sample, engineId);
      corpusEvaluations++;
    }
  }

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const totalDurationMs = Math.max(1, Number((t1 - t0).toFixed(2)));

  return {
    timestamp: new Date().toLocaleTimeString(),
    totalScenesEvaluated: VISUAL_BENCHMARK_SCENES.length * Math.max(1, testedOcrEngines.length),
    totalCorpusSamplesEvaluated: corpusEvaluations,
    totalDurationMs,
    layoutSolverAvgMs: Number((totalDurationMs / Math.max(1, layoutCalls)).toFixed(3)),
    ghostingEvaluatorAvgMs: Number(
      (
        totalDurationMs /
        Math.max(1, VISUAL_BENCHMARK_SCENES.length * Math.max(1, testedOcrEngines.length))
      ).toFixed(3)
    ),
    engineSceneScores,
  };
}

function scoreSingleOcrSceneForReport(
  evaluateOverlay: BenchmarkAnalyticsContext['evaluateOverlayAndGhosting'],
  scene: VisualBenchmarkScene,
  ocrId: string,
  hasGeometryData: boolean,
  rawScene?: RawMeasuredOcrScene
): { score: number; recognizedText: string; referenceText: string; issues: string[]; durationMs: number } {
  const durationMs = rawScene?.durationMs ?? 0;
  if (scene.isEmptyFrame) {
    const fp = evaluateEmptyFrameFalsePositives({
      sceneId: scene.id,
      sceneTitle: scene.title,
      lines: rawScene?.lines,
      recognizedText: rawScene?.recognizedText,
    });
    const issues: string[] = [];
    if (fp.falsePositiveDetected) {
      issues.push(
        `Halucynacja na pustej klatce: ${fp.hallucinatedLinesCount} linii / ${fp.hallucinatedCharsCount} znaków`
      );
    }
    return {
      score: fp.falsePositiveScore,
      recognizedText: (rawScene?.recognizedText || '').trim() || '(brak wykrytego tekstu)',
      referenceText: '(pusta klatka — oczekiwano 0 znaków)',
      issues,
      durationMs,
    };
  }

  const ev = evaluateOverlay(scene, ocrId, 'GoogleFree', 0);
  const referenceText = scene.blocks.map((b) => b.sourceText).join(' | ');
  const recognizedText =
    rawScene?.recognizedText?.trim() ||
    ev.blocks.map((b) => b.recognizedText).filter(Boolean).join(' | ') ||
    '(brak odczytu)';
  const issues: string[] = [];
  if (ev.avgCerPct >= 15) issues.push(`Wysoki błąd CER: ${ev.avgCerPct}%`);
  if (hasGeometryData && ev.avgBboxIoUPct < 60) issues.push(`Słabe ramki IoU: ${ev.avgBboxIoUPct}%`);
  if (ev.avgGhostingBleedPct >= 6) issues.push(`Przebijanie (ghosting): ${ev.avgGhostingBleedPct}%`);
  if (ev.overMergeCount > 0) issues.push(`Sklejone bloki (over-merge): ${ev.overMergeCount}`);
  if (ev.collisionCount > 0) issues.push(`Kolizje nakładki: ${ev.collisionCount}`);
  if (!hasGeometryData) issues.push('Brak ramek (tylko tekst)');

  const textAcc = Math.max(0, 100 - ev.avgCerPct);
  const score = hasGeometryData
    ? Math.round(ev.overallVisualScore * 0.5 + textAcc * 0.5)
    : Math.round(textAcc);

  return { score, recognizedText, referenceText, issues, durationMs };
}

function finalizeDrilldownReport(params: {
  engineType: 'ocr' | 'translator';
  profile: OcrEngineBenchmarkProfile | TranslatorEngineBenchmarkProfile;
  items: EngineDrilldownSampleItem[];
  cloneEvidence?: CloneMatchEvidence[];
  extra?: Pick<
    EngineDrilldownReport,
    'cloneOfEngineId' | 'cloneOverlapPct' | 'similarToOcrId' | 'ocrSimilarityPct'
  >;
}): EngineDrilldownReport {
  const { engineType, profile, items, cloneEvidence, extra } = params;
  const sortedAsc = [...items].sort((a, b) => a.score - b.score);
  const worstSamples = sortedAsc.slice(0, 3);
  const bestSamples = [...sortedAsc].reverse().slice(0, 2);
  const tailStability = computeTailLatencyStability(
    profile.warmP50Ms || profile.avgLatencyMs,
    profile.p95LatencyMs
  );

  return {
    engineType,
    engineId: profile.id,
    engineName: profile.name,
    badge: profile.badge,
    tested: profile.tested,
    provenanceLabel: profile.provenanceLabel || 'Nieznane',
    overallScore: profile.overallScore,
    warmP50Ms: profile.warmP50Ms || profile.avgLatencyMs,
    p95LatencyMs: profile.p95LatencyMs,
    p99LatencyMs: profile.p99LatencyMs ?? profile.p95LatencyMs,
    coldStartMs: profile.coldStartMs,
    tailStability,
    attribution: profile.scoreAttribution ?? null,
    worstSamples,
    bestSamples,
    ...(extra ?? {}),
    cloneEvidence,
  };
}

function buildHeatmapRowFromBuckets(
  profile: { id: string; name: string; badge: string; overallScore: number },
  columns: readonly HeatmapColumn[],
  buckets: Readonly<Record<string, readonly number[]>>,
  formatDetail: (colKey: string, avg: number | null, count: number) => string
): HeatmapRow {
  const cells: Record<string, HeatmapCell> = {};
  for (const col of columns) {
    const vals = buckets[col.key] || [];
    const avg =
      vals.length > 0 ? Math.round(vals.reduce((s, x) => s + x, 0) / vals.length) : null;
    cells[col.key] = {
      score: avg,
      count: vals.length,
      detail: formatDetail(col.key, avg, vals.length),
    };
  }
  return {
    engineId: profile.id,
    engineName: profile.name,
    badge: profile.badge,
    overallScore: profile.overallScore,
    cells,
  };
}

export function buildEngineDrilldownReportWithContext(
  ctx: BenchmarkAnalyticsContext,
  engineType: 'ocr' | 'translator',
  engineId: string
): EngineDrilldownReport | null {
  const store = ctx.getMergedStore();

  if (engineType === 'translator') {
    const profile = ctx.translatorBenchmarks.find((t) => t.id === engineId);
    if (!profile) return null;
    const raw = store.translators[engineId];
    const pool = [...ctx.translationCorpus, ...CROSS_LANG_TRANSLATION_SAMPLES];
    const items: EngineDrilldownSampleItem[] = [];

    for (const smp of pool) {
      const rawSmp = raw?.samples?.[smp.rawSampleKey] ?? raw?.samples?.[smp.id];
      const hasText = Boolean(rawSmp?.success && rawSmp.translatedText?.trim());
      if (!hasText) {
        if (rawSmp && !rawSmp.success) {
          items.push({
            id: smp.id,
            label: smp.id,
            subLabel: `${smp.sourceLang.toUpperCase()}→${smp.targetLang.toUpperCase()} • ${smp.domain}`,
            sourceText: smp.sourceText,
            outputText: rawSmp.error || '(błąd tłumaczenia)',
            referenceText: smp.referenceTranslation,
            score: 0,
            durationMs: rawSmp.durationMs ?? 0,
            issues: ['Próbka nieudana / pusty wynik'],
          });
        }
        continue;
      }

      const ev = evaluateTranslationSample(rawSmp!.translatedText, smp, engineId);
      const issues: string[] = [];
      if (ev.isStubOrEcho) issues.push(`Stub/Echo (${ev.stubReason || 'kopia źródła'})`);
      if (ev.polarityMismatch) issues.push(`Błąd negacji: ${ev.polarityDetail || 'odwrócony sens'}`);
      if (ev.termHitRatePct < 100 && smp.requiredTerms.length > 0) {
        issues.push(`Terminologia ${ev.termHitRatePct}%`);
      }
      if (ev.tagPreservationPct < 100) issues.push(`Utrata tagów ASS/SRT (${ev.tagPreservationPct}%)`);
      if ((ev.placeholderPreservationPct ?? 100) < 100) {
        issues.push(`Brak placeholderów: ${(ev.missingPlaceholders || []).join(', ')}`);
      }
      if (ev.lengthRatio > smp.maxHudLengthRatio) {
        issues.push(`Za długie do HUD (×${ev.lengthRatio.toFixed(2)} vs max ×${smp.maxHudLengthRatio})`);
      }
      if ((ev.cjkLeakPct ?? 0) > 0) issues.push(`Wyciek CJK (${ev.cjkLeakPct}%)`);
      if (ev.chrfScore < 45) issues.push(`Niskie podobieństwo chrF++ (${ev.chrfScore}%)`);

      items.push({
        id: smp.id,
        label: smp.id,
        subLabel: `${smp.sourceLang.toUpperCase()}→${smp.targetLang.toUpperCase()} • ${smp.domain}`,
        sourceText: smp.sourceText,
        outputText: rawSmp!.translatedText.trim(),
        referenceText: ev.matchedReference || smp.referenceTranslation,
        score: ev.compositeScore,
        durationMs: rawSmp?.durationMs ?? 0,
        issues,
      });
    }

    let cloneEvidence: CloneMatchEvidence[] | undefined;
    if (profile.cloneOfEngineId) {
      const canRaw = store.translators[profile.cloneOfEngineId];
      if (raw?.samples && canRaw?.samples) {
        cloneEvidence = extractCloneMatchEvidence({
          suspectSamples: raw.samples,
          canonicalSamples: canRaw.samples,
          corpusItems: ctx.translationCorpus,
        }).slice(0, 8);
      }
    }

    return finalizeDrilldownReport({
      engineType: 'translator',
      profile,
      items,
      cloneEvidence,
      extra: {
        cloneOfEngineId: profile.cloneOfEngineId ?? null,
        cloneOverlapPct: profile.cloneOverlapPct ?? 0,
      },
    });
  }

  const profile = ctx.ocrBenchmarks.find((o) => o.id === engineId);
  if (!profile) return null;
  const raw = store.ocr[engineId];
  const allScenes: VisualBenchmarkScene[] = [
    ...VISUAL_BENCHMARK_SCENES,
    ...REAL_WORLD_BENCHMARK_SCENES,
    ...EMPTY_FRAME_BENCHMARK_SCENES,
  ];
  const items: EngineDrilldownSampleItem[] = [];

  for (const scene of allScenes) {
    const rawScene = raw?.scenes?.[scene.id];
    if (!rawScene || !rawScene.success) continue;
    const scored = scoreSingleOcrSceneForReport(
      ctx.evaluateOverlayAndGhosting,
      scene,
      engineId,
      profile.hasGeometryData,
      rawScene
    );
    items.push({
      id: scene.id,
      label: scene.title,
      subLabel: scene.categoryLabel,
      sourceText: scored.referenceText,
      outputText: scored.recognizedText,
      referenceText: scored.referenceText,
      score: scored.score,
      durationMs: scored.durationMs,
      issues: scored.issues,
    });
  }

  let cloneEvidence: CloneMatchEvidence[] | undefined;
  if (profile.similarToOcrId) {
    const canRaw = store.ocr[profile.similarToOcrId];
    if (raw?.scenes && canRaw?.scenes) {
      const suspectAsSamples: Record<string, { success: boolean; translatedText: string }> = {};
      const canonicalAsSamples: Record<string, { success: boolean; translatedText: string }> = {};
      const sceneCorpus: Array<{ rawSampleKey: string; id: string; sourceText: string }> = [];
      for (const sc of VISUAL_BENCHMARK_SCENES) {
        const sA = raw.scenes[sc.id];
        const sB = canRaw.scenes[sc.id];
        if (sA?.success && sB?.success) {
          suspectAsSamples[sc.id] = { success: true, translatedText: sA.recognizedText || '' };
          canonicalAsSamples[sc.id] = { success: true, translatedText: sB.recognizedText || '' };
          sceneCorpus.push({
            rawSampleKey: sc.id,
            id: sc.id,
            sourceText: sc.title,
          });
        }
      }
      cloneEvidence = extractCloneMatchEvidence({
        suspectSamples: suspectAsSamples,
        canonicalSamples: canonicalAsSamples,
        corpusItems: sceneCorpus,
      }).slice(0, 8);
    }
  }

  return finalizeDrilldownReport({
    engineType: 'ocr',
    profile,
    items,
    cloneEvidence,
    extra: {
      similarToOcrId: profile.similarToOcrId ?? null,
      ocrSimilarityPct: profile.ocrSimilarityPct ?? 0,
    },
  });
}

export function buildLanguageDomainHeatmapWithContext(
  ctx: BenchmarkAnalyticsContext,
  mode: 'ocr' | 'translator',
  options?: { includeSimulated?: boolean }
): HeatmapMatrix {
  const store = ctx.getMergedStore();

  if (mode === 'translator') {
    const columns: HeatmapColumn[] = [
      { key: 'en', label: 'EN→PL' },
      { key: 'ja', label: 'JA→PL' },
      { key: 'zh', label: 'ZH→PL' },
      { key: 'ko', label: 'KO→PL' },
      { key: 'de', label: 'DE→PL' },
      { key: 'other_eu', label: 'AR/RU/SV' },
      { key: 'hud', label: 'HUD UI' },
      { key: 'subs', label: 'Napisy ASS' },
    ];
    const trusted = filterTrustedProfiles(
      ctx.translatorBenchmarks.filter((t) => t.tested && t.role !== 'dictionary'),
      options
    );
    const pool = [...ctx.translationCorpus, ...CROSS_LANG_TRANSLATION_SAMPLES];

    const rows: HeatmapRow[] = trusted.map((tr) => {
      const raw = store.translators[tr.id];
      const buckets: Record<string, number[]> = {
        en: [],
        ja: [],
        zh: [],
        ko: [],
        de: [],
        other_eu: [],
        hud: [],
        subs: [],
      };
      for (const smp of pool) {
        const rs = raw?.samples?.[smp.rawSampleKey] ?? raw?.samples?.[smp.id];
        if (!rs?.success || !rs.translatedText?.trim()) continue;
        const stub = detectStubOrEchoTranslation(
          rs.translatedText,
          smp.sourceText,
          smp.sourceLang,
          smp.targetLang
        );
        if (stub.isStubOrEcho) continue;
        const score = evaluateTranslationSample(rs.translatedText, smp, tr.id).compositeScore;
        const lang = (smp.sourceLang || '').toLowerCase();
        if (lang === 'en') buckets.en.push(score);
        else if (lang === 'ja') buckets.ja.push(score);
        else if (lang === 'zh') buckets.zh.push(score);
        else if (lang === 'ko') buckets.ko.push(score);
        else if (lang === 'de') buckets.de.push(score);
        else if (['ar', 'ru', 'sv', 'fr', 'es'].includes(lang)) buckets.other_eu.push(score);

        if (smp.domain === 'inplace_game_hud' || smp.domain === 'dark_ui_buttons') {
          buckets.hud.push(score);
        } else if (smp.domain === 'subtitles_srt_ass') {
          buckets.subs.push(score);
        }
      }

      return buildHeatmapRowFromBuckets(tr, columns, buckets, (_colKey, avg, count) =>
        avg !== null ? `${avg} pkt (${count} próbek)` : 'Brak próbek'
      );
    });

    return { mode: 'translator', columns, rows };
  }

  const columns: HeatmapColumn[] = [
    { key: 'en_hud', label: 'EN HUD' },
    { key: 'ja_manga', label: 'JA Manga' },
    { key: 'cjk_zhko', label: 'ZH/KO CJK' },
    { key: 'dark_ui', label: 'Ciemne UI' },
    { key: 'shadow_3d', label: 'Cień 3D' },
    { key: 'rw_png', label: 'RW PNG' },
    { key: 'empty_fp', label: 'Czyste tło' },
  ];
  const trustedOcr = filterTrustedProfiles(
    ctx.ocrBenchmarks.filter((o) => o.tested && o.role !== 'layout_detector'),
    options
  );

  const rows: HeatmapRow[] = trustedOcr.map((ocr) => {
    const raw = store.ocr[ocr.id];
    const buckets: Record<string, number[]> = {
      en_hud: [],
      ja_manga: [],
      cjk_zhko: [],
      dark_ui: [],
      shadow_3d: [],
      rw_png: [],
      empty_fp: [],
    };

    for (const scene of VISUAL_BENCHMARK_SCENES) {
      const rs = raw?.scenes?.[scene.id];
      if (!rs?.success) continue;
      for (const { block: gt, accuracy: acc } of evaluateOcrSceneBlocks(
        scene.blocks,
        rs,
        ctx.findBestPlainTextAccuracy
      )) {
        if (gt.lang === 'en') buckets.en_hud.push(acc);
        if (gt.lang === 'ja') buckets.ja_manga.push(acc);
        if (gt.lang === 'zh' || gt.lang === 'ko') buckets.cjk_zhko.push(acc);
        if (scene.backgroundKind === 'dark_ui_cards') buckets.dark_ui.push(acc);
        if (gt.hasDropShadow) buckets.shadow_3d.push(acc);
      }
    }

    if ((ocr.realWorldTestedCount ?? 0) > 0 && ocr.realWorldScore !== null && ocr.realWorldScore !== undefined) {
      buckets.rw_png.push(Math.round(ocr.realWorldScore));
    }
    for (const emptySc of EMPTY_FRAME_BENCHMARK_SCENES) {
      const rs = raw?.scenes?.[emptySc.id];
      if (rs?.success) {
        const fp = evaluateEmptyFrameFalsePositives({
          sceneId: emptySc.id,
          sceneTitle: emptySc.title,
          lines: rs.lines,
          recognizedText: rs.recognizedText,
        });
        buckets.empty_fp.push(fp.falsePositiveScore);
      }
    }

    return buildHeatmapRowFromBuckets(ocr, columns, buckets, (colKey, avg, count) =>
      avg !== null
        ? colKey === 'rw_png'
          ? `${avg} pkt (${ocr.realWorldTestedCount ?? 1} scen PNG)`
          : `${avg}% (${count})`
        : 'Nieprzetestowane'
    );
  });

  return { mode: 'ocr', columns, rows };
}

function summarizeHeadToHeadDiff(
  type: 'translator' | 'ocr',
  profA: { id: string; name: string },
  profB: { id: string; name: string },
  items: HeadToHeadDiffItem[]
): HeadToHeadDiffReport {
  items.sort((x, y) => Math.abs(y.deltaAB) - Math.abs(x.deltaAB));
  const aWinsCount = items.filter((i) => i.deltaAB > 1.5).length;
  const bWinsCount = items.filter((i) => i.deltaAB < -1.5).length;
  const tiesCount = items.length - aWinsCount - bWinsCount;
  const avgDeltaAB =
    items.length > 0
      ? Number((items.reduce((s, i) => s + i.deltaAB, 0) / items.length).toFixed(1))
      : 0;

  return {
    type,
    engineAId: profA.id,
    engineAName: profA.name,
    engineBId: profB.id,
    engineBName: profB.name,
    comparedCount: items.length,
    aWinsCount,
    bWinsCount,
    tiesCount,
    avgDeltaAB,
    topAWins: items.filter((i) => i.deltaAB > 1.5).slice(0, 4),
    topBWins: items.filter((i) => i.deltaAB < -1.5).slice(0, 4),
    allItems: items,
  };
}

export function buildHeadToHeadDiffReportWithContext(
  ctx: BenchmarkAnalyticsContext,
  type: 'ocr' | 'translator',
  engineAId: string,
  engineBId: string
): HeadToHeadDiffReport | null {
  const store = ctx.getMergedStore();

  if (type === 'translator') {
    const profA = ctx.translatorBenchmarks.find((t) => t.id === engineAId);
    const profB = ctx.translatorBenchmarks.find((t) => t.id === engineBId);
    if (!profA || !profB) return null;
    const rawA = store.translators[engineAId]?.samples ?? {};
    const rawB = store.translators[engineBId]?.samples ?? {};
    const pool = [...ctx.translationCorpus, ...CROSS_LANG_TRANSLATION_SAMPLES];
    const items: HeadToHeadDiffItem[] = [];

    for (const smp of pool) {
      const sA = rawA[smp.rawSampleKey] ?? rawA[smp.id];
      const sB = rawB[smp.rawSampleKey] ?? rawB[smp.id];
      if (!sA?.success || !sB?.success) continue;
      if (!sA.translatedText?.trim() || !sB.translatedText?.trim()) continue;
      const evA = evaluateTranslationSample(sA.translatedText, smp, engineAId);
      const evB = evaluateTranslationSample(sB.translatedText, smp, engineBId);
      const deltaAB = Number((evA.compositeScore - evB.compositeScore).toFixed(1));
      items.push({
        id: smp.id,
        label: `${smp.id} (${smp.sourceLang.toUpperCase()}→${smp.targetLang.toUpperCase()})`,
        sourceText: smp.sourceText,
        referenceText: evA.matchedReference || smp.referenceTranslation,
        outputA: sA.translatedText.trim(),
        outputB: sB.translatedText.trim(),
        scoreA: evA.compositeScore,
        scoreB: evB.compositeScore,
        deltaAB,
        durationMsA: sA.durationMs ?? 0,
        durationMsB: sB.durationMs ?? 0,
      });
    }

    return summarizeHeadToHeadDiff('translator', profA, profB, items);
  }

  const profA = ctx.ocrBenchmarks.find((o) => o.id === engineAId);
  const profB = ctx.ocrBenchmarks.find((o) => o.id === engineBId);
  if (!profA || !profB) return null;
  const rawA = store.ocr[engineAId]?.scenes ?? {};
  const rawB = store.ocr[engineBId]?.scenes ?? {};
  const allScenes: VisualBenchmarkScene[] = [
    ...VISUAL_BENCHMARK_SCENES,
    ...REAL_WORLD_BENCHMARK_SCENES,
    ...EMPTY_FRAME_BENCHMARK_SCENES,
  ];
  const items: HeadToHeadDiffItem[] = [];

  for (const sc of allScenes) {
    const sA = rawA[sc.id];
    const sB = rawB[sc.id];
    if (!sA?.success || !sB?.success) continue;
    const evA = scoreSingleOcrSceneForReport(
      ctx.evaluateOverlayAndGhosting,
      sc,
      engineAId,
      profA.hasGeometryData,
      sA
    );
    const evB = scoreSingleOcrSceneForReport(
      ctx.evaluateOverlayAndGhosting,
      sc,
      engineBId,
      profB.hasGeometryData,
      sB
    );
    const deltaAB = Number((evA.score - evB.score).toFixed(1));
    items.push({
      id: sc.id,
      label: sc.title,
      sourceText: evA.referenceText,
      referenceText: evA.referenceText,
      outputA: evA.recognizedText,
      outputB: evB.recognizedText,
      scoreA: evA.score,
      scoreB: evB.score,
      deltaAB,
      durationMsA: evA.durationMs,
      durationMsB: evB.durationMs,
    });
  }

  return summarizeHeadToHeadDiff('ocr', profA, profB, items);
}
