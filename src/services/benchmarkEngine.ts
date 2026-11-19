import { solveBlockLayout } from '../layoutSolver.ts';
import type { DynamicExtensionInfo, Rect } from '../types/index.ts';
import measuredTranslatorRawJson from '../data/measuredTranslatorRaw.json' with { type: 'json' };
import measuredOcrRawJson from '../data/measuredOcrRaw.json' with { type: 'json' };
import {
  computeLatencyBreakdown,
  cleanOcrTextVisiglot,
  matchOcrLinesToBlocks,
  resolveSceneOcrLang,
  computeOcrCoverageAdjustedScore,
  evaluateSubtitleChunkBatch,
  evaluateFrameStability,
  assessTranslationPenalties,
  evaluateBurstStressResult,
  assessProfileConsistency,
  getMissingSceneIds,
  computePlaceholderPreservation,
  evaluateHybridCropMetrics,
  detectStubOrEchoTranslation,
  matchesTermBoundary,
  detectPolarityMismatch,
  type FrameStabilityReport,
  type SubtitleChunkEvaluation,
  type SubtitleChunkLineExpectation,
  type TranslationQualityPenaltyDetails,
  type BurstStressTrial,
  type BurstStressReport,
  type ProfileConsistencyAssessment,
  type PlaceholderPreservationResult,
  type HybridCropTrial,
  type HybridCropEvaluation,
  type StubEchoCheckResult,
  type PolarityCheckResult,
} from './benchmarkMetrics.ts';
import {
  BUNDLED_DYNAMIC_OCR_META,
  BUNDLED_DYNAMIC_TRANSLATORS_META,
} from './bundledDynamicMeta.ts';
import {
  REAL_WORLD_BENCHMARK_SCENES,
  EMPTY_FRAME_BENCHMARK_SCENES,
  evaluateEmptyFrameFalsePositives,
  aggregateEmptyFrameStats,
  evaluateE2ePipelineRun,
  CONTEXTUAL_DIALOGUE_PACKS,
  evaluateContextualDialoguePack,
  buildLlmJudgePrompt,
  parseLlmJudgeResponse,
  computeSplitTranslatorScores,
  evaluateRealWorldOcrSceneScores,
  DICTIONARY_BENCHMARK_SAMPLES,
  CROSS_LANG_TRANSLATION_SAMPLES,
  classifyExecutionProvenance,
  filterTrustedProfiles,
  analyzeTranslatorCloneOverlap,
  CONTRASTIVE_TRANSLATION_PAIRS,
  evaluateContrastivePairs,
  buildPairwiseLlmJudgePrompt,
  parsePairwiseLlmJudgeResponse,
  evaluatePairwiseSwapConsistency,
  type SceneOrigin,
  type EmptyFrameFpEvaluation,
  type EmptyFrameProfileStats,
  type E2eBlockPipelineDetail,
  type E2ePipelineBenchmarkResult,
  type ContextualDialogueTurn,
  type ContextualDialoguePack,
  type ContextualDialogueTurnEval,
  type ContextualDialogueEvaluation,
  type LlmJudgeEvaluation,
  type SplitTranslatorScores,
  type RealWorldOcrEvaluation,
  type ExtendedCorpusSample,
  type ExecutionProvenanceKind,
  type ExecutionProvenanceInfo,
  type TranslatorCloneAnalysis,
  type ContrastivePairCategory,
  type ContrastivePairVariant,
  type ContrastiveTranslationPair,
  type ContrastivePairEvaluation,
  type ContrastiveSuiteResult,
  type PairwiseWinner,
  type PairwiseLlmJudgeResult,
} from './benchmarkCredibility.ts';
import {
  TATEGAKI_SFX_BENCHMARK_SCENES,
  SCALE_STRESS_BENCHMARK_SCENES,
  evaluateReadingOrderAccuracy,
  computePixelInpaintingQuality,
  buildPerimeterCleanReferenceRgba,
  HUD_CHURN_FRAME_COUNT,
  evaluateHudChurnSequence,
  ADVERSARIAL_EDGE_CASES,
  evaluateAdversarialCase,
  summarizeAdversarialSuite,
  computeP99LatencyMs,
  collectBrowserHardwareSnapshot,
  diffBenchmarkSnapshots,
  computeEloUpdate,
  computeEloStandings,
  pickBlindAbPair,
  DEFAULT_ELO_RATING,
  type TategakiSfxBlockSpec,
  type TategakiSfxSceneSpec,
  type ReadingOrderEvaluation,
  type PixelInpaintQualityResult,
  type HudChurnFrameInput,
  type HudChurnReport,
  type AdversarialCategory,
  type AdversarialCaseSpec,
  type AdversarialCaseEvaluation,
  type AdversarialSuiteSummary,
  type HardwareTelemetryInfo,
  type SnapshotEngineSummary,
  type SnapshotEngineDelta,
  type SnapshotDiffReport,
  type BlindAbMatchRecord,
  type BlindEloStanding,
  type BlindAbCandidateSample,
  type BlindAbPairChoice,
} from './benchmarkAdvanced.ts';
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
  type HudBatchBlockItem,
  type HudBatchPack,
  type HudBatchBenchmarkResult,
  type DiacriticsRtlOcrReport,
  type DegradationSweepStageSpec,
  type DegradationStageMeasurement,
  type DegradationSweepReport,
  type AssSrtAuditLineSpec,
  type AssSrtAuditPack,
  type AssSrtDeepAuditResult,
  type GlossaryRuleSpec,
  type GlossaryLineSpec,
  type GlossaryCompliancePack,
  type GlossaryComplianceResult,
  type FuzzyCacheFrameSample,
  type FuzzyCacheScenario,
  type FuzzyCacheBenchmarkResult,
  type LayoutSettingsVariant,
  type LayoutSettingsAbSceneRef,
  type LayoutSettingsVariantMetrics,
  type LayoutSettingsAbReport,
} from './benchmarkExtendedLabs.ts';
import {
  evaluateProcessResourceDelta,
  parseColorToRgb,
  computeRelativeLuminance,
  computeWcagContrastRatio,
  sampleAverageRgbFromRgba,
  evaluateBlockWcagReadability,
  aggregateFrameWcagReadability,
  SPEECH_BENCHMARK_SAMPLES,
  TTS_BENCHMARK_PROMPTS,
  synthesizeBenchmarkWavBase64,
  computeSpeechWerPct,
  evaluateSttBenchmark,
  evaluateTtsBenchmark,
  HYBRID_COMBO_PRESETS,
  compareHybridVsSingleStage,
  SCRAPER_PREFLIGHT_ENGINES,
  evaluateScraperPreflightItem,
  summarizeScraperPreflightReport,
  buildCustomRegressionScene,
  buildCustomSceneFromHistoryItem,
  type ProcessResourceDelta,
  type RgbTuple,
  type WcagContrastGrade,
  type WcagBlockReadability,
  type WcagFrameReadabilitySummary,
  type SpeechBenchmarkSample,
  type TtsBenchmarkPrompt,
  type SttSampleTrialResult,
  type SttBenchmarkResult,
  type TtsPromptTrialResult,
  type TtsBenchmarkResult,
  type HybridComboPreset,
  type HybridVsSingleComparison,
  type ScraperPreflightTarget,
  type ScraperPreflightStatus,
  type ScraperPreflightItemResult,
  type ScraperPreflightReport,
} from './benchmarkPhase3Labs.ts';
import {
  computeTailLatencyStability,
  buildOcrScoreAttribution,
  buildTranslatorScoreAttribution,
  analyzeOcrSimilarityOverlap,
  extractCloneMatchEvidence,
  PENDING_ACTION_BUCKET_META,
  classifyPendingActionBucket,
  groupPendingEnginesByAction,
  computeHudFrameBudget,
  type ScoreAttributionComponent,
  type ScoreAttributionBreakdown,
  type TailLatencyStability,
  type OcrSimilarityAnalysis,
  type HeatmapColumn,
  type HeatmapCell,
  type HeatmapRow,
  type HeatmapMatrix,
  type CloneMatchEvidence,
  type EngineDrilldownSampleItem,
  type EngineDrilldownReport,
  type HeadToHeadDiffItem,
  type HeadToHeadDiffReport,
  type PendingActionBucketId,
  type PendingActionBucketMeta,
  type HudFrameBudget,
} from './benchmarkInsights.ts';
import {
  levenshteinDistance,
  computeCer,
  computeWer,
  computeBoundingBoxIoU,
  computeRectOverflowPct,
  computeChrfScore,
  evaluateTranslationSample,
} from './benchmarkScoring.ts';
import {
  BENCHMARK_USE_CASES,
  BASE_CORPUS_DEFINITIONS,
  VISUAL_BENCHMARK_SCENES,
  ALL_VISUAL_BENCHMARK_SCENES,
} from './benchmarkCatalogData.ts';
import {
  BENCHMARK_SCHEMA_VERSION,
  classifyOcrDeviceBucket,
  type BenchmarkUseCaseId,
  type BenchmarkUseCaseMeta,
  type OcrTaskScores,
  type BenchmarkErrorCategory,
  type BenchmarkErrorClassification,
  type OcrExecutionProfile,
  type OcrDeviceBucket,
  type OcrEngineBenchmarkProfile,
  type TranslatorTaskScores,
  type TranslatorEngineBenchmarkProfile,
  type RecommendedE2eCombo,
  type SceneBackgroundKind,
  type GroundTruthBlock,
  type VisualBenchmarkScene,
  type BlockOverlayEvaluation,
  type VisualOverlayEvaluation,
  type TranslationBenchmarkSample,
  type TranslationSampleEvaluation,
  type LiveBenchmarkRunSummary,
  type RawMeasuredTranslatorSample,
  type RawMeasuredTranslatorEngine,
  type RawMeasuredOcrWord,
  type RawMeasuredOcrLine,
  type RawMeasuredOcrScene,
  type RawMeasuredOcrEngine,
  type SubtitleChunkBenchmarkResult,
  type NoisyOcrE2eResult,
  type PersistedPixelInpaintReport,
  type UserMeasuredBenchmarksStore,
} from './benchmark/benchmarkTypes.ts';
import {
  classifyBenchmarkError,
  isBenchmarkConfigError,
} from './benchmark/benchmarkErrorClassifier.ts';
import {
  SUBTITLE_CHUNK_BENCHMARK_PACKS,
  NOISY_OCR_E2E_SAMPLES,
  type SubtitleChunkPack,
  type NoisyOcrSample,
  type HybridPipelineCombo,
} from './benchmark/benchmarkDatasets.ts';
import {
  evaluateHybridPipelineComboWithContext,
  evaluateRecommendedE2eCombo,
  getTopEnginesForUseCaseWithContext,
  runLocalBenchmarkSuiteWithContext,
  buildEngineDrilldownReportWithContext,
  buildLanguageDomainHeatmapWithContext,
  buildHeadToHeadDiffReportWithContext,
} from './benchmark/benchmarkAnalytics.ts';
import {
  resolveBlockTranslationWithProvenanceWithContext,
  evaluateOverlayAndGhostingWithContext,
  type ResolvedBlockTranslation,
} from './benchmark/overlayEvaluator.ts';

export {
  BENCHMARK_SCHEMA_VERSION,
  classifyOcrDeviceBucket,
  classifyBenchmarkError,
  isBenchmarkConfigError,
  SUBTITLE_CHUNK_BENCHMARK_PACKS,
  NOISY_OCR_E2E_SAMPLES,
  evaluateRecommendedE2eCombo,
  type BenchmarkUseCaseId,
  type BenchmarkUseCaseMeta,
  type OcrTaskScores,
  type BenchmarkErrorCategory,
  type BenchmarkErrorClassification,
  type OcrExecutionProfile,
  type OcrDeviceBucket,
  type OcrEngineBenchmarkProfile,
  type TranslatorTaskScores,
  type TranslatorEngineBenchmarkProfile,
  type RecommendedE2eCombo,
  type SceneBackgroundKind,
  type GroundTruthBlock,
  type VisualBenchmarkScene,
  type BlockOverlayEvaluation,
  type VisualOverlayEvaluation,
  type TranslationBenchmarkSample,
  type TranslationSampleEvaluation,
  type LiveBenchmarkRunSummary,
  type RawMeasuredTranslatorSample,
  type RawMeasuredTranslatorEngine,
  type RawMeasuredOcrWord,
  type RawMeasuredOcrLine,
  type RawMeasuredOcrScene,
  type RawMeasuredOcrEngine,
  type SubtitleChunkBenchmarkResult,
  type NoisyOcrE2eResult,
  type PersistedPixelInpaintReport,
  type UserMeasuredBenchmarksStore,
  type SubtitleChunkPack,
  type NoisyOcrSample,
  type HybridPipelineCombo,
};

