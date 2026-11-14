import { solveBlockLayout, getTopTrimOffsetPx, type SolvedLayout } from '../layoutSolver.ts';
import type { BlockKind, DetectedLine, DynamicExtensionInfo, HorizontalAlign, Rect } from '../types/index.ts';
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

export const BENCHMARK_SCHEMA_VERSION = '2026.11.v2';

export {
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

// ---------------------------------------------------------------------------
// 1. Core Benchmark Types & Interfaces
// ---------------------------------------------------------------------------

export type BenchmarkUseCaseId =
  | 'inplace_game_hud'
  | 'manga_ja'
  | 'manhua_zh'
  | 'manhwa_ko'
  | 'dark_ui_buttons'
  | 'ghosting_3d_shadows'
  | 'subtitles_srt_ass'
  | 'rpg_items_tech'
  | 'offline_privacy'
  | 'nordic_arabic_slavic';

export interface BenchmarkUseCaseMeta {
  id: BenchmarkUseCaseId;
  titleKey: string;
  defaultTitle: string;
  descriptionKey: string;
  defaultDescription: string;
  iconName: string;
  recommendedOcrIds: string[];
  recommendedTranslatorIds: string[];
  keyMetrics: string[];
}

export interface OcrTaskScores {
  /** Text recognition accuracy (100 - CER%) on clean & stylized fonts */
  textAccuracy: number;
  /** Tight bounding box precision (IoU %) for per-letter inpainting */
  boundsIoU: number;
  /** Absence of original text bleed-through / ghosting under translation (100 - GhostingRate%) */
  ghostingFree: number;
  /** Preservation of layout structure, line merging & safe_bounds fit */
  layoutFit: number;
  /** Asian scripts (Japanese, Chinese, Korean) & vertical/bubble detection */
  cjkSupport: number;
  /** Dark UI buttons, pills, low-contrast & small 10-12px fonts */
  darkUiSmallText: number;
  /** 3D headers, drop-shadows, gradients & noisy game textures */
  stylizedShadowText: number;
  /** Real-time speed score (100 = <40ms, 50 = ~300ms) */
  speedScore: number;
}

export type BenchmarkErrorCategory =
  | 'missing_config'       // Brak konfiguracji / brak klucza API / brak pliku
  | 'cloudflare_captcha'   // Blokada Cloudflare / CAPTCHA / WAF / bot challenge
  | 'rate_limit'           // Limit zapytań (HTTP 429)
  | 'script_bug'           // Błąd skryptu / scrapera / 404 / zmiana struktury (do poprawki w kodzie)
  | 'runtime_error'        // Błąd wykonania / pusty wynik / błąd połączenia
  | 'pending';             // Oczekuje na przetestowanie na tym PC

export interface BenchmarkErrorClassification {
  category: BenchmarkErrorCategory;
  label: string;
  badgeLabel: string;
  shortHint: string;
  description: string;
  actionHint: string;
  colorClass: string;
  borderClass: string;
  bgClass: string;
  badgeClass: string;
  iconName: 'key' | 'shield' | 'hourglass' | 'bug' | 'alert' | 'clock';
}

export interface OcrExecutionProfile {
  device?: string;
  tier?: string;
  langMode?: string;
}

export type OcrDeviceBucket = 'gpu' | 'cpu' | 'cloud';

export function classifyOcrDeviceBucket(
  profile: Pick<OcrEngineBenchmarkProfile, 'id' | 'category' | 'executionProfile'>
): OcrDeviceBucket {
  const dev = (profile.executionProfile?.device || '').toLowerCase();
  if (dev.includes('directml') || dev.includes('cuda') || dev.includes('gpu') || dev.includes('vulkan')) {
    return 'gpu';
  }
  if (dev.includes('cloud') || profile.category === 'web_free' || profile.category === 'api_key') {
    return 'cloud';
  }
  if (!dev && (profile.id.startsWith('pp_ocrv') || profile.id === 'rapid_ocr')) {
    return 'gpu';
  }
  return 'cpu';
}

export interface OcrEngineBenchmarkProfile {
  id: string;
  name: string;
  category: 'offline' | 'web_free' | 'api_key';
  deviceBucket: OcrDeviceBucket;
  badge: string;
  role?: 'ocr' | 'layout_detector';
  /** True ONLY if this engine was actually executed against real images and measured empirically */
  tested: boolean;
  /** True when the user already executed a test on their PC (user_pc_live) and it failed */
  failedOnUserPc?: boolean;
  testedAt?: string | null;
  testedInEnvironment?: string | null;
  testedScenesCount?: number;
  totalScenesCount?: number;
  coverageRatio?: number;
  reliabilityScore?: number;
  separationScore?: number;
  executionProfile?: OcrExecutionProfile | null;
  stabilityReport?: FrameStabilityReport | null;
  datasetVersion?: string | null;
  realismLevel?: 'clean' | 'compressed_hud';
  profileConsistency?: ProfileConsistencyAssessment;
  /** Explanation shown when tested === false ("Oczekuje na przetestowanie...") */
  pendingReason?: string | null;
  /** Categorized cause when tested === false or failed on user PC */
  errorCategory?: BenchmarkErrorCategory;
  /** Full classification details (labels, diagnosis hints, badge colors) */
  errorClassification?: BenchmarkErrorClassification;
  avgLatencyMs: number;
  p95LatencyMs: number;
  p99LatencyMs?: number;
  warmP50Ms: number;
  warmP95Ms: number;
  coldStartMs: number | null;
  hasColdStartOutlier: boolean;
  vramOrDiskMb: number;
  supportsWordBoxes: boolean;
  /** True only when the engine supports word boxes AND actually returned real geometry boxes in tested scenes */
  hasGeometryData: boolean;
  provenanceKind?: ExecutionProvenanceKind;
  provenanceLabel?: string;
  isSimulated?: boolean;
  overallScore: number;
  syntheticScore?: number;
  scores: OcrTaskScores;
  bboxProfile: {
    padX: number;
    padY: number;
    jitterPx: number;
    baseCer: number;
    cjkCer: number;
    shadowCer: number;
  };
  bestFor: string[];
  weaknesses: string[];
  emptyFrameTestedCount?: number;
  falsePositiveCount?: number;
  falsePositiveRatePct?: number;
  emptyFrameCleanScore?: number | null;
  realWorldTestedCount?: number;
  realWorldScore?: number | null;
  avgPixelCleanScore100?: number | null;
  avgPixelPsnrDb?: number | null;
  avgPixelSsimPct?: number | null;
  pixelAuditScenesCount?: number;
  tailLatencyRatio?: number;
  isTailUnstable?: boolean;
  tailSeverityLabel?: string;
  scoreAttribution?: ScoreAttributionBreakdown | null;
  similarToOcrId?: string | null;
  ocrSimilarityPct?: number;
}

export interface TranslatorTaskScores {
  /** Naturalness, grammar, dialogue flow & idioms (measured via chrF++ against human reference) */
  contextualQuality: number;
  /** Domain terminology: RPG items, Xianxia/Donghua, Anime, Tech (measured via glossary hit rate) */
  domainTerminology: number;
  /** Conciseness for In-Place HUD overlay (measured via length ratio vs maxHudLengthRatio) */
  hudLengthFit: number;
  /** Preservation of ASS/SRT tags ({\an8}), batch numbers (1., 2.) & brackets */
  formattingPreservation: number;
  /** Asian languages (JA / ZH / KO -> PL) measured on real samples */
  asianLanguages: number;
  /** European, Slavic, Nordic & Arabic languages measured on real samples */
  europeanSlavicLanguages: number;
  /** Real-time latency score computed from measured warm P50 latency */
  speedScore: number;
  /** Reliability score (% of benchmark corpus samples successfully translated) */
  reliabilityScore: number;
}

export interface TranslatorEngineBenchmarkProfile {
  id: string;
  name: string;
  category: 'web_free' | 'api_key' | 'llm' | 'offline';
  role?: 'translator' | 'dictionary';
  badge: string;
  specialization: string;
  /** True ONLY if this engine was actually executed live against the benchmark corpus */
  tested: boolean;
  /** True when the user already executed a test on their PC (user_pc_live) and it failed */
  failedOnUserPc?: boolean;
  testedAt?: string | null;
  testedInEnvironment?: string | null;
  testedSamplesCount?: number;
  totalSamplesCount?: number;
  datasetVersion?: string | null;
  burstStressReport?: BurstStressReport | null;
  /** Explanation shown when tested === false ("Oczekuje na przetestowanie...") */
  pendingReason?: string | null;
  /** Categorized cause when tested === false or failed on user PC */
  errorCategory?: BenchmarkErrorCategory;
  /** Full classification details (labels, diagnosis hints, badge colors) */
  errorClassification?: BenchmarkErrorClassification;
  avgLatencyMs: number;
  p95LatencyMs: number;
  p99LatencyMs?: number;
  warmP50Ms: number;
  warmP95Ms: number;
  coldStartMs: number | null;
  hasColdStartOutlier: boolean;
  avgLengthExpansionRatio: number;
  overallScore: number;
  /** Pure translation quality strictly over supported/tested pairs (independent of coverage %) */
  supportedQualityScore: number;
  crossLangScore?: number | null;
  crossLangTestedCount?: number;
  dictionaryScore?: number | null;
  dictionaryTestedCount?: number;
  contrastiveScore?: number | null;
  contrastiveTestedPairs?: number;
  cloneOfEngineId?: string | null;
  cloneOverlapPct?: number;
  tailLatencyRatio?: number;
  isTailUnstable?: boolean;
  tailSeverityLabel?: string;
  scoreAttribution?: ScoreAttributionBreakdown | null;
  provenanceKind?: ExecutionProvenanceKind;
  provenanceLabel?: string;
  isSimulated?: boolean;
  scores: TranslatorTaskScores;
  useCaseScores: Record<BenchmarkUseCaseId, number>;
  bestFor: string[];
  weaknesses: string[];
}

export interface RecommendedE2eCombo {
  ocrId: string;
  ocrName: string;
  translatorId: string;
  translatorName: string;
  combinedScore: number;
  estimatedWarmLatencyMs: number;
  ocrCleanerResiliencePct: number | null;
  measuredE2eScenesCount: number;
  source: 'measured_e2e' | 'modeled_pipeline';
}

export type SceneBackgroundKind =
  | 'dark_ui_cards'
  | '3d_game_banner'
  | 'manga_screentone'
  | 'rpg_tooltip'
  | 'two_column_doc'
  | 'code_editor'
  | 'visual_novel_hud'
  | 'low_contrast_noisy';

export interface GroundTruthBlock {
  id: string;
  sourceText: string;
  lang: string;
  tightBounds: Rect;
  safeBounds: Rect;
  fontSize: number;
  isBold: boolean;
  lineCount: number;
  blockKind: BlockKind;
  alignment: HorizontalAlign;
  textColor: string;
  bgColor: string;
  strokeColor?: string;
  hasDropShadow?: boolean;
  shadowOffsetPx?: { dx: number; dy: number; blur: number };
  writingMode?: 'horizontal' | 'vertical-rl';
  direction?: 'ltr' | 'rtl';
  rotationDeg?: number;
  readingOrderIndex?: number;
  /** Real measured translations produced by tested engines for this block */
  translations: Record<string, string>;
}

export interface VisualBenchmarkScene {
  id: string;
  title: string;
  categoryLabel: string;
  description: string;
  width: number;
  height: number;
  backgroundKind: SceneBackgroundKind;
  primaryBgHex: string;
  secondaryBgHex: string;
  accentHex: string;
  sceneOrigin?: SceneOrigin | 'tategaki_sfx';
  expectedReadingDirection?: 'vertical-rl' | 'horizontal-tb';
  assetUrl?: string;
  cleanAssetUrl?: string;
  isEmptyFrame?: boolean;
  blocks: GroundTruthBlock[];
}

export interface BlockOverlayEvaluation {
  blockId: string;
  sourceText: string;
  recognizedText: string;
  translatedText: string;
  translationSourceEngineId?: string;
  isTranslationFallback?: boolean;
  cerPct: number;
  bboxIoUPct: number;
  ghostingBleedPct: number;
  ghostingRegions: Rect[];
  safeBoundsOverflowPct: number;
  fontScaleRetentionPct: number;
  typographyScore: number;
  inpaintingCleanlinessScore: number;
  detectedTightBounds: Rect;
  inpaintBounds: Rect;
  safeBounds: Rect;
  solvedLayout: SolvedLayout;
  topTrimOffsetPx: number;
  /** True if this block evaluation used real OCR bounding boxes from a live OCR run */
  isRealOcrMeasurement?: boolean;
  /** True when Rust layout_engine.rs returned explicit inpaint_bounds / safe_bounds */
  usesRustLayoutGeometry?: boolean;
  /** IDs of other blocks merged into the same OCR box (column/widget over-merge) */
  overMergedWith?: string[];
  /** Number of OCR fragments combined into this multi-line block */
  fragmentCount?: number;
  hasIconNoise?: boolean;
}

export interface VisualOverlayEvaluation {
  sceneId: string;
  ocrEngineId: string;
  translatorEngineId: string;
  /** True if the OCR engine has real measured data (boxes or plain text) for this scene */
  hasRealOcrSceneData: boolean;
  /** True if the OCR engine returned explicit bounding boxes for this scene */
  hasRealOcrBoundingBoxes?: boolean;
  /** True if any block uses real Rust layout_engine.rs inpaint_bounds/safe_bounds */
  usesRustLayoutGeometry?: boolean;
  /** True if the translator engine has real measured translations */
  hasRealTranslatorData: boolean;
  translationFallbackCount?: number;
  usesLiveBlockTranslations?: boolean;
  overallVisualScore: number;
  avgCerPct: number;
  avgBboxIoUPct: number;
  avgGhostingBleedPct: number;
  avgSafeOverflowPct: number;
  collisionCount: number;
  separationScore: number;
  overMergeCount: number;
  avgTypographyScore: number;
  avgInpaintingCleanliness: number;
  estimatedTotalLatencyMs: number;
  estimatedWarmTotalLatencyMs: number;
  readingOrderAccuracyPct?: number | null;
  readingOrderInversions?: number;
  blocks: BlockOverlayEvaluation[];
}

export interface TranslationBenchmarkSample {
  id: string;
  rawSampleKey: string;
  domain: BenchmarkUseCaseId;
  domainLabel: string;
  sourceLang: string;
  targetLang: string;
  sourceText: string;
  referenceTranslation: string;
  /** Alternative valid human reference phrasings so synonyms aren't unfairly penalized */
  referenceTranslations?: string[];
  requiredTerms: string[];
  forbiddenCalques?: string[];
  mustPreserveTags?: string[];
  maxHudLengthRatio: number;
  /** Real measured outputs from tested engines (no synthetic outputs!) */
  engineOutputs: Record<string, string>;
}

export interface TranslationSampleEvaluation {
  sampleId: string;
  engineId: string;
  outputText: string;
  chrfScore: number;
  matchedReference?: string;
  termHitRatePct: number;
  tagPreservationPct: number;
  placeholderPreservationPct?: number;
  missingPlaceholders?: string[];
  lengthRatio: number;
  hudFitScore: number;
  chattyPenalty?: number;
  untranslatedPenalty?: number;
  cjkLeakPct?: number;
  hasChattyPreamble?: boolean;
  isStubOrEcho?: boolean;
  stubReason?: string;
  polarityMismatch?: boolean;
  polarityDetail?: string;
  compositeScore: number;
}

export interface LiveBenchmarkRunSummary {
  timestamp: string;
  totalScenesEvaluated: number;
  totalCorpusSamplesEvaluated: number;
  totalDurationMs: number;
  layoutSolverAvgMs: number;
  ghostingEvaluatorAvgMs: number;
  liveTranslatorTested?: {
    provider: string;
    latencyMs: number;
    sampleOutput: string;
    score: number;
  } | null;
  engineSceneScores: Record<string, {
    visualScore: number;
    ghostingBleedPct: number;
    bboxIoUPct: number;
    typographyScore: number;
  }>;
}

// ---------------------------------------------------------------------------
// Raw Empirical Data Structures (Baseline + User PC Measurements)
// ---------------------------------------------------------------------------

export interface RawMeasuredTranslatorSample {
  success: boolean;
  translatedText: string;
  durationMs: number;
  error?: string;
}

export interface RawMeasuredTranslatorEngine {
  id: string;
  name?: string;
  tested: boolean;
  testedInEnvironment?: string;
  testedAt?: string;
  datasetVersion?: string;
  successCount: number;
  totalSamples: number;
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
  warmP50Ms?: number | null;
  warmP95Ms?: number | null;
  coldStartMs?: number | null;
  burstStressReport?: BurstStressReport | null;
  errorReason?: string | null;
  samples: Record<string, RawMeasuredTranslatorSample>;
}

export interface RawMeasuredOcrWord {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RawMeasuredOcrLine {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  inpaint_bounds?: Rect;
  safe_bounds?: Rect;
  tight_bounds?: Rect;
  text_color?: string;
  bg_color?: string;
  words?: RawMeasuredOcrWord[];
}

export interface RawMeasuredOcrScene {
  success: boolean;
  durationMs: number;
  recognizedText: string;
  lines: RawMeasuredOcrLine[];
  error?: string;
}

export interface RawMeasuredOcrEngine {
  id: string;
  name?: string;
  tested: boolean;
  testedInEnvironment?: string;
  testedAt?: string;
  datasetVersion?: string;
  realismLevel?: 'clean' | 'compressed_hud';
  successCount: number;
  totalScenes: number;
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
  warmP50Ms?: number | null;
  warmP95Ms?: number | null;
  coldStartMs?: number | null;
  warmLatencies?: number[];
  executionProfile?: OcrExecutionProfile;
  stabilityReport?: FrameStabilityReport;
  errorReason?: string | null;
  scenes: Record<string, RawMeasuredOcrScene>;
}

export interface SubtitleChunkBenchmarkResult {
  packId: string;
  translatorId: string;
  testedAt: string;
  durationMs: number;
  rawResponse: string;
  evaluation: SubtitleChunkEvaluation;
}

export interface NoisyOcrE2eResult {
  sampleId: string;
  translatorId: string;
  testedAt: string;
  rawOcrText: string;
  cleanedOcrText: string;
  translatedRaw: string;
  translatedCleaned: string;
  rawCompositeScore: number;
  cleanedCompositeScore: number;
  deltaScore: number;
}

export interface PersistedPixelInpaintReport extends PixelInpaintQualityResult {
  ocrEngineId: string;
  sceneId: string;
  measuredAt?: string;
}

export interface UserMeasuredBenchmarksStore {
  translators: Record<string, RawMeasuredTranslatorEngine>;
  ocr: Record<string, RawMeasuredOcrEngine>;
  subtitleChunks?: Record<string, SubtitleChunkBenchmarkResult>;
  noisyOcrRuns?: Record<string, NoisyOcrE2eResult>;
  burstReports?: Record<string, BurstStressReport>;
  hybridRuns?: Record<string, HybridCropEvaluation>;
  e2eRuns?: Record<string, E2ePipelineBenchmarkResult>;
  dialoguePackRuns?: Record<string, ContextualDialogueEvaluation>;
  llmJudgeRuns?: Record<string, LlmJudgeEvaluation>;
  hudChurnReports?: Record<string, HudChurnReport>;
  adversarialRuns?: Record<string, AdversarialSuiteSummary>;
  blindAbMatches?: BlindAbMatchRecord[];
  pixelInpaintReports?: Record<string, PersistedPixelInpaintReport>;
  hudBatchRuns?: Record<string, HudBatchBenchmarkResult>;
  diacriticOcrRuns?: Record<string, DiacriticsRtlOcrReport>;
  degradationSweeps?: Record<string, DegradationSweepReport>;
  assSrtAudits?: Record<string, AssSrtDeepAuditResult>;
  glossaryRuns?: Record<string, GlossaryComplianceResult>;
  fuzzyCacheReports?: Record<string, FuzzyCacheBenchmarkResult>;
  hardwareSnapshot?: HardwareTelemetryInfo | null;
  customScenes?: VisualBenchmarkScene[];
  resourceTelemetry?: Record<string, ProcessResourceDelta>;
  speechRuns?: Record<string, SttBenchmarkResult>;
  ttsRuns?: Record<string, TtsBenchmarkResult>;
  hybridStageComparisons?: Record<string, HybridVsSingleComparison>;
  preflightLastRun?: ScraperPreflightReport | null;
  contrastiveRuns?: Record<string, ContrastiveSuiteResult>;
  visualBlockTranslations?: Record<string, Record<string, Record<string, string>>>;
}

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

/**
 * Classifies benchmark execution failures, pending states, and configuration blockers
 * into clear diagnosis categories for user filtering and actionable hints.
 */
export function classifyBenchmarkError(
  reason?: string | null,
  failedOnUserPc = false
): BenchmarkErrorClassification {
  const text = (reason || '').trim();

  // If not explicitly marked as failed on user PC, or has default pending description
  if (
    !failedOnUserPc &&
    (!text ||
      /^oczekuje na przetestowanie/i.test(text) ||
      text.includes('Wymaga przetestowania na Twoim PC') ||
      text.includes('brak pomiaru na Twoim PC'))
  ) {
    return {
      category: 'pending',
      label: 'Oczekuje na przetestowanie',
      badgeLabel: 'Oczekuje na test',
      shortHint: 'Jeszcze nie przetestowano na Twoim PC',
      description: text || 'Silnik oczekuje na pierwsze uruchomienie testu na Twoim komputerze.',
      actionHint: 'Kliknij przycisk „Testuj”, aby zmierzyć rzeczywistą wydajność.',
      colorClass: 'text-amber-400',
      borderClass: 'border-amber-500/30',
      bgClass: 'bg-amber-500/10',
      badgeClass: 'bg-amber-500/15 text-amber-400 border border-amber-500/30',
      iconName: 'clock',
    };
  }

  // 1. Cloudflare / CAPTCHA / Anti-bot / WAF / Challenge (403 forbidden / Just a moment / browser JS challenge)
  const isCloudflareCaptcha =
    /cloudflare|just a moment|recaptcha|captcha|tokena? recaptcha|403 forbidden|\b403\b|status http 403|waf\b|challenge|human verification|hcaptcha|turnstile|ikona tarczy|x-vqd-hash-1|weryfikacji przeglądarkowej/i.test(
      text
    );

  if (isCloudflareCaptcha) {
    return {
      category: 'cloudflare_captcha',
      label: 'Blokada Cloudflare / CAPTCHA',
      badgeLabel: 'Cloudflare / CAPTCHA',
      shortHint: 'Zabezpieczenie antybotowe lub wymagana weryfikacja',
      description: text,
      actionHint: 'Zablokowane przez Cloudflare/WAF lub wymaga rozwiązania reCAPTCHA w przeglądarce.',
      colorClass: 'text-purple-300',
      borderClass: 'border-purple-500/35',
      bgClass: 'bg-purple-500/15',
      badgeClass: 'bg-purple-500/20 text-purple-300 border border-purple-500/40',
      iconName: 'shield',
    };
  }

  // 2. Missing Configuration / API key / Self-hosted server / Local binary / Token / Auth 401
  const isMissingConfig =
    /jest wyłączona|brak.*klucz|brak.*token|not configured|skonfigurowan|skonfiguruj własny adres serwera|wymaga własnego serwera|brak działającej publicznej instancji libretranslate|wszystkie instancje libretranslate były niedostępne|unauthorized|requires.*key|apikey|api_key|secret.*key|app.*id|client.*id|podaj.*klucz|podaj.*token|własny token|nie znaleziono pliku|brak pliku|nie znaleziono binarki|wskaż ścieżkę|brak ścieżki|wymaga obecności.*\.exe|zaloguj|errno["']?:\s*1022/i.test(
      text
    ) || (/\b401\b/i.test(text) && !/\b(403|404|429)\b/i.test(text));

  if (isMissingConfig) {
    return {
      category: 'missing_config',
      label: 'Brak klucza API / Konfiguracja',
      badgeLabel: 'Wymaga konfiguracji',
      shortHint: 'Brak klucza API, tokenu lub własnego serwera',
      description: text,
      actionHint: 'Wpisz klucz API, adres własnej instancji lub ścieżkę w Ustawieniach Visiglot.',
      colorClass: 'text-amber-300',
      borderClass: 'border-amber-500/35',
      bgClass: 'bg-amber-500/15',
      badgeClass: 'bg-amber-500/20 text-amber-300 border border-amber-500/40',
      iconName: 'key',
    };
  }

  // 3. Rate Limit / Quota Exceeded (HTTP 429)
  const isRateLimit =
    /\b429\b|too many requests|rate limit|quota exceeded|przekroczono limit|zbyt wiele zapytań/i.test(
      text
    );

  if (isRateLimit) {
    return {
      category: 'rate_limit',
      label: 'Limit zapytań (HTTP 429)',
      badgeLabel: 'Limit zapytań (429)',
      shortHint: 'Tymczasowa blokada częstotliwości zapytań',
      description: text,
      actionHint: 'Serwis nałożył tymczasowy limit (HTTP 429) — odczekaj kilka minut.',
      colorClass: 'text-orange-400',
      borderClass: 'border-orange-500/35',
      bgClass: 'bg-orange-500/15',
      badgeClass: 'bg-orange-500/20 text-orange-400 border border-orange-500/40',
      iconName: 'hourglass',
    };
  }

  // 4. Script Bug / Scraper broken / 404 / Missing JSON field / Upstream changed
  // Note: QuickJS appends "at translate (provider.js:...)" to all JS errors including network/503/pair errors,
  // so only match genuine parser/endpoint/header failures rather than any generic translate() stack trace.
  const isScriptBug =
    /\b404\b|not found|brak pola .* w odpowiedzi|brak nagłówka|nieoczekiwana odpowiedź|syntaxerror|unexpected token|is not valid json|nie można sparsować|cannot read propert|undefined is not|at (genvqd|getsid|recognize) \(/i.test(
      text
    );

  if (isScriptBug) {
    return {
      category: 'script_bug',
      label: 'Błąd skryptu / API (Do poprawy)',
      badgeLabel: 'Błąd skryptu (Do poprawy)',
      shortHint: 'Zmiana protokołu strony lub 404 — wymaga aktualizacji wtyczki',
      description: text,
      actionHint: 'Serwis zmienił strukturę strony lub endpoint — skrypt wymaga aktualizacji w kodzie.',
      colorClass: 'text-rose-400',
      borderClass: 'border-rose-500/35',
      bgClass: 'bg-rose-500/15',
      badgeClass: 'bg-rose-500/20 text-rose-400 border border-rose-500/40',
      iconName: 'bug',
    };
  }

  // 5. Runtime / Empty output / Network timeout
  return {
    category: 'runtime_error',
    label: 'Błąd wykonania / Pusty wynik',
    badgeLabel: 'Błąd testu na PC',
    shortHint: 'Pusty wynik detekcji tekstu lub błąd połączenia',
    description: text || 'Błąd wykonania na tym PC',
    actionHint: 'Silnik nie zwrócił żadnego tekstu lub wystąpił błąd sieci / timeout.',
    colorClass: 'text-red-400',
    borderClass: 'border-red-500/35',
    bgClass: 'bg-red-500/15',
    badgeClass: 'bg-red-500/20 text-red-400 border border-red-500/40',
    iconName: 'alert',
  };
}

export function isBenchmarkConfigError(reason?: string | null): boolean {
  if (!reason) return false;
  return classifyBenchmarkError(reason, true).category === 'missing_config';
}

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

// ---------------------------------------------------------------------------
// 2. Pure Mathematical Metrics (CER, WER, IoU, chrF++, Ghosting & Layout Fit)
// ---------------------------------------------------------------------------

export function levenshteinDistance<T>(a: readonly T[], b: readonly T[]): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Int32Array(n + 1);
  let curr = new Int32Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost
      );
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

export function computeCer(recognized: string, reference: string): number {
  const normRec = recognized.trim().replace(/\s+/g, ' ');
  const normRef = reference.trim().replace(/\s+/g, ' ');
  if (normRef.length === 0) return normRec.length === 0 ? 0 : 100;
  const recChars = Array.from(normRec);
  const refChars = Array.from(normRef);
  const dist = levenshteinDistance(recChars, refChars);
  return Math.min(100, Number(((dist / refChars.length) * 100).toFixed(2)));
}

export function computeWer(recognized: string, reference: string): number {
  const recWords = recognized.trim().split(/\s+/).filter(Boolean);
  const refWords = reference.trim().split(/\s+/).filter(Boolean);
  if (refWords.length === 0) return recWords.length === 0 ? 0 : 100;
  const dist = levenshteinDistance(recWords, refWords);
  return Math.min(100, Number(((dist / refWords.length) * 100).toFixed(2)));
}

export function computeBoundingBoxIoU(a: Rect, b: Rect): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);

  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const interArea = interW * interH;

  const areaA = Math.max(0, a.w) * Math.max(0, a.h);
  const areaB = Math.max(0, b.w) * Math.max(0, b.h);
  const unionArea = areaA + areaB - interArea;

  if (unionArea <= 0) return 0;
  return Number(((interArea / unionArea) * 100).toFixed(2));
}

