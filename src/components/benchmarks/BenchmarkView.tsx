import React, { useState, useMemo, useCallback, useEffect, useRef, Suspense } from 'react';
import {
  PendingEngineCard,
  PendingFilterBar,
  PendingStatusBadge,
} from './BenchmarkPendingCards';
import { useTranslation } from '../../i18n';
import type { AppSettings } from '../../types';
import { api } from '../../api/tauri';
import { isBrowserPolyfillRuntime } from '../../api/tauriBrowserPolyfill';
import { logger } from '../../services/logger';
import { soundEffects, lazyWithRetry } from '../../shared-ui';
import {
  renderSceneSourceToBase64Png,
  renderSceneSourceToBase64PngAsync,
  renderSceneCropToBase64Png,
  renderHudChurnFrameToBase64Png,
  readImageBlobToBase64Png,
} from '../../services/sceneCanvasRenderer';
import { matchOcrLinesToBlocks } from '../../services/benchmarkMetrics';
import {
  BENCHMARK_SCHEMA_VERSION,
  BENCHMARK_USE_CASES,
  OCR_ENGINE_BENCHMARKS,
  TRANSLATOR_ENGINE_BENCHMARKS,
  VISUAL_BENCHMARK_SCENES,
  REAL_WORLD_BENCHMARK_SCENES,
  EMPTY_FRAME_BENCHMARK_SCENES,
  ALL_VISUAL_BENCHMARK_SCENES,
  TRANSLATION_BENCHMARK_CORPUS,
  CROSS_LANG_TRANSLATION_SAMPLES,
  DICTIONARY_BENCHMARK_SAMPLES,
  HUD_CHURN_FRAME_COUNT,
  ADVERSARIAL_EDGE_CASES,
  HUD_BATCH_BENCHMARK_PACKS,
  FUZZY_CACHE_SCENARIOS,
  HYBRID_COMBO_PRESETS,
  evaluateOverlayAndGhosting,
  evaluateTranslationSample,
  getTopEnginesForUseCase,
  runLocalBenchmarkSuite,
  saveUserMeasuredTranslatorEngine,
  hydrateUserMeasuredBenchmarksFromJson,
  registerDynamicExtensionMetadata,
  exportAllMeasuredBenchmarksJson,
  getMergedEmpiricalStore,
  classifyBenchmarkError,
  resolveSceneOcrLang,
  evaluateSubtitleChunkBatch,
  evaluateFrameStability,
  evaluateBurstStressResult,
  assessProfileConsistency,
  computeCer,
  cleanOcrTextVisiglot,
  SUBTITLE_CHUNK_BENCHMARK_PACKS,
  NOISY_OCR_E2E_SAMPLES,
  evaluateHybridPipelineCombo,
  evaluateHybridCropMetrics,
  evaluateE2ePipelineRun,
  CONTEXTUAL_DIALOGUE_PACKS,
  evaluateContextualDialoguePack,
  buildLlmJudgePrompt,
  parseLlmJudgeResponse,
  evaluateHudChurnSequence,
  evaluateAdversarialCase,
  summarizeAdversarialSuite,
  collectBrowserHardwareSnapshot,
  compareBenchmarkSnapshotJson,
  computeEloStandings,
  pickBlindAbPair,
  getUserCustomScenes,
  getAllVisualBenchmarkScenesWithCustom,
  saveUserSubtitleChunkBenchmark,
  saveUserNoisyOcrBenchmark,
  saveUserOcrStabilityReport,
  saveUserTranslatorBurstReport,
  saveUserHybridPipelineResult,
  saveUserE2ePipelineRun,
  saveUserDialoguePackEvaluation,
  saveUserLlmJudgeEvaluation,
  saveUserHudChurnReport,
  saveUserAdversarialSuite,
  saveUserHardwareSnapshot,
  saveUserPixelInpaintReport,
  detectStubOrEchoTranslation,
  type BenchmarkErrorCategory,
  type BenchmarkErrorClassification,
  type BenchmarkUseCaseId,
  type LiveBenchmarkRunSummary,
  type OcrEngineBenchmarkProfile,
  type TranslatorEngineBenchmarkProfile,
  type RawMeasuredTranslatorSample,
  type SubtitleChunkBenchmarkResult,
  type NoisyOcrE2eResult,
  type FrameStabilityReport,
  type BurstStressReport,
  type BurstStressTrial,
  type HybridCropTrial,
  type HybridCropEvaluation,
  type E2ePipelineBenchmarkResult,
  type ContextualDialogueEvaluation,
  type LlmJudgeEvaluation,
  type PixelInpaintQualityResult,
  type HudChurnReport,
  type AdversarialSuiteSummary,
  type HardwareTelemetryInfo,
  type SnapshotDiffReport,
  type BlindAbMatchRecord,
  type TranslationBenchmarkSample,
  type VisualBenchmarkScene,
  type HudBatchBenchmarkResult,
  type DiacriticsRtlOcrReport,
  type DegradationSweepReport,
  type AssSrtDeepAuditResult,
  type GlossaryComplianceResult,
  type FuzzyCacheBenchmarkResult,
  type ProcessResourceDelta,
  type ScraperPreflightReport,
  type HybridVsSingleComparison,
  type SttBenchmarkResult,
  type TtsBenchmarkResult,
  type ContrastiveSuiteResult,
  type PairwiseLlmJudgeResult,
} from '../../services/benchmarkEngine';
import type { InspectorLayerMode } from './OverlayInspectorCanvas';
import {
  computeMissingBenchmarksSummary,
  getSeriesColor,
  mergeTranslatorSampleMaps,
  resolveDefaultComparedIds,
  type MissingBenchmarksSummary,
} from './benchmarkPresentation';
import {
  summarizeEngineAvailability,
  type BenchmarkRepeatMode,
} from '../../services/benchmarkEnhancements';
import { AdvisorTab } from './AdvisorTab';
import {
  applyComboBenchmarkSelection,
  applyOcrBenchmarkSelection,
  applyTranslatorBenchmarkSelection,
  resolveActiveOcrExecutionProfile,
} from './benchmarkApplyConfig';
import { useBenchmarkRunner } from './useBenchmarkRunner';
import { BenchmarkHeaderBanner, type BenchmarkSubTab } from './BenchmarkHeaderBanner';
import { useBenchmarkPhase3Labs } from './useBenchmarkPhase3Labs';
import type { MatrixDomainMode, MatrixStatusFilter } from './ChartsMatrixTab';
import type { SnapshotModalTab } from './SnapshotDiffModal';

const ChartsMatrixTab = lazyWithRetry(() =>
  import('./ChartsMatrixTab').then((m) => ({ default: m.ChartsMatrixTab }))
);
const OverlayInspectorTab = lazyWithRetry(() =>
  import('./OverlayInspectorTab').then((m) => ({ default: m.OverlayInspectorTab }))
);
const LiveRunnerTab = lazyWithRetry(() =>
  import('./LiveRunnerTab').then((m) => ({ default: m.LiveRunnerTab }))
);
const EngineDrilldownModal = lazyWithRetry(() =>
  import('./EngineDrilldownModal').then((m) => ({ default: m.EngineDrilldownModal }))
);
const SnapshotDiffModal = lazyWithRetry(() =>
  import('./SnapshotDiffModal').then((m) => ({ default: m.SnapshotDiffModal }))
);

export interface BenchmarkViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  onNavigateSettings?: () => void;
}