export {
  levenshteinDistance,
  computeCer,
  computeWer,
  computeBoundingBoxIoU,
  computeRectOverflowPct,
  computeChrfScore,
  evaluateTranslationSample,
  BENCHMARK_USE_CASES,
  VISUAL_BENCHMARK_SCENES,
  ALL_VISUAL_BENCHMARK_SCENES,
  cleanOcrTextVisiglot,
  resolveSceneOcrLang,
  evaluateSubtitleChunkBatch,
  evaluateFrameStability,
  assessTranslationPenalties,
  evaluateBurstStressResult,
  assessProfileConsistency,
  getMissingSceneIds,
  computePlaceholderPreservation,
  evaluateHybridCropMetrics,
  detectStubOrEchoTranslation,
  matchesTermBoundary,
  detectPolarityMismatch,
  REAL_WORLD_BENCHMARK_SCENES,
  EMPTY_FRAME_BENCHMARK_SCENES,
  evaluateEmptyFrameFalsePositives,
  aggregateEmptyFrameStats,
  evaluateE2ePipelineRun,
  CONTEXTUAL_DIALOGUE_PACKS,
  evaluateContextualDialoguePack,
  buildLlmJudgePrompt,
  parseLlmJudgeResponse,
  computeSplitTranslatorScores,
  evaluateRealWorldOcrSceneScores,
  DICTIONARY_BENCHMARK_SAMPLES,
  CROSS_LANG_TRANSLATION_SAMPLES,
  classifyExecutionProvenance,
  filterTrustedProfiles,
  analyzeTranslatorCloneOverlap,
  CONTRASTIVE_TRANSLATION_PAIRS,
  evaluateContrastivePairs,
  buildPairwiseLlmJudgePrompt,
  parsePairwiseLlmJudgeResponse,
  evaluatePairwiseSwapConsistency,
  TATEGAKI_SFX_BENCHMARK_SCENES,
  SCALE_STRESS_BENCHMARK_SCENES,
  evaluateReadingOrderAccuracy,
  computePixelInpaintingQuality,
  buildPerimeterCleanReferenceRgba,
  HUD_CHURN_FRAME_COUNT,
  evaluateHudChurnSequence,
  ADVERSARIAL_EDGE_CASES,
  evaluateAdversarialCase,
  summarizeAdversarialSuite,
  computeP99LatencyMs,
  collectBrowserHardwareSnapshot,
  diffBenchmarkSnapshots,
  computeEloUpdate,
  computeEloStandings,
  pickBlindAbPair,
  DEFAULT_ELO_RATING,
  type FrameStabilityReport,
  type SubtitleChunkEvaluation,
  type SubtitleChunkLineExpectation,
  type TranslationQualityPenaltyDetails,
  type BurstStressTrial,
  type BurstStressReport,
  type ProfileConsistencyAssessment,
  type PlaceholderPreservationResult,
  type HybridCropTrial,
  type HybridCropEvaluation,
  type StubEchoCheckResult,
  type PolarityCheckResult,
  type SceneOrigin,
  type EmptyFrameFpEvaluation,
  type EmptyFrameProfileStats,
  type E2eBlockPipelineDetail,
  type E2ePipelineBenchmarkResult,
  type ContextualDialogueTurn,
  type ContextualDialoguePack,
  type ContextualDialogueTurnEval,
  type ContextualDialogueEvaluation,
  type LlmJudgeEvaluation,
  type SplitTranslatorScores,
  type RealWorldOcrEvaluation,
  type ExtendedCorpusSample,
  type ExecutionProvenanceKind,
  type ExecutionProvenanceInfo,
  type TranslatorCloneAnalysis,
  type ContrastivePairCategory,
  type ContrastivePairVariant,
  type ContrastiveTranslationPair,
  type ContrastivePairEvaluation,
  type ContrastiveSuiteResult,
  type PairwiseWinner,
  type PairwiseLlmJudgeResult,
  type TategakiSfxBlockSpec,
  type TategakiSfxSceneSpec,
  type ReadingOrderEvaluation,
  type PixelInpaintQualityResult,
  type HudChurnFrameInput,
  type HudChurnReport,
  type AdversarialCategory,
  type AdversarialCaseSpec,
  type AdversarialCaseEvaluation,
  type AdversarialSuiteSummary,
  type HardwareTelemetryInfo,
  type SnapshotEngineSummary,
  type SnapshotEngineDelta,
  type SnapshotDiffReport,
  type BlindAbMatchRecord,
  type BlindEloStanding,
  type BlindAbCandidateSample,
  type BlindAbPairChoice,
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
  type HudBatchBlockItem,
  type HudBatchPack,
  type HudBatchBenchmarkResult,
  type DiacriticsRtlOcrReport,
  type DegradationSweepStageSpec,
  type DegradationStageMeasurement,
  type DegradationSweepReport,
  type AssSrtAuditLineSpec,
  type AssSrtAuditPack,
  type AssSrtDeepAuditResult,
  type GlossaryRuleSpec,
  type GlossaryLineSpec,
  type GlossaryCompliancePack,
  type GlossaryComplianceResult,
  type FuzzyCacheFrameSample,
  type FuzzyCacheScenario,
  type FuzzyCacheBenchmarkResult,
  type LayoutSettingsVariant,
  type LayoutSettingsAbSceneRef,
  type LayoutSettingsVariantMetrics,
  type LayoutSettingsAbReport,
  evaluateProcessResourceDelta,
  parseColorToRgb,
  computeRelativeLuminance,
  computeWcagContrastRatio,
  sampleAverageRgbFromRgba,
  evaluateBlockWcagReadability,
  aggregateFrameWcagReadability,
  SPEECH_BENCHMARK_SAMPLES,
  TTS_BENCHMARK_PROMPTS,
  synthesizeBenchmarkWavBase64,
  computeSpeechWerPct,
  evaluateSttBenchmark,
  evaluateTtsBenchmark,
  HYBRID_COMBO_PRESETS,
  compareHybridVsSingleStage,
  SCRAPER_PREFLIGHT_ENGINES,
  evaluateScraperPreflightItem,
  summarizeScraperPreflightReport,
  buildCustomRegressionScene,
  buildCustomSceneFromHistoryItem,
  type ProcessResourceDelta,
  type RgbTuple,
  type WcagContrastGrade,
  type WcagBlockReadability,
  type WcagFrameReadabilitySummary,
  type SpeechBenchmarkSample,
  type TtsBenchmarkPrompt,
  type SttSampleTrialResult,
  type SttBenchmarkResult,
  type TtsPromptTrialResult,
  type TtsBenchmarkResult,
  type HybridComboPreset,
  type HybridVsSingleComparison,
  type ScraperPreflightTarget,
  type ScraperPreflightStatus,
  type ScraperPreflightItemResult,
  type ScraperPreflightReport,
  computeTailLatencyStability,
  buildOcrScoreAttribution,
  buildTranslatorScoreAttribution,
  analyzeOcrSimilarityOverlap,
  extractCloneMatchEvidence,
  PENDING_ACTION_BUCKET_META,
  classifyPendingActionBucket,
  groupPendingEnginesByAction,
  computeHudFrameBudget,
  type ScoreAttributionComponent,
  type ScoreAttributionBreakdown,
  type TailLatencyStability,
  type OcrSimilarityAnalysis,
  type HeatmapColumn,
  type HeatmapCell,
  type HeatmapRow,
  type HeatmapMatrix,
  type CloneMatchEvidence,
  type EngineDrilldownSampleItem,
  type EngineDrilldownReport,
  type HeadToHeadDiffItem,
  type HeadToHeadDiffReport,
  type PendingActionBucketId,
  type PendingActionBucketMeta,
  type HudFrameBudget,
};

// Core benchmark types & interfaces are re-exported from ./benchmark/benchmarkTypes.ts

const USER_BENCHMARKS_STORAGE_KEY = 'visiglot_measured_benchmarks_v1';

const baselineTranslatorsRaw: Record<string, RawMeasuredTranslatorEngine> =
  measuredTranslatorRawJson as unknown as Record<string, RawMeasuredTranslatorEngine>;

const baselineOcrRaw: Record<string, RawMeasuredOcrEngine> =
  measuredOcrRawJson as unknown as Record<string, RawMeasuredOcrEngine>;

let inMemoryUserStore: UserMeasuredBenchmarksStore = {
  translators: {},
  ocr: {},
  subtitleChunks: {},
  noisyOcrRuns: {},
  burstReports: {},
  hybridRuns: {},
  e2eRuns: {},
  dialoguePackRuns: {},
  llmJudgeRuns: {},
  hudChurnReports: {},
  adversarialRuns: {},
  blindAbMatches: [],
  pixelInpaintReports: {},
  hudBatchRuns: {},
  diacriticOcrRuns: {},
  degradationSweeps: {},
  assSrtAudits: {},
  glossaryRuns: {},
  fuzzyCacheReports: {},
  hardwareSnapshot: null,
  customScenes: [],
  resourceTelemetry: {},
  speechRuns: {},
  ttsRuns: {},
  hybridStageComparisons: {},
  preflightLastRun: null,
  contrastiveRuns: {},
  visualBlockTranslations: {},
};

/**
 * Loads user-measured benchmark results from localStorage (if running in browser).
 */
export function loadUserMeasuredBenchmarks(): UserMeasuredBenchmarksStore {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(USER_BENCHMARKS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<UserMeasuredBenchmarksStore>;
        inMemoryUserStore = {
          translators: parsed.translators ?? {},
          ocr: parsed.ocr ?? {},
          subtitleChunks: parsed.subtitleChunks ?? {},
          noisyOcrRuns: parsed.noisyOcrRuns ?? {},
          burstReports: parsed.burstReports ?? {},
          hybridRuns: parsed.hybridRuns ?? {},
          e2eRuns: parsed.e2eRuns ?? {},
          dialoguePackRuns: parsed.dialoguePackRuns ?? {},
          llmJudgeRuns: parsed.llmJudgeRuns ?? {},
          hudChurnReports: parsed.hudChurnReports ?? {},
          adversarialRuns: parsed.adversarialRuns ?? {},
          blindAbMatches: Array.isArray(parsed.blindAbMatches) ? parsed.blindAbMatches : [],
          pixelInpaintReports: parsed.pixelInpaintReports ?? {},
          hudBatchRuns: parsed.hudBatchRuns ?? {},
          diacriticOcrRuns: parsed.diacriticOcrRuns ?? {},
          degradationSweeps: parsed.degradationSweeps ?? {},
          assSrtAudits: parsed.assSrtAudits ?? {},
          glossaryRuns: parsed.glossaryRuns ?? {},
          fuzzyCacheReports: parsed.fuzzyCacheReports ?? {},
          hardwareSnapshot: parsed.hardwareSnapshot ?? null,
          customScenes: Array.isArray(parsed.customScenes) ? parsed.customScenes : [],
          resourceTelemetry: parsed.resourceTelemetry ?? {},
          speechRuns: parsed.speechRuns ?? {},
          ttsRuns: parsed.ttsRuns ?? {},
          hybridStageComparisons: parsed.hybridStageComparisons ?? {},
          preflightLastRun: parsed.preflightLastRun ?? null,
          contrastiveRuns: parsed.contrastiveRuns ?? {},
          visualBlockTranslations: parsed.visualBlockTranslations ?? {},
        };
      }
    } catch {
      // Ignore storage parse errors
    }
  }
  return inMemoryUserStore;
}

/**
 * Hydrates user-measured benchmarks from an external JSON string (e.g. AppSettings.plugin_configs or imported file).
 */
export function hydrateUserMeasuredBenchmarksFromJson(jsonStr: string): boolean {
  try {
    const parsed = JSON.parse(jsonStr) as Partial<UserMeasuredBenchmarksStore>;
    if (!parsed || typeof parsed !== 'object') return false;
    loadUserMeasuredBenchmarks();
    const existingAb = inMemoryUserStore.blindAbMatches ?? [];
    const incomingAb = Array.isArray(parsed.blindAbMatches) ? parsed.blindAbMatches : [];
    const mergedAbMap = new Map<string, BlindAbMatchRecord>();
    for (const m of existingAb) mergedAbMap.set(m.id, m);
    for (const m of incomingAb) mergedAbMap.set(m.id, m);

    const existingScenes = inMemoryUserStore.customScenes ?? [];
    const incomingScenes = Array.isArray(parsed.customScenes) ? parsed.customScenes : [];
    const mergedScenesMap = new Map<string, VisualBenchmarkScene>();
    for (const s of existingScenes) mergedScenesMap.set(s.id, s);
    for (const s of incomingScenes) mergedScenesMap.set(s.id, s);

    inMemoryUserStore = {
      translators: {
        ...inMemoryUserStore.translators,
        ...(parsed.translators ?? {}),
      },
      ocr: {
        ...inMemoryUserStore.ocr,
        ...(parsed.ocr ?? {}),
      },
      subtitleChunks: {
        ...(inMemoryUserStore.subtitleChunks ?? {}),
        ...(parsed.subtitleChunks ?? {}),
      },
      noisyOcrRuns: {
        ...(inMemoryUserStore.noisyOcrRuns ?? {}),
        ...(parsed.noisyOcrRuns ?? {}),
      },
      burstReports: {
        ...(inMemoryUserStore.burstReports ?? {}),
        ...(parsed.burstReports ?? {}),
      },
      hybridRuns: {
        ...(inMemoryUserStore.hybridRuns ?? {}),
        ...(parsed.hybridRuns ?? {}),
      },
      e2eRuns: {
        ...(inMemoryUserStore.e2eRuns ?? {}),
        ...(parsed.e2eRuns ?? {}),
      },
      dialoguePackRuns: {
        ...(inMemoryUserStore.dialoguePackRuns ?? {}),
        ...(parsed.dialoguePackRuns ?? {}),
      },
      llmJudgeRuns: {
        ...(inMemoryUserStore.llmJudgeRuns ?? {}),
        ...(parsed.llmJudgeRuns ?? {}),
      },
      hudChurnReports: {
        ...(inMemoryUserStore.hudChurnReports ?? {}),
        ...(parsed.hudChurnReports ?? {}),
      },
      adversarialRuns: {
        ...(inMemoryUserStore.adversarialRuns ?? {}),
        ...(parsed.adversarialRuns ?? {}),
      },
      blindAbMatches: Array.from(mergedAbMap.values()),
      pixelInpaintReports: {
        ...(inMemoryUserStore.pixelInpaintReports ?? {}),
        ...(parsed.pixelInpaintReports ?? {}),
      },
      hudBatchRuns: {
        ...(inMemoryUserStore.hudBatchRuns ?? {}),
        ...(parsed.hudBatchRuns ?? {}),
      },
      diacriticOcrRuns: {
        ...(inMemoryUserStore.diacriticOcrRuns ?? {}),
        ...(parsed.diacriticOcrRuns ?? {}),
      },
      degradationSweeps: {
        ...(inMemoryUserStore.degradationSweeps ?? {}),
        ...(parsed.degradationSweeps ?? {}),
      },
      assSrtAudits: {
        ...(inMemoryUserStore.assSrtAudits ?? {}),
        ...(parsed.assSrtAudits ?? {}),
      },
      glossaryRuns: {
        ...(inMemoryUserStore.glossaryRuns ?? {}),
        ...(parsed.glossaryRuns ?? {}),
      },
      fuzzyCacheReports: {
        ...(inMemoryUserStore.fuzzyCacheReports ?? {}),
        ...(parsed.fuzzyCacheReports ?? {}),
      },
      hardwareSnapshot: parsed.hardwareSnapshot ?? inMemoryUserStore.hardwareSnapshot ?? null,
      customScenes: Array.from(mergedScenesMap.values()),
      resourceTelemetry: {
        ...(inMemoryUserStore.resourceTelemetry ?? {}),
        ...(parsed.resourceTelemetry ?? {}),
      },
      speechRuns: {
        ...(inMemoryUserStore.speechRuns ?? {}),
        ...(parsed.speechRuns ?? {}),
      },
      ttsRuns: {
        ...(inMemoryUserStore.ttsRuns ?? {}),
        ...(parsed.ttsRuns ?? {}),
      },
      hybridStageComparisons: {
        ...(inMemoryUserStore.hybridStageComparisons ?? {}),
        ...(parsed.hybridStageComparisons ?? {}),
      },
      preflightLastRun: parsed.preflightLastRun ?? inMemoryUserStore.preflightLastRun ?? null,
      contrastiveRuns: {
        ...(inMemoryUserStore.contrastiveRuns ?? {}),
        ...(parsed.contrastiveRuns ?? {}),
      },
      visualBlockTranslations: {
        ...(inMemoryUserStore.visualBlockTranslations ?? {}),
        ...(parsed.visualBlockTranslations ?? {}),
      },
    };
    persistUserMeasuredBenchmarks();
    rebuildDynamicBenchmarkCatalogs();
    return true;
  } catch {
    return false;
  }
}