export function computeRectOverflowPct(inner: Rect, outer: Rect): number {
  const innerArea = Math.max(0, inner.w) * Math.max(0, inner.h);
  if (innerArea <= 0) return 0;

  const x1 = Math.max(inner.x, outer.x);
  const y1 = Math.max(inner.y, outer.y);
  const x2 = Math.min(inner.x + inner.w, outer.x + outer.w);
  const y2 = Math.min(inner.y + inner.h, outer.y + outer.h);

  const insideArea = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const overflowArea = Math.max(0, innerArea - insideArea);
  return Number(((overflowArea / innerArea) * 100).toFixed(2));
}

export function computeChrfScore(hypothesis: string, reference: string): number {
  const hyp = hypothesis.trim().toLowerCase().replace(/\s+/g, ' ');
  const ref = reference.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!ref && !hyp) return 100;
  if (!ref || !hyp) return 0;
  if (hyp === ref) return 100;

  const maxN = 4;
  let totalF = 0;
  let validOrders = 0;
  const betaSq = 4;

  for (let n = 1; n <= maxN; n++) {
    if (hyp.length < n || ref.length < n) continue;
    validOrders++;

    const hypCounts = new Map<string, number>();
    for (let i = 0; i <= hyp.length - n; i++) {
      const gram = hyp.slice(i, i + n);
      hypCounts.set(gram, (hypCounts.get(gram) ?? 0) + 1);
    }

    const refCounts = new Map<string, number>();
    for (let i = 0; i <= ref.length - n; i++) {
      const gram = ref.slice(i, i + n);
      refCounts.set(gram, (refCounts.get(gram) ?? 0) + 1);
    }

    let matches = 0;
    let totalHyp = 0;
    let totalRef = 0;

    for (const [gram, count] of hypCounts.entries()) {
      totalHyp += count;
      const rCount = refCounts.get(gram) ?? 0;
      matches += Math.min(count, rCount);
    }
    for (const count of refCounts.values()) {
      totalRef += count;
    }

    const precision = totalHyp > 0 ? matches / totalHyp : 0;
    const recall = totalRef > 0 ? matches / totalRef : 0;

    if (precision + recall > 0) {
      const f = ((1 + betaSq) * precision * recall) / (betaSq * precision + recall);
      totalF += f;
    }
  }

  if (validOrders === 0) return 0;
  return Number(((totalF / validOrders) * 100).toFixed(1));
}

export function evaluateTranslationSample(
  hypothesis: string,
  sample: Pick<
    TranslationBenchmarkSample,
    | 'id'
    | 'sourceText'
    | 'referenceTranslation'
    | 'referenceTranslations'
    | 'requiredTerms'
    | 'forbiddenCalques'
    | 'mustPreserveTags'
    | 'maxHudLengthRatio'
  > & { sourceLang?: string; targetLang?: string },
  engineId = 'custom'
): TranslationSampleEvaluation {
  const cleanHyp = hypothesis.trim();
  const stubCheck = detectStubOrEchoTranslation(
    cleanHyp,
    sample.sourceText,
    sample.sourceLang || 'en',
    sample.targetLang || 'pl'
  );
  if (stubCheck.isStubOrEcho) {
    return {
      sampleId: sample.id,
      engineId,
      outputText: cleanHyp,
      chrfScore: 0,
      matchedReference: sample.referenceTranslation,
      termHitRatePct: 0,
      tagPreservationPct: 0,
      placeholderPreservationPct: 0,
      missingPlaceholders: [],
      lengthRatio: 0,
      hudFitScore: 0,
      chattyPenalty: 0,
      untranslatedPenalty: 100,
      cjkLeakPct: 0,
      hasChattyPreamble: false,
      isStubOrEcho: true,
      stubReason: stubCheck.detail || stubCheck.reason || 'Stub lub echo źródła',
      polarityMismatch: false,
      compositeScore: 0,
    };
  }

  const refs = [
    sample.referenceTranslation,
    ...(sample.referenceTranslations ?? []),
  ].filter((r) => Boolean(r && r.trim()));

  let chrfScore = 0;
  let matchedReference = sample.referenceTranslation;
  for (const ref of refs) {
    const score = computeChrfScore(cleanHyp, ref);
    if (score >= chrfScore) {
      chrfScore = score;
      matchedReference = ref;
    }
  }

  const penalties = assessTranslationPenalties(
    cleanHyp,
    sample.sourceText,
    sample.sourceLang || 'en',
    sample.targetLang || 'pl'
  );

  let termHits = 0;
  if (sample.requiredTerms.length === 0) {
    termHits = 1;
  } else {
    for (const term of sample.requiredTerms) {
      if (matchesTermBoundary(cleanHyp, term)) {
        termHits++;
      }
    }
  }
  const termHitRatePct =
    sample.requiredTerms.length > 0
      ? Number(((termHits / sample.requiredTerms.length) * 100).toFixed(1))
      : 100;

  let calquePenalty = 0;
  if (sample.forbiddenCalques) {
    for (const bad of sample.forbiddenCalques) {
      if (bad && matchesTermBoundary(cleanHyp, bad)) {
        calquePenalty += 18;
      }
    }
  }

  const polarityCheck = detectPolarityMismatch(
    sample.sourceText,
    cleanHyp,
    sample.sourceLang || 'en'
  );
  const polarityPenalty = polarityCheck.mismatch ? 24 : 0;

  const tags = sample.mustPreserveTags ?? [];
  let preservedTags = 0;
  if (tags.length === 0) {
    preservedTags = 1;
  } else {
    for (const tag of tags) {
      if (cleanHyp.includes(tag)) preservedTags++;
    }
  }
  const tagPreservationPct =
    tags.length > 0 ? Number(((preservedTags / tags.length) * 100).toFixed(1)) : 100;

  const placeholderRes = computePlaceholderPreservation(sample.sourceText, cleanHyp);
  const placeholderPenalty =
    placeholderRes.totalTokens > 0
      ? Math.min(15, placeholderRes.missingTokens.length * 6)
      : 0;

  const effectiveFormattingPct =
    tags.length > 0 && placeholderRes.totalTokens > 0
      ? Math.round((tagPreservationPct + placeholderRes.preservationPct) / 2)
      : tags.length > 0
        ? tagPreservationPct
        : placeholderRes.totalTokens > 0
          ? placeholderRes.preservationPct
          : 100;

  const srcLen = Math.max(1, sample.sourceText.trim().length);
  const hypLen = Math.max(1, cleanHyp.length);
  const lengthRatio = Number((hypLen / srcLen).toFixed(2));
  const maxAllowed = sample.maxHudLengthRatio || 1.35;

  let hudFitScore = 100;
  if (lengthRatio > maxAllowed) {
    const excess = lengthRatio - maxAllowed;
    hudFitScore = Math.max(20, Math.round(100 - excess * 85));
  }

  const rawComposite =
    chrfScore * 0.42 +
    termHitRatePct * 0.30 +
    hudFitScore * 0.16 +
    effectiveFormattingPct * 0.12 -
    calquePenalty -
    placeholderPenalty -
    polarityPenalty -
    penalties.chattyPenalty -
    penalties.untranslatedPenalty;

  return {
    sampleId: sample.id,
    engineId,
    outputText: cleanHyp,
    chrfScore,
    matchedReference,
    termHitRatePct,
    tagPreservationPct: effectiveFormattingPct,
    placeholderPreservationPct: placeholderRes.preservationPct,
    missingPlaceholders: placeholderRes.missingTokens,
    lengthRatio,
    hudFitScore,
    chattyPenalty: penalties.chattyPenalty,
    untranslatedPenalty: penalties.untranslatedPenalty,
    cjkLeakPct: penalties.cjkLeakPct,
    hasChattyPreamble: penalties.hasChattyPreamble || penalties.hasMarkdownFence,
    isStubOrEcho: false,
    polarityMismatch: polarityCheck.mismatch,
    polarityDetail: polarityCheck.detail,
    compositeScore: Math.max(0, Math.min(100, Number(rawComposite.toFixed(1)))),
  };
}

