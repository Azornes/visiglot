import type { DynamicExtensionInfo } from '../types/index.ts';
import { canonicalizeOcrId } from '../utils/engineCategories.ts';
import { stripPluginPrefixes } from '../utils/pluginSchemas.ts';
import { findTranslatorProfileByAlias } from './benchmark/profileBuilderShared.ts';
import {
  cleanOcrTextVisiglot,
  resolveSceneOcrLang,
  evaluateSubtitleChunkBatch,
  evaluateFrameStability,
  evaluateBurstStressResult,
  assessProfileConsistency,
  getMissingSceneIds,
  evaluateHybridCropMetrics,
  detectStubOrEchoTranslation,
  type FrameStabilityReport,
  type BurstStressTrial,
  type BurstStressReport,
  type HybridCropTrial,
  type HybridCropEvaluation,
} from './benchmarkMetrics.ts';
import {
  REAL_WORLD_BENCHMARK_SCENES,
  EMPTY_FRAME_BENCHMARK_SCENES,
  evaluateEmptyFrameFalsePositives,
  evaluateE2ePipelineRun,
  CONTEXTUAL_DIALOGUE_PACKS,
  evaluateContextualDialoguePack,
  buildLlmJudgePrompt,
  parseLlmJudgeResponse,
  DICTIONARY_BENCHMARK_SAMPLES,
  CROSS_LANG_TRANSLATION_SAMPLES,
  CONTRASTIVE_TRANSLATION_PAIRS,
  evaluateContrastivePairs,
  buildPairwiseLlmJudgePrompt,
  parsePairwiseLlmJudgeResponse,
  evaluatePairwiseSwapConsistency,
  type E2ePipelineBenchmarkResult,
  type ContextualDialogueEvaluation,
  type LlmJudgeEvaluation,
  type ContrastiveSuiteResult,
  type PairwiseLlmJudgeResult,
} from './benchmarkCredibility.ts';
import {
  TATEGAKI_SFX_BENCHMARK_SCENES,
  SCALE_STRESS_BENCHMARK_SCENES,
  computePixelInpaintingQuality,
  buildPerimeterCleanReferenceRgba,
  HUD_CHURN_FRAME_COUNT,
  evaluateHudChurnSequence,
  ADVERSARIAL_EDGE_CASES,
  evaluateAdversarialCase,
  summarizeAdversarialSuite,
  collectBrowserHardwareSnapshot,
  computeEloStandings,
  pickBlindAbPair,
  type PixelInpaintQualityResult,
  type HudChurnReport,
  type AdversarialSuiteSummary,
  type HardwareTelemetryInfo,
  type BlindAbMatchRecord,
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
  type HudBatchBenchmarkResult,
  type DiacriticsRtlOcrReport,
  type DegradationSweepReport,
  type AssSrtDeepAuditResult,
  type GlossaryComplianceResult,
  type FuzzyCacheBenchmarkResult,
  type LayoutSettingsAbReport,
} from './benchmarkExtendedLabs.ts';
import {
  evaluateProcessResourceDelta,
  sampleAverageRgbFromRgba,
  evaluateBlockWcagReadability,
  aggregateFrameWcagReadability,
  SPEECH_BENCHMARK_SAMPLES,
  TTS_BENCHMARK_PROMPTS,
  synthesizeBenchmarkWavBase64,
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
  type WcagBlockReadability,
  type WcagFrameReadabilitySummary,
  type SttBenchmarkResult,
  type TtsBenchmarkResult,
  type DubbingLoopBenchmarkResult,
  type HybridVsSingleComparison,
  type ScraperPreflightReport,
} from './benchmarkPhase3Labs.ts';
import {
  PENDING_ACTION_BUCKET_META,
  groupPendingEnginesByAction,
  computeHudFrameBudget,
  type HeatmapMatrix,
  type EngineDrilldownSampleItem,
  type EngineDrilldownReport,
  type HeadToHeadDiffReport,
  type PendingActionBucketId,
} from './benchmarkInsights.ts';
import {
  computeCer,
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
  type BenchmarkErrorCategory,
  type BenchmarkErrorClassification,
  type OcrDeviceBucket,
  type OcrEngineBenchmarkProfile,
  type TranslatorEngineBenchmarkProfile,
  type RecommendedE2eCombo,
  type GroundTruthBlock,
  type VisualBenchmarkScene,
  type BlockOverlayEvaluation,
  type VisualOverlayEvaluation,
  type TranslationBenchmarkSample,
  type TranslationSampleEvaluation,
  type LiveBenchmarkRunSummary,
  type RawMeasuredTranslatorSample,
  type RawMeasuredTranslatorEngine,
  type RawMeasuredOcrScene,
  type RawMeasuredOcrEngine,
  type SubtitleChunkBenchmarkResult,
  type NoisyOcrE2eResult,
  type UserMeasuredBenchmarksStore,
} from './benchmark/benchmarkTypes.ts';
import {
  classifyBenchmarkError,
  isBenchmarkConfigError,
} from './benchmark/benchmarkErrorClassifier.ts';
import {
  SUBTITLE_CHUNK_BENCHMARK_PACKS,
  NOISY_OCR_E2E_SAMPLES,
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
  evaluateOverlayAndGhostingWithContext,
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
  type BenchmarkErrorCategory,
  type BenchmarkErrorClassification,
  type OcrDeviceBucket,
  type OcrEngineBenchmarkProfile,
  type TranslatorEngineBenchmarkProfile,
  type RecommendedE2eCombo,
  type GroundTruthBlock,
  type VisualBenchmarkScene,
  type BlockOverlayEvaluation,
  type VisualOverlayEvaluation,
  type TranslationBenchmarkSample,
  type TranslationSampleEvaluation,
  type LiveBenchmarkRunSummary,
  type RawMeasuredTranslatorSample,
  type RawMeasuredOcrScene,
  type SubtitleChunkBenchmarkResult,
  type NoisyOcrE2eResult,
  type UserMeasuredBenchmarksStore,
};