/**
 * Exports the merged empirical benchmark store (baseline + user PC measurements) as formatted JSON.
 */
export function exportAllMeasuredBenchmarksJson(): string {
  const merged = getMergedEmpiricalStore();
  return JSON.stringify(merged, null, 2);
}

function persistUserMeasuredBenchmarks(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(USER_BENCHMARKS_STORAGE_KEY, JSON.stringify(inMemoryUserStore));
    } catch {
      // Ignore quota errors
    }
  }
}

// Benchmark error classification is re-exported from ./benchmark/benchmarkErrorClassifier.ts

export function getMergedEmpiricalStore(): UserMeasuredBenchmarksStore {
  loadUserMeasuredBenchmarks();
  return {
    translators: {
      ...baselineTranslatorsRaw,
      ...inMemoryUserStore.translators,
    },
    ocr: {
      ...baselineOcrRaw,
      ...inMemoryUserStore.ocr,
    },
    subtitleChunks: { ...(inMemoryUserStore.subtitleChunks ?? {}) },
    noisyOcrRuns: { ...(inMemoryUserStore.noisyOcrRuns ?? {}) },
    burstReports: { ...(inMemoryUserStore.burstReports ?? {}) },
    hybridRuns: { ...(inMemoryUserStore.hybridRuns ?? {}) },
    e2eRuns: { ...(inMemoryUserStore.e2eRuns ?? {}) },
    dialoguePackRuns: { ...(inMemoryUserStore.dialoguePackRuns ?? {}) },
    llmJudgeRuns: { ...(inMemoryUserStore.llmJudgeRuns ?? {}) },
    hudChurnReports: { ...(inMemoryUserStore.hudChurnReports ?? {}) },
    adversarialRuns: { ...(inMemoryUserStore.adversarialRuns ?? {}) },
    blindAbMatches: [...(inMemoryUserStore.blindAbMatches ?? [])],
    pixelInpaintReports: { ...(inMemoryUserStore.pixelInpaintReports ?? {}) },
    hudBatchRuns: { ...(inMemoryUserStore.hudBatchRuns ?? {}) },
    diacriticOcrRuns: { ...(inMemoryUserStore.diacriticOcrRuns ?? {}) },
    degradationSweeps: { ...(inMemoryUserStore.degradationSweeps ?? {}) },
    assSrtAudits: { ...(inMemoryUserStore.assSrtAudits ?? {}) },
    glossaryRuns: { ...(inMemoryUserStore.glossaryRuns ?? {}) },
    fuzzyCacheReports: { ...(inMemoryUserStore.fuzzyCacheReports ?? {}) },
    hardwareSnapshot: inMemoryUserStore.hardwareSnapshot ?? null,
    customScenes: [...(inMemoryUserStore.customScenes ?? [])],
    resourceTelemetry: { ...(inMemoryUserStore.resourceTelemetry ?? {}) },
    speechRuns: { ...(inMemoryUserStore.speechRuns ?? {}) },
    ttsRuns: { ...(inMemoryUserStore.ttsRuns ?? {}) },
    hybridStageComparisons: { ...(inMemoryUserStore.hybridStageComparisons ?? {}) },
    preflightLastRun: inMemoryUserStore.preflightLastRun ?? null,
    contrastiveRuns: { ...(inMemoryUserStore.contrastiveRuns ?? {}) },
    visualBlockTranslations: { ...(inMemoryUserStore.visualBlockTranslations ?? {}) },
  };
}

/**
 * Saves a newly measured translator engine run from the user's PC and recomputes all rankings.
 */
export function saveUserMeasuredTranslatorEngine(result: RawMeasuredTranslatorEngine): void {
  loadUserMeasuredBenchmarks();
  inMemoryUserStore.translators[result.id] = {
    ...result,
    datasetVersion: result.datasetVersion || BENCHMARK_SCHEMA_VERSION,
  };
  persistUserMeasuredBenchmarks();
  rebuildDynamicBenchmarkCatalogs();
}

/**
 * Saves a newly measured OCR engine run from the user's PC and recomputes all rankings.
 */
export function saveUserMeasuredOcrEngine(result: RawMeasuredOcrEngine): void {
  loadUserMeasuredBenchmarks();
  inMemoryUserStore.ocr[result.id] = {
    ...result,
    datasetVersion: result.datasetVersion || BENCHMARK_SCHEMA_VERSION,
  };
  persistUserMeasuredBenchmarks();
  rebuildDynamicBenchmarkCatalogs();
}

export function saveUserSubtitleChunkBenchmark(result: SubtitleChunkBenchmarkResult): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.subtitleChunks) inMemoryUserStore.subtitleChunks = {};
  inMemoryUserStore.subtitleChunks[`${result.translatorId}::${result.packId}`] = result;
  persistUserMeasuredBenchmarks();
}

export function saveUserNoisyOcrBenchmark(result: NoisyOcrE2eResult): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.noisyOcrRuns) inMemoryUserStore.noisyOcrRuns = {};
  inMemoryUserStore.noisyOcrRuns[`${result.translatorId}::${result.sampleId}`] = result;
  persistUserMeasuredBenchmarks();
}

export function saveUserOcrStabilityReport(ocrId: string, report: FrameStabilityReport): void {
  loadUserMeasuredBenchmarks();
  const existing = inMemoryUserStore.ocr[ocrId] ?? baselineOcrRaw[ocrId];
  if (!existing) return;
  inMemoryUserStore.ocr[ocrId] = {
    ...existing,
    stabilityReport: report,
  };
  persistUserMeasuredBenchmarks();
  rebuildDynamicBenchmarkCatalogs();
}

export function saveUserTranslatorBurstReport(translatorId: string, report: BurstStressReport): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.burstReports) inMemoryUserStore.burstReports = {};
  inMemoryUserStore.burstReports[translatorId] = report;
  const existing = inMemoryUserStore.translators[translatorId] ?? baselineTranslatorsRaw[translatorId];
  if (existing) {
    inMemoryUserStore.translators[translatorId] = {
      ...existing,
      burstStressReport: report,
    };
  }
  persistUserMeasuredBenchmarks();
  rebuildDynamicBenchmarkCatalogs();
}

export function saveUserHybridPipelineResult(result: HybridCropEvaluation): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.hybridRuns) inMemoryUserStore.hybridRuns = {};
  inMemoryUserStore.hybridRuns[`${result.detectorId}+${result.recognizerId}::${result.sceneId}`] =
    result;
  persistUserMeasuredBenchmarks();
}

export function saveUserE2ePipelineRun(result: E2ePipelineBenchmarkResult): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.e2eRuns) inMemoryUserStore.e2eRuns = {};
  inMemoryUserStore.e2eRuns[
    `${result.ocrEngineId}+${result.translatorId}::${result.sceneId}`
  ] = result;
  persistUserMeasuredBenchmarks();
}

export function saveUserDialoguePackEvaluation(result: ContextualDialogueEvaluation): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.dialoguePackRuns) inMemoryUserStore.dialoguePackRuns = {};
  inMemoryUserStore.dialoguePackRuns[`${result.translatorId}::${result.packId}`] = result;
  persistUserMeasuredBenchmarks();
}

export function saveUserLlmJudgeEvaluation(result: LlmJudgeEvaluation): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.llmJudgeRuns) inMemoryUserStore.llmJudgeRuns = {};
  inMemoryUserStore.llmJudgeRuns[`${result.engineId}::${result.sampleId}`] = result;
  persistUserMeasuredBenchmarks();
}

export function saveUserHudChurnReport(report: HudChurnReport): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.hudChurnReports) inMemoryUserStore.hudChurnReports = {};
  inMemoryUserStore.hudChurnReports[report.ocrEngineId] = report;
  persistUserMeasuredBenchmarks();
}

export function saveUserAdversarialSuite(summary: AdversarialSuiteSummary): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.adversarialRuns) inMemoryUserStore.adversarialRuns = {};
  inMemoryUserStore.adversarialRuns[summary.translatorId] = summary;
  persistUserMeasuredBenchmarks();
}

export function saveUserBlindAbMatch(match: BlindAbMatchRecord): void {
  loadUserMeasuredBenchmarks();
  const list = inMemoryUserStore.blindAbMatches ?? [];
  list.push(match);
  inMemoryUserStore.blindAbMatches = list;
  persistUserMeasuredBenchmarks();
}

export function clearUserBlindAbMatches(): void {
  loadUserMeasuredBenchmarks();
  inMemoryUserStore.blindAbMatches = [];
  persistUserMeasuredBenchmarks();
}

export function saveUserHardwareSnapshot(info: HardwareTelemetryInfo): void {
  loadUserMeasuredBenchmarks();
  inMemoryUserStore.hardwareSnapshot = info;
  persistUserMeasuredBenchmarks();
}

export function saveUserPixelInpaintReport(
  ocrEngineId: string,
  sceneId: string,
  quality: PixelInpaintQualityResult
): boolean {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.pixelInpaintReports) {
    inMemoryUserStore.pixelInpaintReports = {};
  }
  const key = `${ocrEngineId}::${sceneId}`;
  const prev = inMemoryUserStore.pixelInpaintReports[key];
  if (
    prev &&
    prev.cleanScore100 === quality.cleanScore100 &&
    prev.psnrDb === quality.psnrDb &&
    prev.ssimPct === quality.ssimPct &&
    prev.perimeterDeltaE === quality.perimeterDeltaE
  ) {
    return false;
  }
  inMemoryUserStore.pixelInpaintReports[key] = {
    ...quality,
    ocrEngineId,
    sceneId,
    measuredAt: new Date().toISOString(),
  };
  persistUserMeasuredBenchmarks();
  rebuildDynamicBenchmarkCatalogs();
  return true;
}

export function saveUserHudBatchResult(result: HudBatchBenchmarkResult): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.hudBatchRuns) inMemoryUserStore.hudBatchRuns = {};
  inMemoryUserStore.hudBatchRuns[`${result.translatorId}::${result.packId}`] = result;
  persistUserMeasuredBenchmarks();
}

export function saveUserDiacriticsRtlReport(report: DiacriticsRtlOcrReport): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.diacriticOcrRuns) inMemoryUserStore.diacriticOcrRuns = {};
  inMemoryUserStore.diacriticOcrRuns[report.ocrEngineId] = report;
  persistUserMeasuredBenchmarks();
}

export function saveUserDegradationSweep(report: DegradationSweepReport): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.degradationSweeps) inMemoryUserStore.degradationSweeps = {};
  inMemoryUserStore.degradationSweeps[`${report.ocrEngineId}::${report.sceneId}`] = report;
  persistUserMeasuredBenchmarks();
}

export function saveUserAssSrtAudit(result: AssSrtDeepAuditResult): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.assSrtAudits) inMemoryUserStore.assSrtAudits = {};
  inMemoryUserStore.assSrtAudits[`${result.translatorId}::${result.packId}`] = result;
  persistUserMeasuredBenchmarks();
}

export function saveUserGlossaryComplianceResult(result: GlossaryComplianceResult): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.glossaryRuns) inMemoryUserStore.glossaryRuns = {};
  inMemoryUserStore.glossaryRuns[`${result.translatorId}::${result.packId}`] = result;
  persistUserMeasuredBenchmarks();
}

export function saveUserFuzzyCacheReport(report: FuzzyCacheBenchmarkResult): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.fuzzyCacheReports) inMemoryUserStore.fuzzyCacheReports = {};
  inMemoryUserStore.fuzzyCacheReports[report.scenarioId] = report;
  persistUserMeasuredBenchmarks();
}

export function saveUserCustomScene(scene: VisualBenchmarkScene): void {
  loadUserMeasuredBenchmarks();
  const list = [...(inMemoryUserStore.customScenes ?? [])].filter((s) => s.id !== scene.id);
  list.unshift(scene);
  inMemoryUserStore.customScenes = list.slice(0, 25);
  persistUserMeasuredBenchmarks();
}

export function deleteUserCustomScene(sceneId: string): void {
  loadUserMeasuredBenchmarks();
  inMemoryUserStore.customScenes = (inMemoryUserStore.customScenes ?? []).filter(
    (s) => s.id !== sceneId
  );
  persistUserMeasuredBenchmarks();
}

export function getUserCustomScenes(): VisualBenchmarkScene[] {
  loadUserMeasuredBenchmarks();
  return [...(inMemoryUserStore.customScenes ?? [])];
}

export function saveUserResourceTelemetry(delta: ProcessResourceDelta): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.resourceTelemetry) inMemoryUserStore.resourceTelemetry = {};
  inMemoryUserStore.resourceTelemetry[delta.engineId] = delta;
  persistUserMeasuredBenchmarks();
}

export function saveUserSttBenchmark(result: SttBenchmarkResult): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.speechRuns) inMemoryUserStore.speechRuns = {};
  inMemoryUserStore.speechRuns[result.engineId] = result;
  persistUserMeasuredBenchmarks();
}