// ---------------------------------------------------------------------------
// 3. Use-Case Catalog (10 Core Scenarios)
// ---------------------------------------------------------------------------

export const BENCHMARK_USE_CASES: BenchmarkUseCaseMeta[] = [
  {
    id: 'inplace_game_hud',
    titleKey: 'benchmarks.useCases.inplace_game_hud.title',
    defaultTitle: 'Gry i Nakładka In-Place HUD (Na Żywo)',
    descriptionKey: 'benchmarks.useCases.inplace_game_hud.desc',
    defaultDescription:
      'Natychmiastowe wymazywanie oryginalnych napisów w grach (Onion-Peel Inpainting) i nakładanie tłumaczenia dokładnie w miejscu oryginału bez wychodzenia poza ramki przycisków.',
    iconName: 'Gamepad2',
    recommendedOcrIds: ['windows_ocr', 'pp_ocrv6', 'rapid_ocr'],
    recommendedTranslatorIds: ['GoogleFree', 'DeepL', 'CustomLLM'],
    keyMetrics: ['Ghosting < 2%', 'IoU Ramek', 'Opóźnienie ms', 'Zwięzłość HUD'],
  },
  {
    id: 'manga_ja',
    titleKey: 'benchmarks.useCases.manga_ja.title',
    defaultTitle: 'Manga, Anime i Visual Novels (Japoński)',
    descriptionKey: 'benchmarks.useCases.manga_ja.desc',
    defaultDescription:
      'Rozpoznawanie tekstu w pionowych i okrągłych dymkach komiksowych na rastrze (screentone) oraz przekład z zachowaniem form grzecznościowych (keigo), slangu i onomatopei.',
    iconName: 'BookOpen',
    recommendedOcrIds: ['pp_doclayout', 'pp_ocrv6', 'windows_ocr'],
    recommendedTranslatorIds: ['GoogleFree', 'DeepL', 'CustomLLM'],
    keyMetrics: ['Wsparcie CJK', 'Detekcja Dymków', 'Kontekst i Keigo', 'Czysty Raster'],
  },
  {
    id: 'manhua_zh',
    titleKey: 'benchmarks.useCases.manhua_zh.title',
    defaultTitle: 'Manhua, Donghua i Xianxia / Wuxia (Chiński)',
    descriptionKey: 'benchmarks.useCases.manhua_zh.desc',
    defaultDescription:
      'Specjalistyczna terminologia kultywacji (Qi, Dantian, Nascent Soul, sekty), 4-znakowe idiomy (chengyu) oraz gęste czcionki chińskie uproszczone i tradycyjne.',
    iconName: 'Sparkles',
    recommendedOcrIds: ['pp_ocrv6', 'rapid_ocr', 'windows_ocr'],
    recommendedTranslatorIds: ['GoogleFree', 'DeepL', 'CustomLLM'],
    keyMetrics: ['Terminologia Xianxia', 'Idiomy Chengyu', 'OCR Hanzi', 'Zachowanie Pojęć'],
  },
  {
    id: 'manhwa_ko',
    titleKey: 'benchmarks.useCases.manhwa_ko.title',
    defaultTitle: 'Manhwa i Webtoony (Koreański)',
    descriptionKey: 'benchmarks.useCases.manhwa_ko.desc',
    defaultDescription:
      'Długie pionowe paski Webtoon z dużymi odstępami, okienka systemowe z gier typu „Tower / Hunter” oraz naturalny koreański dialog potoczny.',
    iconName: 'Smartphone',
    recommendedOcrIds: ['pp_ocrv6', 'windows_ocr', 'rapid_ocr'],
    recommendedTranslatorIds: ['GoogleFree', 'DeepL', 'CustomLLM'],
    keyMetrics: ['Koreański Hangul', 'System Windows RPG', 'Slang Webtoon', 'Brak Przebijania'],
  },
  {
    id: 'dark_ui_buttons',
    titleKey: 'benchmarks.useCases.dark_ui_buttons.title',
    defaultTitle: 'Ciemne Interfejsy, Przyciski i Małe Czcionki',
    descriptionKey: 'benchmarks.useCases.dark_ui_buttons.desc',
    defaultDescription:
      'Aplikacje desktopowe, IDE i strony SaaS w trybie ciemnym: pigułki z ikonami (Q Search, Filter ▼), cienkie ramki 1px oraz wyśrodkowane kolumny menu.',
    iconName: 'Monitor',
    recommendedOcrIds: ['windows_ocr', 'pp_ocrv6', 'rapid_ocr'],
    recommendedTranslatorIds: ['GoogleFree', 'DeepL', 'CustomLLM'],
    keyMetrics: ['Detekcja Safe-Bounds', 'Separacja Ikon UI', 'Wyrównanie Center/Left', 'Małe 10px'],
  },
  {
    id: 'ghosting_3d_shadows',
    titleKey: 'benchmarks.useCases.ghosting_3d_shadows.title',
    defaultTitle: 'Tekst 3D z Cieniem i Brak Przebijania Oryginału',
    descriptionKey: 'benchmarks.useCases.ghosting_3d_shadows.desc',
    defaultDescription:
      'Duże nagłówki i tytuły z ciemnym cieniem rzucanym na tekstury, gradienty i tła z gier — testuje pełne zakrycie starych liter i cieni, gdy tłumaczenie jest krótsze.',
    iconName: 'Layers',
    recommendedOcrIds: ['pp_ocrv6', 'rapid_ocr', 'windows_ocr'],
    recommendedTranslatorIds: ['GoogleFree', 'DeepL', 'CustomLLM'],
    keyMetrics: ['0% Przebijania Cieni', 'Maska Per-Letter', 'Rekonstrukcja Skali', 'Kontrast Cienia'],
  },
  {
    id: 'subtitles_srt_ass',
    titleKey: 'benchmarks.useCases.subtitles_srt_ass.title',
    defaultTitle: 'Napisy Filmowe SRT / ASS (Paczki i Style)',
    descriptionKey: 'benchmarks.useCases.subtitles_srt_ass.desc',
    defaultDescription:
      'Tłumaczenie wieloliniowych napisów filmowych z zachowaniem znaczników pozycjonowania {\\an8}, kolorów ASS, numeracji paczek i limitu znaków w linii.',
    iconName: 'Subtitles',
    recommendedOcrIds: ['windows_ocr', 'pp_ocrv6', 'rapid_ocr'],
    recommendedTranslatorIds: ['GoogleFree', 'DeepL', 'CustomLLM'],
    keyMetrics: ['100% Tagów ASS', 'Naturalne Dialogi', 'Limit Znaków Linii', 'Spójność Paczek'],
  },
  {
    id: 'rpg_items_tech',
    titleKey: 'benchmarks.useCases.rpg_items_tech.title',
    defaultTitle: 'Ekwipunek RPG, Statystyki i Dokumentacja IT',
    descriptionKey: 'benchmarks.useCases.rpg_items_tech.desc',
    defaultDescription:
      'Karty przedmiotów z wielokolorowymi statystykami (+45% Crit), drzewka umiejętności, logi konsoli oraz dokumentacja programistyczna z kodem.',
    iconName: 'Cpu',
    recommendedOcrIds: ['pp_ocrv6', 'windows_ocr', 'rapid_ocr'],
    recommendedTranslatorIds: ['GoogleFree', 'DeepL', 'CustomLLM'],
    keyMetrics: ['Wiersze Key-Value', 'Kolory Akcentów', 'Terminologia Tech/MMO', 'Brak Łączenia Kodu'],
  },
  {
    id: 'offline_privacy',
    titleKey: 'benchmarks.useCases.offline_privacy.title',
    defaultTitle: '100% Offline i Pełna Prywatność (Lokalne .DLL / ONNX)',
    descriptionKey: 'benchmarks.useCases.offline_privacy.desc',
    defaultDescription:
      'Przetwarzanie poufnych dokumentów, ekranów firmowych i gier całkowicie lokalnie na CPU/GPU użytkownika — przetestuj lokalne silniki ONNX/WinRT bezpośrednio na swoim komputerze.',
    iconName: 'Lock',
    recommendedOcrIds: ['pp_ocrv6', 'windows_ocr', 'rapid_ocr', 'mirage_ocr'],
    recommendedTranslatorIds: ['opus_mt', 'CustomLLM'],
    keyMetrics: ['0 B Wysłanych w Sieć', 'Niskie Zużycie RAM', 'Lokalny ONNX/WinRT', 'Test na Twoim PC'],
  },
  {
    id: 'nordic_arabic_slavic',
    titleKey: 'benchmarks.useCases.nordic_arabic_slavic.title',
    defaultTitle: 'Języki Regionalne: Cyrylica, Arabski RTL i Nordyckie',
    descriptionKey: 'benchmarks.useCases.nordic_arabic_slavic.desc',
    defaultDescription:
      'Przekład z języka rosyjskiego/ukraińskiego (Cyrylica), arabskiego (RTL) oraz języków ugrofińskich i bałtyckich (FI, ET, LV, LT).',
    iconName: 'Globe',
    recommendedOcrIds: ['pp_ocrv6', 'windows_ocr', 'rapid_ocr'],
    recommendedTranslatorIds: ['GoogleFree', 'DeepL', 'CustomLLM'],
    keyMetrics: ['Morfologia Słowiańska', 'Układ RTL Arabski', 'Precyzja Regionalna', 'Wierność Fleksji'],
  },
];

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

// ---------------------------------------------------------------------------
// 4. Multi-Domain Translation Corpus (Exact Prompts Tested Live)
// ---------------------------------------------------------------------------