export {
  computeCer,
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
  evaluateBurstStressResult,
  assessProfileConsistency,
  getMissingSceneIds,
  evaluateHybridCropMetrics,
  detectStubOrEchoTranslation,
  REAL_WORLD_BENCHMARK_SCENES,
  EMPTY_FRAME_BENCHMARK_SCENES,
  evaluateEmptyFrameFalsePositives,
  evaluateE2ePipelineRun,
  CONTEXTUAL_DIALOGUE_PACKS,
  evaluateContextualDialoguePack,
  buildLlmJudgePrompt,
  parseLlmJudgeResponse,
  DICTIONARY_BENCHMARK_SAMPLES,
  CROSS_LANG_TRANSLATION_SAMPLES,
  CONTRASTIVE_TRANSLATION_PAIRS,
  evaluateContrastivePairs,
  buildPairwiseLlmJudgePrompt,
  parsePairwiseLlmJudgeResponse,
  evaluatePairwiseSwapConsistency,
  TATEGAKI_SFX_BENCHMARK_SCENES,
  SCALE_STRESS_BENCHMARK_SCENES,
  computePixelInpaintingQuality,
  buildPerimeterCleanReferenceRgba,
  HUD_CHURN_FRAME_COUNT,
  evaluateHudChurnSequence,
  ADVERSARIAL_EDGE_CASES,
  evaluateAdversarialCase,
  summarizeAdversarialSuite,
  collectBrowserHardwareSnapshot,
  computeEloStandings,
  pickBlindAbPair,
  type FrameStabilityReport,
  type BurstStressTrial,
  type BurstStressReport,
  type HybridCropTrial,
  type HybridCropEvaluation,
  type E2ePipelineBenchmarkResult,
  type ContextualDialogueEvaluation,
  type LlmJudgeEvaluation,
  type ContrastiveSuiteResult,
  type PairwiseLlmJudgeResult,
  type PixelInpaintQualityResult,
  type HudChurnReport,
  type AdversarialSuiteSummary,
  type HardwareTelemetryInfo,
  type BlindAbMatchRecord,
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
  type HudBatchBenchmarkResult,
  type DiacriticsRtlOcrReport,
  type DegradationSweepReport,
  type AssSrtDeepAuditResult,
  type GlossaryComplianceResult,
  type FuzzyCacheBenchmarkResult,
  type LayoutSettingsAbReport,
  evaluateProcessResourceDelta,
  sampleAverageRgbFromRgba,
  evaluateBlockWcagReadability,
  aggregateFrameWcagReadability,
  SPEECH_BENCHMARK_SAMPLES,
  TTS_BENCHMARK_PROMPTS,
  synthesizeBenchmarkWavBase64,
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
  type WcagBlockReadability,
  type WcagFrameReadabilitySummary,
  type SttBenchmarkResult,
  type TtsBenchmarkResult,
  type DubbingLoopBenchmarkResult,
  type HybridVsSingleComparison,
  type ScraperPreflightReport,
  PENDING_ACTION_BUCKET_META,
  groupPendingEnginesByAction,
  computeHudFrameBudget,
  type EngineDrilldownSampleItem,
  type PendingActionBucketId,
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

const EMPIRICAL_RECORD_SECTION_KEYS = [
  'subtitleChunks',
  'noisyOcrRuns',
  'burstReports',
  'hybridRuns',
  'e2eRuns',
  'dialoguePackRuns',
  'llmJudgeRuns',
  'hudChurnReports',
  'adversarialRuns',
  'pixelInpaintReports',
  'hudBatchRuns',
  'diacriticOcrRuns',
  'degradationSweeps',
  'assSrtAudits',
  'glossaryRuns',
  'fuzzyCacheReports',
  'resourceTelemetry',
  'speechRuns',
  'ttsRuns',
  'dubbingRuns',
  'hybridStageComparisons',
  'contrastiveRuns',
  'visualBlockTranslations',
] as const;

type EmpiricalRecordSectionKey = (typeof EMPIRICAL_RECORD_SECTION_KEYS)[number];

/**
 * Creates a normalized `UserMeasuredBenchmarksStore` with every section initialized.
 */
export function normalizeEmpiricalStore(
  partial?: Partial<UserMeasuredBenchmarksStore> | null
): UserMeasuredBenchmarksStore {
  const src = partial && typeof partial === 'object' ? partial : {};
  const store: UserMeasuredBenchmarksStore = {
    translators: { ...(src.translators ?? {}) },
    ocr: { ...(src.ocr ?? {}) },
    blindAbMatches: Array.isArray(src.blindAbMatches) ? [...src.blindAbMatches] : [],
    hardwareSnapshot: src.hardwareSnapshot ?? null,
    customScenes: Array.isArray(src.customScenes) ? [...src.customScenes] : [],
    preflightLastRun: src.preflightLastRun ?? null,
  };
  const storeMutable = store as unknown as Record<string, Record<string, unknown>>;
  const srcRecord = src as unknown as Record<string, Record<string, unknown> | undefined>;
  for (const key of EMPIRICAL_RECORD_SECTION_KEYS) {
    const val = srcRecord[key];
    storeMutable[key] = val && typeof val === 'object' && !Array.isArray(val) ? { ...val } : {};
  }
  return store;
}

function mergeById<T extends { id: string }>(
  existing: readonly T[] | undefined,
  incoming: readonly T[] | undefined
): T[] {
  const merged = new Map<string, T>();
  for (const item of existing ?? []) merged.set(item.id, item);
  for (const item of incoming ?? []) merged.set(item.id, item);
  return Array.from(merged.values());
}

function mergeEmpiricalStores(
  base: UserMeasuredBenchmarksStore,
  incoming: Partial<UserMeasuredBenchmarksStore>
): UserMeasuredBenchmarksStore {
  const next = normalizeEmpiricalStore({
    translators: { ...base.translators, ...(incoming.translators ?? {}) },
    ocr: { ...base.ocr, ...(incoming.ocr ?? {}) },
    blindAbMatches: mergeById(
      base.blindAbMatches,
      Array.isArray(incoming.blindAbMatches) ? incoming.blindAbMatches : []
    ),
    customScenes: mergeById(
      base.customScenes,
      Array.isArray(incoming.customScenes) ? incoming.customScenes : []
    ),
    hardwareSnapshot: incoming.hardwareSnapshot ?? base.hardwareSnapshot ?? null,
    preflightLastRun: incoming.preflightLastRun ?? base.preflightLastRun ?? null,
  });
  const nextMutable = next as unknown as Record<string, Record<string, unknown>>;
  const baseRecord = base as unknown as Record<string, Record<string, unknown> | undefined>;
  const incRecord = incoming as unknown as Record<string, Record<string, unknown> | undefined>;
  for (const key of EMPIRICAL_RECORD_SECTION_KEYS) {
    const baseSection = baseRecord[key] ?? {};
    const incSection = incRecord[key];
    nextMutable[key] =
      incSection && typeof incSection === 'object' && !Array.isArray(incSection)
        ? { ...baseSection, ...incSection }
        : { ...baseSection };
  }
  return next;
}

let inMemoryUserStore: UserMeasuredBenchmarksStore = normalizeEmpiricalStore();

/**
 * Loads user-measured benchmark results from localStorage (if running in browser).
 */
export function loadUserMeasuredBenchmarks(): UserMeasuredBenchmarksStore {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(USER_BENCHMARKS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<UserMeasuredBenchmarksStore>;
        inMemoryUserStore = normalizeEmpiricalStore(parsed);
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
    inMemoryUserStore = mergeEmpiricalStores(inMemoryUserStore, parsed);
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
  return normalizeEmpiricalStore({
    ...inMemoryUserStore,
    translators: {
      ...getBaselineTranslatorsRaw(),
      ...inMemoryUserStore.translators,
    },
    ocr: {
      ...getBaselineOcrRaw(),
      ...inMemoryUserStore.ocr,
    },
  });
}

function saveUserSectionEntry<K extends EmpiricalRecordSectionKey>(
  section: K,
  entryKey: string,
  value: NonNullable<UserMeasuredBenchmarksStore[K]>[string],
  rebuildCatalogs = false
): void {
  loadUserMeasuredBenchmarks();
  const storeMutable = inMemoryUserStore as unknown as Record<string, Record<string, unknown>>;
  if (!storeMutable[section]) storeMutable[section] = {};
  storeMutable[section][entryKey] = value;
  persistUserMeasuredBenchmarks();
  if (rebuildCatalogs) {
    rebuildDynamicBenchmarkCatalogs();
  }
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
  saveUserSectionEntry('subtitleChunks', `${result.translatorId}::${result.packId}`, result);
}

export function saveUserNoisyOcrBenchmark(result: NoisyOcrE2eResult): void {
  saveUserSectionEntry('noisyOcrRuns', `${result.translatorId}::${result.sampleId}`, result);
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
  saveUserSectionEntry(
    'hybridRuns',
    `${result.detectorId}+${result.recognizerId}::${result.sceneId}`,
    result
  );
}

export function saveUserE2ePipelineRun(result: E2ePipelineBenchmarkResult): void {
  saveUserSectionEntry(
    'e2eRuns',
    `${result.ocrEngineId}+${result.translatorId}::${result.sceneId}`,
    result
  );
}

export function saveUserDialoguePackEvaluation(result: ContextualDialogueEvaluation): void {
  saveUserSectionEntry('dialoguePackRuns', `${result.translatorId}::${result.packId}`, result);
}

export function saveUserLlmJudgeEvaluation(result: LlmJudgeEvaluation): void {
  saveUserSectionEntry('llmJudgeRuns', `${result.engineId}::${result.sampleId}`, result);
}

export function saveUserHudChurnReport(report: HudChurnReport): void {
  saveUserSectionEntry('hudChurnReports', report.ocrEngineId, report);
}

export function saveUserAdversarialSuite(summary: AdversarialSuiteSummary): void {
  saveUserSectionEntry('adversarialRuns', summary.translatorId, summary);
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
  saveUserSectionEntry('hudBatchRuns', `${result.translatorId}::${result.packId}`, result);
}

export function saveUserDiacriticsRtlReport(report: DiacriticsRtlOcrReport): void {
  saveUserSectionEntry('diacriticOcrRuns', report.ocrEngineId, report);
}

export function saveUserDegradationSweep(report: DegradationSweepReport): void {
  saveUserSectionEntry('degradationSweeps', `${report.ocrEngineId}::${report.sceneId}`, report);
}

export function saveUserAssSrtAudit(result: AssSrtDeepAuditResult): void {
  saveUserSectionEntry('assSrtAudits', `${result.translatorId}::${result.packId}`, result);
}

export function saveUserGlossaryComplianceResult(result: GlossaryComplianceResult): void {
  saveUserSectionEntry('glossaryRuns', `${result.translatorId}::${result.packId}`, result);
}

export function saveUserFuzzyCacheReport(report: FuzzyCacheBenchmarkResult): void {
  saveUserSectionEntry('fuzzyCacheReports', report.scenarioId, report);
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
  saveUserSectionEntry('resourceTelemetry', delta.engineId, delta);
}

export function saveUserSttBenchmark(result: SttBenchmarkResult): void {
  saveUserSectionEntry('speechRuns', result.engineId, result);
}

export function saveUserTtsBenchmark(result: TtsBenchmarkResult): void {
  saveUserSectionEntry('ttsRuns', result.engineId, result);
}

export function saveUserDubbingBenchmark(result: DubbingLoopBenchmarkResult): void {
  saveUserSectionEntry('dubbingRuns', `${result.engineId}+${result.asrEngineId}`, result);
}

export function saveUserHybridComparison(comparison: HybridVsSingleComparison): void {
  saveUserSectionEntry('hybridStageComparisons', comparison.id, comparison);
}

export function saveUserPreflightReport(report: ScraperPreflightReport): void {
  loadUserMeasuredBenchmarks();
  inMemoryUserStore.preflightLastRun = report;
  persistUserMeasuredBenchmarks();
}

export function saveUserContrastiveSuite(result: ContrastiveSuiteResult): void {
  saveUserSectionEntry('contrastiveRuns', result.translatorId, result, true);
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
 * Extracts OCR and Translator benchmark profiles solely from the supplied empirical store
 * for Snapshot Diff regression comparison ("Przed vs Po"), without mixing live `inMemoryUserStore`.
 */
export function buildSnapshotProfilesFromStore(store: UserMeasuredBenchmarksStore): {
  ocrProfiles: OcrEngineBenchmarkProfile[];
  translatorProfiles: TranslatorEngineBenchmarkProfile[];
} {
  const corpus = buildTranslationCorpusFromEmpiricalStore(store);
  const ocrProfiles = buildOcrProfilesFromStore(store, registeredDynamicOcr, store.ocr);
  const translatorProfiles = buildTranslatorProfilesFromStore(
    store,
    corpus,
    registeredDynamicTranslators,
    store.translators
  );
  return { ocrProfiles, translatorProfiles };
}

// Initialize catalogs on module load
rebuildDynamicBenchmarkCatalogs();

// ---------------------------------------------------------------------------
// 8. Core Lookup & Real Layout-Solver Evaluation Pipeline
// ---------------------------------------------------------------------------

export function getOcrBenchmarkById(id: string): OcrEngineBenchmarkProfile {
  const clean = stripPluginPrefixes(id).toLowerCase();
  const canonical = canonicalizeOcrId(id);
  return (
    OCR_ENGINE_BENCHMARKS.find(
      (e) => e.id.toLowerCase() === clean || canonicalizeOcrId(e.id) === canonical
    ) || OCR_ENGINE_BENCHMARKS[0]
  );
}

export function getTranslatorBenchmarkById(id: string): TranslatorEngineBenchmarkProfile {
  return (
    findTranslatorProfileByAlias(id, TRANSLATOR_ENGINE_BENCHMARKS) ||
    TRANSLATOR_ENGINE_BENCHMARKS[0]
  );
}

function getOverlayEvaluatorContext() {
  return {
    translatorBenchmarks: TRANSLATOR_ENGINE_BENCHMARKS,
    getMergedStore: getMergedEmpiricalStore,
    getOcrBenchmarkById,
    getTranslatorBenchmarkById,
    findBestPlainTextMatch,
  };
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