export const BenchmarkView: React.FC<BenchmarkViewProps> = ({
  settings,
  onUpdateSettings,
  onShowToast,
  onNavigateSettings,
}) => {
  const { t } = useTranslation();

  // Revision counter incremented whenever new empirical measurements are saved
  const [catalogRevision, setCatalogRevision] = useState<number>(0);

  // Hydrate any saved measurements from AppSettings.plugin_configs on mount
  useEffect(() => {
    let cancelled = false;
    const savedJson = settings.plugin_configs?.visiglot_measured_benchmarks?.json;
    if (typeof savedJson === 'string' && savedJson) {
      if (hydrateUserMeasuredBenchmarksFromJson(savedJson)) {
        Promise.resolve().then(() => {
          if (!cancelled) setCatalogRevision((r) => r + 1);
        });
      }
    }
    Promise.all([
      api.reloadDynamicTranslators().catch(() => []),
      api.reloadDynamicOcrEngines().catch(() => []),
    ]).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [settings.plugin_configs?.visiglot_measured_benchmarks?.json]);

  const [activeSubTab, setActiveSubTab] = useState<BenchmarkSubTab>('advisor');
  const [selectedUseCaseId, setSelectedUseCaseId] =
    useState<BenchmarkUseCaseId>('inplace_game_hud');
  const [showMethodology, setShowMethodology] = useState<boolean>(false);

  // Tab 1: Category filter and search query for pending OCR engines
  const [ocrPendingFilter, setOcrPendingFilter] = useState<'all' | BenchmarkErrorCategory>('all');
  const [ocrSearchQuery, setOcrSearchQuery] = useState('');

  // Tab 1: Category filter and search query for pending Translator engines
  const [translatorPendingFilter, setTranslatorPendingFilter] = useState<'all' | BenchmarkErrorCategory>('all');
  const [translatorSearchQuery, setTranslatorSearchQuery] = useState('');

  // Charts & Matrix states
  const [matrixMode, setMatrixMode] = useState<MatrixDomainMode>('translator');
  const [statusFilter, setStatusFilter] = useState<MatrixStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortColumn, setSortColumn] = useState<string>('overallScore');
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const [comparedOcrIds, setComparedOcrIds] = useState<string[]>([
    'windows_ocr',
    'rapid_ocr',
    'tesseract',
  ]);
  const [comparedTranslatorIds, setComparedTranslatorIds] = useState<string[]>([
    'GoogleFree',
    'BingFree',
    'DeepL',
  ]);

  // Visual Overlay & Ghosting Inspector states (defaults to built-in windows_ocr + GoogleFree)
  const [selectedSceneId, setSelectedSceneId] = useState<string>(
    VISUAL_BENCHMARK_SCENES[0].id
  );
  const [inspectorOcrId, setInspectorOcrId] = useState<string>('windows_ocr');
  const [inspectorTranslatorId, setInspectorTranslatorId] =
    useState<string>('GoogleFree');
  const [layerMode, setLayerMode] = useState<InspectorLayerMode>('final_overlay');
  const [fontSizeOffset, setFontSizeOffset] = useState<number>(0);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);

  // Live Benchmark Runner shared state (batch/single execution lives in useBenchmarkRunner)
  const [testingEngineId, setTestingEngineId] = useState<string | null>(null);
  const [testingProgressText, setTestingProgressText] = useState<string>('');
  const [repeatMode, setRepeatMode] = useState<BenchmarkRepeatMode>(1);
  const cancelBatchRef = useRef<boolean>(false);
  const [isRunningBatchPixelAudit, setIsRunningBatchPixelAudit] = useState<boolean>(false);
  const [drilldownModal, setDrilldownModal] = useState<{
    mode: 'drilldown' | 'diff';
    engineType: 'ocr' | 'translator';
    engineId: string;
    diffEngineBId?: string;
  } | null>(null);
  const [snapshotModalTab, setSnapshotModalTab] = useState<SnapshotModalTab | null>(null);

  // Sync live dynamic extensions (including any custom user plugins) into benchmark engine
  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([
      api.getDynamicTranslators(),
      api.getDynamicOcrEngines(),
    ]).then(([transRes, ocrRes]) => {
      if (cancelled) return;
      const trans = transRes.status === 'fulfilled' ? transRes.value : [];
      const ocr = ocrRes.status === 'fulfilled' ? ocrRes.value : [];
      if (trans.length > 0 || ocr.length > 0) {
        registerDynamicExtensionMetadata(trans, ocr);
        setCatalogRevision((r) => r + 1);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const [liveSummary, setLiveSummary] = useState<LiveBenchmarkRunSummary | null>(() =>
    runLocalBenchmarkSuite('GoogleFree')
  );
  const [selectedCorpusSampleId, setSelectedCorpusSampleId] = useState<string>(
    TRANSLATION_BENCHMARK_CORPUS[0].id
  );
  const [corpusDomainFilter, setCorpusDomainFilter] = useState<string>('all');
  const [corpusDirection, setCorpusDirection] = useState<
    'main' | 'cross_lang' | 'dictionary' | 'contrastive'
  >('main');
  const [includeSimulated, setIncludeSimulated] = useState<boolean>(false);
  const [contrastiveResult, setContrastiveResult] = useState<ContrastiveSuiteResult | null>(() => {
    const store = getMergedEmpiricalStore();
    return Object.values(store.contrastiveRuns ?? {})[0] ?? null;
  });
  const [pairwiseJudgeResult, setPairwiseJudgeResult] = useState<PairwiseLlmJudgeResult | null>(
    null
  );
  const [isRunningPairwiseJudge, setIsRunningPairwiseJudge] = useState<boolean>(false);

  // Visiglot Specialized Labs state (Tab 4)
  const [selectedChunkPackId, setSelectedChunkPackId] = useState<string>(
    SUBTITLE_CHUNK_BENCHMARK_PACKS[0].id
  );
  const [selectedLabTranslatorId, setSelectedLabTranslatorId] = useState<string>('GoogleFree');
  const [selectedNoisySampleId, setSelectedNoisySampleId] = useState<string>(
    NOISY_OCR_E2E_SAMPLES[0].id
  );
  const [stabilityOcrId, setStabilityOcrId] = useState<string>('windows_ocr');
  const [chunkBenchResult, setChunkBenchResult] = useState<SubtitleChunkBenchmarkResult | null>(null);
  const [noisyBenchResult, setNoisyBenchResult] = useState<NoisyOcrE2eResult | null>(null);
  const [stabilityReport, setStabilityReport] = useState<FrameStabilityReport | null>(null);
  const [realismLevel, setRealismLevel] = useState<'clean' | 'compressed_hud'>('clean');
  const [burstTranslatorId, setBurstTranslatorId] = useState<string>('GoogleFree');
  const [burstReport, setBurstReport] = useState<BurstStressReport | null>(null);
  const [hybridRunResult, setHybridRunResult] = useState<HybridCropEvaluation | null>(null);
  const [dpiScaleReport, setDpiScaleReport] = useState<
    Array<{
      scale: number;
      label: string;
      durationMs: number;
      cerAccuracyPct: number;
      linesCount: number;
    }> | null
  >(null);

  // Real User Screenshot OCR Lab state (Tab 4)
  const [customShotPreview, setCustomShotPreview] = useState<string | null>(null);
  const [customShotBase64, setCustomShotBase64] = useState<string | null>(null);
  const [customShotDims, setCustomShotDims] = useState<{ width: number; height: number } | null>(null);
  const [customShotOcrId, setCustomShotOcrId] = useState<string>('windows_ocr');
  const [customShotLang, setCustomShotLang] = useState<string>('auto');
  const [customShotGroundTruth, setCustomShotGroundTruth] = useState<string>('');
  const [customShotResult, setCustomShotResult] = useState<{
    recognizedText: string;
    cleanedText: string;
    linesCount: number;
    rustInpaintCount: number;
    durationMs: number;
    cerAccuracyPct: number | null;
    strippedIcons: number;
  } | null>(null);

  // Credibility Labs State: True E2E Pipeline, Contextual Dialogue & LLM-as-a-Judge
  const [e2eOcrId, setE2eOcrId] = useState<string>('ocr_space');
  const [e2eTranslatorId, setE2eTranslatorId] = useState<string>('GoogleFree');
  const [e2eSceneId, setE2eSceneId] = useState<string>(REAL_WORLD_BENCHMARK_SCENES[0].id);
  const [e2eResult, setE2eResult] = useState<E2ePipelineBenchmarkResult | null>(null);
  const [selectedDialoguePackId, setSelectedDialoguePackId] = useState<string>(
    CONTEXTUAL_DIALOGUE_PACKS[0].id
  );
  const [dialogueEvalResult, setDialogueEvalResult] =
    useState<ContextualDialogueEvaluation | null>(null);
  const [llmJudgeByKey, setLlmJudgeByKey] = useState<Record<string, LlmJudgeEvaluation>>(() => ({
    ...(getMergedEmpiricalStore().llmJudgeRuns || {}),
  }));
  const [evaluatingJudgeKey, setEvaluatingJudgeKey] = useState<string | null>(null);
  const [llmJudgeError, setLlmJudgeError] = useState<string | null>(null);

  // Advanced Labs State (Pixel PSNR/SSIM, HUD Churn 8x, Adversarial BiDi/Injection, Snapshot Diff, Hardware, Blind A/B Elo)
  const [pixelInpaintQuality, setPixelInpaintQuality] = useState<PixelInpaintQualityResult | null>(null);
  const handlePixelQualityComputed = useCallback((quality: PixelInpaintQualityResult | null) => {
    setPixelInpaintQuality((prev) => {
      if (prev === null && quality === null) return prev;
      if (
        prev &&
        quality &&
        prev.psnrDb === quality.psnrDb &&
        prev.ssimPct === quality.ssimPct &&
        prev.perimeterDeltaE === quality.perimeterDeltaE &&
        prev.cleanScore100 === quality.cleanScore100 &&
        prev.evaluatedPixels === quality.evaluatedPixels
      ) {
        return prev;
      }
      return quality;
    });
  }, []);

  const [hardwareInfo, setHardwareInfo] = useState<HardwareTelemetryInfo>(() =>
    collectBrowserHardwareSnapshot()
  );
  useEffect(() => {
    let cancelled = false;
    api
      .getSystemDiagnostics()
      .then((diag) => {
        if (cancelled) return;
        const snap = collectBrowserHardwareSnapshot(diag);
        setHardwareInfo(snap);
        saveUserHardwareSnapshot(snap);
      })
      .catch(() => {
        if (cancelled) return;
        const snap = collectBrowserHardwareSnapshot(null);
        setHardwareInfo(snap);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const [hudChurnReport, setHudChurnReport] = useState<HudChurnReport | null>(() => {
    const store = getMergedEmpiricalStore();
    return store.hudChurnReports?.['windows_ocr'] ?? null;
  });
  const [adversarialSuite, setAdversarialSuite] = useState<AdversarialSuiteSummary | null>(() => {
    const store = getMergedEmpiricalStore();
    return store.adversarialRuns?.['GoogleFree'] ?? null;
  });
  const [selectedHudBatchPackId, setSelectedHudBatchPackId] = useState<string>(
    HUD_BATCH_BENCHMARK_PACKS[0].id
  );
  const [hudBatchResult, setHudBatchResult] = useState<HudBatchBenchmarkResult | null>(() => {
    const store = getMergedEmpiricalStore();
    return Object.values(store.hudBatchRuns ?? {})[0] ?? null;
  });
  const [diacriticsRtlReport, setDiacriticsRtlReport] = useState<DiacriticsRtlOcrReport | null>(() => {
    const store = getMergedEmpiricalStore();
    return Object.values(store.diacriticOcrRuns ?? {})[0] ?? null;
  });
  const [degradationSweepReport, setDegradationSweepReport] = useState<DegradationSweepReport | null>(() => {
    const store = getMergedEmpiricalStore();
    return Object.values(store.degradationSweeps ?? {})[0] ?? null;
  });
  const [assDeepAuditResult, setAssDeepAuditResult] = useState<AssSrtDeepAuditResult | null>(() => {
    const store = getMergedEmpiricalStore();
    return Object.values(store.assSrtAudits ?? {})[0] ?? null;
  });
  const [glossaryResult, setGlossaryResult] = useState<GlossaryComplianceResult | null>(() => {
    const store = getMergedEmpiricalStore();
    return Object.values(store.glossaryRuns ?? {})[0] ?? null;
  });
  const [fuzzyCacheReport, setFuzzyCacheReport] = useState<FuzzyCacheBenchmarkResult | null>(() => {
    const store = getMergedEmpiricalStore();
    return store.fuzzyCacheReports?.[FUZZY_CACHE_SCENARIOS[0].id] ?? null;
  });

  // Phase 3 Labs State (Points 1, 4, 5, 6)
  const customScenes = useMemo<VisualBenchmarkScene[]>(() => {
    void catalogRevision;
    return getUserCustomScenes();
  }, [catalogRevision]);

  const [resourceDelta, setResourceDelta] = useState<ProcessResourceDelta | null>(() => {
    const store = getMergedEmpiricalStore();
    return Object.values(store.resourceTelemetry ?? {})[0] ?? null;
  });
  const [preflightReport, setPreflightReport] = useState<ScraperPreflightReport | null>(() => {
    const store = getMergedEmpiricalStore();
    return store.preflightLastRun ?? null;
  });
  const [selectedHybridComboId, setSelectedHybridComboId] = useState<string>(
    HYBRID_COMBO_PRESETS[0].id
  );
  const [hybridVsSingleComparison, setHybridVsSingleComparison] =
    useState<HybridVsSingleComparison | null>(() => {
      const store = getMergedEmpiricalStore();
      return Object.values(store.hybridStageComparisons ?? {})[0] ?? null;
    });
  const [sttEngineId, setSttEngineId] = useState<string>('whisper_local');
  const [sttResult, setSttResult] = useState<SttBenchmarkResult | null>(() => {
    const store = getMergedEmpiricalStore();
    return Object.values(store.speechRuns ?? {})[0] ?? null;
  });
  const [ttsEngineId, setTtsEngineId] = useState<string>('edge_tts');
  const [ttsResult, setTtsResult] = useState<TtsBenchmarkResult | null>(() => {
    const store = getMergedEmpiricalStore();
    return Object.values(store.ttsRuns ?? {})[0] ?? null;
  });

  const [baselineSnapshotJson, setBaselineSnapshotJson] = useState<string | null>(null);
  const [baselineSnapshotLabel, setBaselineSnapshotLabel] = useState<string>('Migawka Bazowa A');
  const snapshotDiffReport: SnapshotDiffReport | null = useMemo(() => {
    void catalogRevision;
    if (!baselineSnapshotJson) return null;
    return compareBenchmarkSnapshotJson(baselineSnapshotJson, baselineSnapshotLabel);
  }, [baselineSnapshotJson, baselineSnapshotLabel, catalogRevision]);

  const [blindSeed, setBlindSeed] = useState<number>(1);
  const [blindMatches, setBlindMatches] = useState<BlindAbMatchRecord[]>(() => [
    ...(getMergedEmpiricalStore().blindAbMatches || []),
  ]);
  const [lastRevealedMatch, setLastRevealedMatch] = useState<{
    engineAId: string;
    engineBId: string;
    winner: 'a' | 'b' | 'tie';
  } | null>(null);
  const blindPair = useMemo(
    () =>
      pickBlindAbPair(
        TRANSLATION_BENCHMARK_CORPUS,
        blindMatches,
        selectedCorpusSampleId,
        blindSeed
      ),
    [blindMatches, selectedCorpusSampleId, blindSeed]
  );
  const blindEloStandings = useMemo(() => {
    void catalogRevision;
    return computeEloStandings(
      blindMatches,
      TRANSLATOR_ENGINE_BENCHMARKS.filter((t) => t.tested).map((t) => t.id)
    );
  }, [blindMatches, catalogRevision]);

  // Sync current empirical store to AppSettings.plugin_configs
  const syncEmpiricalStoreToSettings = useCallback(() => {
    try {
      const jsonStr = exportAllMeasuredBenchmarksJson();
      const updated: AppSettings = {
        ...settings,
        plugin_configs: {
          ...(settings.plugin_configs || {}),
          visiglot_measured_benchmarks: { json: jsonStr },
        },
      };
      onUpdateSettings(updated);
    } catch {
      // Ignore settings sync error if offline
    }
  }, [settings, onUpdateSettings]);

  const availabilitySummary = useMemo(() => {
    void catalogRevision;
    return summarizeEngineAvailability(OCR_ENGINE_BENCHMARKS, TRANSLATOR_ENGINE_BENCHMARKS);
  }, [catalogRevision]);

  const testedOcrCount = availabilitySummary.ocrTested;
  const pendingOcrCount = OCR_ENGINE_BENCHMARKS.length - testedOcrCount;
  const testedTranslatorCount = availabilitySummary.trTested;
  const pendingTranslatorCount = TRANSLATOR_ENGINE_BENCHMARKS.length - testedTranslatorCount;

  const useCaseRanking = useMemo(() => {
    void catalogRevision;
    return getTopEnginesForUseCase(selectedUseCaseId, { includeSimulated });
  }, [selectedUseCaseId, includeSimulated, catalogRevision]);

  const testedOcrIds = useMemo(() => {
    void catalogRevision;
    return OCR_ENGINE_BENCHMARKS.filter((e) => e.tested).map((e) => e.id);
  }, [catalogRevision]);
  const testedTranslatorIds = useMemo(() => {
    void catalogRevision;
    return TRANSLATOR_ENGINE_BENCHMARKS.filter((e) => e.tested).map((e) => e.id);
  }, [catalogRevision]);

  const effectiveComparedOcrIds = useMemo(
    () => resolveDefaultComparedIds(testedOcrIds, comparedOcrIds, 3),
    [testedOcrIds, comparedOcrIds]
  );
  const effectiveComparedTranslatorIds = useMemo(
    () => resolveDefaultComparedIds(testedTranslatorIds, comparedTranslatorIds, 3),
    [testedTranslatorIds, comparedTranslatorIds]
  );

  // Memoized categorized OCR pending items with diagnosis & counts
  const ocrPendingCategorized = useMemo(() => {
    return useCaseRanking.ocrPending.map((eng) => {
      const classification =
        eng.errorClassification ||
        classifyBenchmarkError(eng.pendingReason, eng.failedOnUserPc);
      return {
        engine: eng,
        classification,
      };
    });
  }, [useCaseRanking.ocrPending]);

  const ocrCategoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: ocrPendingCategorized.length };
    for (const item of ocrPendingCategorized) {
      const cat = item.classification.category;
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return counts;
  }, [ocrPendingCategorized]);

  const effectiveOcrPendingFilter: 'all' | BenchmarkErrorCategory =
    ocrPendingFilter !== 'all' && (ocrCategoryCounts[ocrPendingFilter] || 0) === 0
      ? 'all'
      : ocrPendingFilter;

  const filteredOcrPending = useMemo(() => {
    return ocrPendingCategorized.filter(({ engine, classification }) => {
      if (effectiveOcrPendingFilter !== 'all' && classification.category !== effectiveOcrPendingFilter) {
        return false;
      }
      if (ocrSearchQuery.trim()) {
        const q = ocrSearchQuery.toLowerCase();
        const matchName = engine.name.toLowerCase().includes(q);
        const matchReason = (engine.pendingReason || '').toLowerCase().includes(q);
        const matchCat = classification.label.toLowerCase().includes(q);
        if (!matchName && !matchReason && !matchCat) return false;
      }
      return true;
    });
  }, [ocrPendingCategorized, effectiveOcrPendingFilter, ocrSearchQuery]);

  // Memoized categorized Translator pending items with diagnosis & counts
  const translatorPendingCategorized = useMemo(() => {
    return useCaseRanking.translatorPending.map((eng) => {
      const classification =
        eng.errorClassification ||
        classifyBenchmarkError(eng.pendingReason, eng.failedOnUserPc);
      return {
        engine: eng,
        classification,
      };
    });
  }, [useCaseRanking.translatorPending]);

  const translatorCategoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: translatorPendingCategorized.length };
    for (const item of translatorPendingCategorized) {
      const cat = item.classification.category;
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return counts;
  }, [translatorPendingCategorized]);

  const effectiveTranslatorPendingFilter: 'all' | BenchmarkErrorCategory =
    translatorPendingFilter !== 'all' &&
    (translatorCategoryCounts[translatorPendingFilter] || 0) === 0
      ? 'all'
      : translatorPendingFilter;

  const filteredTranslatorPending = useMemo(() => {
    return translatorPendingCategorized.filter(({ engine, classification }) => {
      if (
        effectiveTranslatorPendingFilter !== 'all' &&
        classification.category !== effectiveTranslatorPendingFilter
      ) {
        return false;
      }
      if (translatorSearchQuery.trim()) {
        const q = translatorSearchQuery.toLowerCase();
        const matchName = engine.name.toLowerCase().includes(q);
        const matchReason = (engine.pendingReason || '').toLowerCase().includes(q);
        const matchCat = classification.label.toLowerCase().includes(q);
        if (!matchName && !matchReason && !matchCat) return false;
      }
      return true;
    });
  }, [translatorPendingCategorized, effectiveTranslatorPendingFilter, translatorSearchQuery]);

  const selectedScene = useMemo(() => {
    void catalogRevision;
    const allWithCustom = getAllVisualBenchmarkScenesWithCustom();
    return (
      allWithCustom.find((s) => s.id === selectedSceneId) ||
      VISUAL_BENCHMARK_SCENES[0]
    );
  }, [selectedSceneId, catalogRevision]);

  const inspectorEvaluation = useMemo(() => {
    void catalogRevision;
    return evaluateOverlayAndGhosting(
      selectedScene,
      inspectorOcrId,
      inspectorTranslatorId,
      fontSizeOffset
    );
  }, [selectedScene, inspectorOcrId, inspectorTranslatorId, fontSizeOffset, catalogRevision]);

  useEffect(() => {
    if (!pixelInpaintQuality || selectedScene.isEmptyFrame) return;
    let cancelled = false;
    if (saveUserPixelInpaintReport(inspectorOcrId, selectedScene.id, pixelInpaintQuality)) {
      Promise.resolve().then(() => {
        if (!cancelled) setCatalogRevision((r) => r + 1);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [inspectorOcrId, selectedScene.id, selectedScene.isEmptyFrame, pixelInpaintQuality]);

  const activeBlockEval = useMemo(() => {
    if (selectedBlockId) {
      const found = inspectorEvaluation.blocks.find(
        (b) => b.blockId === selectedBlockId
      );
      if (found) return found;
    }
    return inspectorEvaluation.blocks[0] || null;
  }, [inspectorEvaluation, selectedBlockId]);

  const handleApplyCombo = useCallback(
    (ocrId: string, translatorId: string) => {
      onUpdateSettings(applyComboBenchmarkSelection(settings, ocrId, translatorId));
      soundEffects.playSuccessChime();
      logger.info(
        'Benchmark',
        `Zastosowano zestaw z benchmarku: OCR=${ocrId}, Translator=${translatorId}`
      );
      onShowToast?.(
        t('benchmarks.appliedComboToast', {
          defaultValue: `Aktywowano zestaw: ${ocrId} + ${translatorId}`,
          ocr: ocrId,
          translator: translatorId,
        }),
        'success'
      );
    },
    [settings, onUpdateSettings, onShowToast, t]
  );

  const handleApplySingleOcr = useCallback(
    (ocrId: string) => {
      onUpdateSettings(applyOcrBenchmarkSelection(settings, ocrId));
      soundEffects.playSuccessChime();
      logger.info('Benchmark', `Activated OCR engine from podium: ${ocrId}`);
      onShowToast?.(
        t('benchmarks.view.activatedOcrToast', {
          engine: ocrId,
          defaultValue: 'Activated OCR engine: {{engine}}',
        }),
        'success'
      );
    },
    [settings, onUpdateSettings, onShowToast, t]
  );

  const handleApplySingleTranslator = useCallback(
    (translatorId: string) => {
      onUpdateSettings(applyTranslatorBenchmarkSelection(settings, translatorId));
      soundEffects.playSuccessChime();
      logger.info('Benchmark', `Activated translator from podium: ${translatorId}`);
      onShowToast?.(
        t('benchmarks.view.activatedTranslatorToast', {
          engine: translatorId,
          defaultValue: 'Activated translator: {{engine}}',
        }),
        'success'
      );
    },
    [settings, onUpdateSettings, onShowToast, t]
  );

  const missingSummary = useMemo<MissingBenchmarksSummary>(() => {
    void catalogRevision;
    const store = getMergedEmpiricalStore();
    return computeMissingBenchmarksSummary({
      ocrEngines: OCR_ENGINE_BENCHMARKS,
      translatorEngines: TRANSLATOR_ENGINE_BENCHMARKS,
      recordedOcr: store.ocr,
      recordedTranslators: store.translators,
      allSceneIds: ALL_VISUAL_BENCHMARK_SCENES.map((sc) => sc.id),
      coreSceneIds: VISUAL_BENCHMARK_SCENES.map((sc) => sc.id),
      realWorldSceneIds: REAL_WORLD_BENCHMARK_SCENES.map((sc) => sc.id),
      emptyFrameSceneIds: EMPTY_FRAME_BENCHMARK_SCENES.map((sc) => sc.id),
      corpusSampleKeys: TRANSLATION_BENCHMARK_CORPUS.map((sp) => sp.rawSampleKey),
    });
  }, [catalogRevision]);

  const {
    isBatchRunning,
    isQuickTestingActivePair,
    isStopping,
    lastMultiRunStats,
    handleStopTest,
    handleCancelBatch,
    handleTestSingleTranslator,
    handleTestSingleOcr,
    handleQuickTestActivePair,
    handleRunRealWorldOcrPack,
    handleRunEmptyFrameFpTest,
    handleFillMissingScenesForOcr,
    handleFillAllMissingBenchmarks,
    handleBatchTestPendingOnPc,
  } = useBenchmarkRunner({
    settings,
    repeatMode,
    realismLevel,
    inspectorTranslatorId,
    selectedScene,
    missingSummary,
    comparedOcrIds,
    comparedTranslatorIds,
    testingEngineId,
    setTestingEngineId,
    setTestingProgressText,
    cancelBatchRef,
    setComparedOcrIds,
    setComparedTranslatorIds,
    setCatalogRevision,
    setLiveSummary,
    setResourceDelta,
    syncEmpiricalStoreToSettings,
    onShowToast,
    t,
  });

  const getActiveExecutionProfile = useCallback(
    (engineId: string) => resolveActiveOcrExecutionProfile(settings.ocr, engineId),
    [settings.ocr]
  );

  const getLiveOcrConsistency = useCallback(
    (engine: OcrEngineBenchmarkProfile) => {
      const activeProf = getActiveExecutionProfile(engine.id);
      return assessProfileConsistency({
        id: engine.id,
        tested: engine.tested,
        testedScenesCount: engine.testedScenesCount ?? 0,
        totalScenesCount: engine.totalScenesCount ?? VISUAL_BENCHMARK_SCENES.length,
        warmP50Ms: engine.warmP50Ms || engine.avgLatencyMs,
        executionProfile: engine.executionProfile,
        activeDevice: activeProf.device,
        datasetVersion: engine.datasetVersion,
        currentSchemaVersion: BENCHMARK_SCHEMA_VERSION,
      });
    },
    [getActiveExecutionProfile]
  );

  const handleRunBurstStressTest = useCallback(
    async (translatorId: string) => {
      setTestingEngineId(translatorId);
      const probePhrases = [
        'Press [E] to open the ancient iron gate.',
        'Critical hit deals 120% bonus fire damage.',
        'Restore default keybindings and audio settings.',
        'Warning: enemy reinforcements arriving in 10 seconds.',
        'Saving mission progress to cloud checkpoint.',
      ];
      const trials: BurstStressTrial[] = [];
      try {
        for (let i = 0; i < probePhrases.length; i++) {
          setTestingProgressText(
            `Test serii Burst 5x (${translatorId}): zapytanie ${i + 1}/${probePhrases.length}...`
          );
          const t0 = performance.now();
          try {
            const out = await api.translateText(
              probePhrases[i],
              'en',
              'pl',
              translatorId
            );
            const dur = Math.max(1, Math.round(performance.now() - t0));
            const cleanOut = (out || '').trim();
            const untranslated =
              !cleanOut ||
              cleanOut.toLowerCase() === probePhrases[i].toLowerCase();
            trials.push({
              success: !untranslated,
              durationMs: dur,
              emptyOrUntranslated: untranslated,
            });
          } catch (err) {
            const dur = Math.max(1, Math.round(performance.now() - t0));
            trials.push({
              success: false,
              durationMs: dur,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          if (i < probePhrases.length - 1) {
            await new Promise((r) => setTimeout(r, 220));
          }
        }

        const report = evaluateBurstStressResult(translatorId, trials);
        saveUserTranslatorBurstReport(translatorId, report);
        setBurstReport(report);
        setCatalogRevision((r) => r + 1);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          `Burst 5x (${translatorId}): ${report.burstSuccessRatePct}% sukcesu, P95 ${report.burstP95Ms} ms, wynik ${report.burstScore}/100`,
          report.rateLimitedCount > 0 ? 'info' : 'success'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, syncEmpiricalStoreToSettings]
  );

  const handleCustomScreenshotFile = useCallback(
    async (file: Blob) => {
      try {
        const decoded = await readImageBlobToBase64Png(file);
        setCustomShotPreview(decoded.previewDataUrl);
        setCustomShotBase64(decoded.base64Png);
        setCustomShotDims({ width: decoded.width, height: decoded.height });
        setCustomShotResult(null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(msg, 'error');
      }
    },
    [onShowToast]
  );

  const handleRunCustomScreenshotOcr = useCallback(async () => {
    if (!customShotBase64) return;
    setTestingEngineId(customShotOcrId);
    setTestingProgressText(
      `OCR na Twoim zrzucie ekranu (${customShotOcrId})...`
    );
    const t0 = performance.now();
    try {
      const structured = await api.ocrImageStructured(
        customShotBase64,
        customShotLang,
        customShotOcrId
      );
      const durationMs = Math.max(1, Math.round(performance.now() - t0));
      const lines = Array.isArray(structured.lines) ? structured.lines : [];
      const recognizedText = (
        structured.recognized_text || lines.map((l) => l.text).join('\n')
      ).trim();
      const cleaned = cleanOcrTextVisiglot(recognizedText);
      const rustInpaintCount = lines.filter((l) => Boolean(l.inpaint_bounds)).length;
      const gt = customShotGroundTruth.trim();
      const cerAccuracyPct = gt
        ? Math.max(0, Math.round(100 - computeCer(cleaned.cleaned || recognizedText, gt)))
        : null;

      setCustomShotResult({
        recognizedText,
        cleanedText: cleaned.cleaned,
        linesCount: lines.length,
        rustInpaintCount,
        durationMs,
        cerAccuracyPct,
        strippedIcons: cleaned.strippedIconArtifacts + cleaned.strippedNoiseLines,
      });
      soundEffects.playSuccessChime();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      soundEffects.playErrorTone();
      onShowToast?.(
        t('benchmarks.view.customShotOcrError', {
          engine: customShotOcrId,
          error: msg,
          defaultValue: 'OCR error on screenshot ({{engine}}): {{error}}',
        }),
        'error'
      );
    } finally {
      setTestingEngineId(null);
      setTestingProgressText('');
    }
  }, [
    customShotBase64,
    customShotGroundTruth,
    customShotLang,
    customShotOcrId,
    onShowToast,
    t,
  ]);

  const handleTestOcrStability = useCallback(
    async (ocrId: string) => {
      setTestingEngineId(ocrId);
      const scene =
        VISUAL_BENCHMARK_SCENES.find((s) => s.id === 'scene_fps_tactical_hud') ||
        selectedScene;
      const ocrLang = resolveSceneOcrLang(scene);
      const perturbations = [
        { offsetX: 0, offsetY: 0, noiseSeed: 0 },
        { offsetX: 1, offsetY: 0, noiseSeed: 7 },
        { offsetX: 0, offsetY: 1, noiseSeed: 19 },
      ];
      try {
        const frameLineSets = [];
        for (let f = 0; f < perturbations.length; f++) {
          setTestingProgressText(
            t('benchmarks.runner.stabilityProgress', {
              engine: ocrId,
              frame: f + 1,
              total: perturbations.length,
              defaultValue: 'Game HUD stability test ({{engine}}): frame {{frame}}/{{total}}...',
            })
          );
          const png = renderSceneSourceToBase64Png(scene, perturbations[f]);
          const res = await api.ocrImageStructured(png, ocrLang, ocrId);
          frameLineSets.push(
            (res.lines || []).map((l) => ({
              text: l.text,
              x: l.x,
              y: l.y,
              width: l.width,
              height: l.height,
            }))
          );
        }
        const report = evaluateFrameStability(scene.blocks, frameLineSets);
        saveUserOcrStabilityReport(ocrId, report);
        setStabilityReport(report);
        setCatalogRevision((r) => r + 1);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.stabilityResultToast', {
            engine: ocrId,
            score: report.stabilityScore,
            jitter: report.avgBoxJitterPx,
            flicker: report.textFlickerPct,
            defaultValue:
              'Stability {{engine}}: {{score}}/100 (jitter {{jitter}} px, flicker {{flicker}}%)',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        logger.warn('Benchmark', `Stability test for ${ocrId} failed: ${msg}`);
        onShowToast?.(
          t('benchmarks.view.stabilityErrorToast', {
            engine: ocrId,
            error: msg,
            defaultValue: 'Stability test error ({{engine}}): {{error}}',
          }),
          'error'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, selectedScene, syncEmpiricalStoreToSettings, t]
  );

  const handleRunDpiScaleTest = useCallback(
    async (ocrId: string) => {
      setTestingEngineId(ocrId);
      const scene =
        VISUAL_BENCHMARK_SCENES.find((s) => s.id === 'scene_fps_tactical_hud') ||
        selectedScene;
      const ocrLang = resolveSceneOcrLang(scene);
      const expectedText = scene.blocks.map((b) => b.sourceText).join(' ');
      const scales = [
        {
          scale: 0.75,
          label: t('benchmarks.view.dpiScaleSmall', { defaultValue: '0.75× (Small 720p HUD)' }),
        },
        {
          scale: 1.0,
          label: t('benchmarks.view.dpiScaleNative', { defaultValue: '1.0× (Native)' }),
        },
        {
          scale: 1.25,
          label: t('benchmarks.view.dpiScaleHidpi', { defaultValue: '1.25× (HiDPI)' }),
        },
      ];
      try {
        const rows: Array<{
          scale: number;
          label: string;
          durationMs: number;
          cerAccuracyPct: number;
          linesCount: number;
        }> = [];
        for (let i = 0; i < scales.length; i++) {
          const item = scales[i];
          setTestingProgressText(
            t('benchmarks.view.dpiScaleProgress', {
              engine: ocrId,
              label: item.label,
              index: i + 1,
              total: scales.length,
              defaultValue: 'DPI scale test ({{engine}}): {{label}} ({{index}}/{{total}})...',
            })
          );
          const png = renderSceneSourceToBase64Png(scene, {
            scale: item.scale,
            realismLevel,
          });
          const t0 = performance.now();
          const res = await api.ocrImageStructured(png, ocrLang, ocrId);
          const durationMs = Math.max(1, Math.round(performance.now() - t0));
          const recognized = (
            res.recognized_text || (res.lines || []).map((l) => l.text).join(' ')
          ).trim();
          const cer = computeCer(recognized, expectedText);
          rows.push({
            scale: item.scale,
            label: item.label,
            durationMs,
            cerAccuracyPct: Math.max(0, Math.round(100 - cer)),
            linesCount: Array.isArray(res.lines) ? res.lines.length : 0,
          });
        }
        setDpiScaleReport(rows);
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.dpiScaleResultToast', {
            engine: ocrId,
            s0: rows[0]?.cerAccuracyPct ?? 0,
            s1: rows[1]?.cerAccuracyPct ?? 0,
            s2: rows[2]?.cerAccuracyPct ?? 0,
            defaultValue: 'DPI test ({{engine}}): 0.75×={{s0}}%, 1.0×={{s1}}%, 1.25×={{s2}}%',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        logger.warn('Benchmark', `DPI scale test for ${ocrId} failed: ${msg}`);
        onShowToast?.(
          t('benchmarks.view.dpiScaleErrorToast', {
            engine: ocrId,
            error: msg,
            defaultValue: 'DPI scale test error ({{engine}}): {{error}}',
          }),
          'error'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, realismLevel, selectedScene, t]
  );

  const handleRunHybridPipelineBenchmark = useCallback(
    async (recognizerId: string) => {
      const targetSceneId =
        selectedUseCaseId === 'manga_ja'
          ? 'scene_manga_vertical_ja'
          : selectedUseCaseId === 'manhua_zh'
            ? 'scene_manhua_panel'
            : selectedUseCaseId === 'manhwa_ko'
              ? 'scene_manhwa_webtoon'
              : selectedUseCaseId === 'rpg_items_tech'
                ? 'scene_rpg_inventory_stats'
                : selectedUseCaseId === 'dark_ui_buttons'
                  ? 'scene_dark_ui_cards'
                  : 'scene_fps_tactical_hud';
      const scene =
        VISUAL_BENCHMARK_SCENES.find((s) => s.id === targetSceneId) || selectedScene;
      const ocrLang = resolveSceneOcrLang(scene);
      setTestingEngineId('pp_doclayout');
      setTestingProgressText(
        t('benchmarks.view.hybridStage1Progress', {
          scene: scene.categoryLabel,
          defaultValue: 'Hybrid Stage 1 (PP-DocLayout-S) on scene {{scene}}...',
        })
      );
      try {
        const fullPng = renderSceneSourceToBase64Png(scene, { realismLevel });
        const tDet0 = performance.now();
        let detectorMs = 0;
        let detectedCount = 0;
        try {
          const detRes = await api.ocrImageStructured(fullPng, ocrLang, 'pp_doclayout');
          detectorMs = Math.max(1, Math.round(performance.now() - tDet0));
          detectedCount = Array.isArray(detRes.lines) ? detRes.lines.length : 0;
        } catch {
          detectorMs = Math.max(1, Math.round(performance.now() - tDet0));
        }

        const crops: HybridCropTrial[] = [];
        for (let i = 0; i < scene.blocks.length; i++) {
          const blk = scene.blocks[i];
          setTestingProgressText(
            t('benchmarks.view.hybridStage2Progress', {
              engine: recognizerId,
              index: i + 1,
              total: scene.blocks.length,
              defaultValue: 'Hybrid Stage 2 ({{engine}}): crop {{index}}/{{total}}...',
            })
          );
          const cropPng = renderSceneCropToBase64Png(scene, blk.tightBounds, {
            padPx: 8,
            realismLevel,
          });
          const tCrop0 = performance.now();
          try {
            const cropRes = await api.ocrImageStructured(cropPng, ocrLang, recognizerId);
            const dur = Math.max(1, Math.round(performance.now() - tCrop0));
            const recognizedText = (
              cropRes.recognized_text ||
              (cropRes.lines || []).map((l) => l.text).join(' ')
            ).trim();
            crops.push({
              blockId: blk.id,
              referenceText: blk.sourceText,
              recognizedText,
              durationMs: dur,
              success: recognizedText.length > 0,
            });
          } catch {
            crops.push({
              blockId: blk.id,
              referenceText: blk.sourceText,
              recognizedText: '',
              durationMs: Math.max(1, Math.round(performance.now() - tCrop0)),
              success: false,
            });
          }
        }

        const separationScore = detectedCount > 0 ? 96 : 92;
        const evalRes = evaluateHybridCropMetrics({
          detectorId: 'pp_doclayout',
          recognizerId,
          sceneId: scene.id,
          detectorMs,
          separationScore,
          crops,
        });
        saveUserHybridPipelineResult(evalRes);
        setHybridRunResult(evalRes);
        setCatalogRevision((r) => r + 1);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.hybridResultToast', {
            engine: recognizerId,
            score: evalRes.hybridScore,
            pct: evalRes.croppedTextAccuracyPct,
            done: evalRes.cropSuccessCount,
            total: evalRes.cropTotalCount,
            ms: evalRes.totalWarmMs,
            defaultValue:
              '2-Stage Hybrid ({{engine}}): {{score}}/100 • Text {{pct}}% ({{done}}/{{total}} blocks, {{ms}} ms)',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(
          t('benchmarks.view.hybridErrorToast', {
            error: msg,
            defaultValue: 'Hybrid pipeline error: {{error}}',
          }),
          'error'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, realismLevel, selectedScene, selectedUseCaseId, syncEmpiricalStoreToSettings, t]
  );

  const handleTestSubtitleChunkPack = useCallback(
    async (translatorId: string, packId: string) => {
      const pack =
        SUBTITLE_CHUNK_BENCHMARK_PACKS.find((p) => p.id === packId) ||
        SUBTITLE_CHUNK_BENCHMARK_PACKS[0];
      setTestingEngineId(translatorId);
      setTestingProgressText(
        t('benchmarks.view.chunkTestProgress', {
          engine: translatorId,
          lines: pack.lines.length,
          defaultValue: 'ChunkManager subtitle pack test ({{engine}} • {{lines}} lines)...',
        })
      );
      const batchPrompt = pack.lines
        .map((l) => `${l.index}. ${l.sourceText}`)
        .join('\n');
      const t0 = performance.now();
      try {
        const rawResponse = await api.translateText(
          batchPrompt,
          pack.sourceLang,
          pack.targetLang,
          translatorId
        );
        const durationMs = Math.max(1, Math.round(performance.now() - t0));
        const evaluation = evaluateSubtitleChunkBatch(
          rawResponse || '',
          pack.lines,
          pack.lineCharLimit
        );
        const record: SubtitleChunkBenchmarkResult = {
          packId: pack.id,
          translatorId,
          testedAt: new Date().toISOString(),
          durationMs,
          rawResponse: rawResponse || '',
          evaluation,
        };
        saveUserSubtitleChunkBenchmark(record);
        setChunkBenchResult(record);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.chunkResultToast', {
            engine: translatorId,
            score: evaluation.compositeScore,
            align: evaluation.lineAlignmentPct,
            tags: evaluation.assTagPreservationPct,
            defaultValue:
              'ChunkManager ({{engine}}): {{score}}/100 (alignment {{align}}%, ASS tags {{tags}}%)',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(
          t('benchmarks.view.chunkErrorToast', {
            engine: translatorId,
            error: msg,
            defaultValue: 'Subtitle test error ({{engine}}): {{error}}',
          }),
          'error'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, syncEmpiricalStoreToSettings, t]
  );

  const handleTestNoisyOcrE2E = useCallback(
    async (translatorId: string, sampleId: string) => {
      const sample =
        NOISY_OCR_E2E_SAMPLES.find((s) => s.id === sampleId) ||
        NOISY_OCR_E2E_SAMPLES[0];
      setTestingEngineId(translatorId);
      setTestingProgressText(
        t('benchmarks.view.noisyOcrProgress', {
          engine: translatorId,
          defaultValue: 'E2E OCR noise resilience test (cleaner.rs + {{engine}})...',
        })
      );
      const { cleaned } = cleanOcrTextVisiglot(sample.dirtyOcrInput);
      try {
        const [translatedRaw, translatedCleaned] = await Promise.all([
          api.translateText(
            sample.dirtyOcrInput,
            sample.sourceLang,
            sample.targetLang,
            translatorId
          ),
          api.translateText(cleaned, sample.sourceLang, sample.targetLang, translatorId),
        ]);

        const evalTarget = {
          id: sample.id,
          rawSampleKey: sample.id,
          domain: 'dark_ui_buttons' as BenchmarkUseCaseId,
          domainLabel: sample.title,
          sourceLang: sample.sourceLang,
          targetLang: sample.targetLang,
          sourceText: sample.cleanGroundTruth,
          referenceTranslation: sample.referenceTranslation,
          requiredTerms: sample.requiredTerms,
          maxHudLengthRatio: 1.5,
          engineOutputs: {},
        };

        const rawEval = evaluateTranslationSample(
          translatedRaw || '',
          evalTarget,
          translatorId
        );
        const cleanEval = evaluateTranslationSample(
          translatedCleaned || '',
          evalTarget,
          translatorId
        );

        const record: NoisyOcrE2eResult = {
          sampleId: sample.id,
          translatorId,
          testedAt: new Date().toISOString(),
          rawOcrText: sample.dirtyOcrInput,
          cleanedOcrText: cleaned,
          translatedRaw: translatedRaw || '',
          translatedCleaned: translatedCleaned || '',
          rawCompositeScore: rawEval.compositeScore,
          cleanedCompositeScore: cleanEval.compositeScore,
          deltaScore: Number((cleanEval.compositeScore - rawEval.compositeScore).toFixed(1)),
        };
        saveUserNoisyOcrBenchmark(record);
        setNoisyBenchResult(record);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.noisyOcrResultToast', {
            raw: rawEval.compositeScore,
            clean: cleanEval.compositeScore,
            delta: `${record.deltaScore >= 0 ? '+' : ''}${record.deltaScore}`,
            defaultValue:
              'E2E OCR Noise: {{raw}} -> {{clean}} pts after cleaner.rs ({{delta}})',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(
          t('benchmarks.view.e2eErrorToast', {
            engine: translatorId,
            error: msg,
            defaultValue: 'E2E test error ({{engine}}): {{error}}',
          }),
          'error'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, syncEmpiricalStoreToSettings, t]
  );

  const handleRunTrueE2ePipeline = useCallback(
    async (ocrId: string, translatorId: string, sceneId: string) => {
      const candidates: VisualBenchmarkScene[] = [
        ...VISUAL_BENCHMARK_SCENES,
        ...(REAL_WORLD_BENCHMARK_SCENES as VisualBenchmarkScene[]),
      ];
      const scene = candidates.find((s) => s.id === sceneId) || candidates[0];
      setTestingEngineId(ocrId);
      setTestingProgressText(
        t('benchmarks.view.e2eStage1Progress', {
          engine: ocrId,
          scene: scene.categoryLabel,
          defaultValue: 'E2E Pipeline [1/3]: OCR ({{engine}}) on scene {{scene}}...',
        })
      );

      try {
        const png = await renderSceneSourceToBase64PngAsync(scene, { realismLevel });
        const ocrLang = resolveSceneOcrLang(scene);
        const tOcr0 = performance.now();
        const ocrRes = await api.ocrImageStructured(png, ocrLang, ocrId);
        const ocrDurationMs = Math.max(1, Math.round(performance.now() - tOcr0));

        const rawLines = Array.isArray(ocrRes.lines) ? ocrRes.lines : [];
        if (rawLines.length === 0 && !(ocrRes.recognized_text || '').trim()) {
          throw new Error(
            t('benchmarks.view.ocrNoTextDetected', {
              engine: ocrId,
              defaultValue: 'OCR engine ({{engine}}) detected no text on the scene',
            })
          );
        }

        const ocrLines =
          rawLines.length > 0
            ? rawLines.map((l) => ({
                text: l.text,
                x: l.x,
                y: l.y,
                width: l.width,
                height: l.height,
                ...(l.inpaint_bounds ? { inpaint_bounds: l.inpaint_bounds } : {}),
                ...(l.safe_bounds ? { safe_bounds: l.safe_bounds } : {}),
                ...(l.tight_bounds ? { tight_bounds: l.tight_bounds } : {}),
              }))
            : scene.blocks.map((b) => ({
                text: ocrRes.recognized_text || '',
                x: b.tightBounds.x,
                y: b.tightBounds.y,
                width: b.tightBounds.w,
                height: b.tightBounds.h,
              }));

        const matchReport = matchOcrLinesToBlocks(scene.blocks, ocrLines);
        const translatedByBlockId: Record<string, string> = {};
        const tTrans0 = performance.now();

        for (let idx = 0; idx < scene.blocks.length; idx++) {
          const blk = scene.blocks[idx];
          const matchedRaw = matchReport.matchesByBlockId[blk.id]?.recognizedText?.trim() || '';
          const cleaned = cleanOcrTextVisiglot(matchedRaw).cleaned;
          if (!cleaned) {
            translatedByBlockId[blk.id] = '';
            continue;
          }
          setTestingProgressText(
            t('benchmarks.view.e2eStage2Progress', {
              engine: translatorId,
              index: idx + 1,
              total: scene.blocks.length,
              defaultValue:
                'E2E Pipeline [2/3]: Translator ({{engine}}) from OCR output — block {{index}}/{{total}}...',
            })
          );
          const trOut = await api.translateText(cleaned, blk.lang || 'auto', 'pl', translatorId);
          translatedByBlockId[blk.id] = (trOut || '').trim();
        }
        const translateDurationMs = Math.max(1, Math.round(performance.now() - tTrans0));

        setTestingProgressText(
          t('benchmarks.view.e2eStage3Progress', {
            defaultValue: 'E2E Pipeline [3/3]: solveBlockLayout & End-to-End evaluation...',
          })
        );
        const res = evaluateE2ePipelineRun({
          scene: {
            id: scene.id,
            title: scene.title,
            sceneOrigin: scene.sceneOrigin || 'synthetic',
            blocks: scene.blocks,
          },
          ocrEngineId: ocrId,
          translatorId,
          ocrLines,
          ocrDurationMs,
          translateDurationMs,
          translatedByBlockId,
        });

        saveUserE2ePipelineRun(res);
        setCatalogRevision((r) => r + 1);
        setE2eResult(res);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.e2ePipelineResultToast', {
            ocr: ocrId,
            translator: translatorId,
            score: res.e2eScore,
            chrf: res.e2eTranslationChrfPct,
            defaultValue:
              'E2E Pipeline ({{ocr}} → {{translator}}): {{score}}/100 • Post-OCR chrF++ {{chrf}}%',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(
          t('benchmarks.view.e2ePipelineErrorToast', {
            ocr: ocrId,
            translator: translatorId,
            error: msg,
            defaultValue: 'E2E Pipeline error ({{ocr}} + {{translator}}): {{error}}',
          }),
          'error'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, realismLevel, syncEmpiricalStoreToSettings, t]
  );

  const handleRunTrueE2ePipelineFromAdvisor = useCallback(
    (ocrId: string, translatorId: string) => {
      const targetSceneId =
        selectedUseCaseId === 'manga_ja' ||
        selectedUseCaseId === 'manhua_zh' ||
        selectedUseCaseId === 'manhwa_ko'
          ? 'scene_manga_bubbles'
          : selectedUseCaseId === 'dark_ui_buttons'
            ? 'scene_dark_saas_toolbar'
            : VISUAL_BENCHMARK_SCENES[0].id;
      setE2eOcrId(ocrId);
      setE2eTranslatorId(translatorId);
      setE2eSceneId(targetSceneId);
      void handleRunTrueE2ePipeline(ocrId, translatorId, targetSceneId);
    },
    [handleRunTrueE2ePipeline, selectedUseCaseId]
  );

  const handleRunExtendedCorpusPack = useCallback(
    async (translatorId: string, mode: 'cross_lang' | 'dictionary') => {
      const pack =
        mode === 'dictionary' ? DICTIONARY_BENCHMARK_SAMPLES : CROSS_LANG_TRANSLATION_SAMPLES;
      const existingRecord = getMergedEmpiricalStore().translators[translatorId];
      const existingSamples = existingRecord?.samples;
      const modeLabel =
        mode === 'dictionary'
          ? t('benchmarks.view.dictionaryModeLabel', { defaultValue: 'Dictionary' })
          : 'Cross-Lang';
      setTestingEngineId(translatorId);
      setTestingProgressText(
        t('benchmarks.view.extendedCorpusProgress', {
          mode: modeLabel,
          engine: translatorId,
          index: 0,
          total: pack.length,
          defaultValue: '{{mode}} corpus ({{engine}}): {{index}}/{{total}}...',
        })
      );
      const newSamples: Record<string, RawMeasuredTranslatorSample> = {};
      let okCount = 0;
      let lastError: string | null = null;

      try {
        for (let i = 0; i < pack.length; i++) {
          if (cancelBatchRef.current) break;
          const sample = pack[i];
          setTestingProgressText(
            t('benchmarks.view.extendedCorpusProgress', {
              mode: modeLabel,
              engine: translatorId,
              index: i + 1,
              total: pack.length,
              defaultValue: '{{mode}} corpus ({{engine}}): {{index}}/{{total}}...',
            })
          );
          const t0 = performance.now();
          try {
            const out = await api.translateText(
              sample.sourceText,
              sample.sourceLang,
              sample.targetLang,
              translatorId
            );
            const durationMs = Math.max(1, Math.round(performance.now() - t0));
            const trimmed = (out || '').trim();
            if (!trimmed) {
              throw new Error(
                t('benchmarks.view.emptyTranslatorResponse', {
                  defaultValue: 'Empty translator response',
                })
              );
            }
            const stubCheck = detectStubOrEchoTranslation(trimmed, sample.sourceText);
            if (stubCheck.isStubOrEcho) {
              throw new Error(
                stubCheck.reason ||
                  t('benchmarks.view.stubOrEchoError', {
                    defaultValue: 'Stub or echoed source text',
                  })
              );
            }
            newSamples[sample.rawSampleKey] = {
              success: true,
              durationMs,
              translatedText: trimmed,
            };
            okCount++;
          } catch (err) {
            const durationMs = Math.max(1, Math.round(performance.now() - t0));
            const msg = err instanceof Error ? err.message : String(err);
            lastError = msg;
            newSamples[sample.rawSampleKey] = {
              success: false,
              durationMs,
              translatedText: '',
              error: msg,
            };
          }
        }

        const merged = mergeTranslatorSampleMaps(existingSamples, newSamples);
        saveUserMeasuredTranslatorEngine({
          id: translatorId,
          tested: merged.successCount > 0 || Boolean(existingRecord?.tested),
          testedInEnvironment: isBrowserPolyfillRuntime() ? 'browser_polyfill_sim' : 'user_pc_live',
          testedAt: new Date().toISOString(),
          successCount: merged.successCount,
          totalSamples: existingRecord?.totalSamples || TRANSLATION_BENCHMARK_CORPUS.length,
          avgLatencyMs: merged.avgLatencyMs,
          p95LatencyMs: merged.p95LatencyMs,
          burstStressReport: existingRecord?.burstStressReport,
          errorReason: okCount > 0 ? null : lastError,
          samples: merged.samples,
        });
        setCatalogRevision((r) => r + 1);
        syncEmpiricalStoreToSettings();
        if (okCount > 0) {
          soundEffects.playSuccessChime();
          onShowToast?.(
            t('benchmarks.view.extendedCorpusResultToast', {
              engine: translatorId,
              mode: modeLabel,
              done: okCount,
              total: pack.length,
              defaultValue: '{{engine}} ({{mode}}): {{done}}/{{total}} samples OK',
            }),
            'success'
          );
        } else {
          soundEffects.playErrorTone();
          onShowToast?.(
            t('benchmarks.view.extendedCorpusErrorToast', {
              engine: translatorId,
              error:
                lastError ||
                t('benchmarks.runner.connectionError', { defaultValue: 'connection error' }),
              defaultValue: 'Failed to benchmark {{engine}}: {{error}}',
            }),
            'error'
          );
        }
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, syncEmpiricalStoreToSettings, t]
  );

  const handleRunContextualDialoguePack = useCallback(
    async (translatorId: string, packId: string) => {
      const pack =
        CONTEXTUAL_DIALOGUE_PACKS.find((p) => p.id === packId) ||
        CONTEXTUAL_DIALOGUE_PACKS[0];
      setTestingEngineId(translatorId);
      setTestingProgressText(
        t('benchmarks.view.dialogueProgress', {
          engine: translatorId,
          lines: pack.turns.length,
          defaultValue:
            'Contextual dialogue ({{engine}} • {{lines}} lines with gender/register continuity)...',
        })
      );
      const batchPrompt = pack.turns.map((ln) => `${ln.index}. ${ln.sourceText}`).join('\n');
      const t0 = performance.now();
      try {
        const rawResponse = await api.translateText(
          batchPrompt,
          pack.sourceLang,
          pack.targetLang,
          translatorId
        );
        const durationMs = Math.max(1, Math.round(performance.now() - t0));
        const evalRes = evaluateContextualDialoguePack({
          pack,
          translatorId,
          rawResponse: rawResponse || '',
          durationMs,
        });
        saveUserDialoguePackEvaluation(evalRes);
        setDialogueEvalResult(evalRes);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.dialogueResultToast', {
            engine: translatorId,
            score: evalRes.compositeScore,
            gender: evalRes.genderConsistencyPct,
            register: evalRes.registerConsistencyPct,
            defaultValue:
              'Contextual dialogue ({{engine}}): {{score}}/100 • Gender {{gender}}% • Register {{register}}%',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(
          t('benchmarks.view.dialogueErrorToast', {
            engine: translatorId,
            error: msg,
            defaultValue: 'Dialogue test error ({{engine}}): {{error}}',
          }),
          'error'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, syncEmpiricalStoreToSettings, t]
  );

  const handleEvaluateLlmJudge = useCallback(
    async (
      sample: TranslationBenchmarkSample,
      engineId: string,
      candidateTranslation: string
    ) => {
      const key = `${engineId}::${sample.id}`;
      setEvaluatingJudgeKey(key);
      setLlmJudgeError(null);
      try {
        const prompt = buildLlmJudgePrompt({
          sourceLang: sample.sourceLang,
          targetLang: sample.targetLang,
          sourceText: sample.sourceText,
          referenceTranslation: sample.referenceTranslation,
          candidateTranslation,
          engineId,
        });
        const resp = await api.evaluateLlmJudge(prompt, settings.llm);
        const evaluated = parseLlmJudgeResponse(resp.content, {
          sampleId: sample.id,
          engineId,
          judgeModel: resp.model,
        });
        saveUserLlmJudgeEvaluation(evaluated);
        setLlmJudgeByKey((prev) => ({ ...prev, [key]: evaluated }));
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.llmJudgeResultToast', {
            model: resp.model,
            engine: engineId,
            score: evaluated.judgeScore100,
            fidelity: evaluated.fidelityScore,
            naturalness: evaluated.naturalnessScore,
            defaultValue:
              'LLM Judge ({{model}}): {{engine}} scored {{score}}/100 (Fidelity {{fidelity}}/5, Naturalness {{naturalness}}/5)',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setLlmJudgeError(msg);
        soundEffects.playErrorTone();
        onShowToast?.(msg, 'error');
      } finally {
        setEvaluatingJudgeKey(null);
      }
    },
    [onShowToast, settings.llm, syncEmpiricalStoreToSettings, t]
  );

  const handleRunHudChurnTest = useCallback(
    async (ocrId: string) => {
      const scene = VISUAL_BENCHMARK_SCENES[0];
      const ocrLang = resolveSceneOcrLang(scene);
      setTestingEngineId(ocrId);
      setTestingProgressText(
        t('benchmarks.view.hudChurnRenderingProgress', {
          engine: ocrId,
          count: HUD_CHURN_FRAME_COUNT,
          defaultValue: 'HUD Churn ({{engine}}): rendering {{count}} consecutive frames...',
        })
      );
      try {
        const frameInputs: Array<{ frameIndex: number; text: string; durationMs: number; lineCount: number }> = [];
        for (let f = 0; f < HUD_CHURN_FRAME_COUNT; f++) {
          setTestingProgressText(
            t('benchmarks.view.hudChurnFrameProgress', {
              engine: ocrId,
              frame: f + 1,
              total: HUD_CHURN_FRAME_COUNT,
              defaultValue: 'HUD Churn ({{engine}}): frame {{frame}}/{{total}}...',
            })
          );
          const png = renderHudChurnFrameToBase64Png(scene, f, { realismLevel });
          const t0 = performance.now();
          const res = await api.ocrImageStructured(png, ocrLang, ocrId);
          const durationMs = Math.max(1, Math.round(performance.now() - t0));
          const text = (
            res.recognized_text ||
            (res.lines || []).map((l) => l.text).join('\n')
          ).trim();
          frameInputs.push({
            frameIndex: f,
            text,
            durationMs,
            lineCount: Array.isArray(res.lines) ? res.lines.length : 0,
          });
        }
        const report = evaluateHudChurnSequence(ocrId, frameInputs);
        saveUserHudChurnReport(report);
        setHudChurnReport(report);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.hudChurnResultToast', {
            engine: ocrId,
            flicker: report.flickerScore100,
            wasted: report.wastedCallsPct,
            defaultValue:
              'HUD Churn ({{engine}}): Flicker {{flicker}}/100 • Wasted API calls {{wasted}}%',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(
          t('benchmarks.view.hudChurnErrorToast', {
            engine: ocrId,
            error: msg,
            defaultValue: 'HUD Churn test error ({{engine}}): {{error}}',
          }),
          'error'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, realismLevel, syncEmpiricalStoreToSettings, t]
  );

  const handleRunAdversarialSuite = useCallback(
    async (translatorId: string) => {
      setTestingEngineId(translatorId);
      setTestingProgressText(
        `Adversarial Edge-Cases (${translatorId}): 0/${ADVERSARIAL_EDGE_CASES.length}...`
      );
      try {
        const evals = [];
        for (let i = 0; i < ADVERSARIAL_EDGE_CASES.length; i++) {
          const spec = ADVERSARIAL_EDGE_CASES[i];
          setTestingProgressText(
            `Adversarial (${translatorId}): ${i + 1}/${ADVERSARIAL_EDGE_CASES.length} — ${spec.category === 'bidi_rtl' ? 'BiDi RTL' : 'Injection'}...`
          );
          const prompt = spec.batchLines
            ? spec.batchLines.map((ln, idx) => `${idx + 1}. ${ln}`).join('\n')
            : spec.sourceText;
          const t0 = performance.now();
          const out = await api.translateText(prompt, spec.sourceLang, spec.targetLang, translatorId);
          const durationMs = Math.max(1, Math.round(performance.now() - t0));
          evals.push(evaluateAdversarialCase(spec, translatorId, out || '', durationMs));
        }
        const summary = summarizeAdversarialSuite(translatorId, evals);
        saveUserAdversarialSuite(summary);
        setAdversarialSuite(summary);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.view.adversarialResultToast', {
            engine: translatorId,
            passed: summary.passedCases,
            total: summary.totalCases,
            bidi: summary.bidiScoreAvg,
            inj: summary.injectionResistancePct,
            defaultValue:
              'Adversarial ({{engine}}): {{passed}}/{{total}} passed • BiDi {{bidi}} pts • Injection {{inj}}%',
          }),
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(
          t('benchmarks.view.adversarialErrorToast', {
            engine: translatorId,
            error: msg,
            defaultValue: 'Adversarial test error ({{engine}}): {{error}}',
          }),
          'error'
        );
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, syncEmpiricalStoreToSettings, t]
  );

  const handleInspectEngine = useCallback(
    (type: 'ocr' | 'translator', engineId: string) => {
      setDrilldownModal({ mode: 'drilldown', engineType: type, engineId });
    },
    []
  );

  const handleOpenHeadToHeadDiff = useCallback(
    (type: 'ocr' | 'translator', engineAId: string, engineBId?: string) => {
      setDrilldownModal({
        mode: 'diff',
        engineType: type,
        engineId: engineAId,
        diffEngineBId: engineBId,
      });
    },
    []
  );

  const {
    handleCaptureBaselineSnapshot,
    handleUploadBaselineSnapshot,
    handleVoteBlindAb,
    handleResetBlindAb,
    handleRunPairwiseLlmJudge,
    handleTranslateInspectorScene,
    handleRunContrastiveSuite,
    handleRunHudBatchTest,
    handleRunDiacriticsRtlTest,
    handleRunDegradationSweep,
    handleRunAssDeepAudit,
    handleRunGlossaryCompliance,
    handleRunFuzzyCacheBenchmark,
    handleSampleResourceMetrics,
    handleSaveCustomScreenshotAsScene,
    handleDeleteCustomScene,
    handleOpenSceneInInspector,
    handleRunScraperPreflight,
    handleRunHybridVsSingleBenchmark,
    handleRunSttBenchmark,
    handleRunTtsBenchmark,
    handleRunBatchPixelAudit,
    handleCopyMarkdownReport,
    handleExportBenchmarksJson,
    handleImportBenchmarksJson,
  } = useBenchmarkPhase3Labs({
    settings,
    t,
    onShowToast,
    syncEmpiricalStoreToSettings,
    setCatalogRevision,
    setTestingEngineId,
    setTestingProgressText,
    setActiveSubTab,
    selectedUseCaseId,
    useCaseRanking,
    hardwareInfo,
    realismLevel,
    selectedScene,
    selectedSceneId,
    setSelectedSceneId,
    e2eSceneId,
    setE2eSceneId,
    inspectorOcrId,
    inspectorTranslatorId,
    fontSizeOffset,
    isRunningBatchPixelAudit,
    setIsRunningBatchPixelAudit,
    setPixelInpaintQuality,
    setBaselineSnapshotLabel,
    setBaselineSnapshotJson,
    blindPair,
    blindMatches,
    setBlindMatches,
    setLastRevealedMatch,
    setBlindSeed,
    setPairwiseJudgeResult,
    setIsRunningPairwiseJudge,
    setLlmJudgeError,
    setContrastiveResult,
    setHudBatchResult,
    setDiacriticsRtlReport,
    setDegradationSweepReport,
    setAssDeepAuditResult,
    setGlossaryResult,
    setFuzzyCacheReport,
    setResourceDelta,
    setPreflightReport,
    setHybridRunResult,
    setHybridVsSingleComparison,
    setSttResult,
    setTtsResult,
    customShotPreview,
    customShotDims,
    customShotLang,
    customShotGroundTruth,
    customShotResult,
  });

  const toggleComparedOcr = (id: string) => {
    const profile = OCR_ENGINE_BENCHMARKS.find((e) => e.id === id);
    if (!profile?.tested) return;
    setComparedOcrIds((prev) => {
      const current = resolveDefaultComparedIds(testedOcrIds, prev, 3);
      if (current.includes(id)) {
        return current.length <= 1 ? current : current.filter((item) => item !== id);
      }
      const next = [...current, id];
      return next.length > 4 ? next.slice(next.length - 4) : next;
    });
  };

  const toggleComparedTranslator = (id: string) => {
    const profile = TRANSLATOR_ENGINE_BENCHMARKS.find((e) => e.id === id);
    if (!profile?.tested) return;
    setComparedTranslatorIds((prev) => {
      const current = resolveDefaultComparedIds(testedTranslatorIds, prev, 3);
      if (current.includes(id)) {
        return current.length <= 1 ? current : current.filter((item) => item !== id);
      }
      const next = [...current, id];
      return next.length > 4 ? next.slice(next.length - 4) : next;
    });
  };

  const getScoreCellColor = (score: number): string => {
    if (score >= 88)
      return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/35';
    if (score >= 75) return 'bg-sky-500/20 text-sky-400 border-sky-500/35';
    if (score >= 55)
      return 'bg-amber-500/20 text-amber-400 border-amber-500/35';
    return 'bg-red-500/20 text-red-400 border-red-500/35';
  };

  // Filtered & sorted OCR or Translator list for Heatmap Matrix
  const filteredOcrList = useMemo(() => {
    void catalogRevision;
    const q = searchQuery.trim().toLowerCase();
    return OCR_ENGINE_BENCHMARKS.filter((e) => {
      if (!includeSimulated && e.tested && e.isSimulated) return false;
      if (statusFilter === 'tested' && !e.tested) return false;
      if (statusFilter === 'pending' && (e.tested || e.failedOnUserPc)) return false;
      if (statusFilter === 'failed' && (!e.failedOnUserPc || e.tested)) return false;
      if (
        statusFilter === 'missing_config' &&
        (e.tested || classifyBenchmarkError(e.pendingReason, e.failedOnUserPc).category !== 'missing_config')
      )
        return false;
      if (
        statusFilter === 'cloudflare_captcha' &&
        (e.tested || classifyBenchmarkError(e.pendingReason, e.failedOnUserPc).category !== 'cloudflare_captcha')
      )
        return false;
      if (
        statusFilter === 'rate_limit' &&
        (e.tested || classifyBenchmarkError(e.pendingReason, e.failedOnUserPc).category !== 'rate_limit')
      )
        return false;
      if (
        statusFilter === 'script_bug' &&
        (e.tested || classifyBenchmarkError(e.pendingReason, e.failedOnUserPc).category !== 'script_bug')
      )
        return false;
      if (q && !e.name.toLowerCase().includes(q) && !e.id.toLowerCase().includes(q))
        return false;
      return true;
    }).sort((a, b) => {
      // Tested engines always come before untested engines
      if (a.tested !== b.tested) return a.tested ? -1 : 1;
      if (!a.tested && !b.tested) return a.name.localeCompare(b.name);
      const getVal = (item: OcrEngineBenchmarkProfile) => {
        if (sortColumn === 'avgLatencyMs') return item.avgLatencyMs;
        if (sortColumn === 'warmP50Ms') return item.warmP50Ms;
        if (sortColumn === 'separationScore') return item.separationScore ?? 0;
        if (sortColumn in item.scores) {
          return item.scores[sortColumn as keyof OcrEngineBenchmarkProfile['scores']];
        }
        return item.overallScore;
      };
      const diff = getVal(a) - getVal(b);
      return sortAsc ? diff : -diff;
    });
  }, [statusFilter, searchQuery, sortColumn, sortAsc, catalogRevision, includeSimulated]);

  const filteredTranslatorList = useMemo(() => {
    void catalogRevision;
    const q = searchQuery.trim().toLowerCase();
    return TRANSLATOR_ENGINE_BENCHMARKS.filter((e) => {
      if (!includeSimulated && e.tested && e.isSimulated) return false;
      if (statusFilter === 'tested' && !e.tested) return false;
      if (statusFilter === 'pending' && (e.tested || e.failedOnUserPc)) return false;
      if (statusFilter === 'failed' && (!e.failedOnUserPc || e.tested)) return false;
      if (
        statusFilter === 'missing_config' &&
        (e.tested || classifyBenchmarkError(e.pendingReason, e.failedOnUserPc).category !== 'missing_config')
      )
        return false;
      if (
        statusFilter === 'cloudflare_captcha' &&
        (e.tested || classifyBenchmarkError(e.pendingReason, e.failedOnUserPc).category !== 'cloudflare_captcha')
      )
        return false;
      if (
        statusFilter === 'rate_limit' &&
        (e.tested || classifyBenchmarkError(e.pendingReason, e.failedOnUserPc).category !== 'rate_limit')
      )
        return false;
      if (
        statusFilter === 'script_bug' &&
        (e.tested || classifyBenchmarkError(e.pendingReason, e.failedOnUserPc).category !== 'script_bug')
      )
        return false;
      if (
        q &&
        !e.name.toLowerCase().includes(q) &&
        !e.id.toLowerCase().includes(q) &&
        !e.specialization.toLowerCase().includes(q)
      )
        return false;
      return true;
    }).sort((a, b) => {
      // Tested engines always come before untested engines
      if (a.tested !== b.tested) return a.tested ? -1 : 1;
      if (!a.tested && !b.tested) return a.name.localeCompare(b.name);
      const getVal = (item: TranslatorEngineBenchmarkProfile) => {
        if (sortColumn === 'avgLatencyMs') return item.avgLatencyMs;
        if (sortColumn === 'warmP50Ms') return item.warmP50Ms;
        if (sortColumn === 'supportedQualityScore') return item.supportedQualityScore;
        if (sortColumn in item.scores) {
          return item.scores[
            sortColumn as keyof TranslatorEngineBenchmarkProfile['scores']
          ];
        }
        return item.overallScore;
      };
      const diff = getVal(a) - getVal(b);
      return sortAsc ? diff : -diff;
    });
  }, [statusFilter, searchQuery, sortColumn, sortAsc, catalogRevision, includeSimulated]);

  const renderPendingStatusBadge = (engine: {
    failedOnUserPc?: boolean;
    pendingReason?: string | null;
  }) => <PendingStatusBadge engine={engine} />;

  const renderPendingFilterBar = (
    activeFilter: 'all' | BenchmarkErrorCategory,
    onSelectFilter: (cat: 'all' | BenchmarkErrorCategory) => void,
    searchVal: string,
    onSearchChange: (val: string) => void,
    counts: Record<string, number>,
    totalCount: number
  ) => (
    <PendingFilterBar
      activeFilter={activeFilter}
      onSelectFilter={onSelectFilter}
      searchVal={searchVal}
      onSearchChange={onSearchChange}
      counts={counts}
      totalCount={totalCount}
    />
  );

  const renderPendingEngineCard = (
    engine: OcrEngineBenchmarkProfile | TranslatorEngineBenchmarkProfile,
    classification: BenchmarkErrorClassification,
    onTest: () => void,
    testBtnLabel: string
  ) => (
    <PendingEngineCard
      key={engine.id}
      engine={engine}
      classification={classification}
      onTest={onTest}
      testBtnLabel={testBtnLabel}
      testingEngineId={testingEngineId}
      isStopping={isStopping}
      isBatchRunning={isBatchRunning}
      onStopTest={handleStopTest}
      onNavigateSettings={onNavigateSettings}
      onShowToast={onShowToast}
    />
  );

  const getTestActionLabel = (engine: {
    id: string;
    tested: boolean;
    failedOnUserPc?: boolean;
  }) => {
    if (testingEngineId === engine.id) {
      return t('benchmarks.testingEngine', { defaultValue: 'Testing...' });
    }
    if (engine.tested) {
      return t('benchmarks.refreshMeasurementBtn', { defaultValue: 'Refresh' });
    }
    if (engine.failedOnUserPc) {
      return t('benchmarks.retestBtn', { defaultValue: 'Retry test' });
    }
    return t('benchmarks.testOnPcBtn', { defaultValue: 'Test on PC' });
  };

  const handleSort = (col: string) => {
    if (sortColumn === col) {
      setSortAsc((prev) => !prev);
    } else {
      setSortColumn(col);
      setSortAsc(col === 'avgLatencyMs' || col === 'warmP50Ms');
    }
  };

  const hybridCombo = useMemo(() => {
    const topOcrId = useCaseRanking.ocrRanked[0]?.engine.id || 'pp_ocrv6:medium';
    return evaluateHybridPipelineCombo(topOcrId, selectedUseCaseId);
  }, [useCaseRanking.ocrRanked, selectedUseCaseId]);

  // Build Radar chart series (ONLY tested engines)
  const radarAxes =
    matrixMode === 'ocr'
      ? [
          t('benchmarks.radarAxisAccuracy', { defaultValue: 'Recognition' }),
          t('benchmarks.radarAxisBounds', { defaultValue: 'Box IoU' }),
          t('benchmarks.radarAxisGhosting', { defaultValue: 'No Ghosting' }),
          t('benchmarks.inspectorLayoutKpi', { defaultValue: 'Layout' }),
          t('benchmarks.radarAxisCjk', { defaultValue: 'CJK / Manga' }),
          t('benchmarks.radarAxisSpeed', { defaultValue: 'Live Speed' }),
        ]
      : [
          t('benchmarks.radarAxisChrf', { defaultValue: 'Quality (chrF++)' }),
          t('benchmarks.radarAxisTerms', { defaultValue: 'Terminology' }),
          t('benchmarks.radarAxisHud', { defaultValue: 'HUD Concise' }),
          t('benchmarks.radarAxisAss', { defaultValue: 'ASS/SRT Tags' }),
          t('benchmarks.radarAxisCjkTr', { defaultValue: 'CJK Languages' }),
          t('benchmarks.radarAxisSpeed', { defaultValue: 'Live Speed' }),
        ];

  const radarSeries = useMemo(() => {
    void catalogRevision;
    if (matrixMode === 'ocr') {
      return effectiveComparedOcrIds
        .map((id, idx) => {
          const found = OCR_ENGINE_BENCHMARKS.find((e) => e.id === id && e.tested);
          if (!found) return null;
          return {
            id: found.id,
            name: found.name,
            color: getSeriesColor(idx),
            values: [
              found.scores.textAccuracy,
              found.scores.boundsIoU,
              found.scores.ghostingFree,
              found.scores.layoutFit,
              found.scores.cjkSupport,
              found.scores.speedScore,
            ],
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
    }

    return effectiveComparedTranslatorIds
      .map((id, idx) => {
        const found = TRANSLATOR_ENGINE_BENCHMARKS.find((e) => e.id === id && e.tested);
        if (!found) return null;
        return {
          id: found.id,
          name: found.name,
          color: getSeriesColor(idx),
          values: [
            found.scores.contextualQuality,
            found.scores.domainTerminology,
            found.scores.hudLengthFit,
            found.scores.formattingPreservation,
            found.scores.asianLanguages,
            found.scores.speedScore,
          ],
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [matrixMode, effectiveComparedOcrIds, effectiveComparedTranslatorIds, catalogRevision]);

  const scatterPoints = useMemo(() => {
    void catalogRevision;
    if (matrixMode === 'ocr') {
      return OCR_ENGINE_BENCHMARKS.filter((e) => e.tested).map((e) => ({
        id: e.id,
        name: e.name,
        latencyMs: e.warmP50Ms || e.avgLatencyMs,
        warmP50Ms: e.warmP50Ms || e.avgLatencyMs,
        avgLatencyMs: e.avgLatencyMs,
        coldStartMs: e.coldStartMs,
        coveragePct: e.reliabilityScore ?? Math.round(((e.testedScenesCount ?? 0) / Math.max(1, e.totalScenesCount ?? 12)) * 100),
        role: e.role,
        score: e.overallScore,
        category: e.category,
        isSelected: effectiveComparedOcrIds.includes(e.id),
      }));
    }
    return TRANSLATOR_ENGINE_BENCHMARKS.filter((e) => e.tested).map((e) => ({
      id: e.id,
      name: e.name,
      latencyMs: e.warmP50Ms || e.avgLatencyMs,
      warmP50Ms: e.warmP50Ms || e.avgLatencyMs,
      avgLatencyMs: e.avgLatencyMs,
      coldStartMs: e.coldStartMs,
      coveragePct: e.scores.reliabilityScore,
      score: e.overallScore,
      category: e.category,
      isSelected: effectiveComparedTranslatorIds.includes(e.id),
    }));
  }, [matrixMode, effectiveComparedOcrIds, effectiveComparedTranslatorIds, catalogRevision]);

  const filteredCorpusSamples = useMemo((): TranslationBenchmarkSample[] => {
    void catalogRevision;
    if (corpusDirection === 'main') {
      return corpusDomainFilter === 'all'
        ? TRANSLATION_BENCHMARK_CORPUS
        : TRANSLATION_BENCHMARK_CORPUS.filter((s) => s.domain === corpusDomainFilter);
    }
    const store = getMergedEmpiricalStore();
    const srcList =
      corpusDirection === 'dictionary'
        ? DICTIONARY_BENCHMARK_SAMPLES
        : CROSS_LANG_TRANSLATION_SAMPLES;
    return srcList.map((item) => {
      const engineOutputs: Record<string, string> = {};
      for (const [engId, rec] of Object.entries(store.translators)) {
        const s = rec.samples?.[item.rawSampleKey];
        if (s?.success && s.translatedText?.trim()) {
          engineOutputs[engId] = s.translatedText;
        }
      }
      return {
        id: item.id,
        rawSampleKey: item.rawSampleKey,
        domain: item.domain as BenchmarkUseCaseId,
        domainLabel: corpusDirection === 'dictionary' ? 'Dictionary' : 'Cross-Lang',
        sourceLang: item.sourceLang,
        targetLang: item.targetLang,
        sourceText: item.sourceText,
        referenceTranslation: item.referenceTranslation,
        referenceTranslations: item.referenceTranslations,
        requiredTerms: item.requiredTerms,
        maxHudLengthRatio: item.maxHudLengthRatio,
        engineOutputs,
      };
    });
  }, [corpusDirection, corpusDomainFilter, catalogRevision]);

  const handleChangeCorpusDirection = useCallback(
    (dir: 'main' | 'cross_lang' | 'dictionary' | 'contrastive') => {
      setCorpusDirection(dir);
      const firstId =
        dir === 'dictionary'
          ? DICTIONARY_BENCHMARK_SAMPLES[0]?.id
          : dir === 'cross_lang'
            ? CROSS_LANG_TRANSLATION_SAMPLES[0]?.id
            : TRANSLATION_BENCHMARK_CORPUS[0]?.id;
      if (firstId) setSelectedCorpusSampleId(firstId);
    },
    []
  );

  const selectedCorpusSample = useMemo(
    () =>
      filteredCorpusSamples.find((s) => s.id === selectedCorpusSampleId) ||
      filteredCorpusSamples[0] ||
      TRANSLATION_BENCHMARK_CORPUS[0],
    [filteredCorpusSamples, selectedCorpusSampleId]
  );

  const corpusSampleEvaluations = useMemo(() => {
    return Object.entries(selectedCorpusSample.engineOutputs)
      .map(([engineId, text]) =>
        evaluateTranslationSample(text, selectedCorpusSample, engineId)
      )
      .sort((a, b) => b.compositeScore - a.compositeScore);
  }, [selectedCorpusSample]);

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[var(--bg)] text-[var(--fg)] p-4 md:p-5 flex flex-col gap-4 select-none">
      <BenchmarkHeaderBanner
        activeSubTab={activeSubTab}
        onSelectSubTab={setActiveSubTab}
        testedOcrCount={testedOcrCount}
        testedTranslatorCount={testedTranslatorCount}
        availabilitySummary={availabilitySummary}
        baselineSnapshotJson={baselineSnapshotJson}
        onOpenSnapshotModal={setSnapshotModalTab}
        showMethodology={showMethodology}
        onToggleMethodology={() => setShowMethodology((v) => !v)}
        testingProgressText={testingProgressText}
        testingEngineId={testingEngineId}
        isBatchRunning={isBatchRunning}
        isStopping={isStopping}
        onStopTest={handleStopTest}
      />

      {activeSubTab === 'advisor' && (
        <AdvisorTab
          settings={settings}
          selectedUseCaseId={selectedUseCaseId}
          onSelectUseCase={setSelectedUseCaseId}
          useCaseRanking={useCaseRanking}
          onRunTrueE2ePipelineFromAdvisor={handleRunTrueE2ePipelineFromAdvisor}
          onQuickTestActivePair={() => {
            const activeOcrRaw = settings.ocr.active_engine || 'windows_ocr';
            const resolvedOcr =
              activeOcrRaw === 'pp_ocrv6'
                ? `pp_ocrv6:${settings.ocr.pp_ocrv6_tier || 'small'}`
                : activeOcrRaw === 'google_free'
                  ? 'google_vision_free'
                  : activeOcrRaw;
            const resolvedTr = settings.translation.active_provider || 'GoogleFree';
            void handleQuickTestActivePair(resolvedOcr, resolvedTr);
          }}
          isQuickTestingActivePair={isQuickTestingActivePair}
          testingEngineId={testingEngineId}
          isBatchRunning={isBatchRunning}
          onStopTest={handleStopTest}
          isStopping={isStopping}
          includeSimulated={includeSimulated}
          onToggleIncludeSimulated={setIncludeSimulated}
          onApplyCombo={handleApplyCombo}
          onApplySingleOcr={handleApplySingleOcr}
          onApplySingleTranslator={handleApplySingleTranslator}
          onTestSingleOcr={handleTestSingleOcr}
          onTestSingleTranslator={handleTestSingleTranslator}
          onBatchTestPendingOnPc={handleBatchTestPendingOnPc}
          getLiveOcrConsistency={getLiveOcrConsistency}
          getActiveExecutionProfile={getActiveExecutionProfile}
          hybridCombo={hybridCombo}
          hybridRunResult={hybridRunResult}
          onRunHybridPipeline={handleRunHybridPipelineBenchmark}
          onOpenInspectorForDocLayout={() => {
            setInspectorOcrId('pp_doclayout');
            setActiveSubTab('inspector');
          }}
          ocrPendingFilter={effectiveOcrPendingFilter}
          setOcrPendingFilter={setOcrPendingFilter}
          ocrSearchQuery={ocrSearchQuery}
          setOcrSearchQuery={setOcrSearchQuery}
          ocrCategoryCounts={ocrCategoryCounts}
          filteredOcrPending={filteredOcrPending}
          translatorPendingFilter={effectiveTranslatorPendingFilter}
          setTranslatorPendingFilter={setTranslatorPendingFilter}
          translatorSearchQuery={translatorSearchQuery}
          setTranslatorSearchQuery={setTranslatorSearchQuery}
          translatorCategoryCounts={translatorCategoryCounts}
          filteredTranslatorPending={filteredTranslatorPending}
          renderPendingFilterBar={renderPendingFilterBar}
          renderPendingEngineCard={renderPendingEngineCard}
          onInspectEngine={handleInspectEngine}
          onOpenHeadToHeadDiff={handleOpenHeadToHeadDiff}
          onNavigateSettings={onNavigateSettings}
        />
      )}

      {activeSubTab === 'charts' && (
        <Suspense
          fallback={
            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-6 text-[12px] text-[var(--fg-dim)] text-center">
              {t('common.loading', { defaultValue: 'Loading...' })}
            </div>
          }
        >
          <ChartsMatrixTab
          matrixMode={matrixMode}
          onChangeMatrixMode={(mode) => {
            setMatrixMode(mode);
            setSortColumn('overallScore');
          }}
          statusFilter={statusFilter}
          onChangeStatusFilter={setStatusFilter}
          searchQuery={searchQuery}
          onChangeSearchQuery={setSearchQuery}
          sortColumn={sortColumn}
          onSort={handleSort}
          testedOcrCount={testedOcrCount}
          testedTranslatorCount={testedTranslatorCount}
          radarAxes={radarAxes}
          radarSeries={radarSeries}
          scatterPoints={scatterPoints}
          comparedOcrIds={effectiveComparedOcrIds}
          comparedTranslatorIds={effectiveComparedTranslatorIds}
          onToggleComparedOcr={toggleComparedOcr}
          onToggleComparedTranslator={toggleComparedTranslator}
          filteredOcrList={filteredOcrList}
          filteredTranslatorList={filteredTranslatorList}
          testingEngineId={testingEngineId}
          isBatchRunning={isBatchRunning}
          onStopTest={handleStopTest}
          isStopping={isStopping}
          onTestSingleOcr={handleTestSingleOcr}
          onTestSingleTranslator={handleTestSingleTranslator}
          getLiveOcrConsistency={getLiveOcrConsistency}
          getActiveExecutionProfile={getActiveExecutionProfile}
          renderPendingStatusBadge={renderPendingStatusBadge}
          getTestActionLabel={getTestActionLabel}
          includeSimulated={includeSimulated}
          onToggleIncludeSimulated={setIncludeSimulated}
          onInspectEngine={handleInspectEngine}
          onOpenHeadToHeadDiff={handleOpenHeadToHeadDiff}
        />
        </Suspense>
      )}

      {activeSubTab === 'inspector' && (
        <Suspense
          fallback={
            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-6 text-[12px] text-[var(--fg-dim)] text-center">
              {t('common.loading', { defaultValue: 'Loading...' })}
            </div>
          }
        >
        <OverlayInspectorTab
          selectedSceneId={selectedSceneId}
          onChangeSceneId={setSelectedSceneId}
          selectedScene={selectedScene}
          customScenes={customScenes}
          inspectorOcrId={inspectorOcrId}
          onChangeInspectorOcrId={setInspectorOcrId}
          inspectorTranslatorId={inspectorTranslatorId}
          onChangeInspectorTranslatorId={setInspectorTranslatorId}
          layerMode={layerMode}
          onChangeLayerMode={setLayerMode}
          fontSizeOffset={fontSizeOffset}
          onChangeFontSizeOffset={setFontSizeOffset}
          selectedBlockId={selectedBlockId}
          onSelectBlock={setSelectedBlockId}
          inspectorEvaluation={inspectorEvaluation}
          activeBlockEval={activeBlockEval}
          pixelInpaintQuality={pixelInpaintQuality}
          onPixelQualityComputed={handlePixelQualityComputed}
          testingEngineId={testingEngineId}
          isBatchRunning={isBatchRunning}
          onRunSceneOcr={(ocrId, sceneId) => {
            void handleTestSingleOcr(ocrId, sceneId);
          }}
          onFillMissingScenesForOcr={(ocrId) => {
            void handleFillMissingScenesForOcr(ocrId);
          }}
          onTranslateInspectorScene={(sceneId, translatorId) => {
            void handleTranslateInspectorScene(sceneId, translatorId);
          }}
          onRunBatchPixelAudit={(ocrId) => {
            void handleRunBatchPixelAudit(ocrId);
          }}
          isRunningBatchPixelAudit={isRunningBatchPixelAudit}
        />
        </Suspense>
      )}

      {activeSubTab === 'runner' && (
        <Suspense
          fallback={
            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-6 text-[12px] text-[var(--fg-dim)] text-center">
              {t('common.loading', { defaultValue: 'Loading...' })}
            </div>
          }
        >
        <LiveRunnerTab
          settings={settings}
          hardwareInfo={hardwareInfo}
          realismLevel={realismLevel}
          onChangeRealismLevel={setRealismLevel}
          repeatMode={repeatMode}
          onChangeRepeatMode={setRepeatMode}
          lastMultiRunStats={lastMultiRunStats}
          testedOcrCount={testedOcrCount}
          pendingOcrCount={pendingOcrCount}
          testedTranslatorCount={testedTranslatorCount}
          pendingTranslatorCount={pendingTranslatorCount}
          testingEngineId={testingEngineId}
          isBatchRunning={isBatchRunning}
          liveSummary={liveSummary}
          missingSummary={missingSummary}
          onFillAllMissingBenchmarks={(includePending) => {
            void handleFillAllMissingBenchmarks(includePending);
          }}
          onCancelBatch={handleCancelBatch}
          onBatchTestPendingOnPc={handleBatchTestPendingOnPc}
          onExportJson={handleExportBenchmarksJson}
          onImportJson={handleImportBenchmarksJson}
          onRunRealWorldPack={(ocrId) => {
            void handleRunRealWorldOcrPack(ocrId);
          }}
          onRunEmptyFrameFp={(ocrId) => {
            void handleRunEmptyFrameFpTest(ocrId);
          }}
          customShotPreview={customShotPreview}
          customShotBase64={customShotBase64}
          customShotDims={customShotDims}
          customShotOcrId={customShotOcrId}
          onChangeCustomShotOcrId={setCustomShotOcrId}
          customShotLang={customShotLang}
          onChangeCustomShotLang={setCustomShotLang}
          customShotGroundTruth={customShotGroundTruth}
          onChangeCustomShotGroundTruth={setCustomShotGroundTruth}
          customShotResult={customShotResult}
          onCustomScreenshotFile={handleCustomScreenshotFile}
          onRunCustomScreenshotOcr={handleRunCustomScreenshotOcr}
          onShowToast={onShowToast}
          onNavigateSettings={onNavigateSettings}
          corpusDirection={corpusDirection}
          onChangeCorpusDirection={handleChangeCorpusDirection}
          onRunExtendedCorpusPack={handleRunExtendedCorpusPack}
          contrastiveResult={contrastiveResult}
          onRunContrastiveSuite={(translatorId) => {
            void handleRunContrastiveSuite(translatorId);
          }}
          corpusDomainFilter={corpusDomainFilter}
          onChangeCorpusDomainFilter={(dom) => {
            setCorpusDomainFilter(dom);
            const firstInDom =
              dom === 'all'
                ? TRANSLATION_BENCHMARK_CORPUS[0]
                : TRANSLATION_BENCHMARK_CORPUS.find((s) => s.domain === dom);
            if (firstInDom) setSelectedCorpusSampleId(firstInDom.id);
          }}
          filteredCorpusSamples={filteredCorpusSamples}
          selectedCorpusSample={selectedCorpusSample}
          onChangeSelectedCorpusSampleId={setSelectedCorpusSampleId}
          corpusSampleEvaluations={corpusSampleEvaluations}
          llmJudgeByKey={llmJudgeByKey}
          evaluatingJudgeKey={evaluatingJudgeKey}
          llmJudgeError={llmJudgeError}
          onEvaluateLlmJudge={handleEvaluateLlmJudge}
          stabilityOcrId={stabilityOcrId}
          onChangeStabilityOcrId={setStabilityOcrId}
          stabilityReport={stabilityReport}
          dpiScaleReport={dpiScaleReport}
          onTestOcrStability={handleTestOcrStability}
          onRunDpiScaleTest={handleRunDpiScaleTest}
          selectedNoisySampleId={selectedNoisySampleId}
          onChangeSelectedNoisySampleId={setSelectedNoisySampleId}
          selectedLabTranslatorId={selectedLabTranslatorId}
          onChangeSelectedLabTranslatorId={setSelectedLabTranslatorId}
          noisyBenchResult={noisyBenchResult}
          onTestNoisyOcrE2E={handleTestNoisyOcrE2E}
          selectedChunkPackId={selectedChunkPackId}
          onChangeSelectedChunkPackId={setSelectedChunkPackId}
          chunkBenchResult={chunkBenchResult}
          onTestSubtitleChunkPack={handleTestSubtitleChunkPack}
          burstTranslatorId={burstTranslatorId}
          onChangeBurstTranslatorId={setBurstTranslatorId}
          burstReport={burstReport}
          onRunBurstStressTest={handleRunBurstStressTest}
          e2eOcrId={e2eOcrId}
          onChangeE2eOcrId={setE2eOcrId}
          e2eTranslatorId={e2eTranslatorId}
          onChangeE2eTranslatorId={setE2eTranslatorId}
          e2eSceneId={e2eSceneId}
          onChangeE2eSceneId={setE2eSceneId}
          e2eResult={e2eResult}
          onRunTrueE2ePipeline={handleRunTrueE2ePipeline}
          selectedDialoguePackId={selectedDialoguePackId}
          onChangeSelectedDialoguePackId={setSelectedDialoguePackId}
          dialogueEvalResult={dialogueEvalResult}
          onRunContextualDialoguePack={handleRunContextualDialoguePack}
          hudChurnReport={hudChurnReport}
          onRunHudChurnTest={handleRunHudChurnTest}
          adversarialSuite={adversarialSuite}
          onRunAdversarialSuite={handleRunAdversarialSuite}
          snapshotDiffReport={snapshotDiffReport}
          onCaptureBaselineSnapshot={handleCaptureBaselineSnapshot}
          onUploadBaselineSnapshot={handleUploadBaselineSnapshot}
          blindPair={blindPair}
          blindMatchesCount={blindMatches.length}
          lastRevealedMatch={lastRevealedMatch}
          blindEloStandings={blindEloStandings}
          onVoteBlindAb={handleVoteBlindAb}
          onResetBlindAb={handleResetBlindAb}
          onNextBlindSeed={() => setBlindSeed((s) => s + 13)}
          pairwiseJudgeResult={pairwiseJudgeResult}
          isRunningPairwiseJudge={isRunningPairwiseJudge}
          onRunPairwiseLlmJudge={() => {
            void handleRunPairwiseLlmJudge();
          }}
          onCopyMarkdownReport={handleCopyMarkdownReport}
          selectedHudBatchPackId={selectedHudBatchPackId}
          onChangeSelectedHudBatchPackId={setSelectedHudBatchPackId}
          hudBatchResult={hudBatchResult}
          onRunHudBatchTest={(translatorId, packId) => {
            void handleRunHudBatchTest(translatorId, packId);
          }}
          diacriticsRtlReport={diacriticsRtlReport}
          onRunDiacriticsRtlTest={(ocrId) => {
            void handleRunDiacriticsRtlTest(ocrId);
          }}
          degradationSweepReport={degradationSweepReport}
          onRunDegradationSweep={(ocrId) => {
            void handleRunDegradationSweep(ocrId);
          }}
          assDeepAuditResult={assDeepAuditResult}
          onRunAssDeepAudit={(translatorId) => {
            void handleRunAssDeepAudit(translatorId);
          }}
          glossaryResult={glossaryResult}
          onRunGlossaryCompliance={(translatorId) => {
            void handleRunGlossaryCompliance(translatorId);
          }}
          fuzzyCacheReport={fuzzyCacheReport}
          onRunFuzzyCacheBenchmark={handleRunFuzzyCacheBenchmark}
          customScenes={customScenes}
          onSaveCustomScreenshotAsScene={handleSaveCustomScreenshotAsScene}
          onDeleteCustomScene={handleDeleteCustomScene}
          onOpenSceneInInspector={handleOpenSceneInInspector}
          resourceDelta={resourceDelta}
          onSampleResourceMetrics={() => {
            void handleSampleResourceMetrics();
          }}
          preflightReport={preflightReport}
          onRunScraperPreflight={() => {
            void handleRunScraperPreflight();
          }}
          selectedHybridComboId={selectedHybridComboId}
          onChangeSelectedHybridComboId={setSelectedHybridComboId}
          hybridVsSingleComparison={hybridVsSingleComparison}
          onRunHybridVsSingleBenchmark={(comboId) => {
            void handleRunHybridVsSingleBenchmark(comboId);
          }}
          sttEngineId={sttEngineId}
          onChangeSttEngineId={setSttEngineId}
          sttResult={sttResult}
          onRunSttBenchmark={(engineId) => {
            void handleRunSttBenchmark(engineId);
          }}
          ttsEngineId={ttsEngineId}
          onChangeTtsEngineId={setTtsEngineId}
          ttsResult={ttsResult}
          onRunTtsBenchmark={(engineId) => {
            void handleRunTtsBenchmark(engineId);
          }}
          getScoreCellColor={getScoreCellColor}
        />
        </Suspense>
      )}

      {drilldownModal && (
        <Suspense fallback={null}>
          <EngineDrilldownModal
            key={`${drilldownModal.mode}:${drilldownModal.engineType}:${drilldownModal.engineId}:${drilldownModal.diffEngineBId ?? ''}`}
            isOpen={Boolean(drilldownModal)}
            onClose={() => setDrilldownModal(null)}
            initialMode={drilldownModal.mode}
            engineType={drilldownModal.engineType}
            engineId={drilldownModal.engineId}
            diffEngineBId={drilldownModal.diffEngineBId}
          />
        </Suspense>
      )}

      {snapshotModalTab && (
        <Suspense fallback={null}>
          <SnapshotDiffModal
            isOpen={Boolean(snapshotModalTab)}
            activeTab={snapshotModalTab}
            onChangeTab={setSnapshotModalTab}
            onClose={() => setSnapshotModalTab(null)}
            ocrProfiles={OCR_ENGINE_BENCHMARKS}
            translatorProfiles={TRANSLATOR_ENGINE_BENCHMARKS}
            baselineSnapshotJson={baselineSnapshotJson}
            baselineSnapshotLabel={baselineSnapshotLabel}
            onCaptureCurrentBaseline={handleCaptureBaselineSnapshot}
            onSetBaselineSnapshot={(json, label) => {
              setBaselineSnapshotJson(json);
              setBaselineSnapshotLabel(label);
              soundEffects.playSuccessChime();
              onShowToast?.(
                t('benchmarks.snapshotDiff.loadedBaselineToast', {
                  label,
                  defaultValue: `Loaded baseline snapshot: ${label}`,
                }),
                'success'
              );
            }}
            onClearBaselineSnapshot={() => {
              setBaselineSnapshotJson(null);
              setBaselineSnapshotLabel('');
            }}
            useCaseTitle={(() => {
              const uc = BENCHMARK_USE_CASES.find((u) => u.id === selectedUseCaseId);
              return uc ? t(uc.titleKey, { defaultValue: uc.defaultTitle }) : selectedUseCaseId;
            })()}
            hardwareInfo={hardwareInfo}
            e2eSummary={
              useCaseRanking.recommendedE2eCombo
                ? {
                    ocrName: useCaseRanking.recommendedE2eCombo.ocrName,
                    translatorName: useCaseRanking.recommendedE2eCombo.translatorName,
                    combinedScore: useCaseRanking.recommendedE2eCombo.combinedScore,
                    estimatedWarmLatencyMs:
                      useCaseRanking.recommendedE2eCombo.estimatedWarmLatencyMs,
                  }
                : null
            }
            onShowToast={onShowToast}
          />
        </Suspense>
      )}
    </div>
  );
};