const BASE_CORPUS_DEFINITIONS: Omit<TranslationBenchmarkSample, 'engineOutputs'>[] = [
  // --- 1. In-Place Game HUD (3 samples) ---
  {
    id: 'smp_hud_wishlist',
    rawSampleKey: 'sample_hud_button',
    domain: 'inplace_game_hud',
    domainLabel: 'Gry HUD & Menu (1/3)',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: 'WISHLIST ON STEAM',
    referenceTranslation: 'LISTA ŻYCZEŃ NA STEAM',
    referenceTranslations: ['DODAJ DO LISTY ŻYCZEŃ NA STEAM'],
    requiredTerms: ['lista życzeń|listy życzeń'],
    forbiddenCalques: ['na parze', 'żelań'],
    maxHudLengthRatio: 1.35,
  },
  {
    id: 'smp_hud_stealth_prompt',
    rawSampleKey: 'sample_hud_stealth_prompt',
    domain: 'inplace_game_hud',
    domainLabel: 'Gry HUD & Menu (2/3)',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: 'HOLD [SHIFT] TO SPRINT • PRESS [E] TO ASSASSINATE',
    referenceTranslation: 'PRZYTRZYMAJ [SHIFT], ABY BIEC • NACIŚNIJ [E], ABY ZLIKWIDOWAĆ',
    referenceTranslations: [
      'PRZYTRZYMAJ [SHIFT], BY SPRINTować • WCIŚNIJ [E], BY ZLIKWIDOWAĆ',
      'PRZYTRZYMAJ [SHIFT], ABY SPRINTować • NACIŚNIJ [E], ABY DOKONAĆ ZAMACHU',
    ],
    requiredTerms: ['przytrzymaj', 'shift', 'naciśnij|wciśnij', 'zamordować|zlikwidować|zabić|dokonać zamachu'],
    mustPreserveTags: ['[SHIFT]', '[E]'],
    maxHudLengthRatio: 1.4,
  },
  {
    id: 'smp_hud_boss_warning',
    rawSampleKey: 'sample_hud_boss_warning',
    domain: 'inplace_game_hud',
    domainLabel: 'Gry HUD & Menu (3/3)',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: 'WARNING: CORE MELTDOWN IN 30 SECONDS — EVACUATE IMMEDIATELY',
    referenceTranslation: 'OSTRZEŻENIE: STOPIENIE RDZENIA ZA 30 SEKUND — NATYCHMIAST EWAKUUJ SIĘ',
    referenceTranslations: [
      'UWAGA: STOPIONY RDZEŃ ZA 30 SEKUND — NATYCHMIASTOWA EWAKUACJA',
      'OSTRZEŻENIE: PRZEGRZANIE RDZENIA ZA 30 SEKUND — NATYCHMIAST SIĘ EWAKUUJ',
    ],
    requiredTerms: ['ostrzeżenie|uwaga', 'rdzenia', '30 sekund', 'ewakuuj|ewakuować'],
    maxHudLengthRatio: 1.35,
  },

  // --- 2. Dark UI, Buttons & Settings (3 samples: EN + DE) ---
  {
    id: 'smp_hud_keybindings',
    rawSampleKey: 'sample_dark_ui_action',
    domain: 'dark_ui_buttons',
    domainLabel: 'Ciemne UI & Przyciski (1/3)',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: 'Restore Default Keybindings',
    referenceTranslation: 'Przywróć domyślne skróty klawiszowe',
    referenceTranslations: ['Przywróć domyślne przypisania klawiszy'],
    requiredTerms: ['przywróć|przywrócenie', 'domyślne', 'skróty|przypisania|powiązania'],
    forbiddenCalques: ['przyłączanie kluczy'],
    maxHudLengthRatio: 1.4,
  },
  {
    id: 'smp_dark_ui_vsync',
    rawSampleKey: 'sample_dark_ui_vsync',
    domain: 'dark_ui_buttons',
    domainLabel: 'Ciemne UI & Przyciski (2/3)',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: 'Enable Hardware V-Sync & Triple Buffering (Requires Restart)',
    referenceTranslation: 'Włącz sprzętową synchronizację pionową V-Sync i potrójne buforowanie (wymaga restartu)',
    referenceTranslations: ['Włącz sprzętowy V-Sync i potrójne buforowanie (wymaga ponownego uruchomienia)'],
    requiredTerms: ['włącz', 'v-sync', 'potrójne buforowanie', 'wymaga'],
    maxHudLengthRatio: 1.5,
  },
  {
    id: 'smp_dark_ui_de_tooltip',
    rawSampleKey: 'sample_dark_ui_de_tooltip',
    domain: 'dark_ui_buttons',
    domainLabel: 'Ciemne UI & Przyciski (3/3 DE)',
    sourceLang: 'de',
    targetLang: 'pl',
    sourceText: 'Änderungen speichern und Sitzung im Hintergrund fortsetzen',
    referenceTranslation: 'Zapisz zmiany i kontynuuj sesję w tle',
    referenceTranslations: ['Zachowaj zmiany i kontynuuj sesję w tle'],
    requiredTerms: ['zapisz|zapisać', 'zmiany', 'sesję', 'w tle'],
    maxHudLengthRatio: 1.15,
  },

  // --- 3. Manga, Anime & Visual Novels (3 samples: JA) ---
  {
    id: 'smp_manga_keigo',
    rawSampleKey: 'sample_manga_ja',
    domain: 'manga_ja',
    domainLabel: 'Manga & Anime JA (1/3)',
    sourceLang: 'ja',
    targetLang: 'pl',
    sourceText: '先輩、そんな無茶な戦い方をしたら命が持ちませんよ！',
    referenceTranslation: 'Senpai, jeśli będziesz walczyć w tak lekkomyślny sposób, nie przeżyjesz!',
    referenceTranslations: ['Senpai, jak będziesz tak nierozważnie walczyć, stracisz życie!'],
    requiredTerms: ['senpai|seniorze', 'lekkomyśln|nierozsądn|bezmyśln|nierozważn|tak walcz', 'przeżyjesz|życie|przetrwa'],
    maxHudLengthRatio: 3.1,
  },
  {
    id: 'smp_manga_tsundere_ja',
    rawSampleKey: 'sample_manga_tsundere_ja',
    domain: 'manga_ja',
    domainLabel: 'Manga & Anime JA (2/3)',
    sourceLang: 'ja',
    targetLang: 'pl',
    sourceText: 'べ、別にあんたのために作ったんじゃないんだからね！勘違いしないでよね！',
    referenceTranslation: 'W-wcale nie zrobiłam tego dla ciebie! Tylko sobie nie pomyśl czegoś głupiego!',
    requiredTerms: ['dla ciebie', 'nie zrozum mnie źle|nie pomyśl|nie wyobrażaj|nie myl'],
    maxHudLengthRatio: 3.0,
  },
  {
    id: 'smp_vn_lore_ja',
    rawSampleKey: 'sample_vn_lore_ja',
    domain: 'manga_ja',
    domainLabel: 'Visual Novel JA (3/3)',
    sourceLang: 'ja',
    targetLang: 'pl',
    sourceText: '千年前に封印されたはずの『深淵の魔王』が、なぜ今になって復活したというのだ…！？',
    referenceTranslation: 'Dlaczego „Władca Demonów Otchłani”, który miał zostać zapieczętowany tysiąc lat temu, odrodził się właśnie teraz…!?',
    requiredTerms: ['tysiąc lat', 'zapieczętowan', 'otchłani|głębin', 'władca demonów|król demonów', 'odrodził|zmartwychwstał|powrócił'],
    maxHudLengthRatio: 3.3,
  },

  // --- 4. Manhua, Donghua & Xianxia/Wuxia (3 samples: ZH) ---
  {
    id: 'smp_xianxia_dantian',
    rawSampleKey: 'sample_manhua_zh',
    domain: 'manhua_zh',
    domainLabel: 'Manhua & Xianxia ZH (1/3)',
    sourceLang: 'zh',
    targetLang: 'pl',
    sourceText: '他竟然在天劫之中凝聚了元婴，真气充盈整个丹田！',
    referenceTranslation:
      'Właściwie skondensował swoją Rodzącą się Duszę podczas Niebiańskiego Ucisku, a jego prawdziwa energia wypełniła całego Dantiana!',
    requiredTerms: ['dantian|dan tian|centrum energetyczne', 'qi|energ', 'niebiańsk', 'dusz|nascent soul'],
    forbiddenCalques: ['dziecko juana', 'prawdziwy gaz', 'jamę brzuszną'],
    maxHudLengthRatio: 5.2,
  },
  {
    id: 'smp_manhua_sect_zh',
    rawSampleKey: 'sample_manhua_sect_zh',
    domain: 'manhua_zh',
    domainLabel: 'Manhua & Xianxia ZH (2/3)',
    sourceLang: 'zh',
    targetLang: 'pl',
    sourceText: '区区筑基期蝼蚁，也敢在本座面前放肆？找死！',
    referenceTranslation: 'Zwykła mrówka na etapie Budowania Fundamentów śmie być tak zuchwała przede mną? Szukasz śmierci!',
    requiredTerms: ['mrówk', 'fundament', 'śmierci|zginąć'],
    maxHudLengthRatio: 5.5,
  },
  {
    id: 'smp_manhua_alchemy_zh',
    rawSampleKey: 'sample_manhua_alchemy_zh',
    domain: 'manhua_zh',
    domainLabel: 'Manhua & Xianxia ZH (3/3)',
    sourceLang: 'zh',
    targetLang: 'pl',
    sourceText: '这枚九转金丹蕴含着一丝天道法则，足以让半步化神突破瓶颈。',
    referenceTranslation:
      'Ta Złota Pigułka Dziewięciu Obrotów zawiera ślad Prawa Niebiańskiego Dao, wystarczający, by przełamać wąskie gardło.',
    requiredTerms: ['złot', 'pigułk|eliksir|rdzeń', 'niebiańsk|dao', 'wąskie gardło|barierę|przełamać'],
    maxHudLengthRatio: 5.2,
  },

  // --- 5. Manhwa & Webtoons (3 samples: KO) ---
  {
    id: 'smp_manhwa_hunter',
    rawSampleKey: 'sample_manhwa_ko',
    domain: 'manhwa_ko',
    domainLabel: 'Manhwa & Webtoon KO (1/3)',
    sourceLang: 'ko',
    targetLang: 'pl',
    sourceText: '[시스템 알림: S급 던전 보스를 처치하여 그림자 군주의 스킬을 획득했습니다.]',
    referenceTranslation:
      '[Powiadomienie systemowe: Zdobyłeś umiejętność Władcy Cieni pokonując bossa lochów klasy S.]',
    requiredTerms: ['powiadomienie|alarm', 'klasy s|rangi s', 'loch|podziemi', 'władcy cieni|pana cieni|monarchy cienia'],
    mustPreserveTags: ['[', ']'],
    maxHudLengthRatio: 2.5,
  },
  {
    id: 'smp_manhwa_regression_ko',
    rawSampleKey: 'sample_manhwa_regression_ko',
    domain: 'manhwa_ko',
    domainLabel: 'Manhwa & Webtoon KO (2/3)',
    sourceLang: 'ko',
    targetLang: 'pl',
    sourceText: '회귀 전에는 몰랐지만, 이 유물은 헌터 협회장이 숨겨둔 SSS급 신화 아이템이다.',
    referenceTranslation:
      'Przed regresją o tym nie wiedziałem, ale ten relikt to mityczny przedmiot klasy SSS ukryty przez prezesa Stowarzyszenia Łowców.',
    requiredTerms: ['regresj|powrotem', 'relikt|artefakt', 'łowców|hunter', 'sss', 'mityczn'],
    maxHudLengthRatio: 2.8,
  },
  {
    id: 'smp_manhwa_murim_ko',
    rawSampleKey: 'sample_manhwa_murim_ko',
    domain: 'manhwa_ko',
    domainLabel: 'Manhwa Murim KO (3/3)',
    sourceLang: 'ko',
    targetLang: 'pl',
    sourceText: '천마신교의 소교주가 왜 이런 변방의 객잔에 나타난 거지?',
    referenceTranslation: 'Dlaczego Młody Przywódca Kultu Niebiańskiego Demona pojawił się w tak odległej gospodzie na pograniczu?',
    requiredTerms: ['dlaczego', 'niebiańsk|demon', 'gospod|karczm|zajeździe', 'pojawił'],
    maxHudLengthRatio: 3.0,
  },

  // --- 6. RPG Items, Stats & IT Docs (3 samples: EN) ---
  {
    id: 'smp_rpg_item_crit',
    rawSampleKey: 'sample_rpg_tooltip',
    domain: 'rpg_items_tech',
    domainLabel: 'Ekwipunek RPG & IT (1/3)',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: 'Equip: Critical strikes with Frost spells shatter frozen targets for 45% bonus damage.',
    referenceTranslation:
      'Wyposażenie: Trafienia krytyczne zaklęciami Mrozu rozbijają zamrożone cele, zadając 45% dodatkowych obrażeń.',
    requiredTerms: ['krytyczne', 'mroz|lod|frost', 'zamrożone|zamarznięte', '45%', 'obrażeń|szkody'],
    forbiddenCalques: ['krytyczne strajki', 'uszkodzeń bonusowych'],
    maxHudLengthRatio: 1.35,
  },
  {
    id: 'smp_rpg_set_bonus',
    rawSampleKey: 'sample_rpg_set_bonus',
    domain: 'rpg_items_tech',
    domainLabel: 'Ekwipunek RPG & IT (2/3)',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: '(4) Set Bonus: Casting Bloodlust increases Attack Speed by 25% and reduces Cooldowns by 12 sec.',
    referenceTranslation:
      '(4) Premia za zestaw: Rzucenie Żądzy Krwi zwiększa szybkość ataku o 25% i skraca czas odnowienia o 12 sek.',
    requiredTerms: ['(4)', 'zestaw', 'szybkość ataku|prędkość ataku', '25%', '12'],
    mustPreserveTags: ['(4)', '25%'],
    maxHudLengthRatio: 1.35,
  },
  {
    id: 'smp_tech_cli_error',
    rawSampleKey: 'sample_tech_cli_error',
    domain: 'rpg_items_tech',
    domainLabel: 'Dokumentacja IT & Logi (3/3)',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: 'Fatal error: Unhandled promise rejection in worker thread #3 (ECONNREFUSED 127.0.0.1:5432).',
    referenceTranslation:
      'Błąd krytyczny: Nieobsłużone odrzucenie obietnicy w wątku roboczym #3 (ECONNREFUSED 127.0.0.1:5432).',
    requiredTerms: ['błąd', 'wątk', '#3', 'ECONNREFUSED', '127.0.0.1:5432'],
    mustPreserveTags: ['#3', 'ECONNREFUSED', '127.0.0.1:5432'],
    maxHudLengthRatio: 1.35,
  },

  // --- 7. Subtitles SRT / ASS & Cinema (3 samples: EN + FR) ---
  {
    id: 'smp_subtitles_ass_tags',
    rawSampleKey: 'sample_subtitles_ass',
    domain: 'subtitles_srt_ass',
    domainLabel: 'Napisy ASS/SRT (1/3)',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: "1. {\\an8}Cut the crap, Miller! We're walking straight into an ambush!",
    referenceTranslation: '1. {\\an8}Przestań gadać bzdury, Miller! Wchodzimy prosto w zasadzkę!',
    referenceTranslations: [
      '1. {\\an8}Dość tych bzdur, Miller! Wpadamy prosto w zasadzkę!',
      '1. {\\an8}Przestań pieprzyć, Miller! Idziemy prosto w zasadzkę!',
    ],
    requiredTerms: ['miller', 'zasadzkę'],
    forbiddenCalques: ['kamienicy'],
    mustPreserveTags: ['1.', '{\\an8}'],
    maxHudLengthRatio: 1.35,
  },
  {
    id: 'smp_subtitles_italics_ass',
    rawSampleKey: 'sample_subtitles_italics_ass',
    domain: 'subtitles_srt_ass',
    domainLabel: 'Napisy ASS/SRT (2/3)',
    sourceLang: 'en',
    targetLang: 'pl',
    sourceText: '2. {\\i1}Listen carefully—once the convoy crosses the border, radio silence is mandatory.{\\i0}',
    referenceTranslation:
      '2. {\\i1}Słuchaj uważnie — gdy konwój przekroczy granicę, cisza radiowa jest obowiązkowa.{\\i0}',
    requiredTerms: ['uważnie', 'konwój', 'granicę', 'cisza radiowa', 'obowiązkowa'],
    mustPreserveTags: ['2.', '{\\i1}', '{\\i0}'],
    maxHudLengthRatio: 1.35,
  },
  {
    id: 'smp_subtitles_fr_cinema',
    rawSampleKey: 'sample_subtitles_fr_cinema',
    domain: 'subtitles_srt_ass',
    domainLabel: 'Napisy Filmowe FR (3/3)',
    sourceLang: 'fr',
    targetLang: 'pl',
    sourceText: "3. {\\an2}Tu te fiches de moi ? Il n'y a aucune chance qu'on survive à cette tempête !",
    referenceTranslation: '3. {\\an2}Kpisz sobie ze mnie? Nie ma żadnych szans, żebyśmy przetrwali tę burzę!',
    requiredTerms: ['szans', 'przetrwa|przeżyj', 'burz|sztorm|nawałnic'],
    mustPreserveTags: ['3.', '{\\an2}'],
    maxHudLengthRatio: 1.35,
  },

  // --- 8. Regional Languages: Cyrillic RU/UK & Arabic RTL (3 samples) ---
  {
    id: 'smp_nordic_slavic',
    rawSampleKey: 'sample_regional_ru',
    domain: 'nordic_arabic_slavic',
    domainLabel: 'Cyrylica RU (1/3)',
    sourceLang: 'ru',
    targetLang: 'pl',
    sourceText: 'Внимание: выброс пси-энергии начнётся через две минуты. Ищите укрытие!',
    referenceTranslation:
      'Uwaga: emisja energii psi rozpocznie się za dwie minuty. Szukajcie schronienia!',
    requiredTerms: ['uwaga|ostrzeżenie', 'psi|psychiczn', 'dwie minuty|dwóch minut', 'schronieni|osłon|kryjcie'],
    maxHudLengthRatio: 1.35,
  },
  {
    id: 'smp_regional_uk',
    rawSampleKey: 'sample_regional_uk',
    domain: 'nordic_arabic_slavic',
    domainLabel: 'Ukraiński UK (2/3)',
    sourceLang: 'uk',
    targetLang: 'pl',
    sourceText: "Увага! Виявлено аномальну активність у секторі Прип'ять. Перевірте фільтри протигазів.",
    referenceTranslation:
      'Uwaga! Wykryto anomalną aktywność w sektorze Prypeć. Sprawdźcie filtry masek przeciwgazowych.',
    requiredTerms: ['uwaga', 'aktywność', 'prypeć|prypiat', 'filtr', 'przeciwgazow'],
    maxHudLengthRatio: 1.35,
  },
  {
    id: 'smp_regional_ar',
    rawSampleKey: 'sample_regional_ar',
    domain: 'nordic_arabic_slavic',
    domainLabel: 'Arabski RTL AR (3/3)',
    sourceLang: 'ar',
    targetLang: 'pl',
    sourceText: 'تحذير النظام: تم اكتشاف اختراق أمني في الخادم الرئيسي، يرجى تغيير كلمة المرور فوراً.',
    referenceTranslation:
      'Ostrzeżenie systemowe: Wykryto naruszenie bezpieczeństwa na głównym serwerze, prosimy o natychmiastową zmianę hasła.',
    requiredTerms: ['ostrzeżenie|alarm', 'bezpieczeństwa', 'serwer', 'hasł', 'natychmiast'],
    maxHudLengthRatio: 1.65,
  },
];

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

// ---------------------------------------------------------------------------
// 5. Visual Layout & Ghosting Benchmark Scenes (8 Ground-Truth Scenes)
// ---------------------------------------------------------------------------