export function saveUserTtsBenchmark(result: TtsBenchmarkResult): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.ttsRuns) inMemoryUserStore.ttsRuns = {};
  inMemoryUserStore.ttsRuns[result.engineId] = result;
  persistUserMeasuredBenchmarks();
}

export function saveUserHybridComparison(comparison: HybridVsSingleComparison): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.hybridStageComparisons) inMemoryUserStore.hybridStageComparisons = {};
  inMemoryUserStore.hybridStageComparisons[comparison.id] = comparison;
  persistUserMeasuredBenchmarks();
}

export function saveUserPreflightReport(report: ScraperPreflightReport): void {
  loadUserMeasuredBenchmarks();
  inMemoryUserStore.preflightLastRun = report;
  persistUserMeasuredBenchmarks();
}

export function saveUserContrastiveSuite(result: ContrastiveSuiteResult): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.contrastiveRuns) inMemoryUserStore.contrastiveRuns = {};
  inMemoryUserStore.contrastiveRuns[result.translatorId] = result;
  persistUserMeasuredBenchmarks();
  rebuildDynamicBenchmarkCatalogs();
}

export function saveUserVisualBlockTranslation(
  translatorId: string,
  sceneId: string,
  blockId: string,
  translatedText: string
): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.visualBlockTranslations) inMemoryUserStore.visualBlockTranslations = {};
  if (!inMemoryUserStore.visualBlockTranslations[translatorId]) {
    inMemoryUserStore.visualBlockTranslations[translatorId] = {};
  }
  if (!inMemoryUserStore.visualBlockTranslations[translatorId][sceneId]) {
    inMemoryUserStore.visualBlockTranslations[translatorId][sceneId] = {};
  }
  inMemoryUserStore.visualBlockTranslations[translatorId][sceneId][blockId] = translatedText;
  persistUserMeasuredBenchmarks();
}

// Pure scoring math (CER, WER, IoU, chrF++, evaluateTranslationSample) moved to ./benchmarkScoring.ts
// Static catalog & visual scenes moved to ./benchmarkCatalogData.ts

/**
 * Resolves the full list of recommended engines for a given use case,
 * combining core built-in engines with any dynamic extensions that declare
 * this use case in their manifest (`recommendedUseCases`).
 */
export function getRecommendedEnginesForUseCase(useCaseId: BenchmarkUseCaseId): {
  ocrIds: string[];
  translatorIds: string[];
} {
  const meta = BENCHMARK_USE_CASES.find((u) => u.id === useCaseId);
  const ocrIds = [...(meta?.recommendedOcrIds || [])];
  const translatorIds = [...(meta?.recommendedTranslatorIds || [])];

  for (const ext of registeredDynamicOcr) {
    if (ext.recommendedUseCases?.includes(useCaseId) && !ocrIds.includes(ext.id)) {
      ocrIds.push(ext.id);
    }
  }
  for (const ext of registeredDynamicTranslators) {
    if (ext.recommendedUseCases?.includes(useCaseId) && !translatorIds.includes(ext.id)) {
      translatorIds.push(ext.id);
    }
  }

  return { ocrIds, translatorIds };
}


function buildTranslationCorpusFromEmpiricalStore(
  store: UserMeasuredBenchmarksStore
): TranslationBenchmarkSample[] {
  return BASE_CORPUS_DEFINITIONS.map((def) => {
    const engineOutputs: Record<string, string> = {};
    for (const [engineId, rawEngine] of Object.entries(store.translators)) {
      if (!rawEngine.tested) continue;
      const smp = rawEngine.samples?.[def.rawSampleKey];
      if (smp && smp.success && smp.translatedText && smp.translatedText.trim().length > 0) {
        const cleanOut = smp.translatedText.trim();
        const stub = detectStubOrEchoTranslation(
          cleanOut,
          def.sourceText,
          def.sourceLang,
          def.targetLang
        );
        if (!stub.isStubOrEcho) {
          engineOutputs[engineId] = cleanOut;
        }
      }
    }
    return {
      ...def,
      engineOutputs,
    };
  });
}

export let TRANSLATION_BENCHMARK_CORPUS: TranslationBenchmarkSample[] =
  buildTranslationCorpusFromEmpiricalStore(getMergedEmpiricalStore());


export function getAllVisualBenchmarkScenesWithCustom(): VisualBenchmarkScene[] {
  const custom = getUserCustomScenes();
  if (custom.length === 0) return ALL_VISUAL_BENCHMARK_SCENES;
  return [...ALL_VISUAL_BENCHMARK_SCENES, ...custom];
}

// ---------------------------------------------------------------------------
// 6. Metadata Catalogs for OCR & Translator Engines (Zero Fake Numbers!)
// ---------------------------------------------------------------------------

interface OcrEngineStaticMeta {
  id: string;
  name: string;
  category: 'offline' | 'web_free' | 'api_key';
  badge: string;
  vramOrDiskMb: number;
  supportsWordBoxes: boolean;
  defaultPendingReason: string;
  bestFor: string[];
  weaknesses: string[];
}

const OCR_ENGINE_STATIC_META: OcrEngineStaticMeta[] = [
  {
    id: 'pp_ocrv6:tiny',
    name: 'PP-OCRv6 Tiny (~6 MB)',
    category: 'offline',
    badge: 'ULTRASZYBKI ONNX',
    vramOrDiskMb: 6,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — ultralekki model ONNX (~6 MB, minimalne zużycie CPU)',
    bestFor: [
      'Błyskawiczny start i minimalne opóźnienie inferencji na CPU (~12 ms/ramkę)',
      'Optymalny dla dynamicznych gier 120 FPS i słabszych procesorów',
    ],
    weaknesses: [
      'Niższa precyzja na bardzo małych lub ozdobnych czcionkach',
    ],
  },
  {
    id: 'pp_ocrv6',
    name: 'PP-OCRv6 Small (~31 MB)',
    category: 'offline',
    badge: 'LOKALNY ONNX',
    vramOrDiskMb: 31,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — zbalansowany model ONNX (~31 MB)',
    bestFor: [
      'Optymalny kompromis szybkości i precyzji w większości gier i programów',
      'Wysoka precyzja dla znaków CJK i alfabetu łacińskiego',
    ],
    weaknesses: [
      'Wymaga pobrania modelu Small (~31 MB)',
    ],
  },
  {
    id: 'pp_ocrv6:medium',
    name: 'PP-OCRv6 Medium (~139 MB)',
    category: 'offline',
    badge: 'PRECYZJA ONNX',
    vramOrDiskMb: 139,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — serwerowy model ONNX o wysokiej precyzji (~139 MB)',
    bestFor: [
      'Maksymalna precyzja rozpoznawania trudnych, drobnych lub zniekształconych czcionek',
      'Świetny przy akceleracji GPU (DirectML)',
    ],
    weaknesses: [
      'Większy rozmiar pliku (~139 MB) oraz dłuższy czas przetwarzania na CPU',
    ],
  },
  {
    id: 'windows_ocr',
    name: 'Windows Media OCR (WinRT)',
    category: 'offline',
    badge: 'SYSTEMOWY WINRT',
    vramOrDiskMb: 0,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — wymaga natywnego API Windows.Media.Ocr (Windows 10/11)',
    bestFor: [
      'Wbudowany w system Windows 10/11 silnik systemowy WinRT (0 MB dodatkowych plików)',
      'Gotowy do natychmiastowego przetestowania przyciskiem „Przetestuj na tym PC” na Windows',
    ],
    weaknesses: [
      'Niedostępny w kontenerze Linux — wymaga uruchomienia na Windows',
    ],
  },
  {
    id: 'rapid_ocr',
    name: 'RapidOCR (Natywny ONNX)',
    category: 'offline',
    badge: 'LOKALNY .DLL',
    vramOrDiskMb: 15,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — lokalna wtyczka natywna (.dll) dla systemu Windows',
    bestFor: [
      'Szybki lokalny silnik ONNX w architekturze wtyczki C-ABI (.dll)',
    ],
    weaknesses: [
      'Wymaga uruchomienia na systemie Windows z załadowaną wtyczką rapid_ocr_plugin.dll',
    ],
  },
  {
    id: 'pp_doclayout',
    name: 'PP-DocLayout-S (Układ i Dymki)',
    category: 'offline',
    badge: 'AI UKŁAD .DLL',
    vramOrDiskMb: 5,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — lokalny detektor układu dokumentu ONNX (.dll) na Windows',
    bestFor: [
      'Analiza wielokolumnowych układów stron, tabel i dymków komiksowych (23 klasy struktury)',
    ],
    weaknesses: [
      'Wymaga uruchomienia na systemie Windows z modelem PP-DocLayout',
    ],
  },
  {
    id: 'mirage_ocr',
    name: 'Mirage OCR (Cactus VLM)',
    category: 'offline',
    badge: 'AI VLM .DLL',
    vramOrDiskMb: 22,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — lokalny model wizyjno-językowy (.dll) na Windows',
    bestFor: [
      'Kompaktowy model wizyjno-językowy VLM do stylizowanych czcionek',
    ],
    weaknesses: [
      'Wymaga uruchomienia na systemie Windows',
    ],
  },
  {
    id: 'google_vision_ocr',
    name: 'Google Cloud Vision API',
    category: 'api_key',
    badge: 'KLUCZ API',
    vramOrDiskMb: 0,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie — wymaga skonfigurowania klucza Google Cloud Vision w Ustawieniach',
    bestFor: [
      'Chmurowy OCR Google Cloud Vision (wymaga klucza API / Service Account)',
    ],
    weaknesses: [
      'Brak klucza API w środowisku testowym — przetestuj po wpisaniu klucza w Ustawieniach',
    ],
  },
  {
    id: 'baidu',
    name: 'Baidu AIP Cloud OCR',
    category: 'api_key',
    badge: 'KLUCZ API',
    vramOrDiskMb: 0,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie — wymaga klucza API Baidu AIP Cloud w Ustawieniach',
    bestFor: [
      'Chmurowy silnik OCR dla pisma chińskiego (Hanzi)',
    ],
    weaknesses: [
      'Wymaga klucza API Baidu AIP',
    ],
  },
  {
    id: 'tesseract',
    name: 'Tesseract OCR (CLI / .DLL)',
    category: 'offline',
    badge: 'KLASYCZNY CLI',
    vramOrDiskMb: 35,
    supportsWordBoxes: false,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — wymaga zainstalowanego programu Tesseract OCR w systemie',
    bestFor: [
      'Klasyczny silnik open-source do prostych czarno-białych skanów dokumentów',
    ],
    weaknesses: [
      'Wymaga zainstalowanej binarki tesseract.exe na komputerze użytkownika',
    ],
  },
  {
    id: 'capture2text',
    name: 'Capture2Text CLI',
    category: 'offline',
    badge: 'NARZĘDZIE CLI',
    vramOrDiskMb: 40,
    supportsWordBoxes: false,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — wymaga narzędzia Capture2Text_CLI.exe na Windows',
    bestFor: [
      'Zewnętrzne narzędzie CLI dla systemu Windows',
    ],
    weaknesses: [
      'Wymaga obecności Capture2Text_CLI.exe na dysku',
    ],
  },
];

interface TranslatorEngineStaticMeta {
  id: string;
  name: string;
  category: 'web_free' | 'api_key' | 'llm' | 'offline';
  role?: 'translator' | 'dictionary';
  badge: string;
  specialization: string;
  defaultPendingReason: string;
  bestFor: string[];
  weaknesses: string[];
}

const TRANSLATOR_ENGINE_STATIC_META: TranslatorEngineStaticMeta[] = [
  {
    id: 'GoogleFree',
    name: 'Google Translate (Free .DLL / API)',
    category: 'web_free',
    badge: 'DARMOWY',
    specialization: 'Uniwersalny Tłumacz Wielojęzyczny (100% Skuteczności 24/24 Próbki)',
    defaultPendingReason: 'Oczekuje na przetestowanie',
    bestFor: [
      'Przetestowany na żywo (24/24 próbki): wzorcowa stabilność w parach EN/DE/FR/JA/ZH/KO/RU/UK/AR -> PL',
      '100% zachowania znaczników napisów ASS (1. {\\an8}, {\\i1}) oraz nawiasów klawiszy [SHIFT], [E]',
      'Zwięzłe tłumaczenia przycisków HUD („LISTA ŻYCZEŃ NA STEAM”)',
    ],
    weaknesses: [
      'Średni czas odpowiedzi sieciowej w teście 24 próbek wyniósł ~410 ms (p95 ~1397 ms)',
    ],
  },
  {
    id: 'DeepL',
    name: 'DeepL API',
    category: 'api_key',
    badge: 'KLUCZ API',
    specialization: 'Oficjalne API DeepL (Wymaga Klucza API w Ustawieniach)',
    defaultPendingReason:
      'Oczekuje na przetestowanie — skonfiguruj klucz DeepL API w Ustawieniach i kliknij „Przetestuj na tym PC”',
    bestFor: ['Tłumaczenia literackie, dialogi RPG i języki europejskie po podaniu klucza API'],
    weaknesses: ['Wymaga klucza DeepL API'],
  },
  {
    id: 'CustomLLM',
    name: 'OpenAI & Custom LLM (Ollama / LM Studio)',
    category: 'llm',
    badge: 'AI / LOKALNY',
    specialization: 'Modele LLM z Glosariuszem lub Lokalna Ollama (Wymaga Konfiguracji)',
    defaultPendingReason:
      'Oczekuje na przetestowanie — uruchom lokalny serwer Ollama / LM Studio lub wpisz klucz OpenAI i kliknij „Przetestuj na tym PC”',
    bestFor: ['Tłumaczenie z własnym glosariuszem i promptami kontekstowymi'],
    weaknesses: ['Wymaga działającego endpointu LLM lub klucza API'],
  },
  {
    id: 'opus_mt',
    name: 'OPUS-MT (Marian Offline ONNX)',
    category: 'offline',
    badge: '100% OFFLINE .DLL',
    specialization: 'Lokalny Tłumacz Neuronowy ONNX na Windows',
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — wymaga uruchomienia natywnej wtyczki opus_mt_translator.dll na Windows',
    bestFor: ['100% prywatne tłumaczenie offline bez dostępu do sieci'],
    weaknesses: ['Wymaga uruchomienia na systemie Windows z pobranym modelem ONNX'],
  },
  {
    id: 'Grok',
    name: 'Grok API (x.ai)',
    category: 'api_key',
    badge: 'KLUCZ API',
    specialization: 'Model x.ai Grok (Wymaga Klucza API)',
    defaultPendingReason:
      'Oczekuje na przetestowanie — wymaga klucza API x.ai w Ustawieniach',
    bestFor: ['Slang, dialogi RPG i humor'],
    weaknesses: ['Wymaga klucza API x.ai'],
  },
  {
    id: 'GrokWeb',
    name: 'Grok Web (Darmowy CDP)',
    category: 'llm',
    badge: 'WEB CDP',
    specialization: 'Automatyzacja Przeglądarki przez Chrome DevTools Protocol',
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — wymaga otwartej sesji przeglądarki z portem CDP',
    bestFor: ['Darmowy dostęp do modelu Grok przez sesję przeglądarki na komputerze'],
    weaknesses: ['Wymaga skonfigurowanego portu CDP na PC'],
  },
];

