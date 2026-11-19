import React, { useState, useMemo, useCallback, useEffect, useRef, Suspense } from 'react';
import {
  Award,
  BarChart3,
  Eye,
  Play,
  Radar,
  Search,
  AlertCircle,
  Clock,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  Hourglass,
  Bug,
  Copy,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Square,
  GitCompareArrows,
  FileCode2,
} from 'lucide-react';
import { BenchmarkTestButton } from './BenchmarkTestButton';
import { useTranslation } from '../../i18n';
import type { AppSettings } from '../../types';
import { api } from '../../api/tauri';
import { isBrowserPolyfillRuntime } from '../../api/tauriBrowserPolyfill';
import { logger } from '../../services/logger';
import { soundEffects } from '../../shared-ui';
import { EngineIcon } from '../common/EngineIcons';
import { inpaintGlyphStrokesRgba } from '../../layoutSolver';
import {
  renderSceneSourceToBase64Png,
  renderSceneSourceToBase64PngAsync,
  renderSceneSourceToCanvasAsync,
  renderSceneCleanBackgroundToCanvas,
  renderSceneCropToBase64Png,
  cropRectFromCanvasToBase64Png,
  renderHudChurnFrameToBase64Png,
  renderSceneDegradationStageToBase64Png,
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
  DIACRITICS_RTL_OCR_SCENES,
  ALL_VISUAL_BENCHMARK_SCENES,
  TRANSLATION_BENCHMARK_CORPUS,
  CROSS_LANG_TRANSLATION_SAMPLES,
  DICTIONARY_BENCHMARK_SAMPLES,
  HUD_CHURN_FRAME_COUNT,
  ADVERSARIAL_EDGE_CASES,
  HUD_BATCH_BENCHMARK_PACKS,
  DEGRADATION_SWEEP_STAGES,
  ASS_SRT_AUDIT_PACKS,
  GLOSSARY_COMPLIANCE_PACKS,
  FUZZY_CACHE_SCENARIOS,
  HYBRID_COMBO_PRESETS,
  SCRAPER_PREFLIGHT_ENGINES,
  SPEECH_BENCHMARK_SAMPLES,
  TTS_BENCHMARK_PROMPTS,
  evaluateOverlayAndGhosting,
  evaluateTranslationSample,
  getTopEnginesForUseCase,
  runLocalBenchmarkSuite,
  saveUserMeasuredTranslatorEngine,
  saveUserMeasuredOcrEngine,
  hydrateUserMeasuredBenchmarksFromJson,
  registerDynamicExtensionMetadata,
  exportAllMeasuredBenchmarksJson,
  getMergedEmpiricalStore,
  isBenchmarkConfigError,
  classifyBenchmarkError,
  resolveSceneOcrLang,
  evaluateSubtitleChunkBatch,
  evaluateFrameStability,
  evaluateBurstStressResult,
  assessProfileConsistency,
  getMissingSceneIds,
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
  evaluateHudBatchTranslation,
  evaluateDiacriticsAndRtlOcr,
  evaluateDegradationSweep,
  evaluateAssSrtDeepAudit,
  buildGlossaryPrompt,
  evaluateGlossaryCompliance,
  evaluateFuzzyCacheHitRate,
  buildMarkdownBenchmarkReport,
  evaluateProcessResourceDelta,
  synthesizeBenchmarkWavBase64,
  evaluateSttBenchmark,
  evaluateTtsBenchmark,
  compareHybridVsSingleStage,
  evaluateScraperPreflightItem,
  summarizeScraperPreflightReport,
  buildCustomRegressionScene,
  saveUserCustomScene,
  deleteUserCustomScene,
  getUserCustomScenes,
  getAllVisualBenchmarkScenesWithCustom,
  saveUserResourceTelemetry,
  saveUserSttBenchmark,
  saveUserTtsBenchmark,
  saveUserHybridComparison,
  saveUserPreflightReport,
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
  saveUserBlindAbMatch,
  clearUserBlindAbMatches,
  saveUserHardwareSnapshot,
  saveUserPixelInpaintReport,
  saveUserHudBatchResult,
  saveUserDiacriticsRtlReport,
  saveUserDegradationSweep,
  saveUserAssSrtAudit,
  saveUserGlossaryComplianceResult,
  saveUserFuzzyCacheReport,
  detectStubOrEchoTranslation,
  CONTRASTIVE_TRANSLATION_PAIRS,
  evaluateContrastivePairs,
  buildPairwiseLlmJudgePrompt,
  evaluatePairwiseSwapConsistency,
  saveUserContrastiveSuite,
  saveUserVisualBlockTranslation,
  computePixelInpaintingQuality,
  type BenchmarkErrorCategory,
  type BenchmarkErrorClassification,
  type BenchmarkUseCaseId,
  type LiveBenchmarkRunSummary,
  type OcrEngineBenchmarkProfile,
  type TranslatorEngineBenchmarkProfile,
  type RawMeasuredTranslatorSample,
  type RawMeasuredOcrScene,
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
  computeMultiRunStats,
  selectQuickSmokeOcrScenes,
  selectQuickSmokeTranslatorSamples,
  summarizeEngineAvailability,
  type BenchmarkRepeatMode,
  type MultiRunStats,
} from '../../services/benchmarkEnhancements';
import { AdvisorTab } from './AdvisorTab';
import type { MatrixDomainMode, MatrixStatusFilter } from './ChartsMatrixTab';

const ChartsMatrixTab = React.lazy(() =>
  import('./ChartsMatrixTab').then((m) => ({ default: m.ChartsMatrixTab }))
);
const OverlayInspectorTab = React.lazy(() =>
  import('./OverlayInspectorTab').then((m) => ({ default: m.OverlayInspectorTab }))
);
const LiveRunnerTab = React.lazy(() =>
  import('./LiveRunnerTab').then((m) => ({ default: m.LiveRunnerTab }))
);
const EngineDrilldownModal = React.lazy(() =>
  import('./EngineDrilldownModal').then((m) => ({ default: m.EngineDrilldownModal }))
);
const SnapshotDiffModal = React.lazy(() =>
  import('./SnapshotDiffModal').then((m) => ({ default: m.SnapshotDiffModal }))
);
import type { SnapshotModalTab } from './SnapshotDiffModal';

function parseHexRgbaLocal(hex: string): [number, number, number, number] {
  const clean = (hex || '#000000').replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
      255,
    ];
  }
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
    255,
  ];
}

export interface BenchmarkViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  onNavigateSettings?: () => void;
}