export const VISUAL_BENCHMARK_SCENES: VisualBenchmarkScene[] = [
  {
    id: 'scene_game_main_menu',
    title: '1. Menu Główne Gry RPG (Przyciski Wyśrodkowane + Tytuł 3D z Cieniem)',
    categoryLabel: 'Gry & Cienie 3D',
    description:
      'Testuje najważniejszy przypadek dla In-Place HUD: duży tytuł z głębokim cieniem 3D oraz pionowy stos wyśrodkowanych przycisków, gdzie polskie tłumaczenie ma inną długość niż oryginał („WISHLIST ON STEAM STORE” -> „LISTA ŻYCZEŃ NA STEAM”). Sprawdza na podstawie realnego OCR, czy stare litery i cienie 3D nie wystają spod łatki inpaintingu.',
    width: 760,
    height: 420,
    backgroundKind: '3d_game_banner',
    primaryBgHex: '#161922',
    secondaryBgHex: '#232938',
    accentHex: '#f59e0b',
    blocks: [
      {
        id: 'blk_title_3d',
        sourceText: 'CHRONICLES OF AETHERIA',
        lang: 'en',
        tightBounds: { x: 145, y: 42, w: 470, h: 48 },
        safeBounds: { x: 70, y: 28, w: 620, h: 72 },
        fontSize: 42,
        isBold: true,
        lineCount: 1,
        blockKind: 'header',
        alignment: 'center',
        textColor: '#fef3c7',
        bgColor: '#1c2230',
        strokeColor: '#090b10',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 4, dy: 4, blur: 3 },
        translations: {
          GoogleFree: 'KRONIKI ETERII',
        },
      },
      {
        id: 'blk_btn_continue',
        sourceText: 'CONTINUE CAMPAIGN',
        lang: 'en',
        tightBounds: { x: 282, y: 142, w: 196, h: 24 },
        safeBounds: { x: 220, y: 132, w: 320, h: 44 },
        fontSize: 20,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#f8fafc',
        bgColor: '#262f42',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 1 },
        translations: {
          GoogleFree: 'KONTYNUUJ KAMPANIĘ',
        },
      },
      {
        id: 'blk_btn_wishlist',
        sourceText: 'WISHLIST ON STEAM STORE',
        lang: 'en',
        tightBounds: { x: 256, y: 204, w: 248, h: 24 },
        safeBounds: { x: 220, y: 194, w: 320, h: 44 },
        fontSize: 20,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#38bdf8',
        bgColor: '#262f42',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 1 },
        translations: {
          GoogleFree: 'LISTA ŻYCZEŃ NA STEAM',
        },
      },
      {
        id: 'blk_btn_settings',
        sourceText: 'GRAPHICS & AUDIO SETTINGS',
        lang: 'en',
        tightBounds: { x: 250, y: 266, w: 260, h: 24 },
        safeBounds: { x: 220, y: 256, w: 320, h: 44 },
        fontSize: 20,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#e2e8f0',
        bgColor: '#262f42',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 1 },
        translations: {
          GoogleFree: 'USTAWIENIA GRAFIKI I AUDIO',
        },
      },
      {
        id: 'blk_btn_exit',
        sourceText: 'EXIT TO DESKTOP',
        lang: 'en',
        tightBounds: { x: 298, y: 328, w: 164, h: 24 },
        safeBounds: { x: 220, y: 318, w: 320, h: 44 },
        fontSize: 20,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#fca5a5',
        bgColor: '#262f42',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 1 },
        translations: {
          GoogleFree: 'WYJDŹ NA PULPIT',
        },
      },
    ],
  },
  {
    id: 'scene_dark_saas_toolbar',
    title: '2. Ciemny Interfejs Aplikacji (Pigułki z Ikonami, Karty i Wąskie Przyciski)',
    categoryLabel: 'Ciemne UI & Przyciski',
    description:
      'Testuje ochronę ikon UI (np. lupka „Q Search”, strzałka „Filter ▼”) oraz zachowanie bezpiecznych granic (safe_bounds) wewnątrz ciemnych przycisków z obramowaniem 1px.',
    width: 760,
    height: 420,
    backgroundKind: 'dark_ui_cards',
    primaryBgHex: '#141413',
    secondaryBgHex: '#242422',
    accentHex: '#d97757',
    blocks: [
      {
        id: 'blk_pill_search',
        sourceText: 'Search plugins & models...',
        lang: 'en',
        tightBounds: { x: 64, y: 38, w: 198, h: 20 },
        safeBounds: { x: 58, y: 30, w: 235, h: 36 },
        fontSize: 15,
        isBold: false,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#a8a29e',
        bgColor: '#262624',
        translations: {
          GoogleFree: 'Wyszukaj wtyczki i modele...',
        },
      },
      {
        id: 'blk_pill_filter',
        sourceText: 'Filter: All Categories',
        lang: 'en',
        tightBounds: { x: 332, y: 38, w: 156, h: 20 },
        safeBounds: { x: 320, y: 30, w: 184, h: 36 },
        fontSize: 15,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#faf9f5',
        bgColor: '#2c2c2a',
        translations: {
          GoogleFree: 'Filtr: Wszystkie kategorie',
        },
      },
      {
        id: 'blk_btn_export',
        sourceText: 'Export Report',
        lang: 'en',
        tightBounds: { x: 562, y: 38, w: 112, h: 20 },
        safeBounds: { x: 538, y: 30, w: 160, h: 36 },
        fontSize: 15,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#ffffff',
        bgColor: '#d97757',
        translations: {
          GoogleFree: 'Eksportuj raport',
        },
      },
      {
        id: 'blk_card1_title',
        sourceText: 'Hardware Acceleration (CUDA / DirectML)',
        lang: 'en',
        tightBounds: { x: 58, y: 118, w: 305, h: 22 },
        safeBounds: { x: 48, y: 110, w: 660, h: 34 },
        fontSize: 18,
        isBold: true,
        lineCount: 1,
        blockKind: 'header',
        alignment: 'left',
        textColor: '#faf9f5',
        bgColor: '#222220',
        translations: {
          GoogleFree: 'Akceleracja sprzętowa (CUDA / DirectML)',
        },
      },
      {
        id: 'blk_card1_desc',
        sourceText:
          'Executes neural OCR and local ONNX translation models directly on your graphics card to keep latency below 50 milliseconds during fullscreen gameplay.',
        lang: 'en',
        tightBounds: { x: 58, y: 152, w: 610, h: 44 },
        safeBounds: { x: 48, y: 148, w: 660, h: 74 },
        fontSize: 15,
        isBold: false,
        lineCount: 2,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#d6d3cd',
        bgColor: '#222220',
        translations: {
          GoogleFree: 'Wykonuje neuronowe modele OCR i lokalne tłumaczenia ONNX bezpośrednio na karcie graficznej, aby utrzymać opóźnienie poniżej 50 milisekund podczas gry.',
        },
      },
      {
        id: 'blk_card2_title',
        sourceText: 'Per-Letter Stroke Inpainting',
        lang: 'en',
        tightBounds: { x: 58, y: 266, w: 236, h: 22 },
        safeBounds: { x: 48, y: 258, w: 660, h: 34 },
        fontSize: 18,
        isBold: true,
        lineCount: 1,
        blockKind: 'header',
        alignment: 'left',
        textColor: '#faf9f5',
        bgColor: '#222220',
        translations: {
          GoogleFree: 'Inpainting obrysu poszczególnych liter',
        },
      },
      {
        id: 'blk_card2_desc',
        sourceText:
          'Replaces only individual glyph pixels and drop-shadows with local background color while preserving transparent gaps between letters.',
        lang: 'en',
        tightBounds: { x: 58, y: 300, w: 590, h: 44 },
        safeBounds: { x: 48, y: 296, w: 660, h: 74 },
        fontSize: 15,
        isBold: false,
        lineCount: 2,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#d6d3cd',
        bgColor: '#222220',
        translations: {
          GoogleFree: 'Zastępuje tylko pojedyncze piksele glifów i cienie lokalnym kolorem tła, zachowując przezroczyste odstępy między literami.',
        },
      },
    ],
  },
  {
    id: 'scene_manga_bubbles',
    title: '3. Strona Mangi / Manhua (Dymki Komiksowe + Raster Screentone + Okrzyk SFX)',
    categoryLabel: 'Manga & Manhua',
    description:
      'Testuje dopasowanie wieloliniowego tekstu wewnątrz wąskich, wysokich dymków komiksowych oraz wymazywanie tekstu na kropkowanym rastrze (screentone) bez zostawiania białych plam.',
    width: 760,
    height: 420,
    backgroundKind: 'manga_screentone',
    primaryBgHex: '#e5e5e0',
    secondaryBgHex: '#ffffff',
    accentHex: '#ef4444',
    blocks: [
      {
        id: 'blk_bubble_left',
        sourceText: 'まさか…この霊圧は伝説の「虚空の剣聖」なのか！？',
        lang: 'ja',
        tightBounds: { x: 78, y: 74, w: 168, h: 132 },
        safeBounds: { x: 64, y: 56, w: 196, h: 168 },
        fontSize: 18,
        isBold: true,
        lineCount: 4,
        blockKind: 'paragraph',
        alignment: 'center',
        textColor: '#18181b',
        bgColor: '#ffffff',
        translations: {
          GoogleFree: 'Nie ma mowy... czy to duchowe ciśnienie jest legendarnym Świętym Miecza Pustki!?',
        },
      },
      {
        id: 'blk_sfx_center',
        sourceText: 'AWAKEN: CELESTIAL REALM!',
        lang: 'en',
        tightBounds: { x: 298, y: 54, w: 196, h: 52 },
        safeBounds: { x: 278, y: 42, w: 236, h: 74 },
        fontSize: 22,
        isBold: true,
        lineCount: 2,
        blockKind: 'header',
        alignment: 'center',
        textColor: '#dc2626',
        bgColor: '#f4f4f0',
        strokeColor: '#ffffff',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 3, dy: 3, blur: 1 },
        translations: {
          GoogleFree: 'OBUDŹ SIĘ: NIEBIAŃSKA KRAINA!',
        },
      },
      {
        id: 'blk_bubble_right',
        sourceText: '他的丹田已经彻底碎裂，居然还能在雷劫中强行突破筑基期！',
        lang: 'zh',
        tightBounds: { x: 526, y: 92, w: 174, h: 146 },
        safeBounds: { x: 510, y: 72, w: 206, h: 184 },
        fontSize: 18,
        isBold: false,
        lineCount: 4,
        blockKind: 'paragraph',
        alignment: 'center',
        textColor: '#18181b',
        bgColor: '#ffffff',
        translations: {
          GoogleFree: 'Jego dantian został całkowicie rozbity, ale nadal może przebić się przez etap budowania fundamentów w ucisku gromu!',
        },
      },
      {
        id: 'blk_narrator_box',
        sourceText: 'CHAPTER 142: THE FORBIDDEN TECHNIQUE OF THE NINE SUNS',
        lang: 'en',
        tightBounds: { x: 140, y: 326, w: 480, h: 26 },
        safeBounds: { x: 96, y: 312, w: 568, h: 52 },
        fontSize: 20,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#fef08a',
        bgColor: '#27272a',
        translations: {
          GoogleFree: 'ROZDZIAŁ 142: ZAKAZANA TECHNIKA DZIEWIĘCIU SŁOŃC',
        },
      },
    ],
  },
  {
    id: 'scene_rpg_item_tooltip',
    title: '4. Karta Przedmiotu RPG (Kolorowe Statystyki Key-Value + Opis Fabularny)',
    categoryLabel: 'RPG & Ekwipunek',
    description:
      'Testuje separację wierszy statystyk (aby nie zostały sklejone w jeden akapit przez group_lines_into_smart_blocks) oraz zachowanie złotych, zielonych i fioletowych kolorów tekstu.',
    width: 760,
    height: 420,
    backgroundKind: 'rpg_tooltip',
    primaryBgHex: '#0f1319',
    secondaryBgHex: '#181f2c',
    accentHex: '#a855f7',
    blocks: [
      {
        id: 'blk_item_name',
        sourceText: 'ASTRAL BLADE OF THE FALLEN VALKYRIE',
        lang: 'en',
        tightBounds: { x: 190, y: 38, w: 380, h: 28 },
        safeBounds: { x: 170, y: 30, w: 420, h: 42 },
        fontSize: 22,
        isBold: true,
        lineCount: 1,
        blockKind: 'header',
        alignment: 'center',
        textColor: '#c084fc',
        bgColor: '#181f2c',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 2 },
        translations: {
          GoogleFree: 'ASTRALNE OSTRZE UPADŁEJ WALKIRII',
        },
      },
      {
        id: 'blk_item_type',
        sourceText: 'Mythic Two-Handed Greatsword • Item Level 485',
        lang: 'en',
        tightBounds: { x: 190, y: 78, w: 340, h: 18 },
        safeBounds: { x: 170, y: 74, w: 420, h: 28 },
        fontSize: 14,
        isBold: false,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#fbbf24',
        bgColor: '#181f2c',
        translations: {
          GoogleFree: 'Mityczny dwuręczny wielki miecz • Poziom przedmiotu 485',
        },
      },
      {
        id: 'blk_stat_1',
        sourceText: 'Physical Damage: 1,240 - 1,680 (1.40 Attacks/sec)',
        lang: 'en',
        tightBounds: { x: 190, y: 122, w: 356, h: 20 },
        safeBounds: { x: 170, y: 118, w: 420, h: 28 },
        fontSize: 15,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#f8fafc',
        bgColor: '#181f2c',
        translations: {
          GoogleFree: 'Obrażenia fizyczne: 1240 - 1680 (1,40 ataków/s)',
        },
      },
      {
        id: 'blk_stat_2',
        sourceText: '+24.5% Critical Strike Chance against Frozen Targets',
        lang: 'en',
        tightBounds: { x: 190, y: 158, w: 374, h: 20 },
        safeBounds: { x: 170, y: 154, w: 420, h: 28 },
        fontSize: 15,
        isBold: false,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#4ade80',
        bgColor: '#181f2c',
        translations: {
          GoogleFree: '+24,5% szansy na trafienie krytyczne przeciwko zamrożonym celom',
        },
      },
      {
        id: 'blk_stat_3',
        sourceText: 'Equip: Landing a Killing Blow restores 18% Stamina and Mana.',
        lang: 'en',
        tightBounds: { x: 190, y: 196, w: 390, h: 38 },
        safeBounds: { x: 170, y: 192, w: 420, h: 52 },
        fontSize: 15,
        isBold: false,
        lineCount: 2,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#38bdf8',
        bgColor: '#181f2c',
        translations: {
          GoogleFree: 'Wyposażenie: Zadanie zabójczego ciosu przywraca 18% wytrzymałości i many.',
        },
      },
      {
        id: 'blk_lore',
        sourceText:
          '"Forged in the dying heart of a neutron star, its edge hums with the forgotten oaths of the celestial vanguard."',
        lang: 'en',
        tightBounds: { x: 190, y: 266, w: 386, h: 64 },
        safeBounds: { x: 170, y: 260, w: 420, h: 92 },
        fontSize: 14,
        isBold: false,
        lineCount: 3,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#fbbf24',
        bgColor: '#181f2c',
        translations: {
          GoogleFree: '„Wykute w umierającym sercu gwiazdy neutronowej, jego ostrze buczy zapomnianymi przysięgami niebiańskiej awangardy”.',
        },
      },
    ],
  },
  {
    id: 'scene_two_column_article',
    title: '5. Dokument Dwukolumnowy i Tabela (Ochrona Kolumn i Wyrównane Łamanie Linii)',
    categoryLabel: 'Układ Kolumnowy',
    description:
      'Testuje, czy OCR i solver układu zachowują szerokość wąskich kolumn tekstu (bez łączenia lewej kolumny z prawą w jedną długą linię!) oraz jak dynamiczne programowanie (breakLinesBalanced) łamie wiersze.',
    width: 760,
    height: 420,
    backgroundKind: 'two_column_doc',
    primaryBgHex: '#f6f4ed',
    secondaryBgHex: '#ffffff',
    accentHex: '#2563eb',
    blocks: [
      {
        id: 'blk_doc_header',
        sourceText: 'ARCHITECTURAL BENCHMARK: IN-PLACE LAYOUT SOLVER',
        lang: 'en',
        tightBounds: { x: 54, y: 36, w: 540, h: 28 },
        safeBounds: { x: 44, y: 28, w: 672, h: 44 },
        fontSize: 22,
        isBold: true,
        lineCount: 1,
        blockKind: 'header',
        alignment: 'left',
        textColor: '#1e293b',
        bgColor: '#ffffff',
        translations: {
          GoogleFree: 'BENCHMARK ARCHITEKTONICZNY: ROZWIĄZYWANIE UKŁADU W MIEJSCU',
        },
      },
      {
        id: 'blk_col_left',
        sourceText:
          'Multi-line paragraphs must strictly preserve the original reading column width so that translated sentences wrap into balanced lines instead of stretching across neighboring columns.',
        lang: 'en',
        tightBounds: { x: 54, y: 98, w: 304, h: 112 },
        safeBounds: { x: 48, y: 92, w: 318, h: 165 },
        fontSize: 15,
        isBold: false,
        lineCount: 5,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#334155',
        bgColor: '#ffffff',
        translations: {
          GoogleFree: 'Wielowierszowe akapity muszą ściśle zachowywać oryginalną szerokość kolumny do czytania, aby przetłumaczone zdania zawijały się w zrównoważone wiersze.',
        },
      },
      {
        id: 'blk_col_right',
        sourceText:
          'When vertical ray-casting detects a card border or adjacent text column within 120 pixels, compute_safe_bounds clamps horizontal expansion to guarantee zero visual collisions.',
        lang: 'en',
        tightBounds: { x: 402, y: 98, w: 304, h: 112 },
        safeBounds: { x: 394, y: 92, w: 318, h: 165 },
        fontSize: 15,
        isBold: false,
        lineCount: 5,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#334155',
        bgColor: '#ffffff',
        translations: {
          GoogleFree: 'Gdy pionowe śledzenie promieni wykryje obramowanie karty lub sąsiednią kolumnę tekstu w odległości 120 pikseli, funkcja bezpiecznych granic blokuje kolizje.',
        },
      },
      {
        id: 'blk_doc_footer',
        sourceText: 'Table 1.4 — Sub-pixel cap-height alignment reduces vertical baseline drift to 0px.',
        lang: 'en',
        tightBounds: { x: 54, y: 318, w: 620, h: 22 },
        safeBounds: { x: 48, y: 308, w: 664, h: 42 },
        fontSize: 15,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#1d4ed8',
        bgColor: '#eff6ff',
        translations: {
          GoogleFree: 'Tabela 1.4 — Wyrównanie wysokości wielkich liter zmniejsza pionowe przesunięcie linii bazowej do 0 pikseli.',
        },
      },
    ],
  },
  {
    id: 'scene_visual_novel_subtitles',
    title: '6. Visual Novel & Napisy w Grze (Półprzezroczysty HUD + Imię Postaci)',
    categoryLabel: 'Napisy & Dialogi',
    description:
      'Testuje dolne okno dialogowe na tle sceny 3D z wyodrębnioną tabliczką imienia postaci oraz dwuliniowym dialogiem z emocjonalną interpunkcją.',
    width: 760,
    height: 420,
    backgroundKind: 'visual_novel_hud',
    primaryBgHex: '#1e1b2e',
    secondaryBgHex: '#13111c',
    accentHex: '#ec4899',
    blocks: [
      {
        id: 'blk_vn_speaker',
        sourceText: 'Archmage Seraphina',
        lang: 'en',
        tightBounds: { x: 78, y: 242, w: 178, h: 24 },
        safeBounds: { x: 64, y: 234, w: 212, h: 38 },
        fontSize: 19,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#f472b6',
        bgColor: '#1f1930',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 1 },
        translations: {
          GoogleFree: 'Arcymag Serafina',
        },
      },
      {
        id: 'blk_vn_dialogue',
        sourceText:
          '"Wait! If you break the seal on the obsidian altar now, the entire citadel will collapse into the rift!"',
        lang: 'en',
        tightBounds: { x: 78, y: 296, w: 604, h: 54 },
        safeBounds: { x: 64, y: 288, w: 632, h: 86 },
        fontSize: 19,
        isBold: false,
        lineCount: 2,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#f8fafc',
        bgColor: '#151221',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 2 },
        translations: {
          GoogleFree: '„Czekaj! Jeśli teraz złamiesz pieczęć na obsydianowym ołtarzu, cała cytadela zapadnie się w szczelinę!”',
        },
      },
    ],
  },
  {
    id: 'scene_code_editor_docs',
    title: '7. Edytor Kodu i Konfiguracja YAML (Ochrona Numerów Linii i Wcięć)',
    categoryLabel: 'Kod & Dokumentacja IT',
    description:
      'Testuje reguły z layout_engine.rs: numery linii w marginesie (10, 11, 12) oraz klucze YAML zakończone dwukropkiem nigdy nie mogą zostać sklejone z komentarzami obok.',
    width: 760,
    height: 420,
    backgroundKind: 'code_editor',
    primaryBgHex: '#0d1117',
    secondaryBgHex: '#161b22',
    accentHex: '#58a6ff',
    blocks: [
      {
        id: 'blk_code_comment1',
        sourceText: '// Verify that per-letter stroke mask keeps hollow glyph centers transparent',
        lang: 'en',
        tightBounds: { x: 76, y: 58, w: 590, h: 20 },
        safeBounds: { x: 72, y: 52, w: 650, h: 32 },
        fontSize: 15,
        isBold: false,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#8b949e',
        bgColor: '#0d1117',
        translations: {
          GoogleFree: '// Sprawdź, czy maska obrysu na literę utrzymuje puste środki glifów przezroczyste',
        },
      },
      {
        id: 'blk_code_comment2',
        sourceText: '# Warning: Do not merge standalone YAML keys ending with a colon',
        lang: 'en',
        tightBounds: { x: 76, y: 154, w: 520, h: 20 },
        safeBounds: { x: 72, y: 148, w: 650, h: 32 },
        fontSize: 15,
        isBold: false,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#d29922',
        bgColor: '#0d1117',
        translations: {
          GoogleFree: '# Ostrzeżenie: Nie scalaj samodzielnych kluczy YAML kończących się dwukropkiem',
        },
      },
      {
        id: 'blk_code_status',
        sourceText: 'Build succeeded in 825ms — 0 warnings, 0 errors across 141 modules',
        lang: 'en',
        tightBounds: { x: 76, y: 274, w: 535, h: 22 },
        safeBounds: { x: 72, y: 266, w: 650, h: 36 },
        fontSize: 16,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#3fb950',
        bgColor: '#161b22',
        translations: {
          GoogleFree: 'Kompilacja powiodła się w 825 ms — 0 ostrzeżeń, 0 błędów w 141 modułach',
        },
      },
    ],
  },
  {
    id: 'scene_low_contrast_stress',
    title: '8. Stress-Test: Niski Kontrast, Gradient i Drobny Tekst (11px)',
    categoryLabel: 'Trudne Tła & Mały Tekst',
    description:
      'Ekstremalny test dla detekcji obrysu i OCR: jasnoszary tekst na mglistym gradiencie oraz drobne przypisy 11px. Weryfikuje, które silniki gubią litery lub zostawiają smugi tła.',
    width: 760,
    height: 420,
    backgroundKind: 'low_contrast_noisy',
    primaryBgHex: '#2b303a',
    secondaryBgHex: '#3c4352',
    accentHex: '#38bdf8',
    blocks: [
      {
        id: 'blk_stress_header',
        sourceText: 'LOW-CONTRAST ATMOSPHERIC FOG & GRADIENT OVERLAY',
        lang: 'en',
        tightBounds: { x: 112, y: 58, w: 536, h: 28 },
        safeBounds: { x: 76, y: 46, w: 608, h: 48 },
        fontSize: 22,
        isBold: true,
        lineCount: 1,
        blockKind: 'header',
        alignment: 'center',
        textColor: '#94a3b8',
        bgColor: '#333946',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 3, dy: 3, blur: 2 },
        translations: {
          GoogleFree: 'MGŁA ATMOSFERYCZNA O NISKIM KONTRAŚCIE I NAKŁADKA GRADIENTOWA',
        },
      },
      {
        id: 'blk_stress_body',
        sourceText:
          'Subtle gray typography over a textured slate gradient challenges traditional thresholding algorithms like Otsu binarization in Tesseract.',
        lang: 'en',
        tightBounds: { x: 112, y: 146, w: 536, h: 52 },
        safeBounds: { x: 96, y: 138, w: 568, h: 82 },
        fontSize: 16,
        isBold: false,
        lineCount: 2,
        blockKind: 'paragraph',
        alignment: 'left',
        textColor: '#cbd5e1',
        bgColor: '#353c4a',
        translations: {
          GoogleFree: 'Subtelna szara typografia na teksturowanym łupkowym gradiencie stanowi wyzwanie dla tradycyjnych algorytmów progowania, takich jak binaryzacja Otsu.',
        },
      },
      {
        id: 'blk_stress_micro',
        sourceText: 'Telemetry Diagnostics: Frame 14,920 • Exposure 0.42 EV • Shader Cache Warm (11px Micro Font)',
        lang: 'en',
        tightBounds: { x: 112, y: 284, w: 518, h: 15 },
        safeBounds: { x: 96, y: 276, w: 568, h: 30 },
        fontSize: 12,
        isBold: false,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#94a3b8',
        bgColor: '#2f3542',
        translations: {
          GoogleFree: 'Diagnostyka telemetrii: Klatka 14 920 • Ekspozycja 0,42 EV • Pamięć podręczna shaderów ciepła',
        },
      },
    ],
  },
  {
    id: 'scene_arpg_loot_drops',
    title: '9. Etykiety Łupów na Ziemi w ARPG i Skróty Klawiszowe ([E], [ALT])',
    categoryLabel: 'Gry HUD & Łupy ARPG',
    description:
      'Testuje gęsto ułożone pigułki przedmiotów leżących na ziemi w grach typu Diablo / Path of Exile. Wymaga zachowania znaczników klawiszy [E] i [ALT] oraz braku nachodzenia na siebie sąsiednich ramek.',
    width: 760,
    height: 420,
    backgroundKind: '3d_game_banner',
    primaryBgHex: '#12131a',
    secondaryBgHex: '#1e202b',
    accentHex: '#f97316',
    blocks: [
      {
        id: 'blk_loot_legendary',
        sourceText: 'LEGENDARY: FROSTBOURNE GREATSWORD [E]',
        lang: 'en',
        tightBounds: { x: 186, y: 68, w: 388, h: 24 },
        safeBounds: { x: 140, y: 56, w: 480, h: 46 },
        fontSize: 19,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#fb923c',
        bgColor: '#27170e',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 1 },
        translations: {
          GoogleFree: 'LEGENDARNY: WIELKI MIECZ MROŹNEGO RODU [E]',
        },
      },
      {
        id: 'blk_loot_mythic',
        sourceText: 'MYTHIC: AMULET OF THE FALLEN STAR',
        lang: 'en',
        tightBounds: { x: 204, y: 142, w: 352, h: 24 },
        safeBounds: { x: 150, y: 130, w: 460, h: 46 },
        fontSize: 19,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#c084fc',
        bgColor: '#221330',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 1 },
        translations: {
          GoogleFree: 'MITYCZNY: AMULET UPADŁEJ GWIAZDY',
        },
      },
      {
        id: 'blk_loot_gold',
        sourceText: '3,850 GOLD COINS',
        lang: 'en',
        tightBounds: { x: 292, y: 216, w: 176, h: 22 },
        safeBounds: { x: 240, y: 206, w: 280, h: 42 },
        fontSize: 18,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#fde047',
        bgColor: '#262312',
        translations: {
          GoogleFree: '3850 ZŁOTYCH MONET',
        },
      },
      {
        id: 'blk_loot_hint',
        sourceText: 'HOLD [ALT] TO COMPARE ITEM STATS',
        lang: 'en',
        tightBounds: { x: 224, y: 308, w: 312, h: 20 },
        safeBounds: { x: 170, y: 298, w: 420, h: 40 },
        fontSize: 16,
        isBold: false,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#94a3b8',
        bgColor: '#181b24',
        translations: {
          GoogleFree: 'PRZYTRZYMAJ [ALT], ABY PORÓWNAĆ STATYSTYKI',
        },
      },
    ],
  },
  {
    id: 'scene_manhwa_system_window',
    title: '10. Okno Systemowe Zadania z Manhwy / RPG (Przyciski Obok Siebie)',
    categoryLabel: 'Manhwa & Okna Systemowe',
    description:
      'Testuje niebieskie okno systemowe znane z Webtoonów (Solo Leveling / Omniscient Reader): wyśrodkowany nagłówek alarmu, treść misji z licznikiem (7/10) oraz dwa sąsiadujące przyciski wyboru [ACCEPT] / [DECLINE].',
    width: 760,
    height: 420,
    backgroundKind: 'rpg_tooltip',
    primaryBgHex: '#081426',
    secondaryBgHex: '#0d2240',
    accentHex: '#38bdf8',
    blocks: [
      {
        id: 'blk_sys_header',
        sourceText: 'URGENT QUEST: SURVIVAL OF THE WEAKEST',
        lang: 'en',
        tightBounds: { x: 162, y: 54, w: 436, h: 26 },
        safeBounds: { x: 96, y: 42, w: 568, h: 48 },
        fontSize: 21,
        isBold: true,
        lineCount: 1,
        blockKind: 'header',
        alignment: 'center',
        textColor: '#38bdf8',
        bgColor: '#0c1f3a',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 2 },
        translations: {
          GoogleFree: 'PILNE ZADANIE: PRZETRWANIE NAJSŁABSZYCH',
        },
      },
      {
        id: 'blk_sys_goal',
        sourceText: 'Objective: Defeat 10 Iron-Fanged Wolves in the Dungeon (7/10)',
        lang: 'en',
        tightBounds: { x: 118, y: 138, w: 524, h: 24 },
        safeBounds: { x: 86, y: 128, w: 588, h: 44 },
        fontSize: 18,
        isBold: true,
        lineCount: 1,
        blockKind: 'paragraph',
        alignment: 'center',
        textColor: '#f8fafc',
        bgColor: '#0b1b33',
        translations: {
          GoogleFree: 'Cel: Pokonaj 10 Wilków Żelaznego Kła w lochu (7/10)',
        },
      },
      {
        id: 'blk_sys_penalty',
        sourceText: 'Warning: Failure to complete the quest will trigger teleportation to the Penalty Zone.',
        lang: 'en',
        tightBounds: { x: 106, y: 204, w: 548, h: 46 },
        safeBounds: { x: 86, y: 196, w: 588, h: 68 },
        fontSize: 16,
        isBold: false,
        lineCount: 2,
        blockKind: 'paragraph',
        alignment: 'center',
        textColor: '#fca5a5',
        bgColor: '#0b1b33',
        translations: {
          GoogleFree: 'Ostrzeżenie: Nieukończenie zadania spowoduje teleportację do Strefy Karnej.',
        },
      },
      {
        id: 'blk_sys_accept',
        sourceText: 'ACCEPT QUEST',
        lang: 'en',
        tightBounds: { x: 192, y: 314, w: 146, h: 22 },
        safeBounds: { x: 156, y: 302, w: 218, h: 46 },
        fontSize: 18,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#4ade80',
        bgColor: '#0f2922',
        translations: {
          GoogleFree: 'PRZYJMIJ ZADANIE',
        },
      },
      {
        id: 'blk_sys_decline',
        sourceText: 'DECLINE',
        lang: 'en',
        tightBounds: { x: 454, y: 314, w: 88, h: 22 },
        safeBounds: { x: 396, y: 302, w: 204, h: 46 },
        fontSize: 18,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'center',
        textColor: '#f87171',
        bgColor: '#2d1418',
        translations: {
          GoogleFree: 'ODRZUĆ',
        },
      },
    ],
  },
  {
    id: 'scene_fps_tactical_hud',
    title: '11. Taktyczny HUD Strzelanki FPS (Komunikaty Radiowe i Cel Misji)',
    categoryLabel: 'Taktyczny HUD & FPS',
    description:
      'Testuje narożne widżety HUD w dynamicznych grach akcji: aktualny cel misji w lewym górnym rogu, komunikat radiowy dowództwa oraz status uzbrojenia i trybu ognia.',
    width: 760,
    height: 420,
    backgroundKind: 'low_contrast_noisy',
    primaryBgHex: '#141c18',
    secondaryBgHex: '#1f2d26',
    accentHex: '#10b981',
    blocks: [
      {
        id: 'blk_fps_objective',
        sourceText: 'CURRENT OBJECTIVE: SECURE THE EXTRACTION BEACON',
        lang: 'en',
        tightBounds: { x: 54, y: 46, w: 468, h: 22 },
        safeBounds: { x: 42, y: 36, w: 520, h: 42 },
        fontSize: 18,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#34d399',
        bgColor: '#11221c',
        hasDropShadow: true,
        shadowOffsetPx: { dx: 2, dy: 2, blur: 1 },
        translations: {
          GoogleFree: 'AKTUALNY CEL: ZABEZPIECZ NADAJNIK EWAKUACYJNY',
        },
      },
      {
        id: 'blk_fps_radio',
        sourceText: 'Overwatch HQ: Hostile armor spotted near the northern bridge — take cover!',
        lang: 'en',
        tightBounds: { x: 54, y: 128, w: 618, h: 24 },
        safeBounds: { x: 42, y: 118, w: 668, h: 44 },
        fontSize: 17,
        isBold: false,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#f8fafc',
        bgColor: '#182420',
        translations: {
          GoogleFree: 'Dowództwo: Wrogi sprzęt pancerny zauważony przy północnym moście — kryć się!',
        },
      },
      {
        id: 'blk_fps_ammo',
        sourceText: 'PULSE RIFLE MK-IV • 28 / 120 • BURST FIRE',
        lang: 'en',
        tightBounds: { x: 312, y: 332, w: 382, h: 22 },
        safeBounds: { x: 280, y: 322, w: 438, h: 42 },
        fontSize: 18,
        isBold: true,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'right',
        textColor: '#a7f3d0',
        bgColor: '#11221c',
        translations: {
          GoogleFree: 'KARABIN IMPULSOWY MK-IV • 28 / 120 • SERIA',
        },
      },
    ],
  },
  {
    id: 'scene_table_patch_notes',
    title: '12. Tabela Zmian Balansu Gry (Patch Notes & Wartości Liczbowe)',
    categoryLabel: 'Tabele & Patch Notes',
    description:
      'Testuje wyrównanie wierszy tabelarycznych i zachowanie wartości procentowych oraz strzałek zmian (+18%, 24s -> 18s) w opisach aktualizacji gier MMO/MOBA.',
    width: 760,
    height: 420,
    backgroundKind: 'dark_ui_cards',
    primaryBgHex: '#131620',
    secondaryBgHex: '#1c2030',
    accentHex: '#6366f1',
    blocks: [
      {
        id: 'blk_patch_header',
        sourceText: 'PATCH 2.4.0 — CLASS BALANCE ADJUSTMENTS',
        lang: 'en',
        tightBounds: { x: 58, y: 42, w: 442, h: 24 },
        safeBounds: { x: 48, y: 32, w: 660, h: 44 },
        fontSize: 20,
        isBold: true,
        lineCount: 1,
        blockKind: 'header',
        alignment: 'left',
        textColor: '#818cf8',
        bgColor: '#1a1e2e',
        translations: {
          GoogleFree: 'AKTUALIZACJA 2.4.0 — ZMIANY BALANSU KLAS',
        },
      },
      {
        id: 'blk_patch_row1',
        sourceText: 'Frost Mage: Glacial Spike base damage increased by 18%',
        lang: 'en',
        tightBounds: { x: 58, y: 118, w: 512, h: 22 },
        safeBounds: { x: 48, y: 108, w: 660, h: 42 },
        fontSize: 17,
        isBold: false,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#e2e8f0',
        bgColor: '#1e2436',
        translations: {
          GoogleFree: 'Mag Mrozu: Podstawowe obrażenia Lodowego Kolca zwiększone o 18%',
        },
      },
      {
        id: 'blk_patch_row2',
        sourceText: 'Shadow Rogue: Smoke Bomb cooldown reduced from 24 sec to 18 sec',
        lang: 'en',
        tightBounds: { x: 58, y: 194, w: 576, h: 22 },
        safeBounds: { x: 48, y: 184, w: 660, h: 42 },
        fontSize: 17,
        isBold: false,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#e2e8f0',
        bgColor: '#1e2436',
        translations: {
          GoogleFree: 'Łotr Cienia: Czas odnowienia Bomby Dymnej skrócony z 24 sek. do 18 sek.',
        },
      },
      {
        id: 'blk_patch_row3',
        sourceText: 'Paladin: Divine Aegis shield absorption scaling increased by 12%',
        lang: 'en',
        tightBounds: { x: 58, y: 270, w: 554, h: 22 },
        safeBounds: { x: 48, y: 260, w: 660, h: 42 },
        fontSize: 17,
        isBold: false,
        lineCount: 1,
        blockKind: 'single_line_widget',
        alignment: 'left',
        textColor: '#e2e8f0',
        bgColor: '#1e2436',
        translations: {
          GoogleFree: 'Paladyn: Skalowanie absorpcji tarczy Boskiej Egidy zwiększone o 12%',
        },
      },
    ],
  },
];