// ---------------------------------------------------------------------------
// 7. Dynamic Profile Builders from Empirical Store (Zero Fabricated Scores!)
// ---------------------------------------------------------------------------

function computeSpeedScoreFromLatency(avgLatencyMs: number): number {
  if (avgLatencyMs <= 0) return 0;
  if (avgLatencyMs <= 80) return 99;
  if (avgLatencyMs <= 250) return Math.round(98 - ((avgLatencyMs - 80) / 170) * 10);
  if (avgLatencyMs <= 600) return Math.round(88 - ((avgLatencyMs - 250) / 350) * 16);
  if (avgLatencyMs <= 1200) return Math.round(72 - ((avgLatencyMs - 600) / 600) * 18);
  return Math.max(25, Math.round(54 - ((avgLatencyMs - 1200) / 1500) * 25));
}

let registeredDynamicTranslators: DynamicExtensionInfo[] = [];
let registeredDynamicOcr: DynamicExtensionInfo[] = [];

/**
 * Registers dynamic extension manifests loaded at runtime.
 * Automatically injects any newly added plugin into benchmark profiles
 * with its self-contained metadata (specialization, bestFor, weaknesses).
 */
export function registerDynamicExtensionMetadata(
  translators: DynamicExtensionInfo[] = [],
  ocr: DynamicExtensionInfo[] = []
): void {
  if (translators.length > 0) {
    const mergedTr = new Map<string, DynamicExtensionInfo>();
    for (const item of registeredDynamicTranslators) {
      if (item?.id) mergedTr.set(item.id.toLowerCase(), item);
    }
    for (const item of translators) {
      if (item?.id) mergedTr.set(item.id.toLowerCase(), item);
    }
    registeredDynamicTranslators = Array.from(mergedTr.values());
  }
  if (ocr.length > 0) {
    const mergedOcr = new Map<string, DynamicExtensionInfo>();
    for (const item of registeredDynamicOcr) {
      if (item?.id) mergedOcr.set(item.id.toLowerCase(), item);
    }
    for (const item of ocr) {
      if (item?.id) mergedOcr.set(item.id.toLowerCase(), item);
    }
    registeredDynamicOcr = Array.from(mergedOcr.values());
  }
  rebuildDynamicBenchmarkCatalogs();
}

function buildTranslatorProfilesFromStore(
  store: UserMeasuredBenchmarksStore,
  corpus: TranslationBenchmarkSample[]
): TranslatorEngineBenchmarkProfile[] {
  const sampleByRawKey = new Map<string, TranslationBenchmarkSample>();
  for (const smp of corpus) {
    sampleByRawKey.set(smp.rawSampleKey, smp);
    sampleByRawKey.set(smp.id, smp);
  }

  // Combine static meta, bundled dynamic defaults, runtime manifests, and any user-measured keys
  const combinedMeta: TranslatorEngineStaticMeta[] = [
    ...TRANSLATOR_ENGINE_STATIC_META.map((m) => ({ ...m })),
  ];
  const seenIds = new Set(combinedMeta.map((m) => m.id.toLowerCase()));

  for (const bundled of BUNDLED_DYNAMIC_TRANSLATORS_META) {
    const key = bundled.id.toLowerCase();
    if (!seenIds.has(key)) {
      combinedMeta.push({ ...bundled });
      seenIds.add(key);
    }
  }

  for (const ext of registeredDynamicTranslators) {
    const existing = combinedMeta.find((m) => m.id.toLowerCase() === ext.id.toLowerCase());
    const hasSecret = Boolean(
      ext.configSchema?.some(
        (f) => f.type === 'secret' || f.id.toLowerCase().includes('key') || f.id.toLowerCase().includes('token')
      )
    );
    const derivedCat: TranslatorEngineBenchmarkProfile['category'] =
      ext.executionType === 'llm'
        ? 'llm'
        : ext.executionType === 'api' || hasSecret
          ? 'api_key'
          : 'web_free';
    if (existing) {
      if (ext.specialization) existing.specialization = ext.specialization;
      if (ext.bestFor && ext.bestFor.length > 0) existing.bestFor = ext.bestFor;
      if (ext.weaknesses && ext.weaknesses.length > 0) existing.weaknesses = ext.weaknesses;
      if (ext.name) existing.name = ext.name;
      if (ext.executionType === 'llm' || ext.executionType === 'api' || hasSecret) {
        existing.category = derivedCat;
      }
      if (ext.version) existing.badge = `JS v${ext.version}`;
    } else {
      combinedMeta.push({
        id: ext.id,
        name: ext.name || ext.id,
        category: derivedCat,
        badge: `JS v${ext.version || '1.0'}`,
        specialization: ext.specialization || 'Dynamiczna wtyczka QuickJS',
        defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
        bestFor: ext.bestFor || ['Tłumaczenie tekstu'],
        weaknesses: ext.weaknesses || ['Wymaga przetestowania na PC'],
      });
      seenIds.add(ext.id.toLowerCase());
    }
  }

  for (const [id, rawEntry] of Object.entries(inMemoryUserStore.translators)) {
    const key = id.toLowerCase();
    if (key === 'qcri' || seenIds.has(key)) continue;
    combinedMeta.push({
      id,
      name: rawEntry?.name || id,
      category: 'web_free',
      badge: 'MODUŁ',
      specialization: 'Zewnętrzna lub zapisana wtyczka tłumacza',
      defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
      bestFor: ['Tłumaczenie tekstu'],
      weaknesses: ['Wymaga przetestowania na PC'],
    });
    seenIds.add(key);
  }

  const cloneAnalysisInputs: Array<{
    id: string;
    tested: boolean;
    samples: Record<string, string>;
  }> = [];
  for (const meta of combinedMeta) {
    const raw = store.translators[meta.id];
    let isTested = Boolean(raw && raw.tested && raw.successCount > 0 && raw.avgLatencyMs);
    const sampleMap: Record<string, string> = {};
    if (isTested && raw?.samples) {
      for (const smp of corpus) {
        const rawSmp = raw.samples[smp.rawSampleKey] ?? raw.samples[smp.id];
        if (rawSmp?.success && rawSmp.translatedText?.trim()) {
          const stub = detectStubOrEchoTranslation(
            rawSmp.translatedText,
            smp.sourceText,
            smp.sourceLang,
            smp.targetLang
          );
          if (!stub.isStubOrEcho) {
            sampleMap[smp.rawSampleKey] = rawSmp.translatedText.trim();
          }
        }
      }
      if (Object.keys(sampleMap).length === 0) {
        isTested = false;
      }
    }
    cloneAnalysisInputs.push({
      id: meta.id,
      tested: isTested,
      samples: sampleMap,
    });
  }
  const cloneOverlapMap = analyzeTranslatorCloneOverlap(cloneAnalysisInputs);

  return combinedMeta.map((meta) => {
    const raw = store.translators[meta.id];
    let isTested = Boolean(raw && raw.tested && raw.successCount > 0 && raw.avgLatencyMs);
    if (isTested && raw?.samples) {
      const nonStubCount = Object.values(raw.samples).filter((s) => {
        if (!s?.success || !s.translatedText?.trim()) return false;
        return !detectStubOrEchoTranslation(s.translatedText, '').isStubOrEcho;
      }).length;
      if (nonStubCount === 0) {
        isTested = false;
      }
    }
    const contrastiveRun = store.contrastiveRuns?.[meta.id];
    const contrastiveScore = contrastiveRun ? contrastiveRun.scorePct : null;
    const contrastiveTestedPairs = contrastiveRun ? contrastiveRun.passedPairs : 0;

    if (!isTested || !raw) {
      const testedOnUserPc =
        raw?.testedInEnvironment === 'user_pc_live' ||
        raw?.testedInEnvironment === 'browser_polyfill_sim';
      const provenance = classifyExecutionProvenance(raw?.testedInEnvironment, false);
      const cleanLocalError = raw?.errorReason?.trim() || '';
      const pendingReason = testedOnUserPc
        ? cleanLocalError || 'Test na Twoim komputerze nie powiódł się'
        : meta.defaultPendingReason;
      const errorClassification = classifyBenchmarkError(pendingReason, testedOnUserPc);
      const cleanLat = raw?.warmP50Ms ?? 0;
      return {
        id: meta.id,
        name: meta.name,
        category: meta.category,
        role: meta.role ?? 'translator',
        badge: meta.badge,
        specialization: meta.specialization,
        tested: false,
        failedOnUserPc: testedOnUserPc,
        testedAt: raw?.testedAt ?? null,
        testedInEnvironment: raw?.testedInEnvironment ?? null,
        provenanceKind: provenance.kind,
        provenanceLabel: provenance.label,
        isSimulated: false,
        testedSamplesCount: 0,
        totalSamplesCount: corpus.length,
        datasetVersion: raw?.datasetVersion ?? null,
        burstStressReport: store.burstReports?.[meta.id] ?? raw?.burstStressReport ?? null,
        pendingReason,
        errorCategory: errorClassification.category,
        errorClassification,
        avgLatencyMs: 0,
        p95LatencyMs: 0,
        p99LatencyMs: 0,
        warmP50Ms: cleanLat,
        warmP95Ms: 0,
        coldStartMs: null,
        hasColdStartOutlier: false,
        avgLengthExpansionRatio: 0,
        overallScore: 0,
        supportedQualityScore: 0,
        crossLangScore: null,
        crossLangTestedCount: 0,
        dictionaryScore: null,
        dictionaryTestedCount: 0,
        contrastiveScore,
        contrastiveTestedPairs,
        cloneOfEngineId: null,
        cloneOverlapPct: 0,
        tailLatencyRatio: 1,
        isTailUnstable: false,
        tailSeverityLabel: 'Stabilny (1×)',
        scoreAttribution: null,
        scores: {
          contextualQuality: 0,
          domainTerminology: 0,
          hudLengthFit: 0,
          formattingPreservation: 0,
          asianLanguages: 0,
          europeanSlavicLanguages: 0,
          speedScore: 0,
          reliabilityScore: 0,
        },
        useCaseScores: {
          inplace_game_hud: 0,
          manga_ja: 0,
          manhua_zh: 0,
          manhwa_ko: 0,
          dark_ui_buttons: 0,
          ghosting_3d_shadows: 0,
          subtitles_srt_ass: 0,
          rpg_items_tech: 0,
          offline_privacy: 0,
          nordic_arabic_slavic: 0,
        },
        bestFor: meta.bestFor,
        weaknesses: meta.weaknesses,
      };
    }

    // Engine WAS actually tested! Compute every single score mathematically from real sample outputs:
    const evalsByDomain = new Map<BenchmarkUseCaseId, TranslationSampleEvaluation[]>();
    const allEvals: TranslationSampleEvaluation[] = [];
    const sampleDurations: number[] = [];

    for (const smp of corpus) {
      const rawSmp = raw.samples?.[smp.rawSampleKey] ?? raw.samples?.[smp.id];
      if (rawSmp && rawSmp.success && rawSmp.translatedText.trim().length > 0) {
        if (rawSmp.durationMs > 0) sampleDurations.push(rawSmp.durationMs);
        const ev = evaluateTranslationSample(rawSmp.translatedText, smp, meta.id);
        const list = evalsByDomain.get(smp.domain) ?? [];
        list.push(ev);
        evalsByDomain.set(smp.domain, list);
        allEvals.push(ev);
      }
    }

    const totalSamples = corpus.length;
    const testedCount = allEvals.length;
    const reliabilityScore = Math.round((testedCount / Math.max(1, totalSamples)) * 100);
    const latBreakdown = computeLatencyBreakdown(sampleDurations, {
      coldStartMs: raw.coldStartMs,
    });
    const avgLatencyMs = Math.round(raw.avgLatencyMs ?? (latBreakdown.avgMs || 500));
    const warmP50Ms = Math.round(
      raw.warmP50Ms ?? (sampleDurations.length > 0 ? latBreakdown.warmP50Ms : avgLatencyMs)
    );
    const warmP95Ms = Math.round(
      raw.warmP95Ms ?? (sampleDurations.length > 0 ? latBreakdown.warmP95Ms : Math.round(avgLatencyMs * 1.3))
    );
    const p95LatencyMs = Math.round(raw.p95LatencyMs ?? warmP95Ms);
    const p99LatencyMs =
      computeP99LatencyMs(sampleDurations) ?? Math.max(p95LatencyMs, Math.round(p95LatencyMs * 1.08));
    const speedScore = computeSpeedScoreFromLatency(warmP50Ms || avgLatencyMs);

    const avgOf = (items: TranslationSampleEvaluation[], pick: (e: TranslationSampleEvaluation) => number): number => {
      if (items.length === 0) return 0;
      return Math.round(items.reduce((acc, it) => acc + pick(it), 0) / items.length);
    };

    const contextualQuality = avgOf(allEvals, (e) => e.chrfScore);
    const domainTerminology = avgOf(allEvals, (e) => e.termHitRatePct);
    const hudLengthFit = avgOf(allEvals, (e) => e.hudFitScore);
    const formattingPreservation = avgOf(allEvals, (e) => e.tagPreservationPct);

    const asianEvals = (['manga_ja', 'manhua_zh', 'manhwa_ko'] as BenchmarkUseCaseId[]).flatMap(
      (d) => evalsByDomain.get(d) ?? []
    );
    const asianLanguages = asianEvals.length > 0 ? avgOf(asianEvals, (e) => e.compositeScore) : 0;

    const euroEvals = (
      [
        'inplace_game_hud',
        'dark_ui_buttons',
        'rpg_items_tech',
        'subtitles_srt_ass',
        'nordic_arabic_slavic',
      ] as BenchmarkUseCaseId[]
    ).flatMap((d) => evalsByDomain.get(d) ?? []);
    const europeanSlavicLanguages = euroEvals.length > 0 ? avgOf(euroEvals, (e) => e.compositeScore) : 0;

    const avgLengthExpansionRatio =
      allEvals.length > 0
        ? Number((allEvals.reduce((s, e) => s + e.lengthRatio, 0) / allEvals.length).toFixed(2))
        : 1.0;

    const domainScoreOrZero = (d: BenchmarkUseCaseId): number => {
      const evs = evalsByDomain.get(d);
      if (!evs || evs.length === 0) return 0;
      return avgOf(evs, (e) => e.compositeScore);
    };

    const hudScore = domainScoreOrZero('inplace_game_hud');
    const darkUiScore = domainScoreOrZero('dark_ui_buttons');

    const useCaseScores: Record<BenchmarkUseCaseId, number> = {
      inplace_game_hud: hudScore > 0 ? Math.round(hudScore * 0.75 + speedScore * 0.25) : 0,
      manga_ja: domainScoreOrZero('manga_ja'),
      manhua_zh: domainScoreOrZero('manhua_zh'),
      manhwa_ko: domainScoreOrZero('manhwa_ko'),
      dark_ui_buttons: darkUiScore,
      ghosting_3d_shadows: hudScore > 0 ? Math.round(hudScore * 0.6 + hudLengthFit * 0.4) : darkUiScore,
      subtitles_srt_ass: domainScoreOrZero('subtitles_srt_ass'),
      rpg_items_tech: domainScoreOrZero('rpg_items_tech'),
      offline_privacy: meta.category === 'offline' ? reliabilityScore : 0,
      nordic_arabic_slavic: domainScoreOrZero('nordic_arabic_slavic'),
    };

    // Overall empirical score weighted across actual corpus performance, reliability, and speed
    const avgSampleComposite =
      allEvals.length > 0
        ? allEvals.reduce((s, e) => s + e.compositeScore, 0) / allEvals.length
        : 0;
    const coverageRatio = testedCount / Math.max(1, totalSamples);
    const overallScore = Number(
      (
        avgSampleComposite * (0.55 + 0.25 * coverageRatio) +
        speedScore * 0.10 +
        reliabilityScore * 0.10
      ).toFixed(1)
    );

    const splitScores = computeSplitTranslatorScores({
      compositeScores: allEvals.map((e) => e.compositeScore),
      testedCount,
      totalCount: totalSamples,
    });

    const crossLangEvals: TranslationSampleEvaluation[] = [];
    for (const smp of CROSS_LANG_TRANSLATION_SAMPLES) {
      const rawSmp = raw.samples?.[smp.rawSampleKey] ?? raw.samples?.[smp.id];
      if (rawSmp && rawSmp.success && rawSmp.translatedText.trim().length > 0) {
        crossLangEvals.push(evaluateTranslationSample(rawSmp.translatedText, smp, meta.id));
      }
    }
    const crossLangScore =
      crossLangEvals.length > 0 ? avgOf(crossLangEvals, (e) => e.compositeScore) : null;

    const dictEvals: TranslationSampleEvaluation[] = [];
    for (const smp of DICTIONARY_BENCHMARK_SAMPLES) {
      const rawSmp = raw.samples?.[smp.rawSampleKey] ?? raw.samples?.[smp.id];
      if (rawSmp && rawSmp.success && rawSmp.translatedText.trim().length > 0) {
        dictEvals.push(evaluateTranslationSample(rawSmp.translatedText, smp, meta.id));
      }
    }
    const dictionaryScore =
      dictEvals.length > 0 ? avgOf(dictEvals, (e) => e.compositeScore) : null;

    const envStr = raw.testedInEnvironment ?? 'linux_node_live';
    const provenance = classifyExecutionProvenance(envStr, true);
    const cloneInfo = cloneOverlapMap[meta.id];
    const weaknesses = [...meta.weaknesses];
    if (cloneInfo) {
      weaknesses.unshift(
        `Podejrzenie klonu/aliasu: ${cloneInfo.overlapPct}% identycznych wyników jak ${cloneInfo.cloneOfEngineId}`
      );
    }
    if (provenance.isSimulated) {
      weaknesses.unshift(
        'Pomiar pochodzi z symulacji przeglądarkowej (Mock Polyfill) — wykluczony z rankingu natywnego'
      );
    }

    const tailStats = computeTailLatencyStability(warmP50Ms || avgLatencyMs, p95LatencyMs);
    const scoreAttribution = buildTranslatorScoreAttribution({
      overallScore,
      supportedQualityScore: splitScores.supportedQualityScore,
      avgSampleComposite,
      testedCount,
      totalCount: totalSamples,
      speedScore,
      warmP50Ms: warmP50Ms || avgLatencyMs,
      p95LatencyMs,
      reliabilityScore,
      cloneOfEngineId: cloneInfo?.cloneOfEngineId ?? null,
      cloneOverlapPct: cloneInfo?.overlapPct ?? 0,
    });

    return {
      id: meta.id,
      name: meta.name,
      category: meta.category,
      role: meta.role ?? 'translator',
      badge: meta.badge,
      specialization: meta.specialization,
      tested: true,
      failedOnUserPc: false,
      testedAt: raw.testedAt ?? null,
      testedInEnvironment: envStr,
      provenanceKind: provenance.kind,
      provenanceLabel: provenance.label,
      isSimulated: provenance.isSimulated,
      testedSamplesCount: testedCount,
      totalSamplesCount: totalSamples,
      datasetVersion: raw.datasetVersion ?? null,
      burstStressReport: store.burstReports?.[meta.id] ?? raw?.burstStressReport ?? null,
      pendingReason: null,
      avgLatencyMs,
      p95LatencyMs,
      p99LatencyMs,
      warmP50Ms,
      warmP95Ms,
      coldStartMs: latBreakdown.coldStartMs,
      hasColdStartOutlier: latBreakdown.hasColdStartOutlier,
      avgLengthExpansionRatio,
      overallScore,
      supportedQualityScore: splitScores.supportedQualityScore,
      crossLangScore,
      crossLangTestedCount: crossLangEvals.length,
      dictionaryScore,
      dictionaryTestedCount: dictEvals.length,
      contrastiveScore,
      contrastiveTestedPairs,
      cloneOfEngineId: cloneInfo?.cloneOfEngineId ?? null,
      cloneOverlapPct: cloneInfo?.overlapPct ?? 0,
      tailLatencyRatio: tailStats.tailRatio,
      isTailUnstable: tailStats.isTailUnstable,
      tailSeverityLabel: tailStats.label,
      scoreAttribution,
      scores: {
        contextualQuality,
        domainTerminology,
        hudLengthFit,
        formattingPreservation,
        asianLanguages,
        europeanSlavicLanguages,
        speedScore,
        reliabilityScore,
      },
      useCaseScores,
      bestFor: meta.bestFor,
      weaknesses,
    };
  });
}

