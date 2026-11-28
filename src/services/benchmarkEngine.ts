import type { DynamicExtensionInfo } from '../types/index.ts';
import {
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
  DUBBING_BENCHMARK_SCENES,
  evaluateDubbingLoopBenchmark,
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
  type DubbingBenchScene,
  type DubbingLoopTrialInput,
  type DubbingLoopTrialResult,
  type DubbingLoopBenchmarkResult,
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
} from './benchmark/pureMetrics.ts';
import { evaluateTranslationSample } from './benchmarkScoring.ts';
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
import {
  loadMeasuredBenchmarkData,
  isMeasuredBenchmarkDataLoaded,
  getBaselineTranslatorsRaw,
  getBaselineOcrRaw,
  onMeasuredBenchmarkDataLoaded,
} from './benchmark/measuredDataLoader.ts';
import { buildTranslatorProfilesFromStore } from './benchmark/translatorProfileBuilder.ts';
import {
  buildOcrProfilesFromStore,
  findBestPlainTextMatch,
  findBestPlainTextAccuracy,
} from './benchmark/ocrProfileBuilder.ts';

export {
  BENCHMARK_SCHEMA_VERSION,
  classifyOcrDeviceBucket,
  classifyBenchmarkError,
  isBenchmarkConfigError,
  isMeasuredBenchmarkDataLoaded,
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
  DUBBING_BENCHMARK_SCENES,
  evaluateDubbingLoopBenchmark,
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
  type DubbingBenchScene,
  type DubbingLoopTrialInput,
  type DubbingLoopTrialResult,
  type DubbingLoopBenchmarkResult,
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

/**
 * Dynamically loads the ~480 kB measured OCR/Translator baseline JSON chunk
 * and rebuilds all empirical rankings once hydrated.
 */
export async function ensureMeasuredBenchmarkDataLoaded(): Promise<void> {
  await loadMeasuredBenchmarkData();
}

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
      ...getBaselineTranslatorsRaw(),
      ...inMemoryUserStore.translators,
    },
    ocr: {
      ...getBaselineOcrRaw(),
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
  const existing = inMemoryUserStore.ocr[ocrId] ?? getBaselineOcrRaw()[ocrId];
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
  const existing =
    inMemoryUserStore.translators[translatorId] ?? getBaselineTranslatorsRaw()[translatorId];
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

export function saveUserDubbingBenchmark(result: DubbingLoopBenchmarkResult): void {
  loadUserMeasuredBenchmarks();
  if (!inMemoryUserStore.dubbingRuns) inMemoryUserStore.dubbingRuns = {};
  inMemoryUserStore.dubbingRuns[`${result.engineId}+${result.asrEngineId}`] = result;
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
// 6 & 7. Dynamic Extension Registry & Empirical Profile Catalogs
// (Static meta & profile builders live in ./benchmark/engineStaticMeta.ts,
// ./benchmark/translatorProfileBuilder.ts, and ./benchmark/ocrProfileBuilder.ts)
// ---------------------------------------------------------------------------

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

export let OCR_ENGINE_BENCHMARKS: OcrEngineBenchmarkProfile[] = [];
export let TRANSLATOR_ENGINE_BENCHMARKS: TranslatorEngineBenchmarkProfile[] = [];

export function rebuildDynamicBenchmarkCatalogs(): void {
  const store = getMergedEmpiricalStore();
  TRANSLATION_BENCHMARK_CORPUS = buildTranslationCorpusFromEmpiricalStore(store);

  const builtOcr = buildOcrProfilesFromStore(store, registeredDynamicOcr, inMemoryUserStore.ocr);
  const builtTrans = buildTranslatorProfilesFromStore(
    store,
    TRANSLATION_BENCHMARK_CORPUS,
    registeredDynamicTranslators,
    inMemoryUserStore.translators
  );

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

onMeasuredBenchmarkDataLoaded(() => {
  rebuildDynamicBenchmarkCatalogs();
});

/**
 * Extracts normalized per-engine summary rows from any empirical store
 * for Snapshot Diff regression comparison ("Przed vs Po").
 */
export function buildSnapshotSummariesFromStore(
  store: UserMeasuredBenchmarksStore
): SnapshotEngineSummary[] {
  const corpus = buildTranslationCorpusFromEmpiricalStore(store);
  const ocrProfiles = buildOcrProfilesFromStore(store, registeredDynamicOcr, inMemoryUserStore.ocr);
  const trProfiles = buildTranslatorProfilesFromStore(
    store,
    corpus,
    registeredDynamicTranslators,
    inMemoryUserStore.translators
  );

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