export const ALL_VISUAL_BENCHMARK_SCENES: VisualBenchmarkScene[] = [
  ...VISUAL_BENCHMARK_SCENES,
  ...(REAL_WORLD_BENCHMARK_SCENES as VisualBenchmarkScene[]),
  ...(EMPTY_FRAME_BENCHMARK_SCENES as VisualBenchmarkScene[]),
  ...(TATEGAKI_SFX_BENCHMARK_SCENES as VisualBenchmarkScene[]),
  ...(SCALE_STRESS_BENCHMARK_SCENES as VisualBenchmarkScene[]),
  ...(DIACRITICS_RTL_OCR_SCENES as VisualBenchmarkScene[]),
];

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
    id: 'google_free',
    name: 'Google Vision Free (.DLL)',
    category: 'web_free',
    badge: 'NATYWNY .DLL',
    vramOrDiskMb: 0,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — wtyczka natywna google_free_ocr.dll na Windows',
    bestFor: [
      'Darmowy wariant Google Lens/Vision realizowany przez natywną wtyczkę .dll na Windows',
    ],
    weaknesses: [
      'Wymaga uruchomienia aplikacji desktopowej na systemie Windows',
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
    const raw = store.ocr[meta.id];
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
      (e) => e.id.toLowerCase() === clean || clean.includes(e.id.toLowerCase())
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

export interface ResolvedBlockTranslation {
  text: string;
  sourceEngineId: string;
  isFallbackReference: boolean;
}

export function resolveBlockTranslationWithProvenance(
  block: GroundTruthBlock,
  translatorId: string,
  sceneId?: string
): ResolvedBlockTranslation {
  const cleanId = translatorId.trim().toLowerCase().replace(/^dynamic:/, '').replace(/^plugin:/, '');
  const matchedProfile = TRANSLATOR_ENGINE_BENCHMARKS.find(
    (e) =>
      e.id.toLowerCase() === cleanId ||
      (cleanId === 'google' && e.id === 'GoogleFree') ||
      (cleanId === 'google_free_translator' && e.id === 'GoogleFree') ||
      (cleanId === 'deepl_translator' && e.id === 'DeepL') ||
      (cleanId === 'custom_llm' && e.id === 'CustomLLM') ||
      (cleanId === 'custom_llm_translator' && e.id === 'CustomLLM') ||
      (cleanId === 'opus_mt_translator' && e.id === 'opus_mt')
  );
  const requestedId = matchedProfile?.id || translatorId;
  const store = getMergedEmpiricalStore();
  const rawEngine = store.translators[requestedId] || store.translators[translatorId];

  if (sceneId) {
    const liveBlockText =
      store.visualBlockTranslations?.[requestedId]?.[sceneId]?.[block.id] ??
      store.visualBlockTranslations?.[translatorId]?.[sceneId]?.[block.id];
    if (liveBlockText && liveBlockText.trim().length > 0) {
      return {
        text: liveBlockText.trim(),
        sourceEngineId: requestedId,
        isFallbackReference: false,
      };
    }
  }

  // If this block corresponds to WISHLIST ON STEAM STORE and we have a real sample_hud_button measurement, use it!
  if (
    block.id === 'blk_btn_wishlist' &&
    rawEngine?.samples?.sample_hud_button?.success &&
    rawEngine.samples.sample_hud_button.translatedText
  ) {
    return {
      text: rawEngine.samples.sample_hud_button.translatedText,
      sourceEngineId: requestedId,
      isFallbackReference: false,
    };
  }

  const direct = block.translations[requestedId] || block.translations[translatorId];
  if (direct && direct.trim().length > 0) {
    return {
      text: direct,
      sourceEngineId: requestedId,
      isFallbackReference: false,
    };
  }

  if (block.translations.GoogleFree) {
    return {
      text: block.translations.GoogleFree,
      sourceEngineId: 'GoogleFree',
      isFallbackReference: requestedId !== 'GoogleFree',
    };
  }

  const firstEntry = Object.entries(block.translations)[0];
  if (firstEntry) {
    return {
      text: firstEntry[1],
      sourceEngineId: firstEntry[0],
      isFallbackReference: firstEntry[0] !== requestedId,
    };
  }

  return {
    text: block.sourceText,
    sourceEngineId: 'source_echo',
    isFallbackReference: true,
  };
}

export function resolveBlockTranslation(
  block: GroundTruthBlock,
  translatorId: string,
  sceneId?: string
): string {
  return resolveBlockTranslationWithProvenance(block, translatorId, sceneId).text;
}

/**
 * Evaluates a VisualBenchmarkScene for a specific (OCR Engine + Translator Engine) pair:
 * - When real OCR scene data exists in the empirical store (e.g. `ocr_space` on scenes 1-3, or any engine tested by the user on their PC),
 *   it uses the **exact `DetectedLine[]` coordinates and recognized text** returned by the live OCR engine!
 * - When an OCR engine or scene has not been measured yet, it marks `hasRealOcrSceneData: false` and uses the ground-truth baseline boxes
 *   until the user clicks "Uruchom prawdziwy OCR na tej scenie".
 */
export function evaluateOverlayAndGhosting(
  scene: VisualBenchmarkScene,
  ocrEngineId: string,
  translatorEngineId: string,
  fontSizeOffset = 0
): VisualOverlayEvaluation {
  const ocrProfile = getOcrBenchmarkById(ocrEngineId);
  const transProfile = getTranslatorBenchmarkById(translatorEngineId);
  const store = getMergedEmpiricalStore();

  const rawOcrScene = store.ocr[ocrProfile.id]?.scenes?.[scene.id];
  const hasRealTranslatorData = transProfile.tested;

  if (scene.isEmptyFrame || scene.blocks.length === 0) {
    const hasEmptyMeasurement = Boolean(rawOcrScene && rawOcrScene.success);
    const fpEval = hasEmptyMeasurement
      ? evaluateEmptyFrameFalsePositives({
          sceneId: scene.id,
          sceneTitle: scene.title,
          lines: rawOcrScene?.lines,
          recognizedText: rawOcrScene?.recognizedText,
        })
      : null;
    const score = fpEval ? fpEval.falsePositiveScore : 100;
    return {
      sceneId: scene.id,
      ocrEngineId: ocrProfile.id,
      translatorEngineId: transProfile.id,
      hasRealOcrSceneData: hasEmptyMeasurement,
      hasRealOcrBoundingBoxes: false,
      usesRustLayoutGeometry: false,
      hasRealTranslatorData,
      translationFallbackCount: 0,
      usesLiveBlockTranslations: false,
      overallVisualScore: score,
      avgCerPct: fpEval && fpEval.falsePositiveDetected ? 100 : 0,
      avgBboxIoUPct: score,
      avgGhostingBleedPct: 0,
      avgSafeOverflowPct: 0,
      collisionCount: 0,
      separationScore: 100,
      overMergeCount: 0,
      avgTypographyScore: score,
      avgInpaintingCleanliness: 100,
      estimatedTotalLatencyMs: ocrProfile.avgLatencyMs + transProfile.avgLatencyMs,
      estimatedWarmTotalLatencyMs:
        (ocrProfile.warmP50Ms || ocrProfile.avgLatencyMs) +
        (transProfile.warmP50Ms || transProfile.avgLatencyMs),
      blocks: [],
    };
  }

  const hasBoxLines = Boolean(
    rawOcrScene && rawOcrScene.success && rawOcrScene.lines && rawOcrScene.lines.length > 0
  );
  const hasPlainTextOnly = Boolean(
    !hasBoxLines &&
      rawOcrScene &&
      rawOcrScene.success &&
      (rawOcrScene.recognizedText || '').trim().length > 0
  );
  const hasRealOcrSceneData = hasBoxLines || hasPlainTextOnly;
  const plainTextLines = hasPlainTextOnly
    ? (rawOcrScene?.recognizedText || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    : [];

  const blockEvaluations: BlockOverlayEvaluation[] = [];
  const sceneMatchReport =
    hasBoxLines && rawOcrScene
      ? matchOcrLinesToBlocks(scene.blocks, rawOcrScene.lines)
      : null;

  for (let i = 0; i < scene.blocks.length; i++) {
    const gt = scene.blocks[i];
    const shadowExtraDx = gt.hasDropShadow ? (gt.shadowOffsetPx?.dx ?? 3) : 0;
    const shadowExtraDy = gt.hasDropShadow ? (gt.shadowOffsetPx?.dy ?? 3) : 0;

    const fullOriginalVisualFootprint: Rect = {
      x: gt.tightBounds.x,
      y: gt.tightBounds.y,
      w: gt.tightBounds.w + shadowExtraDx,
      h: gt.tightBounds.h + shadowExtraDy,
    };

    let detectedTightBounds: Rect;
    let recognizedText: string;
    let isRealOcrMeasurement = false;
    let usesRustLayoutGeometry = false;
    let realInpaintBounds: Rect | null = null;
    let realSafeBounds: Rect | null = null;
    let overMergedWith: string[] = [];
    let fragmentCount = 0;
    let hasIconNoise = false;

    if (sceneMatchReport) {
      const agg = sceneMatchReport.matchesByBlockId[gt.id];
      if (agg && agg.unionRect) {
        detectedTightBounds = agg.realTightBounds ?? {
          x: agg.unionRect.x,
          y: agg.unionRect.y,
          w: Math.max(12, agg.unionRect.w),
          h: Math.max(8, agg.unionRect.h),
        };
        recognizedText = agg.recognizedText;
        overMergedWith = agg.overMergedWith;
        fragmentCount = agg.fragmentCount;
        hasIconNoise = agg.hasIconNoise;
        realInpaintBounds = agg.realInpaintBounds ?? null;
        realSafeBounds = agg.realSafeBounds ?? null;
        usesRustLayoutGeometry = Boolean(agg.realInpaintBounds || agg.realSafeBounds);
        isRealOcrMeasurement = true;
      } else {
        // Line missed by OCR engine!
        detectedTightBounds = { x: gt.tightBounds.x, y: gt.tightBounds.y, w: 12, h: 8 };
        recognizedText = '';
        isRealOcrMeasurement = true;
      }
    } else if (hasPlainTextOnly && rawOcrScene) {
      const match = findBestPlainTextMatch(
        gt.sourceText,
        plainTextLines,
        rawOcrScene.recognizedText || ''
      );
      // Text-only OCR engines (e.g. Tesseract CLI / Capture2Text) do not report bounding boxes
      detectedTightBounds = { ...gt.tightBounds };
      recognizedText = match.bestAcc >= 25 ? match.bestText : '';
      isRealOcrMeasurement = true;
    } else if (ocrProfile.tested) {
      // Apply the empirically measured average padX/padY from the tested scenes of this OCR engine
      const padX = ocrProfile.bboxProfile.padX;
      const padY = ocrProfile.bboxProfile.padY;
      detectedTightBounds = {
        x: Math.round(gt.tightBounds.x - Math.min(0, padX)),
        y: Math.round(gt.tightBounds.y - Math.min(0, padY)),
        w: Math.max(16, Math.round(gt.tightBounds.w + padX * 2)),
        h: Math.max(10, Math.round(gt.tightBounds.h + padY * 2)),
      };
      recognizedText = gt.sourceText;
    } else {
      // Untested OCR engine: use unmodified ground-truth baseline so we never invent fake errors
      detectedTightBounds = { ...gt.tightBounds };
      recognizedText = gt.sourceText;
    }

    const inpaintPad = ocrProfile.supportsWordBoxes
      ? Math.max(3, Math.min(12, Math.round(detectedTightBounds.h * 0.12)))
      : 1;

    const inpaintBounds: Rect = realInpaintBounds ?? {
      x: Math.max(0, detectedTightBounds.x - inpaintPad),
      y: Math.max(0, detectedTightBounds.y - inpaintPad),
      w: detectedTightBounds.w + inpaintPad * 2,
      h: detectedTightBounds.h + inpaintPad * 2,
    };
    const effectiveSafeBounds: Rect = realSafeBounds ?? gt.safeBounds;

    const resolvedTrans = resolveBlockTranslationWithProvenance(gt, translatorEngineId, scene.id);
    const translatedText = resolvedTrans.text;

    const detectedLine: DetectedLine = {
      text: recognizedText || gt.sourceText,
      x: detectedTightBounds.x,
      y: detectedTightBounds.y,
      width: detectedTightBounds.w,
      height: detectedTightBounds.h,
      words: [],
      translated_text: translatedText,
      text_color: gt.textColor,
      bg_color: gt.bgColor,
      font_size: gt.fontSize,
      is_bold: gt.isBold,
      line_count: gt.lineCount,
      tight_bounds: detectedTightBounds,
      safe_bounds: effectiveSafeBounds,
      block_kind: gt.blockKind,
      alignment: gt.alignment,
      inpaint_bounds: inpaintBounds,
    };

    const solvedLayout = solveBlockLayout(detectedLine, fontSizeOffset);
    const topTrimOffsetPx = getTopTrimOffsetPx(solvedLayout.fontSizePx, gt.isBold);

    const cerPct = computeCer(recognizedText, gt.sourceText);
    const bboxIoUPct = hasPlainTextOnly
      ? 0
      : computeBoundingBoxIoU(detectedTightBounds, gt.tightBounds);
    const safeBoundsOverflowPct = computeRectOverflowPct(solvedLayout.renderBox, effectiveSafeBounds);

    const uncoveredOutsideInpaintPct = computeRectOverflowPct(
      fullOriginalVisualFootprint,
      inpaintBounds
    );

    const widthCoverageRatio = Math.min(1, solvedLayout.renderBox.w / Math.max(1, gt.tightBounds.w));
    const exposedWingRatio = Math.max(0, 1 - widthCoverageRatio);
    const engineResidualFactor = ocrProfile.tested
      ? (100 - ocrProfile.scores.ghostingFree) / 100
      : 0;
    const wingHaloBleedPct = exposedWingRatio * engineResidualFactor * 35;

    const rawGhostingPct = Math.min(
      100,
      uncoveredOutsideInpaintPct * 1.15 + wingHaloBleedPct + (cerPct > 5 ? cerPct * 0.2 : 0)
    );
    const ghostingBleedPct = Number(rawGhostingPct.toFixed(1));

    const ghostingRegions: Rect[] = [];
    if (solvedLayout.renderBox.x > fullOriginalVisualFootprint.x + 4 && ghostingBleedPct > 1.5) {
      ghostingRegions.push({
        x: fullOriginalVisualFootprint.x,
        y: fullOriginalVisualFootprint.y,
        w: Math.min(
          fullOriginalVisualFootprint.w * 0.45,
          solvedLayout.renderBox.x - fullOriginalVisualFootprint.x
        ),
        h: fullOriginalVisualFootprint.h,
      });
    }
    const origRight = fullOriginalVisualFootprint.x + fullOriginalVisualFootprint.w;
    const renderRight = solvedLayout.renderBox.x + solvedLayout.renderBox.w;
    const inpaintRight = inpaintBounds.x + inpaintBounds.w;
    if ((origRight > renderRight + 4 || origRight > inpaintRight) && ghostingBleedPct > 1.5) {
      const startX = Math.max(
        fullOriginalVisualFootprint.x,
        Math.min(renderRight, inpaintRight)
      );
      if (origRight > startX + 2) {
        ghostingRegions.push({
          x: startX,
          y: fullOriginalVisualFootprint.y,
          w: origRight - startX,
          h: fullOriginalVisualFootprint.h,
        });
      }
    }
    const origBottom = fullOriginalVisualFootprint.y + fullOriginalVisualFootprint.h;
    const inpaintBottom = inpaintBounds.y + inpaintBounds.h;
    if (origBottom > inpaintBottom && ghostingBleedPct > 1.0) {
      ghostingRegions.push({
        x: fullOriginalVisualFootprint.x,
        y: inpaintBottom,
        w: fullOriginalVisualFootprint.w,
        h: origBottom - inpaintBottom + 2,
      });
    }

    const fontScaleRetentionPct = Math.min(
      100,
      Math.round((solvedLayout.fontSizePx / Math.max(10, gt.fontSize + fontSizeOffset)) * 100)
    );
    const stretchPenalty = Math.max(0, (100 - solvedLayout.fontStretchPct) * 0.8);
    const lineCountDiff = Math.abs(solvedLayout.lines.length - gt.lineCount);
    const lineWrapPenalty =
      gt.blockKind === 'single_line_widget' && solvedLayout.lines.length > 1
        ? 24
        : lineCountDiff * 6;
    const alignmentMatchBonus = solvedLayout.alignment === gt.alignment ? 0 : 12;

    const typographyScore = Math.max(
      0,
      Math.min(
        100,
        Math.round(
          fontScaleRetentionPct -
            stretchPenalty -
            lineWrapPenalty -
            alignmentMatchBonus -
            safeBoundsOverflowPct * 0.6
        )
      )
    );

    const inpaintingCleanlinessScore = Math.max(
      0,
      Math.min(100, Math.round(100 - ghostingBleedPct * 1.4))
    );

    blockEvaluations.push({
      blockId: gt.id,
      sourceText: gt.sourceText,
      recognizedText,
      translatedText,
      translationSourceEngineId: resolvedTrans.sourceEngineId,
      isTranslationFallback: resolvedTrans.isFallbackReference,
      cerPct,
      bboxIoUPct,
      ghostingBleedPct,
      ghostingRegions,
      safeBoundsOverflowPct,
      fontScaleRetentionPct,
      typographyScore,
      inpaintingCleanlinessScore,
      detectedTightBounds,
      inpaintBounds,
      safeBounds: effectiveSafeBounds,
      solvedLayout,
      topTrimOffsetPx,
      isRealOcrMeasurement,
      usesRustLayoutGeometry,
      overMergedWith,
      fragmentCount,
      hasIconNoise,
    });
  }

  let collisionCount = 0;
  for (let i = 0; i < blockEvaluations.length; i++) {
    for (let j = i + 1; j < blockEvaluations.length; j++) {
      const a = blockEvaluations[i].solvedLayout.renderBox;
      const b = blockEvaluations[j].solvedLayout.renderBox;
      const xOverlap = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const yOverlap = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (xOverlap > 2 && yOverlap > 2) {
        collisionCount++;
      }
    }
  }

  const count = Math.max(1, blockEvaluations.length);
  const avgCerPct = Number(
    (blockEvaluations.reduce((s, b) => s + b.cerPct, 0) / count).toFixed(2)
  );
  const avgBboxIoUPct = Number(
    (blockEvaluations.reduce((s, b) => s + b.bboxIoUPct, 0) / count).toFixed(1)
  );
  const avgGhostingBleedPct = Number(
    (blockEvaluations.reduce((s, b) => s + b.ghostingBleedPct, 0) / count).toFixed(1)
  );
  const avgSafeOverflowPct = Number(
    (blockEvaluations.reduce((s, b) => s + b.safeBoundsOverflowPct, 0) / count).toFixed(1)
  );
  const avgTypographyScore = Math.round(
    blockEvaluations.reduce((s, b) => s + b.typographyScore, 0) / count
  );
  const avgInpaintingCleanliness = Math.round(
    blockEvaluations.reduce((s, b) => s + b.inpaintingCleanlinessScore, 0) / count
  );

  const separationScore = sceneMatchReport ? sceneMatchReport.separationScore : 100;
  const overMergeCount = sceneMatchReport ? sceneMatchReport.overMergeCount : 0;

  const overallVisualScore = Math.max(
    0,
    Math.min(
      100,
      Number(
        (
          (100 - avgCerPct) * 0.22 +
          avgBboxIoUPct * 0.2 +
          avgInpaintingCleanliness * 0.28 +
          avgTypographyScore * 0.22 +
          (100 - avgSafeOverflowPct) * 0.08 -
          collisionCount * 10 -
          overMergeCount * 8
        ).toFixed(1)
      )
    )
  );

  const readingOrderEval =
    hasBoxLines &&
    rawOcrScene &&
    (scene.sceneOrigin === 'tategaki_sfx' ||
      scene.blocks.some((b) => b.writingMode === 'vertical-rl' || Boolean(b.rotationDeg)))
      ? evaluateReadingOrderAccuracy(
          scene.blocks,
          rawOcrScene.lines,
          scene.expectedReadingDirection ??
            (scene.blocks.some((b) => b.writingMode === 'vertical-rl')
              ? 'vertical-rl'
              : 'horizontal-tb')
        )
      : null;

  const translationFallbackCount = blockEvaluations.filter((b) => b.isTranslationFallback).length;
  const usesLiveBlockTranslations = Boolean(
    store.visualBlockTranslations?.[transProfile.id]?.[scene.id] &&
      Object.keys(store.visualBlockTranslations[transProfile.id][scene.id]).length > 0
  );

  return {
    sceneId: scene.id,
    ocrEngineId: ocrProfile.id,
    translatorEngineId: transProfile.id,
    hasRealOcrSceneData,
    hasRealOcrBoundingBoxes: hasBoxLines,
    usesRustLayoutGeometry: blockEvaluations.some((b) => b.usesRustLayoutGeometry),
    hasRealTranslatorData,
    translationFallbackCount,
    usesLiveBlockTranslations,
    overallVisualScore,
    avgCerPct,
    avgBboxIoUPct,
    avgGhostingBleedPct,
    avgSafeOverflowPct,
    collisionCount,
    separationScore,
    overMergeCount,
    avgTypographyScore,
    avgInpaintingCleanliness,
    estimatedTotalLatencyMs: ocrProfile.avgLatencyMs + transProfile.avgLatencyMs,
    estimatedWarmTotalLatencyMs:
      (ocrProfile.warmP50Ms || ocrProfile.avgLatencyMs) +
      (transProfile.warmP50Ms || transProfile.avgLatencyMs),
    readingOrderAccuracyPct: readingOrderEval ? readingOrderEval.readingOrderAccuracyPct : null,
    readingOrderInversions: readingOrderEval ? readingOrderEval.inversionsCount : 0,
    blocks: blockEvaluations,
  };
}

// ---------------------------------------------------------------------------
// 9. Visiglot Pipeline Specific Benchmarks (Hybrid 2-Stage, Subtitle Chunks, Noisy OCR)
// ---------------------------------------------------------------------------

export interface SubtitleChunkPack {
  id: string;
  title: string;
  sourceLang: string;
  targetLang: string;
  lineCharLimit: number;
  lines: SubtitleChunkLineExpectation[];
}

export const SUBTITLE_CHUNK_BENCHMARK_PACKS: SubtitleChunkPack[] = [
  {
    id: 'pack_anime_ass_batch',
    title: 'Paczka Napisów Anime ASS (5 linii z tagami {\\an8}, {\\i1})',
    sourceLang: 'en',
    targetLang: 'pl',
    lineCharLimit: 48,
    lines: [
      {
        index: 1,
        sourceText: '{\\an8}[Watch out! The ambush begins right now!]',
        requiredTags: ['{\\an8}'],
        requiredTerms: ['zasadzk'],
      },
      {
        index: 2,
        sourceText: '{\\i1}Do not look back until the crimson dawn.{\\i0}',
        requiredTags: ['{\\i1}', '{\\i0}'],
        requiredTerms: ['świt'],
      },
      {
        index: 3,
        sourceText: 'Hold the gate! We only have thirty seconds left.',
        requiredTags: [],
        requiredTerms: ['bram|wrot', 'trzydzieści|30'],
      },
      {
        index: 4,
        sourceText: '{\\c&H00FFFF&}[Skill Activated: Crimson Tempest]{\\r}',
        requiredTags: ['{\\c&H00FFFF&}', '{\\r}'],
        requiredTerms: ['umiejętność|zdolność|skill'],
      },
      {
        index: 5,
        sourceText: 'Retreat to the lower sanctuary immediately!',
        requiredTags: [],
        requiredTerms: ['sanktuarium|kryjówk|świątyn'],
      },
    ],
  },
  {
    id: 'pack_srt_dialogue_fast',
    title: 'Dialogi Filmowe SRT (4 krótkie kwestie — limit szerokości)',
    sourceLang: 'en',
    targetLang: 'pl',
    lineCharLimit: 44,
    lines: [
      {
        index: 1,
        sourceText: 'Wait—did you hear that footsteps echo upstairs?',
        requiredTags: [],
        requiredTerms: ['krok'],
      },
      {
        index: 2,
        sourceText: 'Kill the flashlight and stay below the window.',
        requiredTags: [],
        requiredTerms: ['latark'],
      },
      {
        index: 3,
        sourceText: 'Nobody leaves this sector without clearance.',
        requiredTags: [],
        requiredTerms: ['sektor'],
      },
      {
        index: 4,
        sourceText: 'Copy that, moving to extraction point Alpha.',
        requiredTags: [],
        requiredTerms: ['alpha|alfa'],
      },
    ],
  },
  {
    id: 'pack_rpg_gender_context',
    title: 'Spójność Płci i Kontekstu Dialogu RPG (5 linii z pamięcią paczki)',
    sourceLang: 'en',
    targetLang: 'pl',
    lineCharLimit: 54,
    lines: [
      {
        index: 1,
        sourceText: 'Commander Elena stepped forward and drew her silver blade.',
        requiredTags: [],
        requiredTerms: ['elen'],
      },
      {
        index: 2,
        sourceText: '"I am ready to hold the northern gate alone."',
        requiredTags: [],
        requiredTerms: ['gotowa'],
      },
      {
        index: 3,
        sourceText: '"Do you think I came this far just to retreat?"',
        requiredTags: [],
        requiredTerms: ['wycof|uciec|cofn'],
      },
      {
        index: 4,
        sourceText: 'Wait—she has already broken through the iron barrier!',
        requiredTags: [],
        requiredTerms: ['przebi|przełama'],
      },
      {
        index: 5,
        sourceText: '"Tell my brother that I kept the oath."',
        requiredTags: [],
        requiredTerms: ['dotrzymała|spełniła'],
      },
    ],
  },
];

export interface NoisyOcrSample {
  id: string;
  title: string;
  sourceLang: string;
  targetLang: string;
  dirtyOcrInput: string;
  cleanGroundTruth: string;
  referenceTranslation: string;
  requiredTerms: string[];
}

export const NOISY_OCR_E2E_SAMPLES: NoisyOcrSample[] = [
  {
    id: 'noisy_ui_search_pill',
    title: 'Brudny OCR: Pasek Szukania + Ikony UI + Szum Ramek',
    sourceLang: 'en',
    targetLang: 'pl',
    dirtyOcrInput: '| Q Search plugins & models... ▼\n| ====\n| Helllllo Commander!',
    cleanGroundTruth: 'Search plugins & models..\nHello Commander!',
    referenceTranslation: 'Szukaj wtyczek i modeli..\nWitaj Dowódco!',
    requiredTerms: ['wtycz', 'dowódc'],
  },
  {
    id: 'noisy_rpg_dialog_stutter',
    title: 'Brudny OCR: Zająknięcia Znaków + Artefakty Krawędzi [|丨]',
    sourceLang: 'en',
    targetLang: 'pl',
    dirtyOcrInput: '丨 Critical Hittttt! Deal 250% fire damage ▼',
    cleanGroundTruth: 'Critical Hit! Deal 250% fire damage',
    referenceTranslation: 'Trafienie Krytyczne! Zadaj 250% obrażeń od ognia',
    requiredTerms: ['250%', 'ogni'],
  },
  {
    id: 'noisy_hud_keybind_scramble',
    title: 'Brudny OCR: Klawisze [SHIFT] + [E] i literówki l/I na ciemnym HUD',
    sourceLang: 'en',
    targetLang: 'pl',
    dirtyOcrInput: '| Hold [SHIFT] + [E] t0 open Ancienttt Vault (%s sec) ✕',
    cleanGroundTruth: 'Hold [SHIFT] + [E] to open Ancient Vault (%s sec)',
    referenceTranslation: 'Przytrzymaj [SHIFT] + [E], aby otworzyć Starożytną Kryptę (%s s)',
    requiredTerms: ['[shift]', '[e]', '%s'],
  },
];

export interface HybridPipelineCombo {
  layoutDetectorId: string;
  layoutDetectorName: string;
  recognizerId: string;
  recognizerName: string;
  estimatedWarmMs: number;
  projectedSeparationScore: number;
  projectedBoundsIoU: number;
  projectedGhostingFree: number;
  recommendedUseCases: BenchmarkUseCaseId[];
  rationale: string;
}

export function evaluateHybridPipelineCombo(
  recognizerOcrId: string,
  useCaseId: BenchmarkUseCaseId
): HybridPipelineCombo | null {
  const layoutProfile = OCR_ENGINE_BENCHMARKS.find((e) => e.id === 'pp_doclayout');
  const recProfile =
    OCR_ENGINE_BENCHMARKS.find((e) => e.id === recognizerOcrId && e.tested && e.role !== 'layout_detector') ||
    OCR_ENGINE_BENCHMARKS.find((e) => e.tested && e.role !== 'layout_detector' && e.supportsWordBoxes);

  if (!recProfile) return null;

  const detectorWarmMs = layoutProfile?.tested
    ? Math.min(240, layoutProfile.warmP50Ms || layoutProfile.avgLatencyMs)
    : 180;
  const recWarmMs = recProfile.warmP50Ms || recProfile.avgLatencyMs;
  // Two-stage crops allow PP-DocLayout regions to be recognized faster & cleanly
  const estimatedWarmMs = Math.round(detectorWarmMs * 0.35 + recWarmMs);

  const baseSep = recProfile.separationScore ?? 78;
  const projectedSeparationScore = Math.min(98, Math.round(baseSep + (100 - baseSep) * 0.65));
  const projectedBoundsIoU = Math.min(
    96,
    Math.round(recProfile.scores.boundsIoU + (useCaseId.startsWith('mang') || useCaseId.startsWith('manh') ? 8 : 5))
  );
  const projectedGhostingFree = Math.min(
    97,
    Math.round(recProfile.scores.ghostingFree + 5)
  );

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

/**
 * Returns ranked OCR and Translator engines for a given use case ID.
 * ONLY engines that have been empirically tested (`tested === true`) are ranked on the podium!
 */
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
      const latencyPenalty = estWarmLatencyMs > 1500
        ? Math.min(12, ((estWarmLatencyMs - 1500) / 1000) * 4)
        : 0;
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
        const avgE2e =
          matchingE2e.reduce((s, r) => s + r.e2eScore, 0) / matchingE2e.length;
        combinedScore = modeledScore * 0.55 + avgE2e * 0.45;
        source = 'measured_e2e';
      }
      const roundedScore = Number(Math.max(0, Math.min(100, combinedScore)).toFixed(1));

      if (!best || roundedScore > best.combinedScore) {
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

export function getTopEnginesForUseCase(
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
    if ((e.emptyFrameTestedCount ?? 0) > 0 && e.emptyFrameCleanScore !== null && e.emptyFrameCleanScore !== undefined) {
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
          // Plain-text engines cannot supply bounding boxes for In-Place HUD overlay/inpainting
          plainRaw = (s.textAccuracy * 0.55 + s.stylizedShadowText * 0.20 + s.speedScore * 0.25) * 0.72;
          break;
        case 'manga_ja':
        case 'manhua_zh':
        case 'manhwa_ko':
          plainRaw = s.cjkSupport * 0.55 + s.textAccuracy * 0.30 + s.speedScore * 0.15;
          break;
        case 'dark_ui_buttons':
          plainRaw = s.darkUiSmallText * 0.55 + s.textAccuracy * 0.30 + s.speedScore * 0.15;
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
          s.boundsIoU * 0.20 +
          s.speedScore * 0.15 +
          s.layoutFit * 0.15;
        break;
      case 'manga_ja':
      case 'manhua_zh':
      case 'manhwa_ko':
        raw =
          s.cjkSupport * 0.35 +
          s.textAccuracy * 0.20 +
          s.layoutFit * 0.25 +
          s.ghostingFree * 0.20;
        break;
      case 'dark_ui_buttons':
        raw =
          s.darkUiSmallText * 0.35 +
          s.textAccuracy * 0.20 +
          s.boundsIoU * 0.25 +
          s.layoutFit * 0.20;
        break;
      case 'ghosting_3d_shadows':
        raw =
          s.ghostingFree * 0.35 +
          s.stylizedShadowText * 0.30 +
          s.textAccuracy * 0.15 +
          s.boundsIoU * 0.20;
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

  const trustedOcr = filterTrustedProfiles(OCR_ENGINE_BENCHMARKS, options);
  const trustedTranslators = filterTrustedProfiles(TRANSLATOR_ENGINE_BENCHMARKS, options);

  const ocrRanked = trustedOcr.filter(
    (e) => e.tested && e.role !== 'layout_detector'
  )
    .map((engine) => ({
      engine,
      taskScore: scoreOcrForUseCase(engine),
    }))
    .filter((item) => item.taskScore > 0)
    .sort((a, b) => b.taskScore - a.taskScore);

  const layoutDetectors = trustedOcr.filter(
    (e) => e.tested && e.role === 'layout_detector'
  );

  const ocrPending = OCR_ENGINE_BENCHMARKS.filter((e) => !e.tested);

  const dictionaryEngines = trustedTranslators.filter(
    (e) => e.role === 'dictionary'
  );

  const translatorRanked = trustedTranslators.filter(
    (e) => e.tested && e.role !== 'dictionary'
  )
    .map((engine) => ({
      engine,
      taskScore: engine.useCaseScores[useCaseId] ?? 0,
    }))
    .filter((item) => item.taskScore > 0)
    .sort((a, b) => b.taskScore - a.taskScore);

  const translatorPending = TRANSLATOR_ENGINE_BENCHMARKS.filter(
    (e) => !e.tested && e.role !== 'dictionary'
  );

  const recommendedE2eCombo = evaluateRecommendedE2eCombo(
    ocrRanked,
    translatorRanked,
    getMergedEmpiricalStore()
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

export function runLocalBenchmarkSuite(activeTranslatorId = 'GoogleFree'): LiveBenchmarkRunSummary {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  rebuildDynamicBenchmarkCatalogs();

  const engineSceneScores: LiveBenchmarkRunSummary['engineSceneScores'] = {};
  let layoutCalls = 0;

  const testedOcrEngines = OCR_ENGINE_BENCHMARKS.filter((o) => o.tested);
  for (const ocr of testedOcrEngines) {
    let sumVisual = 0;
    let sumGhosting = 0;
    let sumIoU = 0;
    let sumTypo = 0;

    for (const scene of VISUAL_BENCHMARK_SCENES) {
      const ev = evaluateOverlayAndGhosting(scene, ocr.id, activeTranslatorId, 0);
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
  for (const sample of TRANSLATION_BENCHMARK_CORPUS) {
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
      (totalDurationMs / Math.max(1, VISUAL_BENCHMARK_SCENES.length * Math.max(1, testedOcrEngines.length))).toFixed(3)
    ),
    engineSceneScores,
  };
}

// ---------------------------------------------------------------------------
// Benchmark Insights: Drill-Down, Language/Domain Heatmap, Head-to-Head Diff
// ---------------------------------------------------------------------------

function scoreSingleOcrSceneForReport(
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
      issues.push(`Halucynacja na pustej klatce: ${fp.hallucinatedLinesCount} linii / ${fp.hallucinatedCharsCount} znaków`);
    }
    return {
      score: fp.falsePositiveScore,
      recognizedText: (rawScene?.recognizedText || '').trim() || '(brak wykrytego tekstu)',
      referenceText: '(pusta klatka — oczekiwano 0 znaków)',
      issues,
      durationMs,
    };
  }

  const ev = evaluateOverlayAndGhosting(scene, ocrId, 'GoogleFree', 0);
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

export function buildEngineDrilldownReport(
  engineType: 'ocr' | 'translator',
  engineId: string
): EngineDrilldownReport | null {
  const store = getMergedEmpiricalStore();

  if (engineType === 'translator') {
    const profile = TRANSLATOR_ENGINE_BENCHMARKS.find((t) => t.id === engineId);
    if (!profile) return null;
    const raw = store.translators[engineId];
    const pool = [...TRANSLATION_BENCHMARK_CORPUS, ...CROSS_LANG_TRANSLATION_SAMPLES];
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

    const sortedAsc = [...items].sort((a, b) => a.score - b.score);
    const worstSamples = sortedAsc.slice(0, 3);
    const bestSamples = [...sortedAsc].reverse().slice(0, 2);

    let cloneEvidence: CloneMatchEvidence[] | undefined;
    if (profile.cloneOfEngineId) {
      const canRaw = store.translators[profile.cloneOfEngineId];
      if (raw?.samples && canRaw?.samples) {
        cloneEvidence = extractCloneMatchEvidence({
          suspectSamples: raw.samples,
          canonicalSamples: canRaw.samples,
          corpusItems: TRANSLATION_BENCHMARK_CORPUS,
        }).slice(0, 8);
      }
    }

    const tailStability = computeTailLatencyStability(
      profile.warmP50Ms || profile.avgLatencyMs,
      profile.p95LatencyMs
    );

    return {
      engineType: 'translator',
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
      cloneOfEngineId: profile.cloneOfEngineId ?? null,
      cloneOverlapPct: profile.cloneOverlapPct ?? 0,
      cloneEvidence,
    };
  }

  const profile = OCR_ENGINE_BENCHMARKS.find((o) => o.id === engineId);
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

  const sortedAsc = [...items].sort((a, b) => a.score - b.score);
  const worstSamples = sortedAsc.slice(0, 3);
  const bestSamples = [...sortedAsc].reverse().slice(0, 2);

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

  const tailStability = computeTailLatencyStability(
    profile.warmP50Ms || profile.avgLatencyMs,
    profile.p95LatencyMs
  );

  return {
    engineType: 'ocr',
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
    similarToOcrId: profile.similarToOcrId ?? null,
    ocrSimilarityPct: profile.ocrSimilarityPct ?? 0,
    cloneEvidence,
  };
}

export function buildLanguageDomainHeatmap(
  mode: 'ocr' | 'translator',
  options?: { includeSimulated?: boolean }
): HeatmapMatrix {
  const store = getMergedEmpiricalStore();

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
      TRANSLATOR_ENGINE_BENCHMARKS.filter((t) => t.tested && t.role !== 'dictionary'),
      options
    );
    const pool = [...TRANSLATION_BENCHMARK_CORPUS, ...CROSS_LANG_TRANSLATION_SAMPLES];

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

      const cells: Record<string, HeatmapCell> = {};
      for (const col of columns) {
        const vals = buckets[col.key] || [];
        const avg =
          vals.length > 0
            ? Math.round(vals.reduce((s, x) => s + x, 0) / vals.length)
            : null;
        cells[col.key] = {
          score: avg,
          count: vals.length,
          detail: avg !== null ? `${avg} pkt (${vals.length} próbek)` : 'Brak próbek',
        };
      }
      return {
        engineId: tr.id,
        engineName: tr.name,
        badge: tr.badge,
        overallScore: tr.overallScore,
        cells,
      };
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
    { key: 'empty_fp', label: 'Puste FP' },
  ];
  const trustedOcr = filterTrustedProfiles(
    OCR_ENGINE_BENCHMARKS.filter((o) => o.tested && o.role !== 'layout_detector'),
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
      const hasBoxes = Array.isArray(rs.lines) && rs.lines.length > 0;
      const matchRep = hasBoxes ? matchOcrLinesToBlocks(scene.blocks, rs.lines) : null;
      const plainLines = !hasBoxes
        ? (rs.recognizedText || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
        : [];

      for (const gt of scene.blocks) {
        let acc = 0;
        if (matchRep) {
          const agg = matchRep.matchesByBlockId[gt.id];
          if (agg?.unionRect) {
            acc = Math.max(0, 100 - computeCer(agg.recognizedText, gt.sourceText));
          }
        } else if (rs.recognizedText?.trim()) {
          acc = findBestPlainTextAccuracy(gt.sourceText, plainLines, rs.recognizedText);
        }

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

    const cells: Record<string, HeatmapCell> = {};
    for (const col of columns) {
      const vals = buckets[col.key] || [];
      const avg =
        vals.length > 0
          ? Math.round(vals.reduce((s, x) => s + x, 0) / vals.length)
          : null;
      cells[col.key] = {
        score: avg,
        count: vals.length,
        detail:
          avg !== null
            ? col.key === 'rw_png'
              ? `${avg} pkt (${ocr.realWorldTestedCount ?? 1} scen PNG)`
              : `${avg}% (${vals.length})`
            : 'Nieprzetestowane',
      };
    }

    return {
      engineId: ocr.id,
      engineName: ocr.name,
      badge: ocr.badge,
      overallScore: ocr.overallScore,
      cells,
    };
  });

  return { mode: 'ocr', columns, rows };
}

export function buildHeadToHeadDiffReport(
  type: 'ocr' | 'translator',
  engineAId: string,
  engineBId: string
): HeadToHeadDiffReport | null {
  const store = getMergedEmpiricalStore();

  if (type === 'translator') {
    const profA = TRANSLATOR_ENGINE_BENCHMARKS.find((t) => t.id === engineAId);
    const profB = TRANSLATOR_ENGINE_BENCHMARKS.find((t) => t.id === engineBId);
    if (!profA || !profB) return null;
    const rawA = store.translators[engineAId]?.samples ?? {};
    const rawB = store.translators[engineBId]?.samples ?? {};
    const pool = [...TRANSLATION_BENCHMARK_CORPUS, ...CROSS_LANG_TRANSLATION_SAMPLES];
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

    items.sort((x, y) => Math.abs(y.deltaAB) - Math.abs(x.deltaAB));
    const aWinsCount = items.filter((i) => i.deltaAB > 1.5).length;
    const bWinsCount = items.filter((i) => i.deltaAB < -1.5).length;
    const tiesCount = items.length - aWinsCount - bWinsCount;
    const avgDeltaAB =
      items.length > 0
        ? Number((items.reduce((s, i) => s + i.deltaAB, 0) / items.length).toFixed(1))
        : 0;

    return {
      type: 'translator',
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

  const profA = OCR_ENGINE_BENCHMARKS.find((o) => o.id === engineAId);
  const profB = OCR_ENGINE_BENCHMARKS.find((o) => o.id === engineBId);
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
    const evA = scoreSingleOcrSceneForReport(sc, engineAId, profA.hasGeometryData, sA);
    const evB = scoreSingleOcrSceneForReport(sc, engineBId, profB.hasGeometryData, sB);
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

  items.sort((x, y) => Math.abs(y.deltaAB) - Math.abs(x.deltaAB));
  const aWinsCount = items.filter((i) => i.deltaAB > 1.5).length;
  const bWinsCount = items.filter((i) => i.deltaAB < -1.5).length;
  const tiesCount = items.length - aWinsCount - bWinsCount;
  const avgDeltaAB =
    items.length > 0
      ? Number((items.reduce((s, i) => s + i.deltaAB, 0) / items.length).toFixed(1))
      : 0;

  return {
    type: 'ocr',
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