/**
 * Estimates text recognition accuracy (0..100) for plain-text OCR engines (such as
 * Capture2Text CLI or Tesseract plain output) that return text without bounding boxes.
 */
function findBestPlainTextMatch(
  targetText: string,
  recognizedLines: string[],
  fullText: string
): { bestAcc: number; bestText: string } {
  const normTarget = targetText.trim().replace(/\s+/g, ' ');
  if (!normTarget) return { bestAcc: 0, bestText: '' };

  let bestAcc = 0;
  let bestText = '';
  const consider = (candidate: string) => {
    const clean = candidate.trim();
    if (!clean) return;
    const acc = Math.max(0, 100 - computeCer(clean, normTarget));
    if (acc > bestAcc) {
      bestAcc = acc;
      bestText = clean;
    }
  };

  const targetLineSpan = Math.max(1, targetText.split(/\r?\n/).filter((l) => l.trim()).length);
  for (let i = 0; i < recognizedLines.length; i++) {
    for (let span = 1; span <= Math.min(targetLineSpan + 1, recognizedLines.length - i); span++) {
      consider(recognizedLines.slice(i, i + span).join(' '));
    }
  }

  const fullNorm = fullText.trim().replace(/\s+/g, ' ');
  const exactIdx = fullNorm.toLowerCase().indexOf(normTarget.toLowerCase());
  if (exactIdx !== -1) {
    return {
      bestAcc: 100,
      bestText: fullNorm.slice(exactIdx, exactIdx + normTarget.length),
    };
  }

  const fullWords = fullNorm.split(/\s+/).filter(Boolean);
  const targetWordCount = Math.max(1, normTarget.split(/\s+/).filter(Boolean).length);
  if (fullWords.length > 0 && fullWords.length <= 250) {
    const minWin = Math.max(1, targetWordCount - 1);
    const maxWin = Math.min(fullWords.length, targetWordCount + 1);
    for (let wLen = minWin; wLen <= maxWin; wLen++) {
      for (let i = 0; i <= fullWords.length - wLen; i++) {
        consider(fullWords.slice(i, i + wLen).join(' '));
      }
    }
  }

  return { bestAcc, bestText };
}

function findBestPlainTextAccuracy(
  targetText: string,
  recognizedLines: string[],
  fullText: string
): number {
  return findBestPlainTextMatch(targetText, recognizedLines, fullText).bestAcc;
}

