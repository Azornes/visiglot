import type { SolvedLayout } from '../../layoutSolver.ts';
import type { BlockKind, HorizontalAlign, Rect } from '../../types/index.ts';
import type {
  FrameStabilityReport,
  SubtitleChunkEvaluation,
  BurstStressReport,
  ProfileConsistencyAssessment,
  HybridCropEvaluation,
} from '../benchmarkMetrics.ts';
import type {
  SceneOrigin,
  E2ePipelineBenchmarkResult,
  ContextualDialogueEvaluation,
  LlmJudgeEvaluation,
  ExecutionProvenanceKind,
  ContrastiveSuiteResult,
} from '../benchmarkCredibility.ts';
import type {
  PixelInpaintQualityResult,
  HudChurnReport,
  AdversarialSuiteSummary,
  HardwareTelemetryInfo,
  BlindAbMatchRecord,
} from '../benchmarkAdvanced.ts';
import type {
  HudBatchBenchmarkResult,
  DiacriticsRtlOcrReport,
  DegradationSweepReport,
  AssSrtDeepAuditResult,
  GlossaryComplianceResult,
  FuzzyCacheBenchmarkResult,
} from '../benchmarkExtendedLabs.ts';
import type {
  ProcessResourceDelta,
  SttBenchmarkResult,
  TtsBenchmarkResult,
  HybridVsSingleComparison,
  ScraperPreflightReport,
} from '../benchmarkPhase3Labs.ts';
import type { ScoreAttributionBreakdown } from '../benchmarkInsights.ts';

export const BENCHMARK_SCHEMA_VERSION = '2026.11.v2';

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
  | 'missing_config'
  | 'cloudflare_captcha'
  | 'rate_limit'
  | 'script_bug'
  | 'runtime_error'
  | 'pending';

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
  tested: boolean;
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
  pendingReason?: string | null;
  errorCategory?: BenchmarkErrorCategory;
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
  contextualQuality: number;
  domainTerminology: number;
  hudLengthFit: number;
  formattingPreservation: number;
  asianLanguages: number;
  europeanSlavicLanguages: number;
  speedScore: number;
  reliabilityScore: number;
}

export interface TranslatorEngineBenchmarkProfile {
  id: string;
  name: string;
  category: 'web_free' | 'api_key' | 'llm' | 'offline';
  role?: 'translator' | 'dictionary';
  badge: string;
  specialization: string;
  tested: boolean;
  failedOnUserPc?: boolean;
  testedAt?: string | null;
  testedInEnvironment?: string | null;
  testedSamplesCount?: number;
  totalSamplesCount?: number;
  datasetVersion?: string | null;
  burstStressReport?: BurstStressReport | null;
  pendingReason?: string | null;
  errorCategory?: BenchmarkErrorCategory;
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
  isRealOcrMeasurement?: boolean;
  usesRustLayoutGeometry?: boolean;
  overMergedWith?: string[];
  fragmentCount?: number;
  hasIconNoise?: boolean;
}

export interface VisualOverlayEvaluation {
  sceneId: string;
  ocrEngineId: string;
  translatorEngineId: string;
  hasRealOcrSceneData: boolean;
  hasRealOcrBoundingBoxes?: boolean;
  usesRustLayoutGeometry?: boolean;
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
  referenceTranslations?: string[];
  requiredTerms: string[];
  forbiddenCalques?: string[];
  mustPreserveTags?: string[];
  maxHudLengthRatio: number;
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
  engineSceneScores: Record<
    string,
    {
      visualScore: number;
      ghostingBleedPct: number;
      bboxIoUPct: number;
      typographyScore: number;
    }
  >;
}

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
  dubbingRuns?: Record<string, import('../benchmarkPhase3Labs.ts').DubbingLoopBenchmarkResult>;
  hybridStageComparisons?: Record<string, HybridVsSingleComparison>;
  preflightLastRun?: ScraperPreflightReport | null;
  contrastiveRuns?: Record<string, ContrastiveSuiteResult>;
  visualBlockTranslations?: Record<string, Record<string, Record<string, string>>>;
}