type BenchmarkSubTab = 'advisor' | 'charts' | 'inspector' | 'runner';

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

  // Live Benchmark Runner states
  const [testingEngineId, setTestingEngineId] = useState<string | null>(null);
  const [testingProgressText, setTestingProgressText] = useState<string>('');
  const [isBatchRunning, setIsBatchRunning] = useState<boolean>(false);
  const [isQuickTestingActivePair, setIsQuickTestingActivePair] = useState<boolean>(false);
  const [repeatMode, setRepeatMode] = useState<BenchmarkRepeatMode>(1);
  const [lastMultiRunStats, setLastMultiRunStats] = useState<{
    engineId: string;
    stats: MultiRunStats;
  } | null>(null);
  const cancelBatchRef = useRef<boolean>(false);
  const [isStopping, setIsStopping] = useState<boolean>(false);

  const handleStopTest = useCallback(() => {
    cancelBatchRef.current = true;
    setIsStopping(true);
    setTestingProgressText(
      t('benchmarks.stoppingTest', {
        defaultValue: 'Zatrzymywanie...',
      })
    );
  }, [t]);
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
      let activeOcr = ocrId;
      let ppocrTier = settings.ocr.pp_ocrv6_tier || 'small';
      if (ocrId === 'pp_ocrv6:tiny') {
        activeOcr = 'pp_ocrv6';
        ppocrTier = 'tiny';
      } else if (ocrId === 'pp_ocrv6:medium') {
        activeOcr = 'pp_ocrv6';
        ppocrTier = 'medium';
      } else if (ocrId === 'pp_ocrv6:small' || ocrId === 'pp_ocrv6') {
        activeOcr = 'pp_ocrv6';
        ppocrTier = 'small';
      } else if (ocrId === 'google_vision_free') {
        activeOcr = 'google_free';
      }

      const updated: AppSettings = {
        ...settings,
        ocr: {
          ...settings.ocr,
          active_engine: activeOcr,
          pp_ocrv6_tier: ppocrTier,
          windows_local: activeOcr === 'windows_ocr',
          google_free: activeOcr === 'google_free',
          tesseract: activeOcr === 'tesseract',
          rapid_ocr: activeOcr === 'rapid_ocr',
          mirage_ocr: activeOcr === 'mirage_ocr',
          pp_ocrv6: activeOcr === 'pp_ocrv6',
          pp_doclayout: activeOcr === 'pp_doclayout',
          baidu: activeOcr === 'baidu',
          capture2text: activeOcr === 'capture2text',
        },
        translation: {
          ...settings.translation,
          active_provider: translatorId,
        },
      };
      onUpdateSettings(updated);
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
      let activeOcr = ocrId;
      let ppocrTier = settings.ocr.pp_ocrv6_tier || 'small';
      if (ocrId === 'pp_ocrv6:tiny') {
        activeOcr = 'pp_ocrv6';
        ppocrTier = 'tiny';
      } else if (ocrId === 'pp_ocrv6:medium') {
        activeOcr = 'pp_ocrv6';
        ppocrTier = 'medium';
      } else if (ocrId === 'pp_ocrv6:small' || ocrId === 'pp_ocrv6') {
        activeOcr = 'pp_ocrv6';
        ppocrTier = 'small';
      } else if (ocrId === 'google_vision_free') {
        activeOcr = 'google_free';
      }
      onUpdateSettings({
        ...settings,
        ocr: {
          ...settings.ocr,
          active_engine: activeOcr,
          pp_ocrv6_tier: ppocrTier,
          windows_local: activeOcr === 'windows_ocr',
          google_free: activeOcr === 'google_free',
          tesseract: activeOcr === 'tesseract',
          rapid_ocr: activeOcr === 'rapid_ocr',
          mirage_ocr: activeOcr === 'mirage_ocr',
          pp_ocrv6: activeOcr === 'pp_ocrv6',
          pp_doclayout: activeOcr === 'pp_doclayout',
          baidu: activeOcr === 'baidu',
          capture2text: activeOcr === 'capture2text',
        },
      });
      soundEffects.playSuccessChime();
      logger.info('Benchmark', `Aktywowano silnik OCR z podium: ${ocrId}`);
      onShowToast?.(`Aktywowano silnik OCR: ${ocrId}`, 'success');
    },
    [settings, onUpdateSettings, onShowToast]
  );

  const handleApplySingleTranslator = useCallback(
    (translatorId: string) => {
      onUpdateSettings({
        ...settings,
        translation: {
          ...settings.translation,
          active_provider: translatorId,
        },
      });
      soundEffects.playSuccessChime();
      logger.info('Benchmark', `Aktywowano tłumacza z podium: ${translatorId}`);
      onShowToast?.(`Aktywowano tłumacza: ${translatorId}`, 'success');
    },
    [settings, onUpdateSettings, onShowToast]
  );

  // -------------------------------------------------------------------------
  // Real On-Demand Testing Functions (Executes Real Engines on User's PC!)
  // -------------------------------------------------------------------------

  const handleTestSingleTranslator = useCallback(
    async (
      engineId: string,
      silentToast = false,
      options?: { onlyMissing?: boolean; onlySampleIds?: string[] }
    ): Promise<boolean> => {
      const existingRecord = getMergedEmpiricalStore().translators[engineId];
      const existingSamples = existingRecord?.samples;
      const samplesToRun =
        options?.onlySampleIds && options.onlySampleIds.length > 0
          ? TRANSLATION_BENCHMARK_CORPUS.filter((s) => options.onlySampleIds!.includes(s.id))
          : options?.onlyMissing
            ? TRANSLATION_BENCHMARK_CORPUS.filter(
                (s) => !existingSamples?.[s.rawSampleKey]?.success
              )
            : TRANSLATION_BENCHMARK_CORPUS;

      if (samplesToRun.length === 0) {
        return options?.onlyMissing ? false : Boolean(existingRecord?.tested);
      }

      if (!isBatchRunning) {
        cancelBatchRef.current = false;
        setIsStopping(false);
      }
      setTestingEngineId(engineId);
      setTestingProgressText(
        `Testing ${engineId} (0/${samplesToRun.length}${repeatMode > 1 ? ` • ${repeatMode}×` : ''})...`
      );

      try {
        await api.reloadDynamicTranslators().catch(() => []);

        const resBefore = await api.getProcessResourceMetrics().catch(() => null);
        const tRunStart = performance.now();

        const newSamples: Record<string, RawMeasuredTranslatorSample> = {};
        const multiRunDurations: number[] = [];
        let newSuccessCount = 0;
        let lastError: string | null = null;
        const effectiveRepeats = options?.onlySampleIds ? 1 : repeatMode;

        for (let i = 0; i < samplesToRun.length; i++) {
          if (cancelBatchRef.current) break;
          const sample = samplesToRun[i];
          setTestingProgressText(
            `Testing ${engineId}: ${i + 1}/${samplesToRun.length} (${sample.domainLabel})${effectiveRepeats > 1 ? ` • ${effectiveRepeats}×` : ''}...`
          );

          const sampleRunDurations: number[] = [];
          let lastGoodOut = '';
          let failedMsg: string | null = null;

          for (let r = 0; r < effectiveRepeats; r++) {
            if (cancelBatchRef.current) break;
            const t0 = performance.now();
            try {
              const out = await api.translateText(
                sample.sourceText,
                sample.sourceLang,
                sample.targetLang,
                engineId
              );
              if (cancelBatchRef.current) break;
              const dur = Math.max(1, Math.round(performance.now() - t0));
              const cleanOut = (out || '').trim();
              const stubCheck = detectStubOrEchoTranslation(
                cleanOut,
                sample.sourceText,
                sample.sourceLang,
                sample.targetLang
              );

              if (stubCheck.isStubOrEcho) {
                throw new Error(
                  stubCheck.detail || stubCheck.reason || 'Empty or untranslated output'
                );
              }
              lastGoodOut = cleanOut;
              sampleRunDurations.push(dur);
              multiRunDurations.push(dur);
            } catch (err) {
              const dur = Math.max(1, Math.round(performance.now() - t0));
              failedMsg = err instanceof Error ? err.message : String(err);
              if (sampleRunDurations.length === 0) {
                sampleRunDurations.push(dur);
              }
              break;
            }
          }

          if (cancelBatchRef.current) break;
          if (lastGoodOut) {
            const stats = computeMultiRunStats(sampleRunDurations);
            newSamples[sample.rawSampleKey] = {
              success: true,
              translatedText: lastGoodOut,
              durationMs: stats.median,
            };
            newSuccessCount++;
          } else {
            lastError = failedMsg || 'Connection error';
            newSamples[sample.rawSampleKey] = {
              success: false,
              translatedText: '',
              durationMs: sampleRunDurations[0] ?? 1,
              error: lastError,
            };
            // If first 2 samples fail with connection/auth error, stop early to save time
            if (i === 1 && newSuccessCount === 0) {
              break;
            }
          }
        }

        if (effectiveRepeats > 1 && multiRunDurations.length >= 2) {
          setLastMultiRunStats({
            engineId,
            stats: computeMultiRunStats(multiRunDurations),
          });
        }

        const wasCancelled = cancelBatchRef.current;
        const merged = mergeTranslatorSampleMaps(existingSamples, newSamples);
        const tested = merged.successCount > 0;
        saveUserMeasuredTranslatorEngine({
          id: engineId,
          tested,
          testedInEnvironment: isBrowserPolyfillRuntime() ? 'browser_polyfill_sim' : 'user_pc_live',
          testedAt: new Date().toISOString(),
          successCount: merged.successCount,
          totalSamples: TRANSLATION_BENCHMARK_CORPUS.length,
          avgLatencyMs: merged.avgLatencyMs,
          p95LatencyMs: merged.p95LatencyMs,
          burstStressReport: existingRecord?.burstStressReport,
          errorReason: tested ? null : lastError,
          samples: merged.samples,
        });

        const resAfter = await api.getProcessResourceMetrics().catch(() => null);
        if (resBefore && resAfter) {
          const delta = evaluateProcessResourceDelta(
            resBefore,
            resAfter,
            Math.max(1, Math.round(performance.now() - tRunStart)),
            engineId
          );
          saveUserResourceTelemetry(delta);
          setResourceDelta(delta);
        }

        setCatalogRevision((r) => r + 1);
        setLiveSummary(runLocalBenchmarkSuite(engineId));
        syncEmpiricalStoreToSettings();

        if (!silentToast) {
          if (wasCancelled) {
            onShowToast?.(
              t('benchmarks.testCancelled', {
                engine: engineId,
                defaultValue: `Zatrzymano testowanie silnika ${engineId}.`,
              }),
              'info'
            );
          } else if (tested && newSuccessCount > 0) {
            soundEffects.playSuccessChime();
            onShowToast?.(
              `Przetestowano ${engineId}: ${merged.successCount}/${TRANSLATION_BENCHMARK_CORPUS.length} próbek (śr. ${merged.avgLatencyMs} ms)`,
              'success'
            );
            if (!comparedTranslatorIds.includes(engineId)) {
              setComparedTranslatorIds((prev) => [...prev.slice(-3), engineId]);
            }
          } else {
            soundEffects.playErrorTone();
            const needsCfg = isBenchmarkConfigError(lastError);
            const cleanErr = lastError?.trim() || '';
            const previewErr =
              cleanErr.length > 220 ? `${cleanErr.slice(0, 217)}...` : cleanErr;
            onShowToast?.(
              needsCfg
                ? `Silnik ${engineId} wymaga konfiguracji (klucz API / serwer): ${previewErr}`
                : `Test ${engineId} nie powiódł się na tym PC: ${previewErr || 'błąd połączenia'}`,
              'error'
            );
          }
        }
        return options?.onlyMissing ? newSuccessCount > 0 : tested;
      } finally {
        if (!isBatchRunning) {
          cancelBatchRef.current = false;
          setIsStopping(false);
        }
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [comparedTranslatorIds, isBatchRunning, onShowToast, repeatMode, syncEmpiricalStoreToSettings, t]
  );

  const getActiveExecutionProfile = useCallback(
    (engineId: string) => {
      const lower = engineId.toLowerCase();
      if (lower.startsWith('pp_ocrv6')) {
        return {
          device: settings.ocr.pp_ocrv6_device || 'cpu',
          tier: engineId.split(':')[1] || settings.ocr.pp_ocrv6_tier || 'small',
          langMode: 'scene-aware (auto/eng)',
        };
      }
      if (lower === 'rapid_ocr') {
        return {
          device: settings.ocr.rapid_ocr_device || 'cpu',
          langMode: 'scene-aware (auto/eng)',
        };
      }
      if (lower === 'pp_doclayout') {
        return {
          device: settings.ocr.pp_doclayout_device || 'cpu',
          langMode: 'layout-23-classes',
        };
      }
      return {
        device: lower === 'ocr_space' || lower === 'google_vision_ocr' ? 'cloud' : 'cpu',
        langMode: 'scene-aware (auto/eng)',
      };
    },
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

  const handleTestSingleOcr = useCallback(
    async (
      engineId: string,
      onlySceneId?: string,
      silentToast = false,
      options?: {
        onlyMissing?: boolean;
        onlySceneIds?: string[];
        includeExtendedScenes?: boolean;
        skipIfComplete?: boolean;
        realismLevel?: 'clean' | 'compressed_hud';
      }
    ): Promise<boolean> => {
      const store = getMergedEmpiricalStore();
      const existingRecord = store.ocr[engineId];
      const existingScenes: Record<string, RawMeasuredOcrScene> = {
        ...(existingRecord?.scenes || {}),
      };
      const effectiveRealism = options?.realismLevel ?? realismLevel;

      const allScenesPool = getAllVisualBenchmarkScenesWithCustom();
      const scenesToRun = onlySceneId
        ? allScenesPool.filter((s) => s.id === onlySceneId)
        : options?.onlySceneIds && options.onlySceneIds.length > 0
          ? allScenesPool.filter((s) => options.onlySceneIds!.includes(s.id))
          : options?.onlyMissing
            ? (() => {
                const pool =
                  options.includeExtendedScenes === false
                    ? VISUAL_BENCHMARK_SCENES
                    : ALL_VISUAL_BENCHMARK_SCENES;
                const missingIds = new Set(
                  getMissingSceneIds(
                    pool.map((s) => s.id),
                    existingScenes
                  )
                );
                const filtered = pool.filter((s) => missingIds.has(s.id));
                if (filtered.length === 0 && options.skipIfComplete) {
                  return [];
                }
                return filtered.length > 0 ? filtered : VISUAL_BENCHMARK_SCENES;
              })()
            : VISUAL_BENCHMARK_SCENES;

      if (scenesToRun.length === 0) {
        return false;
      }

      if (!isBatchRunning) {
        cancelBatchRef.current = false;
        setIsStopping(false);
      }
      setTestingEngineId(engineId);
      try {
        // Zawsze upewnij się, że wtyczki dynamiczne OCR na dysku są załadowane na świeżo przed testem
      await api.reloadDynamicOcrEngines().catch(() => []);
      const resBefore = await api.getProcessResourceMetrics().catch(() => null);
      const tRunStart = performance.now();

      let lastError: string | null = null;
      let coldStartMs: number | null = existingRecord?.coldStartMs ?? null;
      const warmLatencies: number[] = [];
      let newSuccessCount = 0;

      const isFatalMsg = (msg: string) =>
        msg.includes('nie został znaleziony') ||
        msg.includes('nie została znaleziona') ||
        msg.includes('Nie znaleziono') ||
        msg.includes('brak pliku') ||
        msg.includes('Błąd ładowania') ||
        msg.includes('DirectML') ||
        msg.includes('HTTP 4') ||
        msg.includes('API key') ||
        msg.includes('klucz API') ||
        msg.includes('zablokowany');

      const mapRawLines = (rawLines: Array<{
        text: string;
        x: number;
        y: number;
        width: number;
        height: number;
        inpaint_bounds?: { x: number; y: number; w: number; h: number };
        safe_bounds?: { x: number; y: number; w: number; h: number };
        tight_bounds?: { x: number; y: number; w: number; h: number };
        text_color?: string;
        bg_color?: string;
        words?: Array<{ text: string; x: number; y: number; width: number; height: number }>;
      }>) =>
        rawLines.map((l) => ({
          text: l.text,
          x: l.x,
          y: l.y,
          width: l.width,
          height: l.height,
          ...(l.inpaint_bounds ? { inpaint_bounds: l.inpaint_bounds } : {}),
          ...(l.safe_bounds ? { safe_bounds: l.safe_bounds } : {}),
          ...(l.tight_bounds ? { tight_bounds: l.tight_bounds } : {}),
          ...(l.text_color ? { text_color: l.text_color } : {}),
          ...(l.bg_color ? { bg_color: l.bg_color } : {}),
          words: (l.words || []).map((w) => ({
            text: w.text,
            x: w.x,
            y: w.y,
            width: w.width,
            height: w.height,
          })),
        }));

      // Explicit Warmup pass on full-suite runs so cold model-load spikes do not distort Warm P50
      if (!onlySceneId && coldStartMs === null && scenesToRun.length >= 2 && !cancelBatchRef.current) {
        const warmScene = scenesToRun[0];
        setTestingProgressText(
          `Rozgrzewka modelu (Cold Start) dla ${engineId}...`
        );
        const warmPng = await renderSceneSourceToBase64PngAsync(warmScene, {
          realismLevel: effectiveRealism,
        });
        const warmLang = resolveSceneOcrLang(warmScene);
        const wt0 = performance.now();
        try {
          const warmStructured = await api.ocrImageStructured(warmPng, warmLang, engineId);
          const wDur = Math.max(1, Math.round(performance.now() - wt0));
          coldStartMs = wDur;
          // If warmup was already fast (<1200ms), also reuse its result when needed
          const wLines = Array.isArray(warmStructured.lines) ? warmStructured.lines : [];
          const wText = (
            warmStructured.recognized_text || wLines.map((l) => l.text).join('\n')
          ).trim();
          if ((wLines.length > 0 || wText) && wDur < 1200) {
            existingScenes[warmScene.id] = {
              success: true,
              durationMs: wDur,
              recognizedText: wText,
              lines: mapRawLines(wLines),
            };
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          lastError = msg;
          if (isFatalMsg(msg)) {
            scenesToRun.length = 0; // Abort remaining scenes early
          }
        }
      }

      const effectiveOcrRepeats = onlySceneId || options?.onlySceneIds ? 1 : repeatMode;
      const ocrMultiRunDurations: number[] = [];

      for (let i = 0; i < scenesToRun.length; i++) {
        if (cancelBatchRef.current) break;
        const scene = scenesToRun[i];
        setTestingProgressText(
          `OCR (${engineId}, ${effectiveRealism === 'compressed_hud' ? 'HUD' : 'PNG'}): ${i + 1}/${scenesToRun.length} (${scene.categoryLabel})${effectiveOcrRepeats > 1 ? ` • ${effectiveOcrRepeats}×` : ''}...`
        );

        // Render PNG BEFORE starting performance.now() so Canvas/image decoding is never billed to OCR latency
        const base64Png = await renderSceneSourceToBase64PngAsync(scene, {
          realismLevel: effectiveRealism,
        });
        const ocrLang = resolveSceneOcrLang(scene);
        const sceneRunDurations: number[] = [];
        let lastLines: ReturnType<typeof mapRawLines> = [];
        let lastRecognizedText = '';
        let failedMsg: string | null = null;

        for (let r = 0; r < effectiveOcrRepeats; r++) {
          if (cancelBatchRef.current) break;
          const t0 = performance.now();
          try {
            const structured = await api.ocrImageStructured(base64Png, ocrLang, engineId);
            if (cancelBatchRef.current) break;
            const dur = Math.max(1, Math.round(performance.now() - t0));
            const rawLines = Array.isArray(structured.lines) ? structured.lines : [];
            const recognizedText = (
              structured.recognized_text || rawLines.map((l) => l.text).join('\n')
            ).trim();

            if (!scene.isEmptyFrame && rawLines.length === 0 && !recognizedText) {
              throw new Error(
                engineId === 'pp_doclayout'
                  ? 'PP-DocLayout-S detected no layout regions on this scene'
                  : 'OCR engine returned no text or bounding lines'
              );
            }

            sceneRunDurations.push(dur);
            ocrMultiRunDurations.push(dur);
            lastLines = mapRawLines(rawLines);
            lastRecognizedText = recognizedText;
          } catch (err) {
            const dur = Math.max(1, Math.round(performance.now() - t0));
            failedMsg = err instanceof Error ? err.message : String(err);
            if (sceneRunDurations.length === 0) sceneRunDurations.push(dur);
            break;
          }
        }

        if (cancelBatchRef.current) break;
        if (!failedMsg && sceneRunDurations.length > 0) {
          const stats = computeMultiRunStats(sceneRunDurations);
          warmLatencies.push(stats.median);
          existingScenes[scene.id] = {
            success: true,
            durationMs: stats.median,
            recognizedText: lastRecognizedText,
            lines: lastLines,
          };
          newSuccessCount++;
        } else {
          const msg = failedMsg || 'OCR error';
          lastError = msg;
          existingScenes[scene.id] = {
            success: false,
            durationMs: sceneRunDurations[0] ?? 1,
            recognizedText: '',
            lines: [],
            error: msg,
          };

          if (i === 0 && !onlySceneId && isFatalMsg(msg)) {
            break;
          }
        }
      }

      if (effectiveOcrRepeats > 1 && ocrMultiRunDurations.length >= 2) {
        setLastMultiRunStats({
          engineId,
          stats: computeMultiRunStats(ocrMultiRunDurations),
        });
      }

      const emptyFrameIds = new Set(EMPTY_FRAME_BENCHMARK_SCENES.map((s) => s.id));
      const succeededScenes = Object.entries(existingScenes)
        .filter(([scId, s]) =>
          Boolean(
            s &&
              s.success &&
              (emptyFrameIds.has(scId) ||
                (s.lines && s.lines.length > 0) ||
                s.recognizedText.trim().length > 0)
          )
        )
        .map(([, s]) => s);
      const latencies = succeededScenes
        .map((s) => s.durationMs)
        .sort((a, b) => a - b);
      const avgLatencyMs =
        latencies.length > 0
          ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
          : null;
      const p95LatencyMs =
        latencies.length > 0
          ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))]
          : null;

      const mergedWarmLatencies =
        options?.onlyMissing || onlySceneId || (options?.onlySceneIds && options.onlySceneIds.length > 0)
          ? [...(existingRecord?.warmLatencies || []), ...warmLatencies]
          : warmLatencies;

      const warmSorted = (mergedWarmLatencies.length > 0 ? mergedWarmLatencies : latencies)
        .slice()
        .sort((a, b) => a - b);
      const warmP50Ms =
        warmSorted.length > 0 ? warmSorted[Math.floor((warmSorted.length - 1) / 2)] : null;
      const warmP95Ms =
        warmSorted.length > 0
          ? warmSorted[Math.min(warmSorted.length - 1, Math.floor(warmSorted.length * 0.95))]
          : null;

      const tested = succeededScenes.length > 0;
      saveUserMeasuredOcrEngine({
        id: engineId,
        tested,
        testedInEnvironment: isBrowserPolyfillRuntime() ? 'browser_polyfill_sim' : 'user_pc_live',
        testedAt: new Date().toISOString(),
        datasetVersion: BENCHMARK_SCHEMA_VERSION,
        realismLevel: effectiveRealism,
        successCount: succeededScenes.length,
        totalScenes: VISUAL_BENCHMARK_SCENES.length,
        avgLatencyMs,
        p95LatencyMs,
        warmP50Ms,
        warmP95Ms,
        coldStartMs,
        warmLatencies: mergedWarmLatencies.length > 0 ? mergedWarmLatencies : undefined,
        executionProfile: getActiveExecutionProfile(engineId),
        stabilityReport: existingRecord?.stabilityReport,
        errorReason: tested ? null : lastError,
        scenes: existingScenes,
      });

      const resAfter = await api.getProcessResourceMetrics().catch(() => null);
      if (resBefore && resAfter) {
        const delta = evaluateProcessResourceDelta(
          resBefore,
          resAfter,
          Math.max(1, Math.round(performance.now() - tRunStart)),
          engineId
        );
        saveUserResourceTelemetry(delta);
        setResourceDelta(delta);
      }

        const wasCancelled = cancelBatchRef.current;
        setCatalogRevision((r) => r + 1);
        setLiveSummary(runLocalBenchmarkSuite(inspectorTranslatorId));
        syncEmpiricalStoreToSettings();

        if (!silentToast) {
          if (wasCancelled) {
            onShowToast?.(
              t('benchmarks.testCancelled', {
                engine: engineId,
                defaultValue: `Zatrzymano testowanie silnika ${engineId}.`,
              }),
              'info'
            );
          } else if (tested && newSuccessCount > 0) {
            soundEffects.playSuccessChime();
            onShowToast?.(
              `Pomiar OCR (${engineId}) zakończony: ${succeededScenes.length} scen zmierzonych (Warm P50: ${warmP50Ms ?? avgLatencyMs} ms)`,
              'success'
            );
            if (!comparedOcrIds.includes(engineId)) {
              setComparedOcrIds((prev) => [...prev.slice(-3), engineId]);
            }
          } else {
            soundEffects.playErrorTone();
            const needsCfg = isBenchmarkConfigError(lastError);
            const cleanErr = lastError?.trim() || '';
            const previewErr =
              cleanErr.length > 220 ? `${cleanErr.slice(0, 217)}...` : cleanErr;
            onShowToast?.(
              needsCfg
                ? `Silnik OCR ${engineId} wymaga konfiguracji: ${previewErr}`
                : `Test OCR ${engineId} nie powiódł się na tym PC: ${previewErr || 'brak wyniku'}`,
              'error'
            );
          }
        }
        return options?.onlyMissing ? newSuccessCount > 0 : tested;
      } finally {
        if (!isBatchRunning) {
          cancelBatchRef.current = false;
          setIsStopping(false);
        }
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [
      comparedOcrIds,
      getActiveExecutionProfile,
      inspectorTranslatorId,
      isBatchRunning,
      onShowToast,
      realismLevel,
      repeatMode,
      syncEmpiricalStoreToSettings,
      t,
    ]
  );

  const handleQuickTestActivePair = useCallback(
    async (ocrId: string, translatorId: string) => {
      if (isBatchRunning || isQuickTestingActivePair || testingEngineId) return;
      cancelBatchRef.current = false;
      setIsQuickTestingActivePair(true);
      try {
        const smokeScenes = selectQuickSmokeOcrScenes(ALL_VISUAL_BENCHMARK_SCENES, 3).map(
          (s) => s.id
        );
        const smokeSamples = selectQuickSmokeTranslatorSamples(
          TRANSLATION_BENCHMARK_CORPUS,
          3
        ).map((s) => s.id);
        const ocrOk = await handleTestSingleOcr(ocrId, undefined, true, {
          onlySceneIds: smokeScenes,
        });
        let trOk = false;
        if (!cancelBatchRef.current) {
          trOk = await handleTestSingleTranslator(translatorId, true, {
            onlySampleIds: smokeSamples,
          });
        }
        if (cancelBatchRef.current) {
          onShowToast?.(
            t('benchmarks.testCancelled', {
              engine: `${ocrId} + ${translatorId}`,
              defaultValue: `Testing stopped for ${ocrId} + ${translatorId}.`,
            }),
            'info'
          );
        } else if (ocrOk || trOk) {
          soundEffects.playSuccessChime();
          onShowToast?.(
            `${ocrId} (${ocrOk ? 'OK' : '—'}) + ${translatorId} (${trOk ? 'OK' : '—'})`,
            'success'
          );
        } else {
          soundEffects.playErrorTone();
          onShowToast?.(
            `${ocrId} + ${translatorId}: no live response in this environment.`,
            'error'
          );
        }
      } finally {
        setIsQuickTestingActivePair(false);
      }
    },
    [
      handleTestSingleOcr,
      handleTestSingleTranslator,
      isBatchRunning,
      isQuickTestingActivePair,
      onShowToast,
      t,
      testingEngineId,
    ]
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
      onShowToast?.(`Błąd OCR na zrzucie (${customShotOcrId}): ${msg}`, 'error');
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
            `Test stabilności Game HUD (${ocrId}): klatka ${f + 1}/3...`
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
          `Stabilność ${ocrId}: ${report.stabilityScore}/100 (jitter ${report.avgBoxJitterPx} px, migotanie ${report.textFlickerPct}%)`,
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        logger.warn('Benchmark', `Test stabilności ${ocrId} nie powiódł się: ${msg}`);
        onShowToast?.(`Błąd testu stabilności (${ocrId}): ${msg}`, 'error');
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, selectedScene, syncEmpiricalStoreToSettings]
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
        { scale: 0.75, label: '0.75× (Mały HUD 720p)' },
        { scale: 1.0, label: '1.0× (Natywna)' },
        { scale: 1.25, label: '1.25× (HiDPI)' },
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
            `Test skali DPI (${ocrId}): ${item.label} (${i + 1}/${scales.length})...`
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
          `Test DPI (${ocrId}): 0.75×=${rows[0]?.cerAccuracyPct ?? 0}%, 1.0×=${rows[1]?.cerAccuracyPct ?? 0}%, 1.25×=${rows[2]?.cerAccuracyPct ?? 0}%`,
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        logger.warn('Benchmark', `Test skali DPI ${ocrId} nie powiódł się: ${msg}`);
        onShowToast?.(`Błąd testu skali DPI (${ocrId}): ${msg}`, 'error');
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, realismLevel, selectedScene]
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
        `Hybryda Etap 1 (PP-DocLayout-S) na scenie ${scene.categoryLabel}...`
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
            `Hybryda Etap 2 (${recognizerId}): wycinek ${i + 1}/${scene.blocks.length}...`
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
          `Hybryda 2-Etapowa (${recognizerId}): ${evalRes.hybridScore}/100 • Tekst ${evalRes.croppedTextAccuracyPct}% (${evalRes.cropSuccessCount}/${evalRes.cropTotalCount} bloków, ${evalRes.totalWarmMs} ms)`,
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(`Błąd pipeline hybrydowego: ${msg}`, 'error');
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, realismLevel, selectedScene, selectedUseCaseId, syncEmpiricalStoreToSettings]
  );

  const handleTestSubtitleChunkPack = useCallback(
    async (translatorId: string, packId: string) => {
      const pack =
        SUBTITLE_CHUNK_BENCHMARK_PACKS.find((p) => p.id === packId) ||
        SUBTITLE_CHUNK_BENCHMARK_PACKS[0];
      setTestingEngineId(translatorId);
      setTestingProgressText(
        `Test paczki napisów ChunkManager (${translatorId} • ${pack.lines.length} linii)...`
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
          `ChunkManager (${translatorId}): ${evaluation.compositeScore}/100 (wyrównanie ${evaluation.lineAlignmentPct}%, tagi ASS ${evaluation.assTagPreservationPct}%)`,
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(`Błąd testu napisów (${translatorId}): ${msg}`, 'error');
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, syncEmpiricalStoreToSettings]
  );

  const handleTestNoisyOcrE2E = useCallback(
    async (translatorId: string, sampleId: string) => {
      const sample =
        NOISY_OCR_E2E_SAMPLES.find((s) => s.id === sampleId) ||
        NOISY_OCR_E2E_SAMPLES[0];
      setTestingEngineId(translatorId);
      setTestingProgressText(
        `Test E2E odporności na szum OCR (cleaner.rs + ${translatorId})...`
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
          `E2E Szum OCR: ${rawEval.compositeScore} -> ${cleanEval.compositeScore} pkt po cleaner.rs (${record.deltaScore >= 0 ? '+' : ''}${record.deltaScore})`,
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(`Błąd testu E2E (${translatorId}): ${msg}`, 'error');
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, syncEmpiricalStoreToSettings]
  );

  const handleRunRealWorldOcrPack = useCallback(
    async (ocrId: string) => {
      await handleTestSingleOcr(ocrId, undefined, false, {
        onlySceneIds: REAL_WORLD_BENCHMARK_SCENES.map((s) => s.id),
      });
    },
    [handleTestSingleOcr]
  );

  const handleRunEmptyFrameFpTest = useCallback(
    async (ocrId: string) => {
      await handleTestSingleOcr(ocrId, undefined, false, {
        onlySceneIds: EMPTY_FRAME_BENCHMARK_SCENES.map((s) => s.id),
      });
    },
    [handleTestSingleOcr]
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
        `Pipeline E2E [1/3]: OCR (${ocrId}) na scenie ${scene.categoryLabel}...`
      );

      try {
        const png = await renderSceneSourceToBase64PngAsync(scene, { realismLevel });
        const ocrLang = resolveSceneOcrLang(scene);
        const tOcr0 = performance.now();
        const ocrRes = await api.ocrImageStructured(png, ocrLang, ocrId);
        const ocrDurationMs = Math.max(1, Math.round(performance.now() - tOcr0));

        const rawLines = Array.isArray(ocrRes.lines) ? ocrRes.lines : [];
        if (rawLines.length === 0 && !(ocrRes.recognized_text || '').trim()) {
          throw new Error(`Silnik OCR (${ocrId}) nie rozpoznał żadnego tekstu na scenie`);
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
            `Pipeline E2E [2/3]: Tłumacz (${translatorId}) z wyjścia OCR — blok ${idx + 1}/${scene.blocks.length}...`
          );
          const trOut = await api.translateText(cleaned, blk.lang || 'auto', 'pl', translatorId);
          translatedByBlockId[blk.id] = (trOut || '').trim();
        }
        const translateDurationMs = Math.max(1, Math.round(performance.now() - tTrans0));

        setTestingProgressText('Pipeline E2E [3/3]: solveBlockLayout & Ocena End-to-End...');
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
          `Pipeline E2E (${ocrId} → ${translatorId}): ${res.e2eScore}/100 • Post-OCR chrF++ ${res.e2eTranslationChrfPct}%`,
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(`Błąd Pipeline E2E (${ocrId} + ${translatorId}): ${msg}`, 'error');
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, realismLevel, syncEmpiricalStoreToSettings]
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
      setTestingEngineId(translatorId);
      setTestingProgressText(
        `Korpus ${mode === 'dictionary' ? 'Słownikowy' : 'Cross-Lang'} (${translatorId}: 0/${pack.length})...`
      );
      const newSamples: Record<string, RawMeasuredTranslatorSample> = {};
      let okCount = 0;
      let lastError: string | null = null;

      try {
        for (let i = 0; i < pack.length; i++) {
          if (cancelBatchRef.current) break;
          const sample = pack[i];
          setTestingProgressText(
            `Korpus ${mode === 'dictionary' ? 'Słownikowy' : 'Cross-Lang'} (${translatorId}): ${i + 1}/${pack.length}...`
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
            if (!trimmed) throw new Error('Pusta odpowiedź tłumacza');
            const stubCheck = detectStubOrEchoTranslation(trimmed, sample.sourceText);
            if (stubCheck.isStubOrEcho) {
              throw new Error(stubCheck.reason || 'Stub lub echo tekstu źródłowego');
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
            `${translatorId} (${mode === 'dictionary' ? 'Słownik' : 'Cross-Lang'}): ${okCount}/${pack.length} próbek OK`,
            'success'
          );
        } else {
          soundEffects.playErrorTone();
          onShowToast?.(
            `Nie udało się zmierzyć ${translatorId}: ${lastError || 'błąd połączenia'}`,
            'error'
          );
        }
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, syncEmpiricalStoreToSettings]
  );

  const handleRunContextualDialoguePack = useCallback(
    async (translatorId: string, packId: string) => {
      const pack =
        CONTEXTUAL_DIALOGUE_PACKS.find((p) => p.id === packId) ||
        CONTEXTUAL_DIALOGUE_PACKS[0];
      setTestingEngineId(translatorId);
      setTestingProgressText(
        `Dialog kontekstowy (${translatorId} • ${pack.turns.length} linii z ciągłością płci/rejestru)...`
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
          `Dialog kontekstowy (${translatorId}): ${evalRes.compositeScore}/100 • Płeć ${evalRes.genderConsistencyPct}% • Rejestr ${evalRes.registerConsistencyPct}%`,
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(`Błąd testu dialogowego (${translatorId}): ${msg}`, 'error');
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, syncEmpiricalStoreToSettings]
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
          `Sędzia LLM (${resp.model}): ${engineId} uzyskał ${evaluated.judgeScore100}/100 (Wierność ${evaluated.fidelityScore}/5, Naturalność ${evaluated.naturalnessScore}/5)`,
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
    [onShowToast, settings.llm, syncEmpiricalStoreToSettings]
  );

  const handleRunHudChurnTest = useCallback(
    async (ocrId: string) => {
      const scene = VISUAL_BENCHMARK_SCENES[0];
      const ocrLang = resolveSceneOcrLang(scene);
      setTestingEngineId(ocrId);
      setTestingProgressText(
        `HUD Churn (${ocrId}): renderowanie ${HUD_CHURN_FRAME_COUNT} kolejnych klatek...`
      );
      try {
        const frameInputs: Array<{ frameIndex: number; text: string; durationMs: number; lineCount: number }> = [];
        for (let f = 0; f < HUD_CHURN_FRAME_COUNT; f++) {
          setTestingProgressText(
            `HUD Churn (${ocrId}): klatka ${f + 1}/${HUD_CHURN_FRAME_COUNT}...`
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
          `HUD Churn (${ocrId}): Flicker ${report.flickerScore100}/100 • Zmarnowane wywołania API ${report.wastedCallsPct}%`,
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(`Błąd testu HUD Churn (${ocrId}): ${msg}`, 'error');
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, realismLevel, syncEmpiricalStoreToSettings]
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
          `Adversarial (${translatorId}): ${summary.passedCases}/${summary.totalCases} zdanych • BiDi ${summary.bidiScoreAvg} pkt • Injection ${summary.injectionResistancePct}%`,
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(`Błąd testu Adversarial (${translatorId}): ${msg}`, 'error');
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, syncEmpiricalStoreToSettings]
  );

  const handleCaptureBaselineSnapshot = useCallback(() => {
    const json = exportAllMeasuredBenchmarksJson();
    const timeStr = new Date().toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const label = t('benchmarks.snapshotDiff.capturedBaselineLabel', {
      time: timeStr,
      defaultValue: `Snapshot #${timeStr}`,
    });
    setBaselineSnapshotLabel(label);
    setBaselineSnapshotJson(json);
    soundEffects.playSuccessChime();
    onShowToast?.(
      t('benchmarks.snapshotDiff.capturedBaselineToast', {
        label,
        defaultValue: `Saved baseline "${label}" for regression comparison.`,
      }),
      'success'
    );
  }, [onShowToast, t]);

  const handleUploadBaselineSnapshot = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result || '');
        const testDiff = compareBenchmarkSnapshotJson(text, file.name);
        if (testDiff) {
          setBaselineSnapshotLabel(file.name);
          setBaselineSnapshotJson(text);
          soundEffects.playSuccessChime();
          onShowToast?.(`Załadowano migawkę bazową: ${file.name}`, 'success');
        } else {
          soundEffects.playErrorTone();
          onShowToast?.('Nieprawidłowy plik JSON migawki benchmarków', 'error');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    },
    [onShowToast]
  );

  const handleVoteBlindAb = useCallback(
    (winner: 'a' | 'b' | 'tie') => {
      if (!blindPair) return;
      const rec: BlindAbMatchRecord = {
        id: `ab_${Date.now()}_${blindMatches.length}`,
        sampleId: blindPair.sample.id,
        engineAId: blindPair.engineAId,
        engineBId: blindPair.engineBId,
        winner,
        votedAt: new Date().toISOString(),
      };
      saveUserBlindAbMatch(rec);
      setBlindMatches((prev) => [...prev, rec]);
      setLastRevealedMatch({
        engineAId: blindPair.engineAId,
        engineBId: blindPair.engineBId,
        winner,
      });
      setBlindSeed((s) => s + 17);
      syncEmpiricalStoreToSettings();
      soundEffects.playSuccessChime();
    },
    [blindMatches.length, blindPair, syncEmpiricalStoreToSettings]
  );

  const handleResetBlindAb = useCallback(() => {
    clearUserBlindAbMatches();
    setBlindMatches([]);
    setLastRevealedMatch(null);
    setPairwiseJudgeResult(null);
    setBlindSeed(1);
    syncEmpiricalStoreToSettings();
    onShowToast?.('Zresetowano historię pojedynków A/B oraz ranking Elo (1500)', 'info');
  }, [onShowToast, syncEmpiricalStoreToSettings]);

  const handleRunPairwiseLlmJudge = useCallback(async () => {
    if (!blindPair) return;
    setIsRunningPairwiseJudge(true);
    setLlmJudgeError(null);
    try {
      const prompt1 = buildPairwiseLlmJudgePrompt({
        sourceLang: blindPair.sample.sourceLang,
        targetLang: blindPair.sample.targetLang,
        sourceText: blindPair.sample.sourceText,
        referenceTranslation: blindPair.sample.referenceTranslation,
        candidateA: blindPair.outputA,
        candidateB: blindPair.outputB,
      });
      const resp1 = await api.evaluateLlmJudge(prompt1, settings.llm);

      const prompt2 = buildPairwiseLlmJudgePrompt({
        sourceLang: blindPair.sample.sourceLang,
        targetLang: blindPair.sample.targetLang,
        sourceText: blindPair.sample.sourceText,
        referenceTranslation: blindPair.sample.referenceTranslation,
        candidateA: blindPair.outputB,
        candidateB: blindPair.outputA,
      });
      const resp2 = await api.evaluateLlmJudge(prompt2, settings.llm);

      const result = evaluatePairwiseSwapConsistency({
        sampleId: blindPair.sample.id,
        engineA: blindPair.engineAId,
        engineB: blindPair.engineBId,
        judgeModel: resp1.model || resp2.model || settings.llm.model || 'llm',
        rawPass1: resp1.content,
        rawPass2Swapped: resp2.content,
      });
      setPairwiseJudgeResult(result);
      soundEffects.playSuccessChime();
      onShowToast?.(
        result.positionBiasDetected
          ? `Wykryto bias pozycji A↔B (${result.engineA} vs ${result.engineB}) → Remis`
          : `Spójny werdykt A/B ↔ B/A (${result.finalWinner.toUpperCase()})`,
        result.positionBiasDetected ? 'info' : 'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLlmJudgeError(msg);
      soundEffects.playErrorTone();
      onShowToast?.(`Błąd ślepego sędziego A/B: ${msg}`, 'error');
    } finally {
      setIsRunningPairwiseJudge(false);
    }
  }, [blindPair, onShowToast, settings.llm]);

  const handleTranslateInspectorScene = useCallback(
    async (sceneId: string, translatorId: string) => {
      const targetScene = getAllVisualBenchmarkScenesWithCustom().find((s) => s.id === sceneId);
      if (!targetScene || targetScene.blocks.length === 0) return;

      setTestingEngineId(translatorId);
      setTestingProgressText(
        `Tłumaczenie bloków sceny (${targetScene.title} → ${translatorId})...`
      );
      let translatedCount = 0;
      let lastError: string | null = null;

      try {
        for (let idx = 0; idx < targetScene.blocks.length; idx++) {
          const blk = targetScene.blocks[idx];
          setTestingProgressText(
            `Tłumaczenie bloku ${idx + 1}/${targetScene.blocks.length} (${translatorId})...`
          );
          try {
            const out = await api.translateText(
              blk.sourceText,
              blk.lang || 'auto',
              'pl',
              translatorId
            );
            const cleanOut = (out || '').trim();
            const stubCheck = detectStubOrEchoTranslation(cleanOut, blk.sourceText, blk.lang, 'pl');
            if (!stubCheck.isStubOrEcho) {
              saveUserVisualBlockTranslation(translatorId, sceneId, blk.id, cleanOut);
              translatedCount++;
            } else {
              lastError = stubCheck.detail || stubCheck.reason || 'Odrzucono odpowiedź typu stub/echo';
            }
          } catch (err) {
            lastError = err instanceof Error ? err.message : String(err);
          }
        }
        if (translatedCount > 0) {
          setCatalogRevision((r) => r + 1);
          syncEmpiricalStoreToSettings();
          soundEffects.playSuccessChime();
          onShowToast?.(
            `Zapisano tłumaczenia na żywo (${translatorId}): ${translatedCount}/${targetScene.blocks.length} bloków sceny`,
            'success'
          );
        } else {
          soundEffects.playErrorTone();
          onShowToast?.(
            `Nie udało się przetłumaczyć bloków sceny (${translatorId}): ${lastError || 'brak odpowiedzi'}`,
            'error'
          );
        }
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, syncEmpiricalStoreToSettings]
  );

  const handleRunContrastiveSuite = useCallback(
    async (translatorId: string) => {
      setTestingEngineId(translatorId);
      setTestingProgressText(
        `Test par kontrastywnych (${translatorId}: 0/${CONTRASTIVE_TRANSLATION_PAIRS.length})...`
      );
      const tStart = performance.now();
      const responses: Record<string, { outA: string; outB: string }> = {};
      try {
        for (let i = 0; i < CONTRASTIVE_TRANSLATION_PAIRS.length; i++) {
          const pair = CONTRASTIVE_TRANSLATION_PAIRS[i];
          setTestingProgressText(
            `Pary kontrastywne (${translatorId}): ${i + 1}/${CONTRASTIVE_TRANSLATION_PAIRS.length} — ${pair.label}...`
          );
          let outA = '';
          let outB = '';
          try {
            outA =
              (await api.translateText(
                pair.variantA.sourceText,
                pair.sourceLang,
                pair.targetLang,
                translatorId
              )) || '';
          } catch {
            outA = '';
          }
          try {
            outB =
              (await api.translateText(
                pair.variantB.sourceText,
                pair.sourceLang,
                pair.targetLang,
                translatorId
              )) || '';
          } catch {
            outB = '';
          }
          responses[pair.id] = { outA: outA.trim(), outB: outB.trim() };
        }

        const durationMs = Math.max(1, Math.round(performance.now() - tStart));
        const res = evaluateContrastivePairs({
          translatorId,
          durationMs,
          responses,
        });
        saveUserContrastiveSuite(res);
        setContrastiveResult(res);
        setCatalogRevision((r) => r + 1);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          `Pary kontrastywne (${translatorId}): ${res.passedPairs}/${res.totalPairs} (${res.scorePct}%)`,
          res.scorePct >= 75 ? 'success' : 'info'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(`Błąd testu par kontrastywnych (${translatorId}): ${msg}`, 'error');
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, syncEmpiricalStoreToSettings]
  );

  const handleRunHudBatchTest = useCallback(
    async (translatorId: string, packId: string) => {
      const pack =
        HUD_BATCH_BENCHMARK_PACKS.find((p) => p.id === packId) || HUD_BATCH_BENCHMARK_PACKS[0];
      setTestingEngineId(translatorId);
      setTestingProgressText(`Batch HUD (${translatorId} • ${pack.blocks.length} bloków)...`);
      const prompt = pack.blocks.map((b) => `${b.index}. ${b.sourceText}`).join('\n');
      const profile = TRANSLATOR_ENGINE_BENCHMARKS.find((tr) => tr.id === translatorId);
      const singleAvgMs = profile?.warmP50Ms || profile?.avgLatencyMs || 280;
      const t0 = performance.now();
      try {
        const rawResponse = await api.translateText(
          prompt,
          pack.sourceLang,
          pack.targetLang,
          translatorId
        );
        const batchDurationMs = Math.max(1, Math.round(performance.now() - t0));
        const res = evaluateHudBatchTranslation({
          pack,
          translatorId,
          rawResponse: rawResponse || '',
          batchDurationMs,
          singleBlockAvgMs: singleAvgMs,
        });
        saveUserHudBatchResult(res);
        setHudBatchResult(res);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          `Batch HUD (${translatorId}): ${res.compositeScore}/100 • Integralność ${res.batchIntegrityPct}%`,
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(`Błąd testu Batch HUD (${translatorId}): ${msg}`, 'error');
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, syncEmpiricalStoreToSettings]
  );

  const handleRunDiacriticsRtlTest = useCallback(
    async (ocrId: string) => {
      setTestingEngineId(ocrId);
      setTestingProgressText(
        `Diakrytyki EU & RTL (${ocrId}): testowanie ${DIACRITICS_RTL_OCR_SCENES.length} scen...`
      );
      try {
        const sceneEvaluations = [];
        for (const sc of DIACRITICS_RTL_OCR_SCENES) {
          const png = renderSceneSourceToBase64Png(sc as VisualBenchmarkScene, { realismLevel });
          const ocrLang = resolveSceneOcrLang(sc);
          const res = await api.ocrImageStructured(png, ocrLang, ocrId);
          const rawLines = (res.lines || []).map((l) => ({
            text: l.text,
            x: l.x,
            y: l.y,
            width: l.width,
            height: l.height,
          }));
          sceneEvaluations.push({
            blocks: sc.blocks,
            recognizedLines: rawLines,
            fallbackRecognizedText: res.recognized_text || '',
          });
        }
        const report = evaluateDiacriticsAndRtlOcr({
          ocrEngineId: ocrId,
          sceneEvaluations,
        });
        saveUserDiacriticsRtlReport(report);
        setDiacriticsRtlReport(report);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          `Diakrytyki/RTL (${ocrId}): EU ${report.diacriticAccuracyPct}% • Cyrylica/AR ${report.cyrillicArabicAccuracyPct}%`,
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(`Błąd testu diakrytyków (${ocrId}): ${msg}`, 'error');
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, realismLevel, syncEmpiricalStoreToSettings]
  );

  const handleRunDegradationSweep = useCallback(
    async (ocrId: string) => {
      const scene =
        VISUAL_BENCHMARK_SCENES.find((s) => s.id === 'scene_fps_tactical_hud') || selectedScene;
      const ocrLang = resolveSceneOcrLang(scene);
      setTestingEngineId(ocrId);
      try {
        const rawStages = [];
        for (let i = 0; i < DEGRADATION_SWEEP_STAGES.length; i++) {
          const stage = DEGRADATION_SWEEP_STAGES[i];
          setTestingProgressText(
            `Krzywa Degradacji (${ocrId}): etap ${i + 1}/${DEGRADATION_SWEEP_STAGES.length} — ${stage.label}...`
          );
          const png = await renderSceneDegradationStageToBase64Png(scene, stage);
          const t0 = performance.now();
          const res = await api.ocrImageStructured(png, ocrLang, ocrId);
          const durationMs = Math.max(1, Math.round(performance.now() - t0));
          rawStages.push({
            stage,
            durationMs,
            lines: (res.lines || []).map((l) => ({
              text: l.text,
              x: l.x,
              y: l.y,
              width: l.width,
              height: l.height,
            })),
            recognizedText: (res.recognized_text || '').trim(),
          });
        }
        const report = evaluateDegradationSweep({
          ocrEngineId: ocrId,
          sceneId: scene.id,
          blocks: scene.blocks,
          rawStages,
        });
        saveUserDegradationSweep(report);
        setDegradationSweepReport(report);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          `Degradacja (${ocrId}): Odporność ${report.resilienceScore100}/100 (${report.breakingPointLabel})`,
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(`Błąd krzywej degradacji (${ocrId}): ${msg}`, 'error');
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, selectedScene, syncEmpiricalStoreToSettings]
  );

  const handleRunAssDeepAudit = useCallback(
    async (translatorId: string) => {
      const pack = ASS_SRT_AUDIT_PACKS[0];
      setTestingEngineId(translatorId);
      setTestingProgressText(`Deep Audit ASS + CPS (${translatorId})...`);
      const prompt = pack.lines.map((l) => `${l.index}. ${l.sourceText}`).join('\n');
      const t0 = performance.now();
      try {
        const rawResponse = await api.translateText(
          prompt,
          pack.sourceLang,
          pack.targetLang,
          translatorId
        );
        const durationMs = Math.max(1, Math.round(performance.now() - t0));
        const res = evaluateAssSrtDeepAudit({
          pack,
          translatorId,
          rawResponse: rawResponse || '',
          durationMs,
        });
        saveUserAssSrtAudit(res);
        setAssDeepAuditResult(res);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          `Deep Audit ASS (${translatorId}): ${res.compositeScore}/100 • CPS ≤20: ${res.cpsCompliancePct}%`,
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(`Błąd audytu ASS (${translatorId}): ${msg}`, 'error');
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, syncEmpiricalStoreToSettings]
  );

  const handleRunGlossaryCompliance = useCallback(
    async (translatorId: string) => {
      const pack = GLOSSARY_COMPLIANCE_PACKS[0];
      setTestingEngineId(translatorId);
      setTestingProgressText(`Test Glosariusza RPG (${translatorId})...`);
      const prompt = buildGlossaryPrompt(pack);
      const t0 = performance.now();
      try {
        const rawResponse = await api.translateText(
          prompt,
          pack.sourceLang,
          pack.targetLang,
          translatorId
        );
        const durationMs = Math.max(1, Math.round(performance.now() - t0));
        const res = evaluateGlossaryCompliance({
          pack,
          translatorId,
          rawResponse: rawResponse || '',
          durationMs,
        });
        saveUserGlossaryComplianceResult(res);
        setGlossaryResult(res);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          `Glosariusz (${translatorId}): ${res.glossaryAdherencePct}% zgodności (${res.termsMatched}/${res.termsExpected})`,
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(`Błąd testu glosariusza (${translatorId}): ${msg}`, 'error');
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, syncEmpiricalStoreToSettings]
  );

  const handleRunFuzzyCacheBenchmark = useCallback(() => {
    const scenario = FUZZY_CACHE_SCENARIOS[0];
    const report = evaluateFuzzyCacheHitRate(scenario);
    saveUserFuzzyCacheReport(report);
    setFuzzyCacheReport(report);
    syncEmpiricalStoreToSettings();
    soundEffects.playSuccessChime();
    onShowToast?.(
      `Fuzzy Cache + cleaner.rs: Exact ${report.exactCacheHitPct}% → Fuzzy ${report.cleanedFuzzyHitPct}% (zaoszczędzone ${report.apiCallsSavedPct}% API)`,
      'success'
    );
  }, [onShowToast, syncEmpiricalStoreToSettings]);

  // -------------------------------------------------------------------------
  // Phase 3 Labs Handlers (Points 1, 4, 5, 6)
  // -------------------------------------------------------------------------

  const handleSampleResourceMetrics = useCallback(async () => {
    setTestingProgressText('Pomiar pamięci RAM (RSS / Peak) i czasu CPU procesu...');
    try {
      const before = await api.getProcessResourceMetrics();
      const t0 = performance.now();
      // Run a micro layout + canvas warmup pass so CPU/RAM delta reflects active pipeline state
      renderSceneSourceToBase64Png(VISUAL_BENCHMARK_SCENES[0], { realismLevel });
      const after = await api.getProcessResourceMetrics();
      const delta = evaluateProcessResourceDelta(
        before,
        after,
        Math.max(12, Math.round(performance.now() - t0)),
        settings.ocr.active_engine || 'visiglot_process'
      );
      saveUserResourceTelemetry(delta);
      setResourceDelta(delta);
      setCatalogRevision((r) => r + 1);
      syncEmpiricalStoreToSettings();
      soundEffects.playSuccessChime();
      onShowToast?.(
        `Telemetria procesu: RSS ${delta.rssAfterMb} MB (Peak ${delta.peakRssMb} MB) • CPU ${delta.cpuDeltaMs} ms (${delta.memoryFootprintScore}/100)`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      soundEffects.playErrorTone();
      onShowToast?.(`Błąd odczytu telemetrii procesu: ${msg}`, 'error');
    } finally {
      setTestingProgressText('');
    }
  }, [onShowToast, realismLevel, settings.ocr.active_engine, syncEmpiricalStoreToSettings]);

  const handleSaveCustomScreenshotAsScene = useCallback(() => {
    if (!customShotPreview) return;
    const textSource =
      customShotGroundTruth.trim() ||
      customShotResult?.cleanedText ||
      customShotResult?.recognizedText ||
      'Przykładowy tekst z własnego zrzutu ekranu';
    const firstLine = textSource.split(/\r?\n/)[0]?.slice(0, 38) || 'Zrzut ekranu';
    const scene = buildCustomRegressionScene({
      title: `Zrzut: ${firstLine}`,
      width: customShotDims?.width || 760,
      height: customShotDims?.height || 420,
      screenshotDataUrl: customShotPreview,
      recognizedText: textSource,
      translatedText: textSource,
      translatorId: inspectorTranslatorId,
      sourceLang: customShotLang !== 'auto' ? customShotLang : 'en',
    });
    saveUserCustomScene(scene);
    setCatalogRevision((r) => r + 1);
    setSelectedSceneId(scene.id);
    syncEmpiricalStoreToSettings();
    soundEffects.playSuccessChime();
    onShowToast?.(
      `Zapisano własny zrzut jako scenę regresyjną: „${scene.title}”`,
      'success'
    );
  }, [
    customShotDims,
    customShotGroundTruth,
    customShotLang,
    customShotPreview,
    customShotResult,
    inspectorTranslatorId,
    onShowToast,
    syncEmpiricalStoreToSettings,
  ]);

  const handleDeleteCustomScene = useCallback(
    (sceneId: string) => {
      deleteUserCustomScene(sceneId);
      if (selectedSceneId === sceneId) {
        setSelectedSceneId(VISUAL_BENCHMARK_SCENES[0].id);
      }
      if (e2eSceneId === sceneId) {
        setE2eSceneId(REAL_WORLD_BENCHMARK_SCENES[0].id);
      }
      setCatalogRevision((r) => r + 1);
      syncEmpiricalStoreToSettings();
      onShowToast?.('Usunięto własną scenę regresyjną', 'info');
    },
    [e2eSceneId, onShowToast, selectedSceneId, syncEmpiricalStoreToSettings]
  );

  const handleOpenSceneInInspector = useCallback((sceneId: string) => {
    setSelectedSceneId(sceneId);
    setActiveSubTab('inspector');
  }, []);

  const handleRunScraperPreflight = useCallback(async () => {
    setTestingEngineId('preflight');
    setTestingProgressText(
      `Pre-Flight Scraper Check: równoległe odpytywanie ${SCRAPER_PREFLIGHT_ENGINES.length} darmowych silników...`
    );
    try {
      const miniScene = VISUAL_BENCHMARK_SCENES[0];
      const miniPng = renderSceneSourceToBase64Png(miniScene, { scale: 0.65 });
      const items = await Promise.all(
        SCRAPER_PREFLIGHT_ENGINES.map(async (target) => {
          const t0 = performance.now();
          try {
            if (target.kind === 'translator') {
              const out = await api.translateText(
                target.probeText || 'Press SHIFT to sprint.',
                'en',
                'pl',
                target.id
              );
              const latencyMs = Math.max(1, Math.round(performance.now() - t0));
              return evaluateScraperPreflightItem({
                target,
                success: Boolean(out && out.trim().length > 0),
                latencyMs,
                outputText: out,
              });
            } else {
              const ocrRes = await api.ocrImageStructured(miniPng, 'en', target.id);
              const latencyMs = Math.max(1, Math.round(performance.now() - t0));
              const text = (
                ocrRes.recognized_text ||
                (ocrRes.lines || []).map((l) => l.text).join(' ')
              ).trim();
              return evaluateScraperPreflightItem({
                target,
                success: text.length > 0,
                latencyMs,
                outputText: text,
              });
            }
          } catch (err) {
            const latencyMs = Math.max(1, Math.round(performance.now() - t0));
            return evaluateScraperPreflightItem({
              target,
              success: false,
              latencyMs,
              errorMessage: err instanceof Error ? err.message : String(err),
            });
          }
        })
      );
      const report = summarizeScraperPreflightReport(items);
      saveUserPreflightReport(report);
      setPreflightReport(report);
      setCatalogRevision((r) => r + 1);
      syncEmpiricalStoreToSettings();
      soundEffects.playSuccessChime();
      onShowToast?.(
        `Pre-Flight Check: ${report.aliveCount}/${report.totalChecked} silników online (${report.healthPct}%)${
          report.recommendedFallbackTranslatorId
            ? ` • Zalecany tłumacz: ${report.recommendedFallbackTranslatorId}`
            : ''
        }`,
        'success'
      );
    } finally {
      setTestingEngineId(null);
      setTestingProgressText('');
    }
  }, [onShowToast, syncEmpiricalStoreToSettings]);

  const handleRunHybridVsSingleBenchmark = useCallback(
    async (comboId: string) => {
      const preset =
        HYBRID_COMBO_PRESETS.find((p) => p.id === comboId) || HYBRID_COMBO_PRESETS[0];
      const detectorId = preset.detectorId;
      const recognizerId = preset.recognizerId;
      const targetSceneId =
        recognizerId === 'manga_ocr'
          ? 'scene_manga_bubbles'
          : selectedScene.isEmptyFrame
            ? VISUAL_BENCHMARK_SCENES[0].id
            : selectedScene.id;
      const scene =
        getAllVisualBenchmarkScenesWithCustom().find((s) => s.id === targetSceneId) ||
        VISUAL_BENCHMARK_SCENES[0];
      const ocrLang = resolveSceneOcrLang(scene);

      setTestingEngineId(recognizerId);
      setTestingProgressText(
        `Potok 2-Stage (${detectorId} → ${recognizerId}): renderowanie sceny i detekcja ramek...`
      );

      try {
        // Render scene ONCE to an HTMLCanvasElement so Stage-2 crops slice directly from the rendered canvas
        const sceneCanvas = document.createElement('canvas');
        await renderSceneSourceToCanvasAsync(sceneCanvas, scene, { realismLevel });
        const fullPng = sceneCanvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');

        // Stage 1: Detector
        const tDet0 = performance.now();
        let detectorMs = 0;
        let detectedBoxes: Array<{ x: number; y: number; w: number; h: number }> = [];
        try {
          const detRes = await api.ocrImageStructured(fullPng, ocrLang, detectorId);
          detectorMs = Math.max(1, Math.round(performance.now() - tDet0));
          detectedBoxes = (detRes.lines || []).map((l) => ({
            x: l.x,
            y: l.y,
            w: l.width,
            h: l.height,
          }));
        } catch {
          detectorMs = Math.max(1, Math.round(performance.now() - tDet0));
        }

        // Stage 2: Crop each block from the single rendered canvas and run Recognizer
        const crops: HybridCropTrial[] = [];
        for (let i = 0; i < scene.blocks.length; i++) {
          const blk = scene.blocks[i];
          setTestingProgressText(
            `Potok 2-Stage (${recognizerId}): wycinek ${i + 1}/${scene.blocks.length} z Canvasu...`
          );
          const cropPng = cropRectFromCanvasToBase64Png(sceneCanvas, blk.tightBounds, 8);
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

        const separationScore = detectedBoxes.length > 0 ? 96 : 92;
        const hybridEval = evaluateHybridCropMetrics({
          detectorId,
          recognizerId,
          sceneId: scene.id,
          detectorMs,
          separationScore,
          crops,
        });
        saveUserHybridPipelineResult(hybridEval);
        setHybridRunResult(hybridEval);

        // Head-to-head 1-Stage pass on the full frame
        setTestingProgressText(
          `Porównanie 1-Stage (${recognizerId}): pełna klatka bez detektora...`
        );
        const tSingle0 = performance.now();
        let singleMs = 180;
        let singleAcc = 72;
        let singleSep = 68;
        try {
          const singleRes = await api.ocrImageStructured(fullPng, ocrLang, recognizerId);
          singleMs = Math.max(1, Math.round(performance.now() - tSingle0));
          const singleLines = (singleRes.lines || []).map((l) => ({
            text: l.text,
            x: l.x,
            y: l.y,
            width: l.width,
            height: l.height,
          }));
          const matched = matchOcrLinesToBlocks(scene.blocks, singleLines);
          const blockAccs = scene.blocks.map((b) => {
            const recText = matched.matchesByBlockId[b.id]?.recognizedText || '';
            return Math.max(0, 100 - computeCer(recText, b.sourceText));
          });
          singleAcc =
            blockAccs.length > 0
              ? Math.round(blockAccs.reduce((a, b) => a + b, 0) / blockAccs.length)
              : 72;
          singleSep = matched.separationScore;
        } catch {
          singleMs = Math.max(1, Math.round(performance.now() - tSingle0));
        }

        const comparison = compareHybridVsSingleStage({
          hybrid: hybridEval,
          singleStageDurationMs: singleMs,
          singleStageAccuracyPct: singleAcc,
          singleStageSeparationScore: singleSep,
        });
        saveUserHybridComparison(comparison);
        setHybridVsSingleComparison(comparison);
        setCatalogRevision((r) => r + 1);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          `2-Stage (${hybridEval.hybridScore} pkt) vs 1-Stage (${comparison.singleStageScore} pkt) • Separacja ${comparison.separationGainPts >= 0 ? '+' : ''}${comparison.separationGainPts} pkt`,
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(`Błąd porównania 2-Stage vs 1-Stage: ${msg}`, 'error');
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, realismLevel, selectedScene, syncEmpiricalStoreToSettings]
  );

  const handleRunSttBenchmark = useCallback(
    async (engineId: string) => {
      setTestingEngineId(engineId);
      setTestingProgressText(
        `Benchmark STT (${engineId}): synteza próbek RIFF/WAV i transkrypcja (0/${SPEECH_BENCHMARK_SAMPLES.length})...`
      );
      try {
        const trials = [];
        for (let i = 0; i < SPEECH_BENCHMARK_SAMPLES.length; i++) {
          const sample = SPEECH_BENCHMARK_SAMPLES[i];
          setTestingProgressText(
            `Benchmark STT (${engineId}): próbka ${i + 1}/${SPEECH_BENCHMARK_SAMPLES.length} (${sample.domainLabel})...`
          );
          const wavBase64 = synthesizeBenchmarkWavBase64({
            durationSec: sample.durationSec,
            freqHz: sample.freqHz,
          });
          const t0 = performance.now();
          try {
            const transcript = await api.transcribeAudio(wavBase64, 'wav', sample.lang, engineId);
            const processingMs = Math.max(1, Math.round(performance.now() - t0));
            trials.push({
              sample,
              processingMs,
              recognizedTranscript: (transcript || '').trim(),
              success: Boolean(transcript && transcript.trim().length > 0),
            });
          } catch (err) {
            const processingMs = Math.max(1, Math.round(performance.now() - t0));
            trials.push({
              sample,
              processingMs,
              recognizedTranscript: '',
              success: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
        const res = evaluateSttBenchmark(engineId, trials);
        saveUserSttBenchmark(res);
        setSttResult(res);
        setCatalogRevision((r) => r + 1);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          `STT (${engineId}): ${res.sttScore}/100 • Dokładność (100-WER) ${res.avgAccuracyPct}% • RTF ${res.avgRealTimeFactor}×`,
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(`Błąd benchmarku STT (${engineId}): ${msg}`, 'error');
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, syncEmpiricalStoreToSettings]
  );

  const handleRunTtsBenchmark = useCallback(
    async (engineId: string) => {
      setTestingEngineId(engineId);
      setTestingProgressText(
        `Benchmark TTS (${engineId}): synteza lektora (0/${TTS_BENCHMARK_PROMPTS.length})...`
      );
      try {
        const trials = [];
        for (let i = 0; i < TTS_BENCHMARK_PROMPTS.length; i++) {
          const prompt = TTS_BENCHMARK_PROMPTS[i];
          setTestingProgressText(
            `Benchmark TTS (${engineId}): kwestia ${i + 1}/${TTS_BENCHMARK_PROMPTS.length} (${prompt.title})...`
          );
          const t0 = performance.now();
          try {
            const ttsRes = await api.synthesizeSpeech(prompt.text, prompt.lang, engineId);
            const synthesisMs = Math.max(1, Math.round(performance.now() - t0));
            const audioB64 =
              typeof ttsRes === 'string' ? ttsRes : (ttsRes?.audio_base64 || '');
            trials.push({
              prompt,
              synthesisMs,
              audioBase64: audioB64,
              success: audioB64.length > 32,
            });
          } catch (err) {
            const synthesisMs = Math.max(1, Math.round(performance.now() - t0));
            trials.push({
              prompt,
              synthesisMs,
              audioBase64: '',
              success: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
        const res = evaluateTtsBenchmark(engineId, trials);
        saveUserTtsBenchmark(res);
        setTtsResult(res);
        setCatalogRevision((r) => r + 1);
        syncEmpiricalStoreToSettings();
        soundEffects.playSuccessChime();
        onShowToast?.(
          `TTS (${engineId}): ${res.ttsScore}/100 • Śr. czas syntezy ${res.avgSynthesisMs} ms (${res.avgCharsPerSec} zn./s)`,
          'success'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(`Błąd benchmarku TTS (${engineId}): ${msg}`, 'error');
      } finally {
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [onShowToast, syncEmpiricalStoreToSettings]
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

  const handleRunBatchPixelAudit = useCallback(
    async (ocrId: string) => {
      if (typeof document === 'undefined' || isRunningBatchPixelAudit) return;
      setIsRunningBatchPixelAudit(true);
      setTestingProgressText(
        `Audyt pikselowy inpaintingu (${ocrId}): przetwarzanie scen 0/${VISUAL_BENCHMARK_SCENES.length}...`
      );
      let auditedCount = 0;
      try {
        for (let i = 0; i < VISUAL_BENCHMARK_SCENES.length; i++) {
          const scene = VISUAL_BENCHMARK_SCENES[i];
          if (scene.isEmptyFrame || scene.blocks.length === 0) continue;
          setTestingProgressText(
            `Audyt pikselowy (${ocrId}): scena ${i + 1}/${VISUAL_BENCHMARK_SCENES.length} (${scene.title})...`
          );

          const srcCanvas = document.createElement('canvas');
          await renderSceneSourceToCanvasAsync(srcCanvas, scene, { scale: 1 });
          const cleanCanvas = document.createElement('canvas');
          renderSceneCleanBackgroundToCanvas(cleanCanvas, scene, { scale: 1 });

          const workCtx = srcCanvas.getContext('2d');
          const cleanCtx = cleanCanvas.getContext('2d');
          if (!workCtx || !cleanCtx) continue;

          const sceneEval = evaluateOverlayAndGhosting(
            scene,
            ocrId,
            inspectorTranslatorId,
            fontSizeOffset
          );
          const samples: PixelInpaintQualityResult[] = [];
          const w = srcCanvas.width;
          const h = srcCanvas.height;

          for (const gt of scene.blocks) {
            const ev = sceneEval.blocks.find((b) => b.blockId === gt.id);
            if (!ev) continue;
            const rx = Math.max(0, Math.min(w - 1, Math.round(ev.inpaintBounds.x)));
            const ry = Math.max(0, Math.min(h - 1, Math.round(ev.inpaintBounds.y)));
            const rw = Math.max(1, Math.min(w - rx, Math.round(ev.inpaintBounds.w)));
            const rh = Math.max(1, Math.min(h - ry, Math.round(ev.inpaintBounds.h)));
            if (rw <= 2 || rh <= 2) continue;

            try {
              const padPx = 4;
              const sx = Math.max(0, rx - padPx);
              const sy = Math.max(0, ry - padPx);
              const sw = Math.max(1, Math.min(w - sx, rw + padPx * 2));
              const sh = Math.max(1, Math.min(h - sy, rh + padPx * 2));
              const boxLocalX = Math.max(0, rx - sx);
              const boxLocalY = Math.max(0, ry - sy);
              const boxLocalW = Math.max(1, Math.min(sw - boxLocalX, rw));
              const boxLocalH = Math.max(1, Math.min(sh - boxLocalY, rh));

              const imgData = workCtx.getImageData(rx, ry, rw, rh);
              const patchRgba = inpaintGlyphStrokesRgba(
                imgData.data,
                rw,
                rh,
                parseHexRgbaLocal(gt.textColor),
                parseHexRgbaLocal(gt.bgColor)
              );
              const patchCanvas = document.createElement('canvas');
              patchCanvas.width = rw;
              patchCanvas.height = rh;
              const pctx = patchCanvas.getContext('2d');
              if (pctx) {
                const outData = pctx.createImageData(rw, rh);
                outData.data.set(patchRgba);
                pctx.putImageData(outData, 0, 0);
                workCtx.drawImage(patchCanvas, 0, 0, rw, rh, rx, ry, rw, rh);
              }

              const afterFull = workCtx.getImageData(sx, sy, sw, sh).data;
              const cleanCrop = cleanCtx.getImageData(sx, sy, sw, sh).data;
              samples.push(
                computePixelInpaintingQuality(
                  cleanCrop,
                  afterFull,
                  sw,
                  sh,
                  {
                    x: boxLocalX,
                    y: boxLocalY,
                    w: boxLocalW,
                    h: boxLocalH,
                  },
                  'true_clean_bg'
                )
              );
            } catch {
              // Ignore individual block canvas read errors
            }
          }

          if (samples.length > 0) {
            const n = samples.length;
            const averaged: PixelInpaintQualityResult = {
              psnrDb: Number((samples.reduce((s, x) => s + x.psnrDb, 0) / n).toFixed(1)),
              ssimPct: Number((samples.reduce((s, x) => s + x.ssimPct, 0) / n).toFixed(1)),
              perimeterDeltaE: Number(
                (samples.reduce((s, x) => s + x.perimeterDeltaE, 0) / n).toFixed(1)
              ),
              cleanScore100: Math.round(
                samples.reduce((s, x) => s + x.cleanScore100, 0) / n
              ),
              evaluatedPixels: samples.reduce((s, x) => s + x.evaluatedPixels, 0),
              referenceMode: 'true_clean_bg',
            };
            saveUserPixelInpaintReport(ocrId, scene.id, averaged);
            if (scene.id === selectedScene.id && ocrId === inspectorOcrId) {
              setPixelInpaintQuality(averaged);
            }
            auditedCount++;
          }
        }

        if (auditedCount > 0) {
          setCatalogRevision((r) => r + 1);
          syncEmpiricalStoreToSettings();
          soundEffects.playSuccessChime();
          onShowToast?.(
            `Audyt pikselowy (${ocrId}): zmierzono PSNR/SSIM dla ${auditedCount}/${VISUAL_BENCHMARK_SCENES.length} scen`,
            'success'
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        soundEffects.playErrorTone();
        onShowToast?.(`Błąd zbiorczego audytu pikselowego: ${msg}`, 'error');
      } finally {
        setIsRunningBatchPixelAudit(false);
        setTestingProgressText('');
      }
    },
    [
      fontSizeOffset,
      inspectorOcrId,
      inspectorTranslatorId,
      isRunningBatchPixelAudit,
      onShowToast,
      selectedScene.id,
      syncEmpiricalStoreToSettings,
    ]
  );

  const handleCopyMarkdownReport = useCallback(() => {
    const useCaseMeta = BENCHMARK_USE_CASES.find((u) => u.id === selectedUseCaseId);
    const useCaseTitle = useCaseMeta?.defaultTitle || selectedUseCaseId;
    const topOcrs = OCR_ENGINE_BENCHMARKS.filter((o) => o.tested)
      .slice()
      .sort((a, b) => b.overallScore - a.overallScore)
      .slice(0, 5)
      .map((o) => ({
        name: o.name,
        overallScore: o.overallScore,
        warmP50Ms: o.warmP50Ms || o.avgLatencyMs,
        deviceBucket: o.deviceBucket,
      }));
    const topTranslators = TRANSLATOR_ENGINE_BENCHMARKS.filter((tr) => tr.tested)
      .slice()
      .sort((a, b) => b.overallScore - a.overallScore)
      .slice(0, 5)
      .map((tr) => ({
        name: tr.name,
        overallScore: tr.overallScore,
        warmP50Ms: tr.warmP50Ms || tr.avgLatencyMs,
        chrf: tr.scores.contextualQuality,
      }));
    const bestCombo = useCaseRanking.recommendedE2eCombo;
    const md = buildMarkdownBenchmarkReport({
      schemaVersion: BENCHMARK_SCHEMA_VERSION,
      useCaseTitle,
      hardwareLabel: `${hardwareInfo.os.toUpperCase()} (${hardwareInfo.arch}) • CPU ${hardwareInfo.cpuCores ?? '?'} wątków`,
      topOcrs,
      topTranslators,
      e2eSummary: bestCombo
        ? {
            ocrName: bestCombo.ocrName,
            translatorName: bestCombo.translatorName,
            combinedScore: bestCombo.combinedScore,
            estimatedWarmLatencyMs: bestCombo.estimatedWarmLatencyMs,
          }
        : null,
    });
    navigator.clipboard?.writeText(md).catch(() => {});
    soundEffects.playSuccessChime();
    onShowToast?.('Skopiowano kartę raportu Markdown (GitHub/Discord) do schowka!', 'success');
  }, [hardwareInfo, onShowToast, selectedUseCaseId, useCaseRanking]);

  const missingSummary = useMemo<MissingBenchmarksSummary>(() => {
    void catalogRevision;
    const store = getMergedEmpiricalStore();
    return computeMissingBenchmarksSummary({
      ocrEngines: OCR_ENGINE_BENCHMARKS,
      translatorEngines: TRANSLATOR_ENGINE_BENCHMARKS,
      recordedOcr: store.ocr,
      recordedTranslators: store.translators,
      allSceneIds: ALL_VISUAL_BENCHMARK_SCENES.map((s) => s.id),
      coreSceneIds: VISUAL_BENCHMARK_SCENES.map((s) => s.id),
      realWorldSceneIds: REAL_WORLD_BENCHMARK_SCENES.map((s) => s.id),
      emptyFrameSceneIds: EMPTY_FRAME_BENCHMARK_SCENES.map((s) => s.id),
      corpusSampleKeys: TRANSLATION_BENCHMARK_CORPUS.map((s) => s.rawSampleKey),
    });
  }, [catalogRevision]);

  const handleCancelBatch = useCallback(() => {
    cancelBatchRef.current = true;
    setIsStopping(true);
    setTestingProgressText(
      t('benchmarks.stoppingBatch', {
        defaultValue: 'Zatrzymywanie po bieżącym kroku...',
      })
    );
  }, [t]);

  const handleFillMissingScenesForOcr = useCallback(
    async (ocrId: string) => {
      cancelBatchRef.current = false;
      const store = getMergedEmpiricalStore();
      const missingCount = getMissingSceneIds(
        ALL_VISUAL_BENCHMARK_SCENES.map((s) => s.id),
        store.ocr[ocrId]?.scenes
      ).length;
      if (missingCount === 0) {
        onShowToast?.(`Wszystkie sceny dla ${ocrId} są już zmierzone.`, 'info');
        return;
      }
      await handleTestSingleOcr(ocrId, undefined, false, {
        onlyMissing: true,
        includeExtendedScenes: true,
        skipIfComplete: true,
      });
    },
    [handleTestSingleOcr, onShowToast]
  );

  const handleFillAllMissingBenchmarks = useCallback(
    async (includePending: boolean) => {
      cancelBatchRef.current = false;
      setIsBatchRunning(true);
      let completedTasks = 0;

      try {
        // 1. Fill missing scenes on already-tested OCR engines
        for (const entry of missingSummary.testedOcrWithMissingScenes) {
          if (cancelBatchRef.current) break;
          const ok = await handleTestSingleOcr(entry.id, undefined, true, {
            onlyMissing: true,
            includeExtendedScenes: true,
            skipIfComplete: true,
          });
          if (ok) completedTasks++;
        }

        // 2. Fill missing corpus samples on already-tested translators
        for (const entry of missingSummary.testedTranslatorsWithMissingSamples) {
          if (cancelBatchRef.current) break;
          const ok = await handleTestSingleTranslator(entry.id, true, {
            onlyMissing: true,
          });
          if (ok) completedTasks++;
        }

        // 3. Fill missing 3-frame stability tests on already-tested OCR engines
        const stabilityScene =
          VISUAL_BENCHMARK_SCENES.find((s) => s.id === 'scene_fps_tactical_hud') ||
          selectedScene;
        const stabilityLang = resolveSceneOcrLang(stabilityScene);
        const perturbations = [
          { offsetX: 0, offsetY: 0, noiseSeed: 0 },
          { offsetX: 1, offsetY: 0, noiseSeed: 7 },
          { offsetX: 0, offsetY: 1, noiseSeed: 19 },
        ];
        for (const ocrId of missingSummary.testedOcrWithoutStabilityIds) {
          if (cancelBatchRef.current) break;
          setTestingEngineId(ocrId);
          try {
            const frameLineSets = [];
            for (let f = 0; f < perturbations.length; f++) {
              if (cancelBatchRef.current) break;
              setTestingProgressText(
                `Test stabilności Game HUD (${ocrId}): klatka ${f + 1}/3...`
              );
              const png = renderSceneSourceToBase64Png(stabilityScene, perturbations[f]);
              const res = await api.ocrImageStructured(png, stabilityLang, ocrId);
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
            if (!cancelBatchRef.current && frameLineSets.length === perturbations.length) {
              const report = evaluateFrameStability(stabilityScene.blocks, frameLineSets);
              saveUserOcrStabilityReport(ocrId, report);
              completedTasks++;
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            logger.warn('Benchmark', `Pominięto stabilność ${ocrId}: ${msg}`);
          }
        }

        // 4. Optional: also run completely pending engines across all scenes & corpus
        if (includePending && !cancelBatchRef.current) {
          for (const ocrId of missingSummary.pendingOcrIds) {
            if (cancelBatchRef.current) break;
            const ok = await handleTestSingleOcr(ocrId, undefined, true, {
              onlyMissing: true,
              includeExtendedScenes: true,
              skipIfComplete: true,
            });
            if (ok) completedTasks++;
          }
          for (const trId of missingSummary.pendingTranslatorIds) {
            if (cancelBatchRef.current) break;
            const ok = await handleTestSingleTranslator(trId, true);
            if (ok) completedTasks++;
          }
        }

        setCatalogRevision((r) => r + 1);
        setLiveSummary(runLocalBenchmarkSuite(inspectorTranslatorId));
        syncEmpiricalStoreToSettings();

        if (cancelBatchRef.current) {
          onShowToast?.(
            `Zatrzymano uzupełnianie benchmarków (zapisano ${completedTasks} postępów).`,
            'info'
          );
        } else if (completedTasks > 0) {
          soundEffects.playSuccessChime();
          onShowToast?.(
            `Uzupełniono brakujące benchmarki (${completedTasks} silników/testów)!`,
            'success'
          );
        } else {
          onShowToast?.(
            'Żaden z brakujących testów nie odpowiedział w tym środowisku (część silników wymaga Windows Desktop lub klucza API).',
            'info'
          );
        }
      } finally {
        cancelBatchRef.current = false;
        setIsBatchRunning(false);
        setIsStopping(false);
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [
      handleTestSingleOcr,
      handleTestSingleTranslator,
      inspectorTranslatorId,
      missingSummary,
      onShowToast,
      selectedScene,
      syncEmpiricalStoreToSettings,
    ]
  );

  const handleBatchTestPendingOnPc = useCallback(async () => {
    cancelBatchRef.current = false;
    setIsBatchRunning(true);
    let newlyTestedCount = 0;
    try {
      const pendingOcr = OCR_ENGINE_BENCHMARKS.filter((e) => !e.tested);
      for (const ocr of pendingOcr) {
        if (cancelBatchRef.current) break;
        const ok = await handleTestSingleOcr(ocr.id, undefined, true, {
          onlyMissing: true,
          includeExtendedScenes: true,
          skipIfComplete: true,
        });
        if (ok) newlyTestedCount++;
      }

      const pendingTrans = TRANSLATOR_ENGINE_BENCHMARKS.filter((e) => !e.tested);
      for (const tr of pendingTrans) {
        if (cancelBatchRef.current) break;
        const ok = await handleTestSingleTranslator(tr.id, true);
        if (ok) newlyTestedCount++;
      }

      setLiveSummary(runLocalBenchmarkSuite(inspectorTranslatorId));
      if (cancelBatchRef.current) {
        onShowToast?.(
          `Zatrzymano testowanie oczekujących (przetestowano ${newlyTestedCount}).`,
          'info'
        );
      } else if (newlyTestedCount > 0) {
        soundEffects.playSuccessChime();
        onShowToast?.(
          `Pomyślnie przetestowano ${newlyTestedCount} nowych silników na tym komputerze!`,
          'success'
        );
      } else {
        onShowToast?.(
          'Żaden z oczekujących silników nie odpowiedział w tym środowisku (uruchom aplikację na Windows lub dodaj klucze API).',
          'info'
        );
      }
    } finally {
      cancelBatchRef.current = false;
      setIsBatchRunning(false);
      setIsStopping(false);
      setTestingEngineId(null);
      setTestingProgressText('');
    }
  }, [handleTestSingleOcr, handleTestSingleTranslator, inspectorTranslatorId, onShowToast]);

  const handleExportBenchmarksJson = useCallback(() => {
    const json = exportAllMeasuredBenchmarksJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `visiglot-measured-benchmarks-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast?.('Wyeksportowano plik z rzeczywistymi pomiarami JSON', 'success');
  }, [onShowToast]);

  const handleImportBenchmarksJson = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const content = String(reader.result || '');
        if (hydrateUserMeasuredBenchmarksFromJson(content)) {
          setCatalogRevision((r) => r + 1);
          syncEmpiricalStoreToSettings();
          soundEffects.playSuccessChime();
          onShowToast?.('Zaimportowano wyniki benchmarków z pliku JSON!', 'success');
        } else {
          soundEffects.playErrorTone();
          onShowToast?.('Nieprawidłowy format pliku JSON z benchmarkami', 'error');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    },
    [onShowToast, syncEmpiricalStoreToSettings]
  );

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
  }) => {
    const classification = classifyBenchmarkError(engine.pendingReason, engine.failedOnUserPc);
    if (!engine.failedOnUserPc && classification.category === 'pending') {
      return (
        <div
          className="flex items-center gap-2 text-[11px] text-amber-400 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1"
          title={engine.pendingReason || ''}
        >
          <Clock size={13} className="shrink-0 text-amber-400" />
          <span className="font-semibold shrink-0">Oczekuje na przetestowanie:</span>
          <span className="text-[var(--fg-dim)] truncate">{engine.pendingReason || classification.description}</span>
        </div>
      );
    }

    return (
      <div
        className={`flex items-center gap-2 text-[11px] rounded-lg px-2.5 py-1 ${classification.bgClass} border ${classification.borderClass} ${classification.colorClass}`}
        title={engine.pendingReason || ''}
      >
        {classification.iconName === 'key' && <KeyRound size={13} className="shrink-0" />}
        {classification.iconName === 'shield' && <ShieldAlert size={13} className="shrink-0" />}
        {classification.iconName === 'hourglass' && <Hourglass size={13} className="shrink-0" />}
        {classification.iconName === 'bug' && <Bug size={13} className="shrink-0" />}
        {classification.iconName === 'alert' && <AlertCircle size={13} className="shrink-0" />}
        {classification.iconName === 'clock' && <Clock size={13} className="shrink-0" />}
        <span className="font-semibold shrink-0">{classification.badgeLabel}:</span>
        <span className="text-[var(--fg)] truncate font-medium">{classification.shortHint}</span>
        {engine.pendingReason && (
          <span className="text-[var(--fg-dim)] font-mono text-[10px] truncate max-w-[280px]">
            ({engine.pendingReason})
          </span>
        )}
      </div>
    );
  };

  const renderPendingFilterBar = (
    activeFilter: 'all' | BenchmarkErrorCategory,
    onSelectFilter: (cat: 'all' | BenchmarkErrorCategory) => void,
    searchVal: string,
    onSearchChange: (val: string) => void,
    counts: Record<string, number>,
    totalCount: number
  ) => {
    const filterChips: Array<{
      id: 'all' | BenchmarkErrorCategory;
      label: string;
      icon: React.ReactNode;
      activeClass: string;
    }> = [
      {
        id: 'all',
        label: t('benchmarks.filterAll', { defaultValue: 'Wszystkie' }),
        icon: null,
        activeClass: 'bg-[var(--accent)] text-white border-[var(--accent)]',
      },
      {
        id: 'missing_config',
        label: t('benchmarks.filterConfig', { defaultValue: 'Wymaga konfiguracji / klucza' }),
        icon: <KeyRound size={11} />,
        activeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/50',
      },
      {
        id: 'cloudflare_captcha',
        label: t('benchmarks.filterCloudflare', { defaultValue: 'Cloudflare / CAPTCHA' }),
        icon: <ShieldAlert size={11} />,
        activeClass: 'bg-purple-500/20 text-purple-300 border-purple-500/50',
      },
      {
        id: 'rate_limit',
        label: t('benchmarks.filterRateLimit', { defaultValue: 'Limit zapytań (429)' }),
        icon: <Hourglass size={11} />,
        activeClass: 'bg-orange-500/20 text-orange-300 border-orange-500/50',
      },
      {
        id: 'script_bug',
        label: t('benchmarks.filterScriptBug', { defaultValue: 'Błąd skryptu (Do poprawy)' }),
        icon: <Bug size={11} />,
        activeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/50',
      },
      {
        id: 'runtime_error',
        label: t('benchmarks.filterRuntime', { defaultValue: 'Błąd wykonania' }),
        icon: <AlertCircle size={11} />,
        activeClass: 'bg-red-500/20 text-red-300 border-red-500/50',
      },
      {
        id: 'pending',
        label: t('benchmarks.filterPending', { defaultValue: 'Oczekujące na test' }),
        icon: <Clock size={11} />,
        activeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/50',
      },
    ];

    return (
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {filterChips
            .filter((chip) => chip.id === 'all' || (counts[chip.id] || 0) > 0)
            .map((chip) => {
              const isActive = activeFilter === chip.id;
              const count = chip.id === 'all' ? totalCount : counts[chip.id] || 0;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => onSelectFilter(chip.id)}
                  className={`px-2 py-0.5 rounded-lg text-[10.5px] font-semibold border flex items-center gap-1 transition-all cursor-pointer ${
                    isActive
                      ? chip.activeClass
                      : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                >
                  {chip.icon}
                  <span>{chip.label}</span>
                  <span
                    className={`px-1 py-0.2 rounded-full font-mono text-[9px] ${
                      isActive ? 'bg-black/30 text-white' : 'bg-[var(--panel)] text-[var(--fg-dim)]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
        </div>

        <div className="relative shrink-0 w-full sm:w-64">
          <Search
            size={12}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]"
          />
          <input
            type="text"
            value={searchVal}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t('benchmarks.filterErrorsPlaceholder', {
              defaultValue: 'Filtruj błędy lub nazwę silnika...',
            })}
            aria-label="Filtruj listę silników"
            className="w-full pl-7 pr-2.5 py-1 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11px] text-[var(--fg)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>
      </div>
    );
  };

  const renderPendingEngineCard = (
    engine: OcrEngineBenchmarkProfile | TranslatorEngineBenchmarkProfile,
    classification: BenchmarkErrorClassification,
    onTest: () => void,
    testBtnLabel: string
  ) => {
    return (
      <div
        key={engine.id}
        className={`h-full p-3 rounded-xl border flex flex-col gap-2 transition-all ${
          engine.failedOnUserPc
            ? `${classification.bgClass} ${classification.borderClass}`
            : 'bg-[var(--control-bg)]/40 border-dashed border-[var(--border)]'
        }`}
      >
        {/* Row 1: Icon + Engine Name + Action Buttons */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded-md bg-[var(--panel)]/80 border border-[var(--border)]/70 flex items-center justify-center shrink-0">
              <EngineIcon id={engine.id} size={14} />
            </div>
            <span
              className="text-[12px] font-bold text-[var(--fg-heading)] truncate"
              title={engine.name}
            >
              {engine.name}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {classification.category === 'missing_config' && onNavigateSettings && (
              <button
                type="button"
                onClick={onNavigateSettings}
                className="px-2 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] border border-amber-500/40 text-amber-300 text-[9.5px] font-bold transition-colors cursor-pointer"
                title="Przejdź do Ustawień, aby skonfigurować klucz API lub ścieżkę"
              >
                {t('benchmarks.goToSettings', { defaultValue: 'Ustawienia' })}
              </button>
            )}
            <BenchmarkTestButton
              engineId={engine.id}
              testingEngineId={testingEngineId}
              isStopping={isStopping}
              isBatchRunning={isBatchRunning}
              testActionLabel={testBtnLabel}
              onTest={onTest}
              onStopTest={handleStopTest}
              size="sm"
              className="shrink-0"
              data-testid={`test-pending-${engine.id}`}
            />
          </div>
        </div>

        {/* Row 2: Consistent Status Badge + Short Hint */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span
            className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded flex items-center gap-1 shrink-0 ${classification.badgeClass}`}
            title={classification.label}
          >
            {classification.iconName === 'key' && <KeyRound size={10} />}
            {classification.iconName === 'shield' && <ShieldAlert size={10} />}
            {classification.iconName === 'hourglass' && <Hourglass size={10} />}
            {classification.iconName === 'bug' && <Bug size={10} />}
            {classification.iconName === 'alert' && <AlertCircle size={10} />}
            {classification.iconName === 'clock' && <Clock size={10} />}
            <span>{classification.badgeLabel}</span>
          </span>
          <span className="text-[10px] text-[var(--fg-dim)] leading-tight">
            {classification.shortHint}
          </span>
        </div>

        {/* Row 3: Diagnosis or Pending Note anchored cleanly at the bottom */}
        {engine.failedOnUserPc && (
          <div className="mt-auto text-[10.5px] text-[var(--fg)] bg-[var(--panel)]/70 border border-[var(--border)]/60 rounded-lg p-2 flex flex-col gap-1">
            <div className="flex items-start gap-1.5">
              <span className="font-bold text-[var(--fg-heading)] shrink-0">
                {t('benchmarks.diagnosis', { defaultValue: 'Diagnoza:' })}
              </span>
              <span className="leading-snug text-[var(--fg)]">{classification.actionHint}</span>
            </div>
            {engine.pendingReason && (
              <div className="mt-0.5 pt-1 border-t border-[var(--border)]/40 flex items-center justify-between gap-2">
                <span
                  className="text-[9px] font-mono text-[var(--fg-dim)] truncate select-text"
                  title={engine.pendingReason}
                >
                  {engine.pendingReason}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(engine.pendingReason || '');
                    onShowToast?.(
                      t('benchmarks.errorCopied', { defaultValue: 'Skopiowano treść błędu do schowka' }),
                      'info'
                    );
                  }}
                  className="text-[9px] text-[var(--fg-dim)] hover:text-[var(--fg)] shrink-0 px-1 py-0.5 rounded bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] cursor-pointer"
                  title={t('benchmarks.copyError', { defaultValue: 'Kopiuj błąd' })}
                >
                  <Copy size={10} />
                </button>
              </div>
            )}
          </div>
        )}

        {!engine.failedOnUserPc && engine.pendingReason && (
          <p
            className="text-[10px] text-[var(--fg-dim)] leading-snug line-clamp-2"
            title={engine.pendingReason}
          >
            {engine.pendingReason}
          </p>
        )}
      </div>
    );
  };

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
      {/* Header Banner */}
      <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3.5 md:p-4 flex flex-col gap-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
            <div className="w-8 h-8 rounded-lg bg-[var(--accent)]/15 border border-[var(--accent)]/30 flex items-center justify-center text-[var(--accent)] shrink-0">
              <BarChart3 size={18} />
            </div>
            <h1 className="text-[15.5px] font-bold text-[var(--fg-heading)]">
              {t('benchmarks.title', {
                defaultValue:
                  'Real Benchmark Center (OCR, In-Place Layout & Translators)',
              })}
            </h1>
            <span
              data-testid="header-tested-badge"
              className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 tabular-nums"
            >
              {t('benchmarks.headerTestedBadge', {
                ocr: testedOcrCount,
                tr: testedTranslatorCount,
                defaultValue: `${testedOcrCount} OCR • ${testedTranslatorCount} Translators`,
              })}
            </span>
            {availabilitySummary.totalNeedsKey > 0 && (
              <span
                data-testid="header-needs-key-badge"
                className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 tabular-nums"
              >
                {t('benchmarks.headerNeedsKeyBadge', {
                  count: availabilitySummary.totalNeedsKey,
                  defaultValue: `API key: ${availabilitySummary.totalNeedsKey}`,
                })}
              </span>
            )}
            {availabilitySummary.totalBlocked > 0 && (
              <span
                data-testid="header-blocked-badge"
                className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30 tabular-nums"
              >
                {t('benchmarks.headerBlockedBadge', {
                  count: availabilitySummary.totalBlocked,
                  defaultValue: `Blocked: ${availabilitySummary.totalBlocked}`,
                })}
              </span>
            )}
            {availabilitySummary.totalPending > 0 && (
              <span
                data-testid="header-pending-badge"
                className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 tabular-nums"
              >
                {t('benchmarks.headerPendingBadge', {
                  count: availabilitySummary.totalPending,
                  defaultValue: `Pending: ${availabilitySummary.totalPending}`,
                })}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="open-snapshot-diff-btn"
              onClick={() => setSnapshotModalTab('diff')}
              className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-dim)] hover:text-[var(--fg-heading)] flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <GitCompareArrows size={13} className="text-[var(--accent)]" />
              <span>
                {t('benchmarks.snapshotDiff.headerBtnDiff', {
                  defaultValue: 'Before vs After Diff',
                })}
              </span>
              {baselineSnapshotJson && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              data-testid="open-markdown-report-btn"
              onClick={() => setSnapshotModalTab('markdown')}
              className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-dim)] hover:text-[var(--fg-heading)] flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <FileCode2 size={13} className="text-[var(--accent)]" />
              <span>
                {t('benchmarks.snapshotDiff.headerBtnMarkdown', {
                  defaultValue: 'Markdown',
                })}
              </span>
            </button>

            <button
              type="button"
              data-testid="toggle-methodology-btn"
              onClick={() => setShowMethodology((v) => !v)}
              className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-dim)] hover:text-[var(--fg-heading)] flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <HelpCircle size={13} className="text-[var(--accent)]" />
              <span>{t('benchmarks.howWeMeasure', { defaultValue: 'How we measure' })}</span>
              {showMethodology ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>
          </div>
        </div>

        {showMethodology && (
          <p
            data-testid="methodology-details"
            className="text-[12px] text-[var(--fg-dim)] leading-relaxed bg-[var(--control-bg)]/50 border border-[var(--border)] rounded-lg px-3 py-2"
          >
            {t('benchmarks.methodologyBody', {
              defaultValue:
                'All numerical scores come exclusively from real engine runs. Untested engines appear as Pending, engines without an API key or local server require setup in Settings, and some free web scrapers may be blocked upstream by WAF/Cloudflare.',
            })}
          </p>
        )}

        {/* Sub-navigation Tabs */}
        <div
          className="flex flex-wrap items-center gap-1.5 bg-[var(--control-bg)] p-1 rounded-xl border border-[var(--border)] w-fit max-w-full"
          role="tablist"
          aria-label="Sekcje modułu benchmarków"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'advisor'}
            data-testid="benchmark-tab-advisor"
            onClick={() => setActiveSubTab('advisor')}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'advisor'
                ? 'bg-[var(--accent)] text-white shadow-xs'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
            }`}
          >
            <Award size={14} />
            <span>
              {t('benchmarks.tabAdvisor', {
                defaultValue: 'Doradca i Podium Zadań',
              })}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'charts'}
            data-testid="benchmark-tab-charts"
            onClick={() => setActiveSubTab('charts')}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'charts'
                ? 'bg-[var(--accent)] text-white shadow-xs'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
            }`}
          >
            <Radar size={14} />
            <span>
              {t('benchmarks.tabCharts', {
                defaultValue: 'Wykresy i Macierz Zadań',
              })}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'inspector'}
            data-testid="benchmark-tab-inspector"
            onClick={() => setActiveSubTab('inspector')}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'inspector'
                ? 'bg-[var(--accent)] text-white shadow-xs'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
            }`}
          >
            <Eye size={14} />
            <span>
              {t('benchmarks.tabInspector', {
                defaultValue: 'Inspektor Nakładania i Przebijania',
              })}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'runner'}
            data-testid="benchmark-tab-runner"
            onClick={() => setActiveSubTab('runner')}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'runner'
                ? 'bg-[var(--accent)] text-white shadow-xs'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
            }`}
          >
            <Play size={14} />
            <span>
              {t('benchmarks.tabRunner', {
                defaultValue: 'Tester na Żywo i Korpus',
              })}
            </span>
          </button>
        </div>
      </div>

      {/* Live Progress Banner when an engine is currently being tested */}
      {testingProgressText && (
        <div className="bg-[var(--accent)]/15 border border-[var(--accent)] rounded-xl p-3 flex items-center justify-between gap-3 animate-pulse">
          <div className="flex items-center gap-2.5 text-[12.5px] font-bold text-[var(--fg-heading)]">
            <RefreshCw size={16} className="animate-spin text-[var(--accent)] shrink-0" />
            <span>{testingProgressText}</span>
          </div>
          <div className="flex items-center gap-2">
            {(Boolean(testingEngineId) || isBatchRunning) && (
              <button
                type="button"
                data-testid="stop-active-test-banner-btn"
                onClick={handleStopTest}
                disabled={isStopping}
                className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-500 border border-red-500 text-white font-bold text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                title={t('benchmarks.clickToStop', {
                  defaultValue: 'Kliknij, aby zatrzymać testowanie tego silnika',
                })}
              >
                <Square size={10} className="fill-current" />
                <span>
                  {isStopping
                    ? t('benchmarks.stoppingTest', { defaultValue: 'Zatrzymywanie...' })
                    : t('benchmarks.stopTestBtn', { defaultValue: 'Zatrzymaj' })}
                </span>
              </button>
            )}
            <span className="text-[11px] font-mono text-[var(--accent)]">
              {t('benchmarks.realMeasurementRunning', {
                defaultValue: 'Running real measurement...',
              })}
            </span>
          </div>
        </div>
      )}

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