function buildOcrProfilesFromStore(store: UserMeasuredBenchmarksStore): OcrEngineBenchmarkProfile[] {
  const combinedMeta: OcrEngineStaticMeta[] = [
    ...OCR_ENGINE_STATIC_META.map((m) => ({ ...m })),
  ];
  const seenIds = new Set(combinedMeta.map((m) => m.id.toLowerCase()));

  for (const bundled of BUNDLED_DYNAMIC_OCR_META) {
    const key = bundled.id.toLowerCase();
    if (!seenIds.has(key)) {
      combinedMeta.push({ ...bundled });
      seenIds.add(key);
    }
  }

  for (const ext of registeredDynamicOcr) {
    const existing = combinedMeta.find((m) => m.id.toLowerCase() === ext.id.toLowerCase());
    if (existing) {
      if (ext.name) existing.name = ext.name;
      if (ext.bestFor && ext.bestFor.length > 0) existing.bestFor = ext.bestFor;
      if (ext.weaknesses && ext.weaknesses.length > 0) existing.weaknesses = ext.weaknesses;
      if (ext.version) existing.badge = `JS v${ext.version}`;
    } else {
      combinedMeta.push({
        id: ext.id,
        name: ext.name || ext.id,
        category: 'web_free' as OcrEngineBenchmarkProfile['category'],
        badge: `JS v${ext.version || '1.0'}`,
        vramOrDiskMb: 0,
        supportsWordBoxes: true,
        defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
        bestFor: ext.bestFor && ext.bestFor.length > 0 ? ext.bestFor : ['Rozpoznawanie tekstu OCR'],
        weaknesses: ext.weaknesses || [],
      });
      seenIds.add(ext.id.toLowerCase());
    }
  }

  for (const [id, rawEntry] of Object.entries(inMemoryUserStore.ocr)) {
    const key = id.toLowerCase();
    if (seenIds.has(key)) continue;
    combinedMeta.push({
      id,
      name: rawEntry?.name || id,
      category: 'web_free',
      badge: 'MODUŁ',
      vramOrDiskMb: 0,
      supportsWordBoxes: true,
      defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
      bestFor: ['Rozpoznawanie tekstu OCR'],
      weaknesses: [],
    });
    seenIds.add(key);
  }

  const ocrSimilarityInputs = combinedMeta.map((meta) => {
    const raw = store.ocr[meta.id];
    return {
      id: meta.id,
      tested: Boolean(raw && raw.tested && raw.successCount > 0 && raw.avgLatencyMs),
      role: (meta.id === 'pp_doclayout' ? 'layout_detector' : 'ocr') as 'ocr' | 'layout_detector',
      scenes: raw?.scenes ?? {},
    };
  });
  const ocrSimilarityMap = analyzeOcrSimilarityOverlap(ocrSimilarityInputs);

  return combinedMeta.map((meta) => {
    const raw =
      store.ocr[meta.id] ||
      (meta.id === 'google_vision_free' ? store.ocr['google_free'] : undefined);
    const isTested = Boolean(raw && raw.tested && raw.successCount > 0 && raw.avgLatencyMs);

    if (!isTested || !raw) {
      const testedOnUserPc =
        raw?.testedInEnvironment === 'user_pc_live' ||
        raw?.testedInEnvironment === 'browser_polyfill_sim';
      const provenance = classifyExecutionProvenance(raw?.testedInEnvironment, false);
      const cleanLocalError = raw?.errorReason?.trim() || '';
      const pendingReason = testedOnUserPc
        ? cleanLocalError || 'Test na Twoim komputerze nie powiódł się'
        : meta.defaultPendingReason;
      const errorClassification = classifyBenchmarkError(pendingReason, testedOnUserPc);
      return {
        id: meta.id,
        name: meta.name,
        category: meta.category,
        deviceBucket: classifyOcrDeviceBucket({
          id: meta.id,
          category: meta.category,
          executionProfile: raw?.executionProfile ?? null,
        }),
        badge: meta.badge,
        role: meta.id === 'pp_doclayout' ? 'layout_detector' : 'ocr',
        tested: false,
        failedOnUserPc: testedOnUserPc,
        testedAt: raw?.testedAt ?? null,
        testedInEnvironment: raw?.testedInEnvironment ?? null,
        provenanceKind: provenance.kind,
        provenanceLabel: provenance.label,
        isSimulated: false,
        testedScenesCount: 0,
        totalScenesCount: VISUAL_BENCHMARK_SCENES.length,
        coverageRatio: 0,
        reliabilityScore: 0,
        separationScore: 0,
        executionProfile: raw?.executionProfile ?? null,
        stabilityReport: raw?.stabilityReport ?? null,
        datasetVersion: raw?.datasetVersion ?? null,
        realismLevel: raw?.realismLevel ?? 'clean',
        profileConsistency: assessProfileConsistency({
          id: meta.id,
          tested: false,
          testedScenesCount: 0,
          totalScenesCount: VISUAL_BENCHMARK_SCENES.length,
          executionProfile: raw?.executionProfile ?? null,
          datasetVersion: raw?.datasetVersion ?? null,
          currentSchemaVersion: BENCHMARK_SCHEMA_VERSION,
        }),
        pendingReason,
        errorCategory: errorClassification.category,
        errorClassification,
        avgLatencyMs: 0,
        p95LatencyMs: 0,
        p99LatencyMs: 0,
        warmP50Ms: 0,
        warmP95Ms: 0,
        coldStartMs: null,
        hasColdStartOutlier: false,
        vramOrDiskMb: meta.vramOrDiskMb,
        supportsWordBoxes: meta.supportsWordBoxes,
        hasGeometryData: meta.supportsWordBoxes,
        overallScore: 0,
        syntheticScore: 0,
        scores: {
          textAccuracy: 0,
          boundsIoU: 0,
          ghostingFree: 0,
          layoutFit: 0,
          cjkSupport: 0,
          darkUiSmallText: 0,
          stylizedShadowText: 0,
          speedScore: 0,
        },
        bboxProfile: {
          padX: 0,
          padY: 0,
          jitterPx: 0,
          baseCer: 0,
          cjkCer: 0,
          shadowCer: 0,
        },
        bestFor: meta.bestFor,
        weaknesses: meta.weaknesses,
        emptyFrameTestedCount: 0,
        falsePositiveCount: 0,
        falsePositiveRatePct: 0,
        emptyFrameCleanScore: null,
        realWorldTestedCount: 0,
        realWorldScore: null,
        avgPixelCleanScore100: null,
        avgPixelPsnrDb: null,
        avgPixelSsimPct: null,
        pixelAuditScenesCount: 0,
        tailLatencyRatio: 1,
        isTailUnstable: false,
        tailSeverityLabel: 'Stabilny (1×)',
        scoreAttribution: null,
        similarToOcrId: null,
        ocrSimilarityPct: 0,
      };
    }

    // Compute real empirical OCR metrics across all scenes that succeeded in `raw.scenes`!
    let totalBlocks = 0;
    let boxedBlocks = 0;
    let sumTextAccuracy = 0;
    let sumIoU = 0;
    let sumEmpiricalGhostingFree = 0;
    let sumEmpiricalLayoutFit = 0;
    let sumPadX = 0;
    let sumPadY = 0;
    let cjkAccSum = 0;
    let cjkCount = 0;
    let darkUiAccSum = 0;
    let darkUiCount = 0;
    let shadowAccSum = 0;
    let shadowCount = 0;
    let testedScenesCount = 0;
    let sceneSeparationSum = 0;
    let sceneSeparationCount = 0;
    const sceneDurations: number[] = [];

    for (const scene of VISUAL_BENCHMARK_SCENES) {
      const rawScene = raw.scenes?.[scene.id];
      if (!rawScene || !rawScene.success) continue;
      testedScenesCount++;
      if (rawScene.durationMs > 0) sceneDurations.push(rawScene.durationMs);

      const hasBoxLines = Array.isArray(rawScene.lines) && rawScene.lines.length > 0;
      const matchReport = hasBoxLines ? matchOcrLinesToBlocks(scene.blocks, rawScene.lines) : null;
      if (matchReport) {
        sceneSeparationSum += matchReport.separationScore;
        sceneSeparationCount++;
      }

      const plainLines = !hasBoxLines
        ? (rawScene.recognizedText || '')
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
        : [];

      for (const gt of scene.blocks) {
        totalBlocks++;
        let acc = 0;
        let hasMatchedAcc = false;

        if (matchReport) {
          const agg = matchReport.matchesByBlockId[gt.id];
          if (agg && agg.unionRect) {
            const cer = computeCer(agg.recognizedText, gt.sourceText);
            acc = Math.max(0, 100 - cer);
            hasMatchedAcc = true;
            boxedBlocks++;
            const matchedRect = agg.unionRect;
            const iou = computeBoundingBoxIoU(matchedRect, gt.tightBounds);
            sumIoU += iou;
            sumPadX += (matchedRect.w - gt.tightBounds.w) / 2;
            sumPadY += (matchedRect.h - gt.tightBounds.h) / 2;

            // Empirical inpaint & solveBlockLayout check (no circular formula)
            const shadowDx = gt.hasDropShadow ? (gt.shadowOffsetPx?.dx ?? 3) : 0;
            const shadowDy = gt.hasDropShadow ? (gt.shadowOffsetPx?.dy ?? 3) : 0;
            const fullOrigFootprint: Rect = {
              x: gt.tightBounds.x,
              y: gt.tightBounds.y,
              w: gt.tightBounds.w + shadowDx,
              h: gt.tightBounds.h + shadowDy,
            };
            const inpaintPad = meta.supportsWordBoxes
              ? Math.max(3, Math.min(12, Math.round(matchedRect.h * 0.12)))
              : 1;
            const inpaintBounds: Rect = agg.realInpaintBounds ?? {
              x: Math.max(0, matchedRect.x - inpaintPad),
              y: Math.max(0, matchedRect.y - inpaintPad),
              w: matchedRect.w + inpaintPad * 2,
              h: matchedRect.h + inpaintPad * 2,
            };
            const effectiveSafeBounds: Rect = agg.realSafeBounds ?? gt.safeBounds;
            const uncoveredPct = computeRectOverflowPct(fullOrigFootprint, inpaintBounds);
            const ghostScore = Math.max(
              0,
              Math.min(100, 100 - uncoveredPct * 1.15 - (100 - iou) * 0.12 - agg.overMergedWith.length * 8)
            );
            sumEmpiricalGhostingFree += ghostScore;

            const mockTranslated =
              gt.translations.GoogleFree || Object.values(gt.translations)[0] || gt.sourceText;
            const solved = solveBlockLayout(
              {
                text: agg.recognizedText || gt.sourceText,
                x: matchedRect.x,
                y: matchedRect.y,
                width: matchedRect.w,
                height: matchedRect.h,
                words: [],
                translated_text: mockTranslated,
                text_color: gt.textColor,
                bg_color: gt.bgColor,
                font_size: gt.fontSize,
                is_bold: gt.isBold,
                line_count: gt.lineCount,
                tight_bounds: agg.realTightBounds ?? matchedRect,
                safe_bounds: effectiveSafeBounds,
                block_kind: gt.blockKind,
                alignment: gt.alignment,
                inpaint_bounds: inpaintBounds,
              },
              0
            );
            const overflowPct = computeRectOverflowPct(solved.renderBox, effectiveSafeBounds);
            const overMergePenalty = agg.overMergedWith.length * 14;
            const wrapPenalty =
              gt.blockKind === 'single_line_widget' && solved.lines.length > 1
                ? 18
                : Math.abs(solved.lines.length - gt.lineCount) * 5;
            const fitScore = Math.max(
              0,
              Math.min(100, 100 - overflowPct * 0.7 - overMergePenalty - wrapPenalty - (cer > 8 ? cer * 0.25 : 0))
            );
            sumEmpiricalLayoutFit += fitScore;
          }
        } else if (rawScene.recognizedText.trim().length > 0) {
          acc = findBestPlainTextAccuracy(gt.sourceText, plainLines, rawScene.recognizedText);
          hasMatchedAcc = true;
        }

        if (hasMatchedAcc) {
          sumTextAccuracy += acc;
        }
        if (gt.lang === 'ja' || gt.lang === 'zh' || gt.lang === 'ko') {
          cjkAccSum += acc;
          cjkCount++;
        }
        if (scene.backgroundKind === 'dark_ui_cards') {
          darkUiAccSum += acc;
          darkUiCount++;
        }
        if (gt.hasDropShadow) {
          shadowAccSum += acc;
          shadowCount++;
        }
      }
    }

    const latBreakdown = computeLatencyBreakdown(sceneDurations, {
      coldStartMs: raw.coldStartMs,
      warmLatencies: raw.warmLatencies,
    });
    const avgLatencyMs = Math.round(raw.avgLatencyMs ?? (latBreakdown.avgMs || 760));
    const warmP50Ms = Math.round(
      raw.warmP50Ms ?? (sceneDurations.length > 0 ? latBreakdown.warmP50Ms : avgLatencyMs)
    );
    const warmP95Ms = Math.round(
      raw.warmP95Ms ?? (sceneDurations.length > 0 ? latBreakdown.warmP95Ms : avgLatencyMs)
    );
    const p95LatencyMs = Math.round(raw.p95LatencyMs ?? warmP95Ms);
    const allOcrSamples = raw.warmLatencies && raw.warmLatencies.length > 0 ? raw.warmLatencies : sceneDurations;
    const p99LatencyMs =
      computeP99LatencyMs(allOcrSamples) ?? Math.max(p95LatencyMs, Math.round(p95LatencyMs * 1.08));

    const hasAnyBoxData = boxedBlocks > 0;
    const hasGeometryData = meta.supportsWordBoxes && hasAnyBoxData;
    const textAccuracy = totalBlocks > 0 ? Math.round(sumTextAccuracy / totalBlocks) : 0;
    const boundsIoU = hasGeometryData ? Math.round(sumIoU / boxedBlocks) : 0;
    const padX = hasGeometryData ? Math.round(sumPadX / boxedBlocks) : 0;
    const padY = hasGeometryData ? Math.round(sumPadY / boxedBlocks) : 0;
    const geometricGhostingFree = hasGeometryData
      ? Math.max(0, Math.min(100, Math.round(sumEmpiricalGhostingFree / boxedBlocks)))
      : 0;
    const pixelReportsForEngine = Object.values(store.pixelInpaintReports ?? {}).filter(
      (r) => r.ocrEngineId === meta.id
    );
    const pixelAuditScenesCount = pixelReportsForEngine.length;
    const avgPixelCleanScore100 =
      pixelAuditScenesCount > 0
        ? Math.round(
            pixelReportsForEngine.reduce((s, r) => s + r.cleanScore100, 0) / pixelAuditScenesCount
          )
        : null;
    const avgPixelPsnrDb =
      pixelAuditScenesCount > 0
        ? Number(
            (
              pixelReportsForEngine.reduce((s, r) => s + r.psnrDb, 0) / pixelAuditScenesCount
            ).toFixed(1)
          )
        : null;
    const avgPixelSsimPct =
      pixelAuditScenesCount > 0
        ? Number(
            (
              pixelReportsForEngine.reduce((s, r) => s + r.ssimPct, 0) / pixelAuditScenesCount
            ).toFixed(1)
          )
        : null;
    const ghostingFree =
      hasGeometryData && avgPixelCleanScore100 !== null
        ? Math.max(0, Math.min(100, Math.round(geometricGhostingFree * 0.65 + avgPixelCleanScore100 * 0.35)))
        : geometricGhostingFree;
    const layoutFit = hasGeometryData
      ? Math.max(0, Math.min(100, Math.round(sumEmpiricalLayoutFit / boxedBlocks)))
      : 0;
    const separationScore =
      hasGeometryData && sceneSeparationCount > 0
        ? Math.round(sceneSeparationSum / sceneSeparationCount)
        : 0;
    const cjkSupport = cjkCount > 0 ? Math.round(cjkAccSum / cjkCount) : textAccuracy;
    const darkUiSmallText = darkUiCount > 0 ? Math.round(darkUiAccSum / darkUiCount) : textAccuracy;
    const stylizedShadowText = shadowCount > 0 ? Math.round(shadowAccSum / shadowCount) : textAccuracy;
    const speedScore = computeSpeedScoreFromLatency(warmP50Ms || avgLatencyMs);

    const rawNonSpeedQuality = hasGeometryData
      ? textAccuracy * 0.26 +
        boundsIoU * 0.19 +
        ghostingFree * 0.17 +
        layoutFit * 0.14 +
        cjkSupport * 0.08 +
        separationScore * 0.06
      : textAccuracy * 0.44 +
        cjkSupport * 0.12 +
        darkUiSmallText * 0.10 +
        stylizedShadowText * 0.08;

    const coverageStats = computeOcrCoverageAdjustedScore(
      rawNonSpeedQuality,
      speedScore,
      testedScenesCount,
      VISUAL_BENCHMARK_SCENES.length
    );

    const emptyStats = aggregateEmptyFrameStats(raw.scenes);
    const rwEval = evaluateRealWorldOcrSceneScores(raw.scenes, {
      computeIoU: computeBoundingBoxIoU,
      findPlainAcc: findBestPlainTextAccuracy,
    });
    const syntheticScore = Number(coverageStats.overallScore.toFixed(1));
    let finalOverallScore = syntheticScore;
    if (rwEval.testedCount > 0) {
      finalOverallScore = syntheticScore * 0.55 + rwEval.realWorldScore * 0.45;
    }
    if (emptyStats.emptyFrameTestedCount > 0 && emptyStats.emptyFrameCleanScore !== null) {
      const hallucinationPenalty = ((100 - emptyStats.emptyFrameCleanScore) / 100) * 10;
      finalOverallScore -= hallucinationPenalty;
    }
    finalOverallScore = Number(Math.max(0, Math.min(100, finalOverallScore)).toFixed(1));

    const envStr = raw.testedInEnvironment ?? 'linux_chromium_canvas_live';
    const provenance = classifyExecutionProvenance(envStr, true);
    const ocrSim = ocrSimilarityMap[meta.id];
    const weaknesses = [...meta.weaknesses];
    if (ocrSim) {
      weaknesses.unshift(
        `Wysokie podobieństwo tekstowe OCR: ${ocrSim.similarityPct}% wspólnych odczytów z ${ocrSim.similarToEngineId}`
      );
    }
    if (provenance.isSimulated) {
      weaknesses.unshift(
        'Pomiar z symulacji przeglądarkowej (Mock Polyfill) — wykluczony z rankingu natywnego'
      );
    }

    const tailStats = computeTailLatencyStability(warmP50Ms || avgLatencyMs, p95LatencyMs);
    const scoreAttribution = buildOcrScoreAttribution({
      overallScore: finalOverallScore,
      syntheticScore,
      realWorldScore: rwEval.testedCount > 0 ? rwEval.realWorldScore : null,
      realWorldTestedCount: rwEval.testedCount,
      hasGeometryData,
      textAccuracy,
      boundsIoU,
      ghostingFree,
      falsePositiveRatePct: emptyStats.falsePositiveRatePct,
      emptyFrameTestedCount: emptyStats.emptyFrameTestedCount,
      emptyFrameCleanScore: emptyStats.emptyFrameCleanScore,
      testedScenesCount,
      totalScenesCount: VISUAL_BENCHMARK_SCENES.length,
      warmP50Ms: warmP50Ms || avgLatencyMs,
      p95LatencyMs,
      pixelAuditScenesCount,
    });

    return {
      id: meta.id,
      name: meta.name,
      category: meta.category,
      deviceBucket: classifyOcrDeviceBucket({
        id: meta.id,
        category: meta.category,
        executionProfile: raw.executionProfile ?? null,
      }),
      badge: meta.badge,
      role: meta.id === 'pp_doclayout' ? 'layout_detector' : 'ocr',
      tested: true,
      failedOnUserPc: false,
      testedAt: raw.testedAt ?? null,
      testedInEnvironment: envStr,
      provenanceKind: provenance.kind,
      provenanceLabel: provenance.label,
      isSimulated: provenance.isSimulated,
      testedScenesCount,
      totalScenesCount: VISUAL_BENCHMARK_SCENES.length,
      coverageRatio: coverageStats.coverageRatio,
      reliabilityScore: coverageStats.reliabilityScore,
      separationScore,
      executionProfile: raw.executionProfile ?? null,
      stabilityReport: raw.stabilityReport ?? null,
      datasetVersion: raw.datasetVersion ?? null,
      realismLevel: raw.realismLevel ?? 'clean',
      profileConsistency: assessProfileConsistency({
        id: meta.id,
        tested: true,
        testedScenesCount,
        totalScenesCount: VISUAL_BENCHMARK_SCENES.length,
        warmP50Ms,
        executionProfile: raw.executionProfile ?? null,
        datasetVersion: raw.datasetVersion ?? null,
        currentSchemaVersion: BENCHMARK_SCHEMA_VERSION,
      }),
      pendingReason: null,
      avgLatencyMs,
      p95LatencyMs,
      p99LatencyMs,
      warmP50Ms,
      warmP95Ms,
      coldStartMs: latBreakdown.coldStartMs,
      hasColdStartOutlier: latBreakdown.hasColdStartOutlier,
      vramOrDiskMb: meta.vramOrDiskMb,
      supportsWordBoxes: meta.supportsWordBoxes,
      hasGeometryData,
      overallScore: finalOverallScore,
      syntheticScore,
      scores: {
        textAccuracy,
        boundsIoU,
        ghostingFree,
        layoutFit,
        cjkSupport,
        darkUiSmallText,
        stylizedShadowText,
        speedScore,
      },
      bboxProfile: {
        padX,
        padY,
        jitterPx: raw.stabilityReport?.avgBoxJitterPx ?? 1.0,
        baseCer: Number(((100 - textAccuracy) / 100).toFixed(3)),
        cjkCer: Number(((100 - cjkSupport) / 100).toFixed(3)),
        shadowCer: Number(((100 - stylizedShadowText) / 100).toFixed(3)),
      },
      bestFor: meta.bestFor,
      weaknesses,
      emptyFrameTestedCount: emptyStats.emptyFrameTestedCount,
      falsePositiveCount: emptyStats.falsePositiveCount,
      falsePositiveRatePct: emptyStats.falsePositiveRatePct,
      emptyFrameCleanScore: emptyStats.emptyFrameCleanScore,
      realWorldTestedCount: rwEval.testedCount,
      realWorldScore: rwEval.testedCount > 0 ? rwEval.realWorldScore : null,
      avgPixelCleanScore100,
      avgPixelPsnrDb,
      avgPixelSsimPct,
      pixelAuditScenesCount,
      tailLatencyRatio: tailStats.tailRatio,
      isTailUnstable: tailStats.isTailUnstable,
      tailSeverityLabel: tailStats.label,
      scoreAttribution,
      similarToOcrId: ocrSim?.similarToEngineId ?? null,
      ocrSimilarityPct: ocrSim?.similarityPct ?? 0,
    };
  });
}

export let OCR_ENGINE_BENCHMARKS: OcrEngineBenchmarkProfile[] = [];
export let TRANSLATOR_ENGINE_BENCHMARKS: TranslatorEngineBenchmarkProfile[] = [];

export function rebuildDynamicBenchmarkCatalogs(): void {
  const store = getMergedEmpiricalStore();
  TRANSLATION_BENCHMARK_CORPUS = buildTranslationCorpusFromEmpiricalStore(store);

  const builtOcr = buildOcrProfilesFromStore(store);
  const builtTrans = buildTranslatorProfilesFromStore(store, TRANSLATION_BENCHMARK_CORPUS);

  // Sort so tested engines come first (by overallScore descending), followed by untested engines
  builtOcr.sort((a, b) => {
    if (a.tested !== b.tested) return a.tested ? -1 : 1;
    return b.overallScore - a.overallScore;
  });

  builtTrans.sort((a, b) => {
    if (a.tested !== b.tested) return a.tested ? -1 : 1;
    return b.overallScore - a.overallScore;
  });

  OCR_ENGINE_BENCHMARKS.splice(0, OCR_ENGINE_BENCHMARKS.length, ...builtOcr);
  TRANSLATOR_ENGINE_BENCHMARKS.splice(0, TRANSLATOR_ENGINE_BENCHMARKS.length, ...builtTrans);
}

/**
 * Extracts normalized per-engine summary rows from any empirical store
 * for Snapshot Diff regression comparison ("Przed vs Po").
 */
export function buildSnapshotSummariesFromStore(
  store: UserMeasuredBenchmarksStore
): SnapshotEngineSummary[] {
  const corpus = buildTranslationCorpusFromEmpiricalStore(store);
  const ocrProfiles = buildOcrProfilesFromStore(store);
  const trProfiles = buildTranslatorProfilesFromStore(store, corpus);

  const ocrRows: SnapshotEngineSummary[] = ocrProfiles.map((e) => ({
    id: e.id,
    name: e.name,
    kind: 'ocr',
    tested: e.tested,
    overallScore: e.overallScore,
    qualityScore: e.scores.textAccuracy,
    warmP50Ms: e.warmP50Ms || e.avgLatencyMs,
    p99Ms: e.p99LatencyMs ?? e.p95LatencyMs,
  }));

  const trRows: SnapshotEngineSummary[] = trProfiles.map((e) => ({
    id: e.id,
    name: e.name,
    kind: 'translator',
    tested: e.tested,
    overallScore: e.overallScore,
    qualityScore: e.supportedQualityScore,
    warmP50Ms: e.warmP50Ms || e.avgLatencyMs,
    p99Ms: e.p99LatencyMs ?? e.p95LatencyMs,
  }));

  return [...ocrRows, ...trRows];
}

export function compareBenchmarkSnapshotJson(
  baselineJsonStr: string,
  baselineLabel = 'Migawka A (Przed)'
): SnapshotDiffReport | null {
  try {
    const parsed = JSON.parse(baselineJsonStr) as Partial<UserMeasuredBenchmarksStore>;
    if (!parsed || typeof parsed !== 'object') return null;
    const baseStore: UserMeasuredBenchmarksStore = {
      translators: parsed.translators ?? {},
      ocr: parsed.ocr ?? {},
      subtitleChunks: parsed.subtitleChunks ?? {},
      noisyOcrRuns: parsed.noisyOcrRuns ?? {},
      burstReports: parsed.burstReports ?? {},
      hybridRuns: parsed.hybridRuns ?? {},
      e2eRuns: parsed.e2eRuns ?? {},
      dialoguePackRuns: parsed.dialoguePackRuns ?? {},
      llmJudgeRuns: parsed.llmJudgeRuns ?? {},
      pixelInpaintReports: parsed.pixelInpaintReports ?? {},
      contrastiveRuns: parsed.contrastiveRuns ?? {},
      visualBlockTranslations: parsed.visualBlockTranslations ?? {},
    };
    const baselineRows = buildSnapshotSummariesFromStore(baseStore);
    const currentRows = buildSnapshotSummariesFromStore(getMergedEmpiricalStore());
    return diffBenchmarkSnapshots(baselineRows, currentRows, baselineLabel);
  } catch {
    return null;
  }
}

// Initialize catalogs on module load
rebuildDynamicBenchmarkCatalogs();

// ---------------------------------------------------------------------------
// 8. Core Lookup & Real Layout-Solver Evaluation Pipeline
// ---------------------------------------------------------------------------

export function getOcrBenchmarkById(id: string): OcrEngineBenchmarkProfile {
  const clean = id.trim().toLowerCase().replace(/^dynamic:/, '').replace(/^plugin:/, '');
  return (
    OCR_ENGINE_BENCHMARKS.find(
      (e) =>
        e.id.toLowerCase() === clean ||
        clean.includes(e.id.toLowerCase()) ||
        (clean === 'google_free' && e.id === 'google_vision_free') ||
        (clean === 'google_vision_free' && e.id === 'google_free')
    ) || OCR_ENGINE_BENCHMARKS[0]
  );
}

export function getTranslatorBenchmarkById(id: string): TranslatorEngineBenchmarkProfile {
  const clean = id.trim().toLowerCase().replace(/^dynamic:/, '').replace(/^plugin:/, '');
  return (
    TRANSLATOR_ENGINE_BENCHMARKS.find(
      (e) =>
        e.id.toLowerCase() === clean ||
        (clean === 'google' && e.id === 'GoogleFree') ||
        (clean === 'google_free_translator' && e.id === 'GoogleFree') ||
        (clean === 'deepl_translator' && e.id === 'DeepL') ||
        (clean === 'custom_llm' && e.id === 'CustomLLM') ||
        (clean === 'custom_llm_translator' && e.id === 'CustomLLM') ||
        (clean === 'opus_mt_translator' && e.id === 'opus_mt')
    ) || TRANSLATOR_ENGINE_BENCHMARKS[0]
  );
}

export type { ResolvedBlockTranslation };

function getOverlayEvaluatorContext() {
  return {
    translatorBenchmarks: TRANSLATOR_ENGINE_BENCHMARKS,
    getMergedStore: getMergedEmpiricalStore,
    getOcrBenchmarkById,
    getTranslatorBenchmarkById,
    findBestPlainTextMatch,
  };
}

export function resolveBlockTranslationWithProvenance(
  block: GroundTruthBlock,
  translatorId: string,
  sceneId?: string
): ResolvedBlockTranslation {
  return resolveBlockTranslationWithProvenanceWithContext(
    getOverlayEvaluatorContext(),
    block,
    translatorId,
    sceneId
  );
}

export function resolveBlockTranslation(
  block: GroundTruthBlock,
  translatorId: string,
  sceneId?: string
): string {
  return resolveBlockTranslationWithProvenance(block, translatorId, sceneId).text;
}

export function evaluateOverlayAndGhosting(
  scene: VisualBenchmarkScene,
  ocrEngineId: string,
  translatorEngineId: string,
  fontSizeOffset = 0
): VisualOverlayEvaluation {
  return evaluateOverlayAndGhostingWithContext(
    getOverlayEvaluatorContext(),
    scene,
    ocrEngineId,
    translatorEngineId,
    fontSizeOffset
  );
}

// ---------------------------------------------------------------------------
// 9. Benchmark Pipeline Analytics Delegates (implemented in ./benchmark/benchmarkAnalytics.ts)
// ---------------------------------------------------------------------------

function getAnalyticsContext() {
  return {
    ocrBenchmarks: OCR_ENGINE_BENCHMARKS,
    translatorBenchmarks: TRANSLATOR_ENGINE_BENCHMARKS,
    translationCorpus: TRANSLATION_BENCHMARK_CORPUS,
    getMergedStore: getMergedEmpiricalStore,
    rebuildCatalogs: rebuildDynamicBenchmarkCatalogs,
    evaluateOverlayAndGhosting,
    findBestPlainTextAccuracy,
  };
}

export function evaluateHybridPipelineCombo(
  recognizerOcrId: string,
  useCaseId: BenchmarkUseCaseId
): HybridPipelineCombo | null {
  return evaluateHybridPipelineComboWithContext(getAnalyticsContext(), recognizerOcrId, useCaseId);
}

export function getTopEnginesForUseCase(
  useCaseId: BenchmarkUseCaseId,
  options?: { includeSimulated?: boolean }
) {
  return getTopEnginesForUseCaseWithContext(getAnalyticsContext(), useCaseId, options);
}

export function runLocalBenchmarkSuite(activeTranslatorId = 'GoogleFree'): LiveBenchmarkRunSummary {
  return runLocalBenchmarkSuiteWithContext(getAnalyticsContext(), activeTranslatorId);
}

export function buildEngineDrilldownReport(
  engineType: 'ocr' | 'translator',
  engineId: string
): EngineDrilldownReport | null {
  return buildEngineDrilldownReportWithContext(getAnalyticsContext(), engineType, engineId);
}

export function buildLanguageDomainHeatmap(
  mode: 'ocr' | 'translator',
  options?: { includeSimulated?: boolean }
): HeatmapMatrix {
  return buildLanguageDomainHeatmapWithContext(getAnalyticsContext(), mode, options);
}

export function buildHeadToHeadDiffReport(
  type: 'ocr' | 'translator',
  engineAId: string,
  engineBId: string
): HeadToHeadDiffReport | null {
  return buildHeadToHeadDiffReportWithContext(getAnalyticsContext(), type, engineAId, engineBId);
}

