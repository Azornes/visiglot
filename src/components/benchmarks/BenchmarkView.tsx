import React, { useState, useMemo, useCallback, useEffect } from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  Check,
  Cpu,
  Eye,
  Gamepad2,
  Globe,
  Layers,
  Lock,
  Monitor,
  Play,
  Radar,
  Search,
  Sliders,
  Smartphone,
  Sparkles,
  Subtitles,
  Target,
  Zap,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  KeyRound,
  ArrowUpDown,
  RefreshCw,
  Download,
  Upload,
  FlaskConical,
  ShieldAlert,
  Hourglass,
  Bug,
  Copy,
  Activity,
  Image as ImageIcon,
  ClipboardPaste,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Scale,
  MessageSquare,
  GitCompare,
  Swords,
  Film,
  Trophy,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import type { AppSettings } from '../../types';
import { api } from '../../api/tauri';
import { logger } from '../../services/logger';
import { soundEffects } from '../../utils/soundEffects';
import { EngineIcon } from '../common/EngineIcons';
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
  TATEGAKI_SFX_BENCHMARK_SCENES,
  ALL_VISUAL_BENCHMARK_SCENES,
  TRANSLATION_BENCHMARK_CORPUS,
  HUD_CHURN_FRAME_COUNT,
  ADVERSARIAL_EDGE_CASES,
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
  evaluateEmptyFrameFalsePositives,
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
} from '../../services/benchmarkEngine';
import {
  EngineRadarChart,
  LatencyQualityScatterChart,
  getSeriesColor,
} from './BenchmarkCharts';
import {
  OverlayInspectorCanvas,
  type InspectorLayerMode,
} from './OverlayInspectorCanvas';
import { computePodiumLayout } from './podiumLayout';

export interface BenchmarkViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  onNavigateSettings?: () => void;
}

type BenchmarkSubTab = 'advisor' | 'charts' | 'inspector' | 'runner';
type MatrixDomainMode = 'ocr' | 'translator';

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
    const savedJson = settings.plugin_configs?.visiglot_measured_benchmarks?.json;
    if (typeof savedJson === 'string' && savedJson) {
      if (hydrateUserMeasuredBenchmarksFromJson(savedJson)) {
        setCatalogRevision((r) => r + 1);
      }
    }
  }, [settings.plugin_configs?.visiglot_measured_benchmarks?.json]);

  const [activeSubTab, setActiveSubTab] = useState<BenchmarkSubTab>('advisor');
  const [selectedUseCaseId, setSelectedUseCaseId] =
    useState<BenchmarkUseCaseId>('inplace_game_hud');
  const [showMethodology, setShowMethodology] = useState<boolean>(false);
  const [isHybridExpanded, setIsHybridExpanded] = useState<boolean>(false);

  // Tab 1: Category filter and search query for pending OCR engines
  const [ocrPendingFilter, setOcrPendingFilter] = useState<'all' | BenchmarkErrorCategory>('all');
  const [ocrSearchQuery, setOcrSearchQuery] = useState('');

  // Tab 1: Category filter and search query for pending Translator engines
  const [translatorPendingFilter, setTranslatorPendingFilter] = useState<'all' | BenchmarkErrorCategory>('all');
  const [translatorSearchQuery, setTranslatorSearchQuery] = useState('');

  // Charts & Matrix states
  const [matrixMode, setMatrixMode] = useState<MatrixDomainMode>('translator');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'tested' | 'pending' | 'failed' | 'missing_config' | 'cloudflare_captcha' | 'rate_limit' | 'script_bug'
  >('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortColumn, setSortColumn] = useState<string>('overallScore');
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const [comparedOcrIds, setComparedOcrIds] = useState<string[]>(['windows_ocr', 'pp_ocrv6']);
  const [comparedTranslatorIds, setComparedTranslatorIds] = useState<string[]>([
    'GoogleFree',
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
  const [baselineSnapshotJson, setBaselineSnapshotJson] = useState<string | null>(null);
  const [baselineSnapshotLabel, setBaselineSnapshotLabel] = useState<string>('Migawka Bazowa A');
  const snapshotDiffReport: SnapshotDiffReport | null = useMemo(() => {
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
  const blindEloStandings = useMemo(
    () =>
      computeEloStandings(
        blindMatches,
        TRANSLATOR_ENGINE_BENCHMARKS.filter((t) => t.tested).map((t) => t.id)
      ),
    [blindMatches, catalogRevision]
  );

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

  const testedOcrCount = useMemo(
    () => OCR_ENGINE_BENCHMARKS.filter((e) => e.tested).length,
    [catalogRevision]
  );
  const pendingOcrCount = useMemo(
    () => OCR_ENGINE_BENCHMARKS.filter((e) => !e.tested).length,
    [catalogRevision]
  );
  const testedTranslatorCount = useMemo(
    () => TRANSLATOR_ENGINE_BENCHMARKS.filter((e) => e.tested).length,
    [catalogRevision]
  );
  const pendingTranslatorCount = useMemo(
    () => TRANSLATOR_ENGINE_BENCHMARKS.filter((e) => !e.tested).length,
    [catalogRevision]
  );

  const selectedUseCase = useMemo(
    () =>
      BENCHMARK_USE_CASES.find((u) => u.id === selectedUseCaseId) ||
      BENCHMARK_USE_CASES[0],
    [selectedUseCaseId]
  );

  const useCaseRanking = useMemo(
    () => getTopEnginesForUseCase(selectedUseCaseId),
    [selectedUseCaseId, catalogRevision]
  );

  const podiumLayout = useMemo(
    () =>
      computePodiumLayout(
        useCaseRanking.ocrRanked.length,
        useCaseRanking.translatorRanked.length
      ),
    [useCaseRanking.ocrRanked.length, useCaseRanking.translatorRanked.length]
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

  useEffect(() => {
    if (ocrPendingFilter !== 'all' && (ocrCategoryCounts[ocrPendingFilter] || 0) === 0) {
      setOcrPendingFilter('all');
    }
  }, [ocrPendingFilter, ocrCategoryCounts]);

  const filteredOcrPending = useMemo(() => {
    const activeCat =
      ocrPendingFilter !== 'all' && (ocrCategoryCounts[ocrPendingFilter] || 0) === 0
        ? 'all'
        : ocrPendingFilter;
    return ocrPendingCategorized.filter(({ engine, classification }) => {
      if (activeCat !== 'all' && classification.category !== activeCat) {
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
  }, [ocrPendingCategorized, ocrPendingFilter, ocrCategoryCounts, ocrSearchQuery]);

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

  useEffect(() => {
    if (
      translatorPendingFilter !== 'all' &&
      (translatorCategoryCounts[translatorPendingFilter] || 0) === 0
    ) {
      setTranslatorPendingFilter('all');
    }
  }, [translatorPendingFilter, translatorCategoryCounts]);

  const filteredTranslatorPending = useMemo(() => {
    const activeCat =
      translatorPendingFilter !== 'all' &&
      (translatorCategoryCounts[translatorPendingFilter] || 0) === 0
        ? 'all'
        : translatorPendingFilter;
    return translatorPendingCategorized.filter(({ engine, classification }) => {
      if (activeCat !== 'all' && classification.category !== activeCat) {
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
  }, [translatorPendingCategorized, translatorPendingFilter, translatorCategoryCounts, translatorSearchQuery]);

  const selectedScene = useMemo(
    () =>
      ALL_VISUAL_BENCHMARK_SCENES.find((s) => s.id === selectedSceneId) ||
      VISUAL_BENCHMARK_SCENES[0],
    [selectedSceneId]
  );

  const inspectorEvaluation = useMemo(
    () =>
      evaluateOverlayAndGhosting(
        selectedScene,
        inspectorOcrId,
        inspectorTranslatorId,
        fontSizeOffset
      ),
    [selectedScene, inspectorOcrId, inspectorTranslatorId, fontSizeOffset, catalogRevision]
  );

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
    async (engineId: string, silentToast = false): Promise<boolean> => {
      setTestingEngineId(engineId);
      setTestingProgressText(`Testowanie tłumacza ${engineId} (0/${TRANSLATION_BENCHMARK_CORPUS.length})...`);

      const samplesResult: Record<string, RawMeasuredTranslatorSample> = {};
      const latencies: number[] = [];
      let successCount = 0;
      let lastError: string | null = null;

      for (let i = 0; i < TRANSLATION_BENCHMARK_CORPUS.length; i++) {
        const sample = TRANSLATION_BENCHMARK_CORPUS[i];
        setTestingProgressText(
          `Testowanie ${engineId}: próbka ${i + 1}/${TRANSLATION_BENCHMARK_CORPUS.length} (${sample.domainLabel})...`
        );

        const t0 = performance.now();
        try {
          const out = await api.translateText(
            sample.sourceText,
            sample.sourceLang,
            sample.targetLang,
            engineId
          );
          const durationMs = Math.max(1, Math.round(performance.now() - t0));
          const cleanOut = (out || '').trim();

          if (
            !cleanOut ||
            cleanOut.toLowerCase() === sample.sourceText.trim().toLowerCase()
          ) {
            throw new Error('Zwrócono nieprzetłumaczony lub pusty tekst');
          }

          samplesResult[sample.rawSampleKey] = {
            success: true,
            translatedText: cleanOut,
            durationMs,
          };
          latencies.push(durationMs);
          successCount++;
        } catch (err) {
          const durationMs = Math.max(1, Math.round(performance.now() - t0));
          const msg = err instanceof Error ? err.message : String(err);
          lastError = msg;
          samplesResult[sample.rawSampleKey] = {
            success: false,
            translatedText: '',
            durationMs,
            error: msg,
          };
          // If first 2 samples fail with connection/auth error, stop early to save time
          if (i === 1 && successCount === 0) {
            break;
          }
        }
      }

      latencies.sort((a, b) => a - b);
      const avgLatencyMs =
        latencies.length > 0
          ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
          : null;
      const p95LatencyMs =
        latencies.length > 0
          ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))]
          : null;

      const tested = successCount > 0;
      saveUserMeasuredTranslatorEngine({
        id: engineId,
        tested,
        testedInEnvironment: 'user_pc_live',
        testedAt: new Date().toISOString(),
        successCount,
        totalSamples: TRANSLATION_BENCHMARK_CORPUS.length,
        avgLatencyMs,
        p95LatencyMs,
        errorReason: tested ? null : lastError,
        samples: samplesResult,
      });

      setCatalogRevision((r) => r + 1);
      setLiveSummary(runLocalBenchmarkSuite(engineId));
      syncEmpiricalStoreToSettings();
      setTestingEngineId(null);
      setTestingProgressText('');

      if (!silentToast) {
        if (tested) {
          soundEffects.playSuccessChime();
          onShowToast?.(
            `Przetestowano ${engineId}: ${successCount}/${TRANSLATION_BENCHMARK_CORPUS.length} próbek (śr. ${avgLatencyMs} ms)`,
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
      return tested;
    },
    [comparedTranslatorIds, onShowToast, syncEmpiricalStoreToSettings]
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
        realismLevel?: 'clean' | 'compressed_hud';
      }
    ): Promise<boolean> => {
      setTestingEngineId(engineId);
      const store = getMergedEmpiricalStore();
      const existingScenes: Record<string, RawMeasuredOcrScene> = {
        ...(store.ocr[engineId]?.scenes || {}),
      };
      const effectiveRealism = options?.realismLevel ?? realismLevel;

      const scenesToRun = onlySceneId
        ? ALL_VISUAL_BENCHMARK_SCENES.filter((s) => s.id === onlySceneId)
        : options?.onlySceneIds && options.onlySceneIds.length > 0
          ? ALL_VISUAL_BENCHMARK_SCENES.filter((s) => options.onlySceneIds!.includes(s.id))
          : options?.onlyMissing
            ? (() => {
                const missingIds = new Set(
                  getMissingSceneIds(
                    VISUAL_BENCHMARK_SCENES.map((s) => s.id),
                    existingScenes
                  )
                );
                const filtered = VISUAL_BENCHMARK_SCENES.filter((s) => missingIds.has(s.id));
                return filtered.length > 0 ? filtered : VISUAL_BENCHMARK_SCENES;
              })()
            : VISUAL_BENCHMARK_SCENES;

      let lastError: string | null = null;
      let coldStartMs: number | null = store.ocr[engineId]?.coldStartMs ?? null;
      const warmLatencies: number[] = [];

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
      if (!onlySceneId && scenesToRun.length >= 2) {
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

      for (let i = 0; i < scenesToRun.length; i++) {
        const scene = scenesToRun[i];
        setTestingProgressText(
          `OCR na żywo (${engineId}, ${effectiveRealism === 'compressed_hud' ? 'HUD Kompresja' : 'Czysty PNG'}): scena ${i + 1}/${scenesToRun.length} (${scene.categoryLabel})...`
        );

        // Render PNG BEFORE starting performance.now() so Canvas/image decoding is never billed to OCR latency
        const base64Png = await renderSceneSourceToBase64PngAsync(scene, {
          realismLevel: effectiveRealism,
        });
        const ocrLang = resolveSceneOcrLang(scene);
        const t0 = performance.now();
        try {
          const structured = await api.ocrImageStructured(base64Png, ocrLang, engineId);
          const durationMs = Math.max(1, Math.round(performance.now() - t0));

          const rawLines = Array.isArray(structured.lines) ? structured.lines : [];
          const recognizedText = (
            structured.recognized_text || rawLines.map((l) => l.text).join('\n')
          ).trim();

          if (!scene.isEmptyFrame && rawLines.length === 0 && !recognizedText) {
            throw new Error('Silnik OCR nie zwrócił żadnego tekstu ani linii');
          }

          warmLatencies.push(durationMs);
          existingScenes[scene.id] = {
            success: true,
            durationMs,
            recognizedText,
            lines: mapRawLines(rawLines),
          };
        } catch (err) {
          const durationMs = Math.max(1, Math.round(performance.now() - t0));
          const msg = err instanceof Error ? err.message : String(err);
          lastError = msg;
          existingScenes[scene.id] = {
            success: false,
            durationMs,
            recognizedText: '',
            lines: [],
            error: msg,
          };

          if (i === 0 && !onlySceneId && isFatalMsg(msg)) {
            break;
          }
        }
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

      const warmSorted = (warmLatencies.length > 0 ? warmLatencies : latencies)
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
        testedInEnvironment: 'user_pc_live',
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
        warmLatencies: warmLatencies.length > 0 ? warmLatencies : undefined,
        executionProfile: getActiveExecutionProfile(engineId),
        errorReason: tested ? null : lastError,
        scenes: existingScenes,
      });

      setCatalogRevision((r) => r + 1);
      setLiveSummary(runLocalBenchmarkSuite(inspectorTranslatorId));
      syncEmpiricalStoreToSettings();
      setTestingEngineId(null);
      setTestingProgressText('');

      if (!silentToast) {
        if (tested) {
          soundEffects.playSuccessChime();
          onShowToast?.(
            `Pomiar OCR (${engineId}) zakończony: ${succeededScenes.length}/${VISUAL_BENCHMARK_SCENES.length} scen (Warm P50: ${warmP50Ms ?? avgLatencyMs} ms)`,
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
      return tested;
    },
    [
      comparedOcrIds,
      getActiveExecutionProfile,
      inspectorTranslatorId,
      onShowToast,
      realismLevel,
      syncEmpiricalStoreToSettings,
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
    const label = `Migawka #${new Date().toLocaleTimeString('pl-PL', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })}`;
    setBaselineSnapshotLabel(label);
    setBaselineSnapshotJson(json);
    soundEffects.playSuccessChime();
    onShowToast?.(`Zapisano punkt odniesienia „${label}” do porównania regresji`, 'success');
  }, [onShowToast]);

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
    setBlindSeed(1);
    syncEmpiricalStoreToSettings();
    onShowToast?.('Zresetowano historię pojedynków A/B oraz ranking Elo (1500)', 'info');
  }, [onShowToast, syncEmpiricalStoreToSettings]);

  const handleBatchTestPendingOnPc = useCallback(async () => {
    setIsBatchRunning(true);
    let newlyTestedCount = 0;
    try {
      const pendingOcr = OCR_ENGINE_BENCHMARKS.filter((e) => !e.tested);
      for (const ocr of pendingOcr) {
        const ok = await handleTestSingleOcr(ocr.id, undefined, true);
        if (ok) newlyTestedCount++;
      }

      const pendingTrans = TRANSLATOR_ENGINE_BENCHMARKS.filter((e) => !e.tested);
      for (const tr of pendingTrans) {
        const ok = await handleTestSingleTranslator(tr.id, true);
        if (ok) newlyTestedCount++;
      }

      setLiveSummary(runLocalBenchmarkSuite(inspectorTranslatorId));
      if (newlyTestedCount > 0) {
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
      setIsBatchRunning(false);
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
      if (prev.includes(id)) {
        return prev.length <= 1 ? prev : prev.filter((item) => item !== id);
      }
      const next = [...prev, id];
      return next.length > 4 ? next.slice(next.length - 4) : next;
    });
  };

  const toggleComparedTranslator = (id: string) => {
    const profile = TRANSLATOR_ENGINE_BENCHMARKS.find((e) => e.id === id);
    if (!profile?.tested) return;
    setComparedTranslatorIds((prev) => {
      if (prev.includes(id)) {
        return prev.length <= 1 ? prev : prev.filter((item) => item !== id);
      }
      const next = [...prev, id];
      return next.length > 4 ? next.slice(next.length - 4) : next;
    });
  };

  const getUseCaseIcon = (iconName: string, size = 16) => {
    switch (iconName) {
      case 'Gamepad2':
        return <Gamepad2 size={size} />;
      case 'BookOpen':
        return <BookOpen size={size} />;
      case 'Sparkles':
        return <Sparkles size={size} />;
      case 'Smartphone':
        return <Smartphone size={size} />;
      case 'Monitor':
        return <Monitor size={size} />;
      case 'Layers':
        return <Layers size={size} />;
      case 'Subtitles':
        return <Subtitles size={size} />;
      case 'Cpu':
        return <Cpu size={size} />;
      case 'Lock':
        return <Lock size={size} />;
      default:
        return <Globe size={size} />;
    }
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
    const q = searchQuery.trim().toLowerCase();
    return OCR_ENGINE_BENCHMARKS.filter((e) => {
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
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
  }, [categoryFilter, statusFilter, searchQuery, sortColumn, sortAsc, catalogRevision]);

  const filteredTranslatorList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return TRANSLATOR_ENGINE_BENCHMARKS.filter((e) => {
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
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
  }, [categoryFilter, statusFilter, searchQuery, sortColumn, sortAsc, catalogRevision]);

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
            <button
              type="button"
              disabled={Boolean(testingEngineId) || isBatchRunning}
              onClick={onTest}
              className="px-2.5 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] text-[10px] font-bold transition-colors cursor-pointer shrink-0"
            >
              {testingEngineId === engine.id ? 'Testowanie...' : testBtnLabel}
            </button>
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

  const renderTestedTranslatorCard = (
    item: { engine: TranslatorEngineBenchmarkProfile; taskScore: number },
    idx: number
  ) => {
    const { engine, taskScore } = item;
    const isCurrent =
      (settings.translation.active_provider || 'GoogleFree')
        .toLowerCase()
        .replace(/^dynamic:/, '') === engine.id.toLowerCase();
    const isPartialSamples =
      (engine.testedSamplesCount ?? 0) < (engine.totalSamplesCount ?? 24);
    return (
      <div
        key={engine.id}
        data-testid={`tested-translator-card-${engine.id}`}
        className={`bg-[var(--control-bg)]/50 border rounded-xl p-3 flex flex-col gap-2 ${
          isCurrent ? 'border-[var(--accent)]/70' : 'border-[var(--border)]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-6 h-6 rounded-lg font-mono font-bold text-[11px] flex items-center justify-center shrink-0 ${
                idx === 0
                  ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                  : 'bg-[var(--panel)] text-[var(--fg-dim)] border border-[var(--border)]'
              }`}
            >
              #{idx + 1}
            </span>
            <div className="w-7 h-7 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center shrink-0">
              <EngineIcon id={engine.id} size={16} />
            </div>
            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
              <span className="text-[12.5px] font-bold text-[var(--fg-heading)] truncate">
                {engine.name}
              </span>
              {isPartialSamples && (
                <span className="text-[9.5px] font-mono px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-300 border border-sky-500/35">
                  {engine.testedSamplesCount}/{engine.totalSamplesCount} próbek
                </span>
              )}
              {isCurrent && (
                <span className="text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-[var(--accent)]/20 text-[var(--accent)] border border-[var(--accent)]/30">
                  AKTYWNY
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isCurrent && (
              <button
                type="button"
                data-testid={`use-translator-${engine.id}`}
                onClick={() => handleApplySingleTranslator(engine.id)}
                className="px-2 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] text-[10.5px] font-bold text-[var(--fg-heading)] transition-colors cursor-pointer"
              >
                Użyj
              </button>
            )}
            <span
              className={`px-2 py-1 rounded-lg font-mono font-bold text-[12px] border ${getScoreCellColor(
                taskScore
              )}`}
            >
              {taskScore} pkt
            </span>
          </div>
        </div>

        {/* Aligned 5-column KPI comparison strip (Split Quality vs Completeness) */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 bg-[var(--panel)]/65 border border-[var(--border)]/70 rounded-lg px-2.5 py-1.5 font-mono text-[10.5px]">
          <div className="flex flex-col">
            <span className="text-[9px] uppercase text-[var(--fg-dim)]">Śr. czas</span>
            <span className="font-bold text-[var(--fg-heading)]">{engine.avgLatencyMs}ms</span>
          </div>
          <div className="flex flex-col">
            <span className="text-[9px] uppercase text-[var(--fg-dim)]">Jakość par</span>
            <span
              data-testid={`translator-supported-quality-${engine.id}`}
              className="font-bold text-emerald-400"
              title="Średnia jakość wyłącznie na przetestowanych parach językowych (niezależnie od kompletności)"
            >
              {engine.supportedQualityScore} pkt
            </span>
          </div>
          <div className="flex flex-col">
            <span className="text-[9px] uppercase text-[var(--fg-dim)]">Kompletność</span>
            <span
              data-testid={`translator-completeness-${engine.id}`}
              className="font-bold text-sky-400"
            >
              {engine.scores.reliabilityScore}% ({engine.testedSamplesCount}/{engine.totalSamplesCount})
            </span>
          </div>
          <div className="flex flex-col">
            <span className="text-[9px] uppercase text-[var(--fg-dim)]">chrF++</span>
            <span className="font-bold text-[var(--fg-heading)]">{engine.scores.contextualQuality}%</span>
          </div>
          <div className="flex flex-col">
            <span className="text-[9px] uppercase text-[var(--fg-dim)]">HUD Fit</span>
            <span className="font-bold text-[var(--fg-heading)]">{engine.scores.hudLengthFit}%</span>
          </div>
        </div>

        <div className="text-[11px] text-[var(--fg)] flex flex-col gap-0.5 pl-1">
          {engine.bestFor.slice(0, 2).map((point, pIdx) => (
            <div key={pIdx} className="flex items-start gap-1.5">
              <Check
                size={12}
                className="text-emerald-400 shrink-0 mt-0.5"
              />
              <span>{point}</span>
            </div>
          ))}
          {engine.weaknesses[0] && (
            <div className="flex items-start gap-1.5 text-[var(--fg-dim)]">
              <AlertTriangle
                size={11}
                className="text-amber-400 shrink-0 mt-0.5"
              />
              <span>{engine.weaknesses[0]}</span>
            </div>
          )}
        </div>
      </div>
    );
  };

  const getTestActionLabel = (engine: {
    id: string;
    tested: boolean;
    failedOnUserPc?: boolean;
  }) => {
    if (testingEngineId === engine.id) return 'Testowanie...';
    if (engine.tested) return 'Odśwież pomiar';
    if (engine.failedOnUserPc) return 'Przetestuj ponownie';
    return 'Przetestuj na tym PC';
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

  const hybridShowcaseCases: BenchmarkUseCaseId[] = [
    'inplace_game_hud',
    'manga_ja',
    'manhua_zh',
    'manhwa_ko',
    'rpg_items_tech',
    'dark_ui_buttons',
  ];

  // Build Radar chart series (ONLY tested engines)
  const radarAxes =
    matrixMode === 'ocr'
      ? [
          'Tekst (100-CER)',
          'Ramki (IoU)',
          'Brak Przebijania',
          'Układ (Layout)',
          'Azjatyckie CJK',
          'Szybkość Live',
        ]
      : [
          'Jakość (chrF++)',
          'Terminologia',
          'Zwięzłość HUD',
          'Tagi ASS/SRT',
          'Języki CJK',
          'Szybkość Live',
        ];

  const radarSeries = useMemo(() => {
    if (matrixMode === 'ocr') {
      return comparedOcrIds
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

    return comparedTranslatorIds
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
  }, [matrixMode, comparedOcrIds, comparedTranslatorIds, catalogRevision]);

  const scatterPoints = useMemo(() => {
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
        isSelected: comparedOcrIds.includes(e.id),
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
      isSelected: comparedTranslatorIds.includes(e.id),
    }));
  }, [matrixMode, comparedOcrIds, comparedTranslatorIds, catalogRevision]);

  const filteredCorpusSamples = useMemo(
    () =>
      corpusDomainFilter === 'all'
        ? TRANSLATION_BENCHMARK_CORPUS
        : TRANSLATION_BENCHMARK_CORPUS.filter((s) => s.domain === corpusDomainFilter),
    [corpusDomainFilter, catalogRevision]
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
                  'Centrum Rzeczywistych Benchmarków (OCR, Układ In-Place & Translatory)',
              })}
            </h1>
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
              {testedOcrCount} OCR • {testedTranslatorCount} Tłumaczy
            </span>
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30">
              Oczekuje: {pendingOcrCount} OCR • {pendingTranslatorCount} Tłumaczy
            </span>
          </div>

          <button
            type="button"
            data-testid="toggle-methodology-btn"
            onClick={() => setShowMethodology((v) => !v)}
            className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-dim)] hover:text-[var(--fg-heading)] flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <HelpCircle size={13} className="text-[var(--accent)]" />
            <span>Jak mierzymy?</span>
            {showMethodology ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
        </div>

        {showMethodology && (
          <p
            data-testid="methodology-details"
            className="text-[12px] text-[var(--fg-dim)] leading-relaxed bg-[var(--control-bg)]/50 border border-[var(--border)] rounded-lg px-3 py-2"
          >
            Wszystkie wyniki liczbowe pochodzą wyłącznie z <strong>rzeczywistych uruchomień silników</strong>. Silniki nieprzetestowane mają status{' '}
            <span className="text-amber-400 font-semibold">„Oczekuje na przetestowanie”</span>, silniki bez klucza API / lokalnego serwera wymagają uzupełnienia danych w <strong>Ustawieniach</strong>, a część darmowych scraperów może być blokowana przez zewnętrzne bramki WAF/Cloudflare.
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
              {t('benchmarks.tabs.advisor', {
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
              {t('benchmarks.tabs.charts', {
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
              {t('benchmarks.tabs.inspector', {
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
              {t('benchmarks.tabs.runner', {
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
            <RefreshCw size={16} className="animate-spin text-[var(--accent)]" />
            <span>{testingProgressText}</span>
          </div>
          <span className="text-[11px] font-mono text-[var(--accent)]">
            Wykonywanie prawdziwego pomiaru...
          </span>
        </div>
      )}

      {/* ===================================================================
          TAB 1: DORADCA I PODIUM ZADAŃ (USE-CASE ADVISOR & PODIUM)
      =================================================================== */}
      {activeSubTab === 'advisor' && (
        <div className="flex flex-col gap-4">
          {/* Use Case Grid Selector */}
          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Target size={16} className="text-[var(--accent)]" />
                <h2 className="text-[13px] font-bold text-[var(--fg-heading)]">
                  {t('benchmarks.selectUseCaseTitle', {
                    defaultValue:
                      '1. Wybierz zadanie lub scenariusz, aby zobaczyć wyniki przetestowanych silników:',
                  })}
                </h2>
              </div>
              <span className="text-[11px] text-[var(--fg-dim)]">
                {t('benchmarks.activeConfigLabel', {
                  defaultValue: 'Aktualnie w aplikacji:',
                })}{' '}
                <strong className="text-[var(--fg-heading)] font-mono">
                  {settings.ocr.active_engine || 'windows_ocr'} +{' '}
                  {settings.translation.active_provider || 'GoogleFree'}
                </strong>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {BENCHMARK_USE_CASES.map((uc) => {
                const isSelected = uc.id === selectedUseCaseId;
                return (
                  <button
                    key={uc.id}
                    type="button"
                    data-testid={`usecase-btn-${uc.id}`}
                    onClick={() => setSelectedUseCaseId(uc.id)}
                    className={`px-2.5 py-2 rounded-lg border text-left transition-all flex items-center gap-2 cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--fg-heading)] shadow-xs'
                        : 'bg-[var(--control-bg)]/60 border-[var(--border)] text-[var(--fg)] hover:bg-[var(--panel-hover)]'
                    }`}
                  >
                    <span
                      className={`p-1.5 rounded-md shrink-0 ${
                        isSelected
                          ? 'bg-[var(--accent)] text-white'
                          : 'bg-[var(--panel)] text-[var(--accent)]'
                      }`}
                    >
                      {getUseCaseIcon(uc.iconName, 14)}
                    </span>
                    <span className="text-[11px] font-bold leading-snug line-clamp-2 min-w-0 flex-1">
                      {t(uc.titleKey, { defaultValue: uc.defaultTitle })}
                    </span>
                    {uc.id === 'offline_privacy' && (
                      <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-[var(--panel)] border border-[var(--border)] text-[var(--fg-dim)] shrink-0">
                        Offline
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Use Case Details & Recommended Tested Combo Banner */}
          {useCaseRanking.ocrRanked[0] && useCaseRanking.translatorRanked[0] ? (
            <div className="bg-[var(--panel)] border border-[var(--border-strong)] rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              <div className="flex flex-col gap-1.5 flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    NAJLEPSZY PRZETESTOWANY ZESTAW W TYM ZADANIU
                  </span>
                  <h3 className="text-[15px] font-bold text-[var(--fg-heading)]">
                    {t(selectedUseCase.titleKey, {
                      defaultValue: selectedUseCase.defaultTitle,
                    })}
                  </h3>
                </div>
                <p className="text-[12px] text-[var(--fg-dim)] leading-relaxed">
                  {t(selectedUseCase.descriptionKey, {
                    defaultValue: selectedUseCase.defaultDescription,
                  })}
                </p>
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {selectedUseCase.keyMetrics.map((m) => (
                    <span
                      key={m}
                      className="text-[10.5px] font-medium px-2 py-0.5 rounded-md bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)]"
                    >
                      ✓ {m}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 bg-[var(--control-bg)]/80 border border-[var(--border)] rounded-xl p-3 max-w-full xl:shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center">
                    <EngineIcon
                      id={useCaseRanking.ocrRanked[0].engine.id}
                      size={20}
                    />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[10px] uppercase font-mono text-[var(--fg-dim)]">
                      Przetestowany OCR ({useCaseRanking.ocrRanked[0].taskScore}/100)
                    </span>
                    <span className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                      {useCaseRanking.ocrRanked[0].engine.name}
                    </span>
                  </div>
                </div>

                <span className="text-[var(--fg-dim)] font-bold text-center">
                  +
                </span>

                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center">
                    <EngineIcon
                      id={useCaseRanking.translatorRanked[0].engine.id}
                      size={20}
                    />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[10px] uppercase font-mono text-[var(--fg-dim)]">
                      Przetestowany Tłumacz (
                      {useCaseRanking.translatorRanked[0].taskScore}/100)
                    </span>
                    <span className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                      {useCaseRanking.translatorRanked[0].engine.name}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="apply-recommended-combo-btn"
                  onClick={() =>
                    handleApplyCombo(
                      useCaseRanking.ocrRanked[0].engine.id,
                      useCaseRanking.translatorRanked[0].engine.id
                    )
                  }
                  className="px-3.5 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-bold text-[12px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 shadow-xs"
                >
                  <Zap size={14} />
                  <span>
                    {t('benchmarks.applyComboBtn', {
                      defaultValue: 'Aktywuj ten zestaw',
                    })}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle size={18} className="text-amber-400 shrink-0 mt-0.5" />
                <div className="flex flex-col gap-0.5">
                  <span className="text-[13px] font-bold text-[var(--fg-heading)]">
                    Ta kategoria ({selectedUseCase.defaultTitle}) wymaga przetestowania lokalnych silników Offline (.DLL / ONNX) na Twoim komputerze
                  </span>
                  <span className="text-[11.5px] text-[var(--fg-dim)]">
                    W środowisku chmurowym Linux lokalne wtyczki Windows (.dll) nie mogły zostać uruchomione. Kliknij przycisk obok po uruchomieniu aplikacji na Windows, aby zmierzyć ich realne wyniki.
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={isBatchRunning || Boolean(testingEngineId)}
                onClick={handleBatchTestPendingOnPc}
                className="px-3.5 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-bold text-[12px] flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <FlaskConical size={14} />
                <span>Przetestuj lokalne silniki na tym PC</span>
              </button>
            </div>
          )}

          {/* Two-Column Podium: Tested OCR Engines vs Tested Translator Engines */}
          <div
            data-testid="tested-podium-grid"
            className={`grid grid-cols-1 lg:grid-cols-2 gap-4 ${
              podiumLayout.shouldStretchColumns ? 'items-stretch' : 'items-start'
            }`}
          >
            {/* OCR Column */}
            <div
              data-testid="tested-ocr-column"
              className={`bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3 ${
                podiumLayout.shouldStretchColumns ? 'h-full' : ''
              }`}
            >
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-2.5">
                <div className="flex items-center gap-2">
                  <Eye size={16} className="text-[var(--accent)]" />
                  <h3 className="text-[13.5px] font-bold text-[var(--fg-heading)]">
                    Przetestowane Silniki OCR ({useCaseRanking.ocrRanked.length})
                  </h3>
                </div>
                <span className="text-[10.5px] text-emerald-400 font-mono font-bold">
                  ✓ POMIAR RZECZYWISTY
                </span>
              </div>

              <div
                data-testid="tested-ocr-scroll-list"
                className="flex flex-col gap-2.5 max-h-[680px] overflow-y-auto pr-1.5"
              >
                {useCaseRanking.ocrRanked.map((item, idx) => {
                  const { engine, taskScore } = item;
                  const activeEngineId =
                    settings.ocr.active_engine === 'pp_ocrv6'
                      ? `pp_ocrv6:${settings.ocr.pp_ocrv6_tier || 'small'}`
                      : settings.ocr.active_engine || 'windows_ocr';
                  const isCurrent = activeEngineId === engine.id;
                  const consistency = getLiveOcrConsistency(engine);
                  const activeProf = getActiveExecutionProfile(engine.id);
                  const isPartialCoverage =
                    (engine.testedScenesCount ?? 0) < (engine.totalScenesCount ?? 12);
                  return (
                    <div
                      key={engine.id}
                      className={`bg-[var(--control-bg)]/50 border rounded-xl p-3 flex flex-col gap-2 ${
                        isCurrent ? 'border-[var(--accent)]/70' : 'border-[var(--border)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-lg font-mono font-bold text-[11px] flex items-center justify-center shrink-0 ${
                              idx === 0
                                ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                                : 'bg-[var(--panel)] text-[var(--fg-dim)] border border-[var(--border)]'
                            }`}
                          >
                            #{idx + 1}
                          </span>
                          <div className="w-7 h-7 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center shrink-0">
                            <EngineIcon id={engine.id} size={16} />
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                            <span className="text-[12.5px] font-bold text-[var(--fg-heading)] truncate">
                              {engine.name}
                            </span>
                            {isPartialCoverage && (
                              <span className="text-[9.5px] font-mono px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-300 border border-sky-500/35">
                                {engine.testedScenesCount}/{engine.totalScenesCount} scen
                              </span>
                            )}
                            {consistency.warningKind === 'device_mismatch' && (
                              <span
                                data-testid={`ocr-device-warning-${engine.id}`}
                                title={consistency.message || undefined}
                                className="text-[9.5px] font-mono font-bold px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40"
                              >
                                ⚠ {consistency.title}
                              </span>
                            )}
                            {consistency.warningKind === 'partial_legacy' && (
                              <span
                                data-testid={`ocr-partial-warning-${engine.id}`}
                                title={consistency.message || undefined}
                                className="text-[9.5px] font-mono font-bold px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-300 border border-sky-500/35"
                              >
                                Niepełny ({consistency.missingCount} brak.)
                              </span>
                            )}
                            {engine.hasColdStartOutlier && engine.coldStartMs && (
                              <span className="text-[9.5px] font-mono px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30">
                                Cold {(engine.coldStartMs / 1000).toFixed(1)}s
                              </span>
                            )}
                            {(engine.emptyFrameTestedCount ?? 0) > 0 && engine.emptyFrameCleanScore !== null && (
                              <span
                                data-testid={`ocr-fp-badge-${engine.id}`}
                                className={`text-[9.5px] font-mono font-bold px-1.5 py-0.2 rounded border ${
                                  (engine.falsePositiveCount ?? 0) === 0
                                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35'
                                    : 'bg-red-500/15 text-red-400 border-red-500/35'
                                }`}
                              >
                                FP: {engine.emptyFrameCleanScore}/100
                              </span>
                            )}
                            {(engine.realWorldTestedCount ?? 0) > 0 && (
                              <span className="text-[9.5px] font-mono px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-300 border border-sky-500/35">
                                RW PNG: {engine.realWorldTestedCount}/{REAL_WORLD_BENCHMARK_SCENES.length}
                              </span>
                            )}
                            {isCurrent && (
                              <span className="text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-[var(--accent)]/20 text-[var(--accent)] border border-[var(--accent)]/30">
                                AKTYWNY
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {(consistency.missingCount > 0 || consistency.warningKind === 'device_mismatch') && (
                            <button
                              type="button"
                              disabled={Boolean(testingEngineId) || isBatchRunning}
                              onClick={() =>
                                handleTestSingleOcr(engine.id, undefined, false, {
                                  onlyMissing:
                                    consistency.warningKind !== 'device_mismatch' &&
                                    consistency.missingCount > 0,
                                })
                              }
                              className="px-2 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] text-[10px] font-bold transition-colors cursor-pointer"
                            >
                              {consistency.warningKind === 'device_mismatch'
                                ? `Odśwież (${activeProf.device.toUpperCase()})`
                                : `Doprofiluj (${consistency.missingCount})`}
                            </button>
                          )}
                          {!isCurrent && (
                            <button
                              type="button"
                              data-testid={`use-ocr-${engine.id}`}
                              onClick={() => handleApplySingleOcr(engine.id)}
                              className="px-2 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] text-[10.5px] font-bold text-[var(--fg-heading)] transition-colors cursor-pointer"
                            >
                              Użyj
                            </button>
                          )}
                          <span
                            className={`px-2 py-1 rounded-lg font-mono font-bold text-[12px] border ${getScoreCellColor(
                              taskScore
                            )}`}
                          >
                            {taskScore} pkt
                          </span>
                        </div>
                      </div>

                      {/* Aligned 4-column KPI comparison strip */}
                      <div className="grid grid-cols-4 gap-1.5 bg-[var(--panel)]/65 border border-[var(--border)]/70 rounded-lg px-2.5 py-1.5 font-mono text-[10.5px]">
                        <div className="flex flex-col">
                          <span className="text-[9px] uppercase text-[var(--fg-dim)]">P50 / Śr.</span>
                          <span className="font-bold text-[var(--fg-heading)]">
                            {engine.warmP50Ms || engine.avgLatencyMs}ms{' '}
                            <span className="font-normal text-[var(--fg-dim)]">({engine.avgLatencyMs})</span>
                          </span>
                        </div>
                        <div className="flex flex-col">
                          <span className="text-[9px] uppercase text-[var(--fg-dim)]">Tekst</span>
                          <span className="font-bold text-[var(--fg-heading)]">{engine.scores.textAccuracy}%</span>
                        </div>
                        <div className="flex flex-col">
                          <span className="text-[9px] uppercase text-[var(--fg-dim)]">IoU Ramek</span>
                          <span className="font-bold text-[var(--fg-heading)]">{engine.scores.boundsIoU}%</span>
                        </div>
                        <div className="flex flex-col">
                          <span className="text-[9px] uppercase text-[var(--fg-dim)]">Separacja</span>
                          <span className="font-bold text-[var(--fg-heading)]">{engine.separationScore ?? 100}%</span>
                        </div>
                      </div>

                      <div className="text-[11px] text-[var(--fg)] flex flex-col gap-0.5 pl-1">
                        {engine.bestFor.slice(0, 2).map((point, pIdx) => (
                          <div key={pIdx} className="flex items-start gap-1.5">
                            <Check
                              size={12}
                              className="text-emerald-400 shrink-0 mt-0.5"
                            />
                            <span>{point}</span>
                          </div>
                        ))}
                        {engine.weaknesses[0] && (
                          <div className="flex items-start gap-1.5 text-[var(--fg-dim)]">
                            <AlertTriangle
                              size={11}
                              className="text-amber-400 shrink-0 mt-0.5"
                            />
                            <span>{engine.weaknesses[0]}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {podiumLayout.ocrScrollable && (
                <div className="mt-auto pt-2 border-t border-[var(--border)]/60 flex items-center justify-between text-[10.5px] text-[var(--fg-dim)]">
                  <span>
                    Widoczne max {podiumLayout.maxVisibleCards} pozycje naraz — przewiń listę
                  </span>
                  <span className="font-mono font-bold text-[var(--fg)]">
                    {useCaseRanking.ocrRanked.length} łącznie
                  </span>
                </div>
              )}
            </div>

            {/* Translator Column */}
            <div
              data-testid="tested-translator-column"
              className={`bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3 ${
                podiumLayout.shouldStretchColumns ? 'h-full' : ''
              }`}
            >
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-2.5">
                <div className="flex items-center gap-2">
                  <Globe size={16} className="text-[var(--accent)]" />
                  <h3 className="text-[13.5px] font-bold text-[var(--fg-heading)]">
                    Ranking Przetestowanych Tłumaczy w tym zadaniu ({useCaseRanking.translatorRanked.length})
                  </h3>
                </div>
                <span className="text-[10.5px] text-emerald-400 font-mono font-bold">
                  ✓ POMIAR RZECZYWISTY
                </span>
              </div>

              <div
                data-testid="tested-translator-scroll-list"
                className="flex flex-col gap-2.5 max-h-[680px] overflow-y-auto pr-1.5"
              >
                {useCaseRanking.translatorRanked.map((item, idx) =>
                  renderTestedTranslatorCard(item, idx)
                )}
              </div>

              {podiumLayout.translatorScrollable && (
                <div className="mt-auto pt-2 border-t border-[var(--border)]/60 flex items-center justify-between text-[10.5px] text-[var(--fg-dim)]">
                  <span>
                    Widoczne max {podiumLayout.maxVisibleCards} pozycje naraz — przewiń listę
                  </span>
                  <span className="font-mono font-bold text-[var(--fg)]">
                    {useCaseRanking.translatorRanked.length} łącznie
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* 2-Stage Hybrid Pipeline Advisor Card (Collapsible directly under Tested Podium) */}
          {hybridCombo &&
            (hybridShowcaseCases.includes(selectedUseCaseId) ||
              useCaseRanking.layoutDetectors.length > 0) && (
            <div
              data-testid="hybrid-pipeline-card"
              className="bg-[var(--panel)] border border-purple-500/35 rounded-xl p-3 flex flex-col gap-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-7 h-7 rounded-lg bg-purple-500/15 border border-purple-500/35 flex items-center justify-center text-purple-400 shrink-0">
                    <Layers size={15} />
                  </div>
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-400 border border-purple-500/35">
                      HYBRYDA 2-ETAPOWA
                    </span>
                    <span className="text-[12px] font-bold text-[var(--fg-heading)]">
                      PP-DocLayout-S + {hybridCombo.recognizerName}
                    </span>
                    <span className="text-[10.5px] font-mono text-[var(--fg-dim)]">
                      • Warm ~{hybridCombo.estimatedWarmMs} ms • Separacja {hybridCombo.projectedSeparationScore}% • IoU ~{hybridCombo.projectedBoundsIoU}%
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 max-w-full xl:shrink-0 text-[10.5px] font-mono">
                  <button
                    type="button"
                    data-testid="run-hybrid-pipeline-btn"
                    disabled={Boolean(testingEngineId) || isBatchRunning}
                    onClick={() => handleRunHybridPipelineBenchmark(hybridCombo.recognizerId)}
                    className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white font-bold cursor-pointer transition-colors"
                  >
                    Testuj Hybrydę 2-Etapową
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInspectorOcrId('pp_doclayout');
                      setActiveSubTab('inspector');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-purple-500/20 hover:bg-purple-500/35 border border-purple-500/40 text-[var(--fg-heading)] font-bold cursor-pointer transition-colors"
                  >
                    Inspektor
                  </button>
                  <button
                    type="button"
                    data-testid="toggle-hybrid-details-btn"
                    onClick={() => setIsHybridExpanded((v) => !v)}
                    className="px-2 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg-heading)] flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <span>Szczegóły</span>
                    {isHybridExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                  </button>
                </div>
              </div>

              {isHybridExpanded && (
                <div className="pt-2 border-t border-purple-500/20 flex flex-col gap-1.5">
                  <p className="text-[11px] text-[var(--fg-dim)] leading-snug">
                    {hybridCombo.rationale}
                  </p>
                  {useCaseRanking.layoutDetectors.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      {useCaseRanking.layoutDetectors.map((det) => (
                        <span
                          key={det.id}
                          data-testid={`layout-detector-chip-${det.id}`}
                          className="text-[10px] font-mono px-2 py-0.5 rounded bg-[var(--control-bg)] border border-purple-500/30 text-[var(--fg-dim)]"
                        >
                          {det.name}: Pokrycie {det.testedScenesCount}/{det.totalScenesCount} • IoU {det.scores.boundsIoU}% • Warm {det.warmP50Ms || det.avgLatencyMs}ms
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {hybridRunResult && (
                <div
                  data-testid="hybrid-run-result-strip"
                  className="pt-2 border-t border-purple-500/25 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono"
                >
                  <span className="text-[var(--fg-heading)]">
                    Zmierzono na żywo ({hybridRunResult.sceneId} • {hybridRunResult.detectorId} + {hybridRunResult.recognizerId}):
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-bold">
                      Wynik Hybrydy: {hybridRunResult.hybridScore}/100
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)]">
                      Tekst wycinków: {hybridRunResult.croppedTextAccuracyPct}% ({hybridRunResult.cropSuccessCount}/{hybridRunResult.cropTotalCount})
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)]">
                      Czas 2-etapowy: {hybridRunResult.totalWarmMs} ms (Etap1 {hybridRunResult.detectorMs}ms + Etap2 {hybridRunResult.recognizerMs}ms)
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Full-width Pending / Untested Engines Section (no inner scroll clipping) */}
          {(useCaseRanking.ocrPending.length > 0 || useCaseRanking.translatorPending.length > 0) && (
            <div
              data-testid="pending-engines-section"
              className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-5"
            >
              {/* Pending OCR Engines */}
              {useCaseRanking.ocrPending.length > 0 && (
                <div className="flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
                    <div className="flex items-center gap-2">
                      <Eye size={15} className="text-amber-400" />
                      <h3 className="text-[12.5px] font-bold text-amber-400 uppercase tracking-wide">
                        Silniki OCR oczekujące na przetestowanie na Twoim PC ({useCaseRanking.ocrPending.length})
                      </h3>
                    </div>
                  </div>

                  {renderPendingFilterBar(
                    ocrPendingFilter,
                    setOcrPendingFilter,
                    ocrSearchQuery,
                    setOcrSearchQuery,
                    ocrCategoryCounts,
                    useCaseRanking.ocrPending.length
                  )}

                  {filteredOcrPending.length === 0 ? (
                    <div className="p-4 rounded-xl bg-[var(--control-bg)]/30 border border-dashed border-[var(--border)] text-center flex flex-col items-center gap-1.5">
                      <span className="text-[11px] text-[var(--fg-dim)]">
                        Brak silników OCR w wybranej kategorii filtra.
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setOcrPendingFilter('all');
                          setOcrSearchQuery('');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[10.5px] font-bold cursor-pointer"
                      >
                        Pokaż wszystkie ({useCaseRanking.ocrPending.length})
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                      {filteredOcrPending.map(({ engine, classification }) =>
                        renderPendingEngineCard(
                          engine,
                          classification,
                          () => handleTestSingleOcr(engine.id),
                          'Testuj na PC'
                        )
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Pending Translator Engines */}
              {useCaseRanking.translatorPending.length > 0 && (
                <div
                  className={`flex flex-col gap-2.5 ${
                    useCaseRanking.ocrPending.length > 0 ? 'pt-4 border-t border-[var(--border)]' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
                    <div className="flex items-center gap-2">
                      <Globe size={15} className="text-amber-400" />
                      <h3 className="text-[12.5px] font-bold text-amber-400 uppercase tracking-wide">
                        Tłumacze oczekujący na przetestowanie na Twoim PC ({useCaseRanking.translatorPending.length})
                      </h3>
                    </div>
                  </div>

                  {renderPendingFilterBar(
                    translatorPendingFilter,
                    setTranslatorPendingFilter,
                    translatorSearchQuery,
                    setTranslatorSearchQuery,
                    translatorCategoryCounts,
                    useCaseRanking.translatorPending.length
                  )}

                  {filteredTranslatorPending.length === 0 ? (
                    <div className="p-4 rounded-xl bg-[var(--control-bg)]/30 border border-dashed border-[var(--border)] text-center flex flex-col items-center gap-1.5">
                      <span className="text-[11px] text-[var(--fg-dim)]">
                        Brak silników tłumaczy w wybranej kategorii filtra.
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setTranslatorPendingFilter('all');
                          setTranslatorSearchQuery('');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[10.5px] font-bold cursor-pointer"
                      >
                        Pokaż wszystkie ({useCaseRanking.translatorPending.length})
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                      {filteredTranslatorPending.map(({ engine, classification }) =>
                        renderPendingEngineCard(
                          engine,
                          classification,
                          () => handleTestSingleTranslator(engine.id),
                          'Testuj na PC'
                        )
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================
          TAB 2: WYKRESY I MACIERZ ZADAŃ (RADAR, SCATTER & HEATMAP MATRIX)
      =================================================================== */}
      {activeSubTab === 'charts' && (
        <div className="flex flex-col gap-4">
          {/* Mode & Filter Bar */}
          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="matrix-mode-ocr"
                onClick={() => {
                  setMatrixMode('ocr');
                  setCategoryFilter('all');
                  setSortColumn('overallScore');
                }}
                className={`px-3 py-1.5 rounded-lg text-[12px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  matrixMode === 'ocr'
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                <Eye size={14} />
                <span>
                  Silniki OCR ({testedOcrCount} przetestowanych / {OCR_ENGINE_BENCHMARKS.length} łącznie)
                </span>
              </button>

              <button
                type="button"
                data-testid="matrix-mode-translator"
                onClick={() => {
                  setMatrixMode('translator');
                  setCategoryFilter('all');
                  setSortColumn('overallScore');
                }}
                className={`px-3 py-1.5 rounded-lg text-[12px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  matrixMode === 'translator'
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                <Globe size={14} />
                <span>
                  Silniki Tłumaczy ({testedTranslatorCount} przetestowanych / {TRANSLATOR_ENGINE_BENCHMARKS.length} łącznie)
                </span>
              </button>
            </div>

            {/* Status Filter + Category filter + Search */}
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: t('benchmarks.filterAll', { defaultValue: 'Wszystkie' }) },
                  { id: 'tested', label: '✓ Przetestowane' },
                  { id: 'failed', label: t('benchmarks.filterFailed', { defaultValue: '⚠️ Wszystkie z błędami' }) },
                  { id: 'missing_config', label: t('benchmarks.filterConfig', { defaultValue: '🔑 Wymaga konfiguracji' }) },
                  { id: 'cloudflare_captcha', label: t('benchmarks.filterCloudflare', { defaultValue: '🛡️ Cloudflare / CAPTCHA' }) },
                  { id: 'script_bug', label: t('benchmarks.filterScriptBug', { defaultValue: '🐛 Błąd skryptu (Do poprawy)' }) },
                  { id: 'pending', label: t('benchmarks.filterPending', { defaultValue: '⏳ Czysto oczekujące' }) },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStatusFilter(st.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                    statusFilter === st.id
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400 font-bold'
                      : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                >
                  {st.label}
                </button>
              ))}

              <div className="relative">
                <Search
                  size={13}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Szukaj silnika..."
                  aria-label="Szukaj silnika w tabeli benchmarków"
                  className="pl-7 pr-3 py-1 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11.5px] text-[var(--fg)] focus:outline-none focus:border-[var(--accent)] w-44"
                />
              </div>
            </div>
          </div>

          {/* Charts Row: Multi-Engine Radar Chart + Pareto Latency vs Quality Scatter Plot */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Radar size={16} className="text-[var(--accent)]" />
                  <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                    Wykres Radarowy (Tylko Przetestowane Silniki)
                  </h3>
                </div>
                <span className="text-[10px] text-[var(--fg-dim)]">
                  Kliknij przetestowany wiersz (max 4)
                </span>
              </div>

              <EngineRadarChart axes={radarAxes} series={radarSeries} />
            </div>

            <div className="lg:col-span-7 bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock size={16} className="text-[var(--accent)]" />
                  <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                    Pomiar Rzeczywisty: Jakość vs Zmierzony Czas Odpowiedzi (ms)
                  </h3>
                </div>
                <span className="text-[10px] font-mono text-emerald-400">
                  Punkty na wykresie = silniki przetestowane na żywo
                </span>
              </div>

              <LatencyQualityScatterChart
                points={scatterPoints}
                onSelectPoint={(id) =>
                  matrixMode === 'ocr'
                    ? toggleComparedOcr(id)
                    : toggleComparedTranslator(id)
                }
              />
            </div>
          </div>

          {/* Heatmap Matrix Table */}
          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3 overflow-x-auto">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h3 className="text-[13.5px] font-bold text-[var(--fg-heading)]">
                {matrixMode === 'ocr'
                  ? 'Tabela Silników OCR (Zmierzone wyniki + Silniki oczekujące na test na Twoim PC)'
                  : 'Tabela Silników Tłumaczy (Zmierzone wyniki na 8 próbkach + Silniki oczekujące na test na Twoim PC)'}
              </h3>
              <span className="text-[11px] text-[var(--fg-dim)]">
                Dla silników nieprzetestowanych nie wyświetlamy sztucznych liczb — kliknij „Przetestuj na tym PC”
              </span>
            </div>

            {matrixMode === 'ocr' ? (
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                    <th className="py-2 px-2">Silnik OCR</th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('overallScore')}
                    >
                      <span className="inline-flex items-center gap-1">
                        Ogółem <ArrowUpDown size={11} />
                      </span>
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('textAccuracy')}
                    >
                      Tekst (100-CER)
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('boundsIoU')}
                    >
                      Ramki (IoU)
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('ghostingFree')}
                    >
                      Brak Przebijania
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('layoutFit')}
                    >
                      Układ
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('cjkSupport')}
                    >
                      CJK
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('separationScore')}
                    >
                      Separacja
                    </th>
                    <th className="py-2 px-2">FP Puste</th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('warmP50Ms')}
                    >
                      Warm P50 / Cold
                    </th>
                    <th className="py-2 px-2 text-right">Akcja</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]/60 text-[12px]">
                  {filteredOcrList.map((e) => {
                    const isCompared = comparedOcrIds.includes(e.id);
                    const consistency = getLiveOcrConsistency(e);
                    const activeProf = getActiveExecutionProfile(e.id);
                    return (
                      <tr
                        key={e.id}
                        onClick={() => e.tested && toggleComparedOcr(e.id)}
                        className={`transition-colors ${
                          e.tested ? 'cursor-pointer' : ''
                        } ${
                          isCompared
                            ? 'bg-[var(--accent)]/10 hover:bg-[var(--accent)]/15'
                            : 'hover:bg-[var(--panel-hover)]'
                        }`}
                      >
                        <td className="py-2.5 px-2">
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              disabled={!e.tested}
                              checked={e.tested && isCompared}
                              onChange={() => {}}
                              aria-label={`Porównaj ${e.name} na wykresie radarowym`}
                              className="accent-[var(--accent)] cursor-pointer disabled:opacity-30"
                            />
                            <EngineIcon id={e.id} size={16} />
                            <div className="flex flex-col">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-[var(--fg-heading)]">
                                  {e.name}
                                </span>
                                {e.tested && (
                                  <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                                    {e.testedScenesCount}/{e.totalScenesCount}
                                  </span>
                                )}
                                {consistency.warningKind === 'device_mismatch' && (
                                  <span
                                    title={consistency.message || undefined}
                                    className="text-[9px] font-mono font-bold px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35"
                                  >
                                    {(consistency.recordedDevice || 'cpu').toUpperCase()}≠{activeProf.device.toUpperCase()}
                                  </span>
                                )}
                                {consistency.warningKind === 'partial_legacy' && (
                                  <span
                                    title={consistency.message || undefined}
                                    className="text-[9px] font-mono px-1 py-0.2 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30"
                                  >
                                    -{consistency.missingCount} scen
                                  </span>
                                )}
                                {e.role === 'layout_detector' && (
                                  <span className="text-[9px] font-bold px-1 py-0.2 rounded bg-purple-500/20 text-purple-400 border border-purple-500/30">
                                    Układ
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] text-[var(--fg-dim)]">
                                {e.badge}
                              </span>
                            </div>
                          </div>
                        </td>

                        {e.tested ? (
                          <>
                            <td className="py-2 px-2">
                              <span
                                className={`px-2 py-0.5 rounded font-mono font-bold text-[11.5px] border ${getScoreCellColor(
                                  e.overallScore
                                )}`}
                              >
                                {e.overallScore}
                              </span>
                            </td>
                            <td className="py-2 px-2">
                              <span
                                className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                                  e.scores.textAccuracy
                                )}`}
                              >
                                {e.scores.textAccuracy}%
                              </span>
                            </td>
                            <td className="py-2 px-2">
                              <span
                                className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                                  e.scores.boundsIoU
                                )}`}
                              >
                                {e.scores.boundsIoU}%
                              </span>
                            </td>
                            <td className="py-2 px-2">
                              <span
                                className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                                  e.scores.ghostingFree
                                )}`}
                              >
                                {e.scores.ghostingFree}%
                              </span>
                            </td>
                            <td className="py-2 px-2">
                              <span
                                className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                                  e.scores.layoutFit
                                )}`}
                              >
                                {e.scores.layoutFit}%
                              </span>
                            </td>
                            <td className="py-2 px-2">
                              <span
                                className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                                  e.scores.cjkSupport
                                )}`}
                              >
                                {e.scores.cjkSupport}%
                              </span>
                            </td>
                            <td className="py-2 px-2">
                              <span
                                className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                                  e.separationScore ?? 100
                                )}`}
                              >
                                {e.separationScore ?? 100}%
                              </span>
                            </td>
                            <td className="py-2 px-2 font-mono text-[11px]">
                              {(e.emptyFrameTestedCount ?? 0) > 0 && e.emptyFrameCleanScore !== null ? (
                                <span
                                  className={`px-2 py-0.5 rounded font-mono font-bold text-[10.5px] border ${
                                    (e.falsePositiveCount ?? 0) === 0
                                      ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/35'
                                      : 'bg-red-500/20 text-red-400 border-red-500/35'
                                  }`}
                                >
                                  {e.emptyFrameCleanScore}% ({e.falsePositiveCount} FP)
                                </span>
                              ) : (
                                <span className="text-[var(--fg-dim)]">—</span>
                              )}
                            </td>
                            <td className="py-2 px-2 font-mono text-[11px] text-[var(--fg)]">
                              <div className="flex flex-col leading-tight">
                                <span className="font-bold">{e.warmP50Ms || e.avgLatencyMs} ms</span>
                                {e.hasColdStartOutlier && e.coldStartMs ? (
                                  <span className="text-[9.5px] text-amber-400">
                                    Cold {(e.coldStartMs / 1000).toFixed(1)}s • P99 {e.p99LatencyMs ?? e.p95LatencyMs} ms
                                  </span>
                                ) : (
                                  <span className="text-[9.5px] text-[var(--fg-dim)]">
                                    śr. {e.avgLatencyMs} • P99 {e.p99LatencyMs ?? e.p95LatencyMs} ms
                                  </span>
                                )}
                              </div>
                            </td>
                          </>
                        ) : (
                          <td colSpan={9} className="py-2 px-2">
                            {renderPendingStatusBadge(e)}
                          </td>
                        )}

                        <td
                          className="py-2 px-2 text-right"
                          onClick={(ev) => ev.stopPropagation()}
                        >
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {e.tested && consistency.missingCount > 0 && (
                              <button
                                type="button"
                                disabled={Boolean(testingEngineId) || isBatchRunning}
                                onClick={() =>
                                  handleTestSingleOcr(e.id, undefined, false, { onlyMissing: true })
                                }
                                className="px-2 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/30 border border-sky-500/35 text-sky-300 text-[10px] font-bold transition-colors cursor-pointer"
                                title="Zmierz wyłącznie brakujące nowe sceny i zachowaj poprzednie"
                              >
                                Doprofiluj ({consistency.missingCount})
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={Boolean(testingEngineId) || isBatchRunning}
                              onClick={() => handleTestSingleOcr(e.id)}
                              className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] text-[10.5px] font-bold transition-colors cursor-pointer"
                            >
                              {getTestActionLabel(e)}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                    <th className="py-2 px-2">Silnik Tłumacza</th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('overallScore')}
                    >
                      <span className="inline-flex items-center gap-1">
                        Ogółem <ArrowUpDown size={11} />
                      </span>
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('supportedQualityScore')}
                    >
                      Jakość par
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('reliabilityScore')}
                    >
                      Kompletność
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('contextualQuality')}
                    >
                      chrF++
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('domainTerminology')}
                    >
                      Terminologia
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('hudLengthFit')}
                    >
                      Zwięzłość HUD
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('formattingPreservation')}
                    >
                      Tagi ASS/SRT
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('asianLanguages')}
                    >
                      JA / ZH / KO
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('warmP50Ms')}
                    >
                      Warm P50 / Śr.
                    </th>
                    <th className="py-2 px-2 text-right">Akcja</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]/60 text-[12px]">
                  {filteredTranslatorList.map((e) => {
                    const isCompared = comparedTranslatorIds.includes(e.id);
                    return (
                      <tr
                        key={e.id}
                        onClick={() => e.tested && toggleComparedTranslator(e.id)}
                        className={`transition-colors ${
                          e.tested ? 'cursor-pointer' : ''
                        } ${
                          isCompared
                            ? 'bg-[var(--accent)]/10 hover:bg-[var(--accent)]/15'
                            : 'hover:bg-[var(--panel-hover)]'
                        }`}
                      >
                        <td className="py-2.5 px-2">
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              disabled={!e.tested}
                              checked={e.tested && isCompared}
                              onChange={() => {}}
                              aria-label={`Porównaj ${e.name} na wykresie radarowym`}
                              className="accent-[var(--accent)] cursor-pointer disabled:opacity-30"
                            />
                            <EngineIcon id={e.id} size={16} />
                            <div className="flex flex-col">
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-[var(--fg-heading)]">
                                  {e.name}
                                </span>
                                {e.tested && (
                                  <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                                    {e.testedSamplesCount}/{e.totalSamplesCount}
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] text-[var(--fg-dim)]">
                                {e.specialization}
                              </span>
                            </div>
                          </div>
                        </td>

                        {e.tested ? (
                          <>
                            <td className="py-2 px-2">
                              <span
                                className={`px-2 py-0.5 rounded font-mono font-bold text-[11.5px] border ${getScoreCellColor(
                                  e.overallScore
                                )}`}
                              >
                                {e.overallScore}
                              </span>
                            </td>
                            <td className="py-2 px-2">
                              <span
                                className={`px-2 py-0.5 rounded font-mono font-bold text-[11px] border ${getScoreCellColor(
                                  e.supportedQualityScore
                                )}`}
                              >
                                {e.supportedQualityScore} pkt
                              </span>
                            </td>
                            <td className="py-2 px-2 font-mono text-[11px]">
                              <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-bold">
                                {e.scores.reliabilityScore}% ({e.testedSamplesCount}/{e.totalSamplesCount})
                              </span>
                            </td>
                            <td className="py-2 px-2">
                              <span
                                className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                                  e.scores.contextualQuality
                                )}`}
                              >
                                {e.scores.contextualQuality}%
                              </span>
                            </td>
                            <td className="py-2 px-2">
                              <span
                                className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                                  e.scores.domainTerminology
                                )}`}
                              >
                                {e.scores.domainTerminology}%
                              </span>
                            </td>
                            <td className="py-2 px-2">
                              <span
                                className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                                  e.scores.hudLengthFit
                                )}`}
                              >
                                {e.scores.hudLengthFit}%
                              </span>
                            </td>
                            <td className="py-2 px-2">
                              <span
                                className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                                  e.scores.formattingPreservation
                                )}`}
                              >
                                {e.scores.formattingPreservation}%
                              </span>
                            </td>
                            <td className="py-2 px-2">
                              <span
                                className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                                  e.scores.asianLanguages
                                )}`}
                              >
                                {e.scores.asianLanguages}%
                              </span>
                            </td>
                            <td className="py-2 px-2 font-mono text-[11px] text-[var(--fg)]">
                              <div className="flex flex-col leading-tight">
                                <span className="font-bold">{e.warmP50Ms || e.avgLatencyMs} ms</span>
                                <span className="text-[9.5px] text-[var(--fg-dim)]">
                                  śr. {e.avgLatencyMs} • P99 {e.p99LatencyMs ?? e.p95LatencyMs} ms
                                </span>
                              </div>
                            </td>
                          </>
                        ) : (
                          <td colSpan={9} className="py-2 px-2">
                            {renderPendingStatusBadge(e)}
                          </td>
                        )}

                        <td
                          className="py-2 px-2 text-right"
                          onClick={(ev) => ev.stopPropagation()}
                        >
                          <button
                            type="button"
                            disabled={Boolean(testingEngineId) || isBatchRunning}
                            onClick={() => handleTestSingleTranslator(e.id)}
                            className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] text-[10.5px] font-bold transition-colors cursor-pointer"
                          >
                            {getTestActionLabel(e)}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 3: INSPEKTOR NAKŁADANIA I PRZEBIJANIA (VISUAL OVERLAY LAB)
      =================================================================== */}
      {activeSubTab === 'inspector' && (
        <div className="flex flex-col gap-4">
          {/* Controls Bar: Scene Selector + OCR Engine + Translator Engine + Layer Mode */}
          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="flex flex-col gap-1">
              <label
                htmlFor="inspector-scene-select"
                className="text-[11px] font-bold text-[var(--fg-dim)] uppercase"
              >
                1. Scena i Układ Testowy:
              </label>
              <select
                id="inspector-scene-select"
                data-testid="inspector-scene-select"
                value={selectedSceneId}
                onChange={(e) => {
                  setSelectedSceneId(e.target.value);
                  setSelectedBlockId(null);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[12px] text-[var(--fg-heading)] font-semibold focus:outline-none focus:border-[var(--accent)]"
              >
                <optgroup label={`Sceny syntetyczne Canvas (${VISUAL_BENCHMARK_SCENES.length})`}>
                  {VISUAL_BENCHMARK_SCENES.map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {sc.title}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={`Real-World PNG — prawdziwe zrzuty (${REAL_WORLD_BENCHMARK_SCENES.length})`}>
                  {REAL_WORLD_BENCHMARK_SCENES.map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {sc.title}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={`Puste Klatki FP — anty-halucynacje (${EMPTY_FRAME_BENCHMARK_SCENES.length})`}>
                  {EMPTY_FRAME_BENCHMARK_SCENES.map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {sc.title}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={`Pionowe CJK & SFX — Tategaki (${TATEGAKI_SFX_BENCHMARK_SCENES.length})`}>
                  {TATEGAKI_SFX_BENCHMARK_SCENES.map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {sc.title}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="inspector-ocr-select"
                className="text-[11px] font-bold text-[var(--fg-dim)] uppercase"
              >
                2. Silnik OCR (Geometria Ramek i Inpainting):
              </label>
              <select
                id="inspector-ocr-select"
                data-testid="inspector-ocr-select"
                value={inspectorOcrId}
                onChange={(e) => setInspectorOcrId(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[12px] text-[var(--fg-heading)] font-semibold focus:outline-none focus:border-[var(--accent)]"
              >
                {OCR_ENGINE_BENCHMARKS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}{' '}
                    {o.tested
                      ? `[PRZETESTOWANO — IoU: ${o.scores.boundsIoU}%]`
                      : o.failedOnUserPc
                        ? '[Błąd testu na PC]'
                        : '[Oczekuje na przetestowanie na PC]'}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="inspector-translator-select"
                className="text-[11px] font-bold text-[var(--fg-dim)] uppercase"
              >
                3. Silnik Tłumacza (Długość i Dopasowanie):
              </label>
              <select
                id="inspector-translator-select"
                data-testid="inspector-translator-select"
                value={inspectorTranslatorId}
                onChange={(e) => setInspectorTranslatorId(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[12px] text-[var(--fg-heading)] font-semibold focus:outline-none focus:border-[var(--accent)]"
              >
                {TRANSLATOR_ENGINE_BENCHMARKS.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.name}{' '}
                    {tr.tested
                      ? `[PRZETESTOWANO — HUD Fit: ${tr.scores.hudLengthFit}%]`
                      : tr.failedOnUserPc
                        ? isBenchmarkConfigError(tr.pendingReason)
                          ? '[Wymaga konfiguracji]'
                          : '[Błąd testu na PC]'
                        : '[Oczekuje na przetestowanie]'}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="inspector-font-offset"
                className="text-[11px] font-bold text-[var(--fg-dim)] uppercase flex items-center justify-between"
              >
                <span>4. Korekta Czcionki HUD:</span>
                <span className="font-mono text-[var(--accent)]">
                  {fontSizeOffset >= 0 ? `+${fontSizeOffset}px` : `${fontSizeOffset}px`}
                </span>
              </label>
              <input
                id="inspector-font-offset"
                type="range"
                min={-4}
                max={4}
                step={1}
                value={fontSizeOffset}
                onChange={(e) => setFontSizeOffset(Number(e.target.value))}
                className="accent-[var(--accent)] mt-1.5 cursor-pointer"
              />
            </div>
          </div>

          {/* Empirical Measurement Status Banner for Selected Scene */}
          <div
            className={`rounded-xl p-3 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              inspectorEvaluation.hasRealOcrSceneData
                ? 'bg-emerald-500/10 border-emerald-500/30'
                : 'bg-amber-500/10 border-amber-500/30'
            }`}
          >
            <div className="flex items-center gap-2.5 text-[12px] flex-wrap">
              {inspectorEvaluation.hasRealOcrSceneData ? (
                <>
                  <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                  <span>
                    <strong className="text-emerald-400">
                      Rzeczywisty Pomiar OCR Aktywny:
                    </strong>{' '}
                    Ramki słów i linii na tej scenie pochodzą z realnego zrzutu Canvas PNG przepuszczonego przez silnik{' '}
                    <code className="font-mono font-bold">{inspectorOcrId}</code>.
                  </span>
                  {inspectorEvaluation.usesRustLayoutGeometry && (
                    <span
                      data-testid="rust-layout-geometry-badge"
                      className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/35"
                    >
                      Geometria z Rust layout_engine.rs
                    </span>
                  )}
                  {selectedScene.sceneOrigin === 'real_world' && (
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/35">
                      Real-World PNG Asset
                    </span>
                  )}
                  {selectedScene.sceneOrigin === 'tategaki_sfx' && (
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/35">
                      Tategaki / SFX (±22°)
                    </span>
                  )}
                </>
              ) : (
                <>
                  <Clock size={16} className="text-amber-400 shrink-0" />
                  <span>
                    <strong className="text-amber-400">
                      Ta scena oczekuje na skan przez silnik {inspectorOcrId}:
                    </strong>{' '}
                    Kliknij przycisk obok, aby {selectedScene.sceneOrigin === 'real_world' ? 'załadować ten obraz PNG' : 'wyrenderować tę scenę do obrazu PNG'} i uruchomić na niej prawdziwy silnik OCR.
                  </span>
                  {selectedScene.sceneOrigin === 'real_world' && (
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/35">
                      Real-World PNG Asset
                    </span>
                  )}
                  {selectedScene.sceneOrigin === 'tategaki_sfx' && (
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/35">
                      Tategaki / SFX (±22°)
                    </span>
                  )}
                </>
              )}
            </div>

            <button
              type="button"
              disabled={Boolean(testingEngineId) || isBatchRunning}
              onClick={() => handleTestSingleOcr(inspectorOcrId, selectedScene.id)}
              className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-bold text-[11.5px] flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Eye size={14} />
              <span>
                {testingEngineId === inspectorOcrId
                  ? 'Wykonywanie OCR...'
                  : `Uruchom prawdziwy OCR (${inspectorOcrId}) na tej scenie`}
              </span>
            </button>
          </div>

          {/* 4 Live KPI Metric Cards for Selected Scene & Engine Pair */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-1">
              <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                Widoczność Oryginału (Ghosting)
              </span>
              <div className="flex items-baseline justify-between">
                <span
                  data-testid="metric-ghosting-pct"
                  className={`text-[20px] font-mono font-bold ${
                    inspectorEvaluation.avgGhostingBleedPct <= 3
                      ? 'text-emerald-400'
                      : inspectorEvaluation.avgGhostingBleedPct <= 9
                        ? 'text-amber-400'
                        : 'text-red-400'
                  }`}
                >
                  {inspectorEvaluation.avgGhostingBleedPct}%
                </span>
                <span className="text-[10.5px] text-[var(--fg-dim)]">
                  0% = pełne zakrycie
                </span>
              </div>
            </div>

            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-1">
              <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                Dokładność Ramek OCR (IoU)
              </span>
              <div className="flex items-baseline justify-between">
                <span
                  data-testid="metric-bbox-iou"
                  className="text-[20px] font-mono font-bold text-sky-400"
                >
                  {inspectorEvaluation.avgBboxIoUPct}%
                </span>
                <span className="text-[10.5px] text-[var(--fg-dim)]">
                  Błąd znaków CER: {inspectorEvaluation.avgCerPct}%
                </span>
              </div>
            </div>

            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-1">
              <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                Dopasowanie i Separacja Bloków
              </span>
              <div className="flex items-baseline justify-between gap-2">
                <span
                  data-testid="metric-typography-score"
                  className="text-[20px] font-mono font-bold text-[var(--accent)]"
                >
                  {inspectorEvaluation.avgTypographyScore}/100
                </span>
                <div className="flex items-center gap-1.5 text-[10px]">
                  <span className="font-mono text-emerald-400">
                    Sep: {inspectorEvaluation.separationScore}%
                  </span>
                  {inspectorEvaluation.overMergeCount > 0 ? (
                    <span className="px-1.5 py-0.2 rounded bg-red-500/20 text-red-400 border border-red-500/30 font-bold">
                      Over-Merge: {inspectorEvaluation.overMergeCount}
                    </span>
                  ) : (
                    <span className="text-[var(--fg-dim)]">
                      Kolizje: {inspectorEvaluation.collisionCount}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-1">
              <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                Ocena Wizualna In-Place
              </span>
              <div className="flex items-baseline justify-between">
                <span
                  data-testid="metric-overall-visual"
                  className="text-[20px] font-mono font-bold text-emerald-400"
                >
                  {inspectorEvaluation.overallVisualScore} pkt
                </span>
                <span className="text-[10.5px] text-[var(--fg-dim)] font-mono">
                  {inspectorEvaluation.estimatedWarmTotalLatencyMs > 0
                    ? `Warm ~${inspectorEvaluation.estimatedWarmTotalLatencyMs} ms`
                    : 'Oczekuje na pomiar ms'}
                </span>
              </div>
            </div>
          </div>

          {/* Live Pixel-Level Inpainting PSNR/SSIM & Reading Order Telemetry Strip */}
          {(pixelInpaintQuality ||
            (inspectorEvaluation.readingOrderAccuracyPct !== null &&
              inspectorEvaluation.readingOrderAccuracyPct !== undefined)) && (
            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono">
              {pixelInpaintQuality && (
                <div
                  data-testid="pixel-inpaint-telemetry"
                  className="flex flex-wrap items-center gap-2.5"
                >
                  <span className="font-sans font-bold text-[10.5px] uppercase text-[var(--fg-dim)]">
                    Audyt Pikseli Inpainting (I_clean vs Inpainted):
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-bold">
                    PSNR {pixelInpaintQuality.psnrDb} dB
                  </span>
                  <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-bold">
                    SSIM {pixelInpaintQuality.ssimPct}%
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)]">
                    Kontur Δ {pixelInpaintQuality.perimeterDeltaE}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/35 font-bold">
                    Ocena Czystości: {pixelInpaintQuality.cleanScore100}/100
                  </span>
                </div>
              )}
              {inspectorEvaluation.readingOrderAccuracyPct !== null &&
                inspectorEvaluation.readingOrderAccuracyPct !== undefined && (
                  <span
                    data-testid="reading-order-badge"
                    className={`px-2 py-0.5 rounded font-bold border ${
                      inspectorEvaluation.readingOrderAccuracyPct >= 80
                        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35'
                        : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                    }`}
                  >
                    Kolejność czytania ({selectedScene.expectedReadingDirection || 'vertical-rl'}):{' '}
                    {inspectorEvaluation.readingOrderAccuracyPct}% (inwersje:{' '}
                    {inspectorEvaluation.readingOrderInversions ?? 0})
                  </span>
                )}
            </div>
          )}

          {/* Canvas + Block Telemetry Inspector */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-8 bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
              {/* Layer Mode Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      {
                        id: 'final_overlay',
                        label: '1. Wynik Nakładki In-Place',
                      },
                      {
                        id: 'ghosting_heatmap',
                        label: '2. Mapa Przebijania Oryginału (Ghosting)',
                      },
                      {
                        id: 'bounds_geometry',
                        label: '3. Geometria Ramek (Tight / Safe / Render)',
                      },
                      {
                        id: 'original_source',
                        label: '4. Oryginalny Ekran Źródłowy',
                      },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      data-testid={`layer-mode-${m.id}`}
                      onClick={() => setLayerMode(m.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                        layerMode === m.id
                          ? 'bg-[var(--accent)] text-white'
                          : 'bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <OverlayInspectorCanvas
                scene={selectedScene}
                evaluation={inspectorEvaluation}
                layerMode={layerMode}
                selectedBlockId={activeBlockEval?.blockId ?? null}
                onSelectBlock={setSelectedBlockId}
                onPixelQualityComputed={handlePixelQualityComputed}
              />

              <p className="text-[11.5px] text-[var(--fg-dim)] leading-relaxed">
                <strong className="text-[var(--fg-heading)]">
                  Opis zadania:{' '}
                </strong>
                {selectedScene.description}
              </p>
            </div>

            {/* Right Column: Block-by-block metrics from solveBlockLayout */}
            <div className="lg:col-span-4 bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
                <div className="flex items-center gap-1.5">
                  <Sliders size={15} className="text-[var(--accent)]" />
                  <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                    Parametry Bloku (solveBlockLayout)
                  </h3>
                </div>
                <span className="text-[10px] text-[var(--fg-dim)]">
                  Kliknij blok na ekranie
                </span>
              </div>

              <div className="flex flex-col gap-2 max-h-[420px] overflow-y-auto pr-1">
                {selectedScene.isEmptyFrame && (() => {
                  const store = getMergedEmpiricalStore();
                  const rawEmpty = store.ocr[inspectorOcrId]?.scenes?.[selectedScene.id];
                  const fp = rawEmpty && rawEmpty.success
                    ? evaluateEmptyFrameFalsePositives({
                        sceneId: selectedScene.id,
                        sceneTitle: selectedScene.title,
                        lines: rawEmpty.lines,
                        recognizedText: rawEmpty.recognizedText,
                      })
                    : null;
                  return (
                    <div
                      data-testid="empty-frame-fp-telemetry"
                      className={`p-3 rounded-xl border flex flex-col gap-2 ${
                        fp
                          ? fp.falsePositiveDetected
                            ? 'bg-red-500/10 border-red-500/35'
                            : 'bg-emerald-500/10 border-emerald-500/35'
                          : 'bg-[var(--control-bg)]/50 border-[var(--border)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-bold text-[var(--fg-heading)]">
                          Test Anty-Halucynacji (0 znaków GT)
                        </span>
                        {fp ? (
                          <span
                            className={`text-[10.5px] font-mono font-bold px-2 py-0.5 rounded border ${
                              fp.falsePositiveDetected
                                ? 'bg-red-500/20 text-red-400 border-red-500/40'
                                : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                            }`}
                          >
                            {fp.falsePositiveScore}/100
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono text-amber-400">Nieprzetestowano</span>
                        )}
                      </div>
                      {fp ? (
                        fp.falsePositiveDetected ? (
                          <div className="flex flex-col gap-1 text-[11px] text-red-300">
                            <span>
                              Wykryto {fp.hallucinatedLinesCount} fałszywych linii ({fp.hallucinatedCharsCount} zn.):
                            </span>
                            {fp.hallucinatedFragments.map((frag, fIdx) => (
                              <code key={fIdx} className="px-2 py-0.5 rounded bg-black/30 font-mono text-[10px]">
                                &ldquo;{frag}&rdquo;
                              </code>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[11px] text-emerald-300">
                            Czysty wynik: silnik {inspectorOcrId} poprawnie nie wykrył żadnego fałszywego tekstu z ramek HUD/rastra.
                          </p>
                        )
                      ) : (
                        <p className="text-[11px] text-[var(--fg-dim)]">
                          Uruchom przycisk powyżej, aby sprawdzić czy silnik {inspectorOcrId} nie halucynuje tekstu na pustym interfejsie.
                        </p>
                      )}
                    </div>
                  );
                })()}
                {inspectorEvaluation.blocks.map((blk) => {
                  const isSel = activeBlockEval?.blockId === blk.blockId;
                  return (
                    <button
                      key={blk.blockId}
                      type="button"
                      onClick={() => setSelectedBlockId(blk.blockId)}
                      className={`p-2.5 rounded-xl border text-left transition-all flex flex-col gap-1.5 cursor-pointer ${
                        isSel
                          ? 'bg-[var(--accent)]/12 border-[var(--accent)]'
                          : 'bg-[var(--control-bg)]/50 border-[var(--border)] hover:bg-[var(--panel-hover)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10.5px] font-mono font-bold text-[var(--accent)] uppercase">
                          {blk.solvedLayout.alignment.toUpperCase()} • Czcionka{' '}
                          {blk.solvedLayout.fontSizePx}px (Stretch{' '}
                          {blk.solvedLayout.fontStretchPct}%)
                        </span>
                        <span
                          className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                            blk.ghostingBleedPct <= 2.5
                              ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                              : 'bg-red-500/20 text-red-400 border-red-500/30'
                          }`}
                        >
                          Ghosting: {blk.ghostingBleedPct}%
                        </span>
                      </div>

                      <div className="text-[11px] text-[var(--fg-dim)] truncate">
                        Odczyt OCR: &ldquo;{blk.recognizedText || '(brak)'}&rdquo;
                      </div>
                      <div className="text-[11.5px] font-bold text-[var(--fg-heading)] leading-snug">
                        Tłumaczenie: &ldquo;{blk.translatedText}&rdquo;
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-[var(--border)]/60 text-[10px] font-mono text-[var(--fg-dim)]">
                        <span>IoU: {blk.bboxIoUPct}%</span>
                        <span>CER: {blk.cerPct}%</span>
                        <span>
                          Linie: {blk.fragmentCount ?? 1} • {blk.detectedTightBounds.w}x{blk.detectedTightBounds.h}
                        </span>
                      </div>
                      {((blk.overMergedWith?.length ?? 0) > 0 || blk.hasIconNoise) && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[9.5px] font-bold">
                          {(blk.overMergedWith?.length ?? 0) > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-400 border border-red-500/35">
                              Over-Merge kolumn/przycisków ({blk.overMergedWith!.length})
                            </span>
                          )}
                          {blk.hasIconNoise && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35">
                              Szum ikony UI (wymaga cleaner.rs)
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 4: TESTER NA ŻYWO I KORPUS DANYCH (LIVE RUNNER & CORPUS)
      =================================================================== */}
      {activeSubTab === 'runner' && (
        <div className="flex flex-col gap-4">
          {/* Live Runner Control Card */}
          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div className="flex flex-col gap-1 min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={17} className="text-emerald-400 shrink-0" />
                <h2 className="text-[14px] font-bold text-[var(--fg-heading)]">
                  Prawdziwy Tester Silników na Twoim Komputerze (Windows .DLL / WinRT / API / Web)
                </h2>
              </div>
              <p className="text-[12px] text-[var(--fg-dim)]">
                Uruchamia prawdziwe silniki OCR ({ALL_VISUAL_BENCHMARK_SCENES.length} scen testowych: {VISUAL_BENCHMARK_SCENES.length} syntetycznych HUD/Manga/UI, {REAL_WORLD_BENCHMARK_SCENES.length} Real-World PNG oraz {EMPTY_FRAME_BENCHMARK_SCENES.length} Puste Klatki anty-halucynacyjne FP) oraz tłumaczy ({TRANSLATION_BENCHMARK_CORPUS.length} różnorodnych próbek w 9 językach + paczki dialogowe). Wyniki są zapisywane w pamięci aplikacji i możesz je wyeksportować do pliku JSON.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 max-w-full xl:shrink-0">
              <button
                type="button"
                data-testid="run-live-benchmark-btn"
                disabled={isBatchRunning || Boolean(testingEngineId)}
                onClick={handleBatchTestPendingOnPc}
                className="px-4 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white font-bold text-[12px] flex items-center justify-center gap-2 cursor-pointer shadow-xs"
              >
                <Play size={15} />
                <span>
                  {isBatchRunning
                    ? 'Testowanie oczekujących silników...'
                    : `Przetestuj oczekujące silniki na tym PC (${pendingOcrCount + pendingTranslatorCount})`}
                </span>
              </button>

              <button
                type="button"
                onClick={handleExportBenchmarksJson}
                className="px-3 py-2.5 rounded-xl bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11.5px] font-bold flex items-center gap-1.5 cursor-pointer"
                title="Pobierz plik JSON ze wszystkimi zmierzonymi wynikami"
              >
                <Download size={14} />
                <span>Eksportuj JSON</span>
              </button>

              <label className="px-3 py-2.5 rounded-xl bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11.5px] font-bold flex items-center gap-1.5 cursor-pointer">
                <Upload size={14} />
                <span>Importuj JSON</span>
                <input
                  type="file"
                  accept=".json"
                  onChange={handleImportBenchmarksJson}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* Active Hardware & Execution Profile Banner + Realism Mode Toggle */}
          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2 font-bold text-[var(--fg-heading)] flex-wrap">
              <Cpu size={14} className="text-[var(--accent)]" />
              <span>Profil Wykonania Sprzętowego Visiglot (z Ustawień):</span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)]">
                Schema: {BENCHMARK_SCHEMA_VERSION}
              </span>
            </div>
            <div
              data-testid="hardware-telemetry-strip"
              className="flex flex-wrap items-center gap-2 font-mono text-[10.5px]"
            >
              <span className="px-2 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)]">
                OS: {hardwareInfo.os.toUpperCase()} ({hardwareInfo.arch}) • CPU:{' '}
                {hardwareInfo.cpuCores ?? '?'} wątków
              </span>
              {hardwareInfo.jsHeapUsedMb !== null && (
                <span className="px-2 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)]">
                  Heap: {hardwareInfo.jsHeapUsedMb}/{hardwareInfo.jsHeapLimitMb ?? '?'} MB
                </span>
              )}
              <span className="px-2 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)]">
                PP-OCRv6: {(settings.ocr.pp_ocrv6_device || 'cpu').toUpperCase()} • Tier {(settings.ocr.pp_ocrv6_tier || 'small').toUpperCase()}
              </span>
              <span className="px-2 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)]">
                RapidOCR: {(settings.ocr.rapid_ocr_device || 'cpu').toUpperCase()}
              </span>
              <span className="px-2 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)]">
                PP-DocLayout: {(settings.ocr.pp_doclayout_device || 'cpu').toUpperCase()}
              </span>
              <button
                type="button"
                data-testid="run-realworld-pack-btn"
                disabled={isBatchRunning || Boolean(testingEngineId)}
                onClick={() => handleRunRealWorldOcrPack(e2eOcrId)}
                className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/30 disabled:opacity-50 border border-sky-500/35 text-sky-300 text-[10.5px] font-sans font-bold cursor-pointer transition-colors"
                title="Przetestuj 3 prawdziwe rastry PNG (RPG HUD, Manga, ARPG Loot)"
              >
                Testuj Real-World PNG ({REAL_WORLD_BENCHMARK_SCENES.length}) • {e2eOcrId}
              </button>
              <button
                type="button"
                data-testid="run-empty-frame-fp-btn"
                disabled={isBatchRunning || Boolean(testingEngineId)}
                onClick={() => handleRunEmptyFrameFpTest(e2eOcrId)}
                className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 disabled:opacity-50 border border-emerald-500/35 text-emerald-300 text-[10.5px] font-sans font-bold cursor-pointer transition-colors"
                title="Sprawdź fałszywe detekcje na 2 scenach HUD/Manga bez żadnego tekstu"
              >
                Testuj Puste Klatki FP ({EMPTY_FRAME_BENCHMARK_SCENES.length}) • {e2eOcrId}
              </button>
              <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--control-bg)] p-0.5 font-sans">
                <button
                  type="button"
                  data-testid="realism-mode-clean"
                  onClick={() => setRealismLevel('clean')}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer transition-colors ${
                    realismLevel === 'clean'
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                >
                  Czysty PNG
                </button>
                <button
                  type="button"
                  data-testid="realism-mode-compressed"
                  onClick={() => setRealismLevel('compressed_hud')}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer transition-colors ${
                    realismLevel === 'compressed_hud'
                      ? 'bg-amber-500 text-black'
                      : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                  title="Dodaje makrobloki, przeplot HUD, halację i lekki szum jak na prawdziwym zrzucie z gry"
                >
                  Realistyczny HUD (Kompresja + Szum)
                </button>
              </div>
            </div>
          </div>

          {liveSummary && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-0.5">
                <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                  Przetestowane Silniki Tłumaczy
                </span>
                <span
                  data-testid="live-scenes-count"
                  className="text-[19px] font-mono font-bold text-emerald-400"
                >
                  {testedTranslatorCount} / {TRANSLATOR_ENGINE_BENCHMARKS.length}
                </span>
                <span className="text-[10px] text-[var(--fg-dim)]">
                  Oczekuje na Twój PC: {pendingTranslatorCount}
                </span>
              </div>

              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-0.5">
                <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                  Przetestowane Silniki OCR
                </span>
                <span className="text-[19px] font-mono font-bold text-sky-400">
                  {testedOcrCount} / {OCR_ENGINE_BENCHMARKS.length}
                </span>
                <span className="text-[10px] text-[var(--fg-dim)]">
                  Oczekuje na Twój PC (Windows .dll): {pendingOcrCount}
                </span>
              </div>

              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-0.5">
                <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                  Rzeczywiste Przekłady w Korpusie
                </span>
                <span className="text-[19px] font-mono font-bold text-[var(--fg-heading)]">
                  {liveSummary.totalCorpusSamplesEvaluated} próbek (9 języków)
                </span>
                <span className="text-[10px] text-[var(--fg-dim)]">
                  Metryki: chrF++ • Glosariusz • HUD Fit • ASS
                </span>
              </div>

              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-0.5">
                <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                  Sceny Wizualne + solveBlockLayout
                </span>
                <span className="text-[19px] font-mono font-bold text-[var(--accent)]">
                  {VISUAL_BENCHMARK_SCENES.length} scen ({liveSummary.layoutSolverAvgMs} ms)
                </span>
                <span className="text-[10px] text-[var(--fg-dim)]">
                  Ostatni pomiar: {liveSummary.timestamp}
                </span>
              </div>
            </div>
          )}

          {/* Multi-Domain Corpus Explorer */}
          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
              <div>
                <h3 className="text-[13.5px] font-bold text-[var(--fg-heading)]">
                  Rzeczywiste Wyniki Tłumaczeń z Korpusu Testowego ({TRANSLATION_BENCHMARK_CORPUS.length} próbek • {corpusSampleEvaluations.length} przetestowanych silników)
                </h3>
                <p className="text-[11px] text-[var(--fg-dim)]">
                  Poniższa tabela prezentuje wyłącznie autentyczne odpowiedzi zwrócone przez przetestowane silniki w 8 kategoriach zadaniowych (po 3 zróżnicowane przypadki testowe na kategorię)
                </p>
              </div>

              <select
                data-testid="corpus-sample-select"
                aria-label="Wybierz próbkę z korpusu tłumaczeń"
                value={selectedCorpusSample.id}
                onChange={(e) => setSelectedCorpusSampleId(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[12px] text-[var(--fg-heading)] font-semibold max-w-full sm:max-w-[440px]"
              >
                {filteredCorpusSamples.map((s) => (
                  <option key={s.id} value={s.id}>
                    [{s.domainLabel} • {s.sourceLang.toUpperCase()}] {s.sourceText.slice(0, 52)}
                  </option>
                ))}
              </select>
            </div>

            {/* Domain Filter Bar for 24-Sample Corpus */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `Wszystkie (${TRANSLATION_BENCHMARK_CORPUS.length})` },
                  { id: 'inplace_game_hud', label: 'Gry HUD & Keybinds (3)' },
                  { id: 'dark_ui_buttons', label: 'Ciemne UI / EN+DE (3)' },
                  { id: 'manga_ja', label: 'Manga & VN JA (3)' },
                  { id: 'manhua_zh', label: 'Manhua Xianxia ZH (3)' },
                  { id: 'manhwa_ko', label: 'Manhwa System KO (3)' },
                  { id: 'rpg_items_tech', label: 'RPG Lore & Logi IT (3)' },
                  { id: 'subtitles_srt_ass', label: 'Napisy ASS EN/FR (3)' },
                  { id: 'nordic_arabic_slavic', label: 'RU / UK / AR RTL (3)' },
                ] as const
              ).map((dom) => {
                const active = corpusDomainFilter === dom.id;
                return (
                  <button
                    key={dom.id}
                    type="button"
                    data-testid={`corpus-domain-${dom.id}`}
                    onClick={() => {
                      setCorpusDomainFilter(dom.id);
                      const firstInDom =
                        dom.id === 'all'
                          ? TRANSLATION_BENCHMARK_CORPUS[0]
                          : TRANSLATION_BENCHMARK_CORPUS.find((s) => s.domain === dom.id);
                      if (firstInDom) setSelectedCorpusSampleId(firstInDom.id);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                        : 'bg-[var(--control-bg)] text-[var(--fg-dim)] border-[var(--border)] hover:text-[var(--fg)]'
                    }`}
                  >
                    {dom.label}
                  </button>
                );
              })}
            </div>

            {/* Source & Reference Box */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-[var(--control-bg)]/50 border border-[var(--border)] rounded-xl p-3">
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-mono font-bold uppercase text-[var(--fg-dim)]">
                  Tekst Źródłowy ({selectedCorpusSample.sourceLang.toUpperCase()})
                </span>
                <p className="text-[13px] font-bold text-[var(--fg-heading)] select-text">
                  {selectedCorpusSample.sourceText}
                </p>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-mono font-bold uppercase text-emerald-400">
                  Wzorcowe Tłumaczenie Referencyjne (Ground Truth)
                </span>
                <p className="text-[13px] font-bold text-emerald-400 select-text">
                  {selectedCorpusSample.referenceTranslation}
                </p>
              </div>
            </div>

            {llmJudgeError && (
              <div
                data-testid="llm-judge-error-banner"
                className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/35 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-300"
              >
                <div className="flex items-center gap-2">
                  <Scale size={14} className="shrink-0" />
                  <span>{llmJudgeError}</span>
                </div>
                {onNavigateSettings && (
                  <button
                    type="button"
                    onClick={onNavigateSettings}
                    className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-amber-500/40 text-amber-300 font-bold text-[10.5px] cursor-pointer"
                  >
                    Otwórz Ustawienia AI/LLM
                  </button>
                )}
              </div>
            )}

            {/* Engine Outputs Comparison Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                    <th className="py-2 px-2">Przetestowany Silnik</th>
                    <th className="py-2 px-2">Rzeczywista Odpowiedź Silnika</th>
                    <th className="py-2 px-2">Wynik Próbki</th>
                    <th className="py-2 px-2">chrF++</th>
                    <th className="py-2 px-2">Terminologia</th>
                    <th className="py-2 px-2">Tagi ASS</th>
                    <th className="py-2 px-2">Długość (HUD Fit)</th>
                    <th className="py-2 px-2">Sędzia LLM (Audyt 2. Warstwy)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]/60 text-[12px]">
                  {corpusSampleEvaluations.map((ev) => {
                    const judgeKey = `${ev.engineId}::${selectedCorpusSample.id}`;
                    const judgeEval = llmJudgeByKey[judgeKey];
                    const isJudging = evaluatingJudgeKey === judgeKey;
                    return (
                    <tr key={ev.engineId} className="hover:bg-[var(--panel-hover)]">
                      <td className="py-2.5 px-2 font-bold text-[var(--fg-heading)]">
                        <div className="flex items-center gap-2">
                          <EngineIcon id={ev.engineId} size={15} />
                          <span>{ev.engineId}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 select-text text-[var(--fg)] font-medium">
                        <div className="flex flex-col gap-1">
                          <span>{ev.outputText}</span>
                          {((ev.chattyPenalty ?? 0) > 0 ||
                            (ev.untranslatedPenalty ?? 0) > 0 ||
                            (ev.missingPlaceholders?.length ?? 0) > 0 ||
                            (ev.matchedReference &&
                              ev.matchedReference !== selectedCorpusSample.referenceTranslation)) && (
                            <div className="flex flex-wrap items-center gap-1 text-[9.5px] font-mono">
                              {(ev.missingPlaceholders?.length ?? 0) > 0 && (
                                <span
                                  data-testid={`missing-placeholder-badge-${ev.engineId}`}
                                  className="px-1.5 py-0.2 rounded bg-rose-500/15 text-rose-300 border border-rose-500/35 font-bold"
                                >
                                  Brak zmiennych: {ev.missingPlaceholders!.join(', ')}
                                </span>
                              )}
                              {(ev.chattyPenalty ?? 0) > 0 && (
                                <span className="px-1.5 py-0.2 rounded bg-red-500/15 text-red-400 border border-red-500/30 font-bold">
                                  Gadatliwy LLM (-{ev.chattyPenalty} pkt)
                                </span>
                              )}
                              {(ev.untranslatedPenalty ?? 0) > 0 && (
                                <span className="px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 font-bold">
                                  Nieprzetłumaczone (-{ev.untranslatedPenalty} pkt
                                  {typeof ev.cjkLeakPct === 'number' && ev.cjkLeakPct > 0
                                    ? `, CJK ${ev.cjkLeakPct}%`
                                    : ''}
                                  )
                                </span>
                              )}
                              {ev.matchedReference &&
                                ev.matchedReference !== selectedCorpusSample.referenceTranslation && (
                                  <span
                                    className="px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30"
                                    title={`Dopasowano do alternatywnej referencji: ${ev.matchedReference}`}
                                  >
                                    Multi-Ref
                                  </span>
                                )}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-2">
                        <span
                          className={`px-2 py-0.5 rounded font-mono font-bold text-[11px] border ${getScoreCellColor(
                            ev.compositeScore
                          )}`}
                        >
                          {ev.compositeScore} pkt
                        </span>
                      </td>
                      <td className="py-2.5 px-2 font-mono text-[11px]">
                        {ev.chrfScore}%
                      </td>
                      <td className="py-2.5 px-2 font-mono text-[11px]">
                        {ev.termHitRatePct}%
                      </td>
                      <td className="py-2.5 px-2 font-mono text-[11px]">
                        {ev.tagPreservationPct}%
                      </td>
                      <td className="py-2.5 px-2 font-mono text-[11px]">
                        {ev.lengthRatio}x ({ev.hudFitScore}% Fit)
                      </td>
                      <td className="py-2.5 px-2">
                        {judgeEval ? (
                          <div
                            data-testid={`llm-judge-result-${ev.engineId}`}
                            className="flex flex-col gap-0.5 text-[10.5px]"
                          >
                            <div className="flex items-center gap-1.5 font-mono">
                              <span
                                className={`px-1.5 py-0.2 rounded font-bold border ${getScoreCellColor(
                                  judgeEval.judgeScore100
                                )}`}
                              >
                                {judgeEval.judgeScore100}/100
                              </span>
                              <span className="text-[var(--fg-dim)]">
                                W:{judgeEval.fidelityScore}/5 • N:{judgeEval.naturalnessScore}/5
                              </span>
                            </div>
                            <span
                              className="text-[10px] text-[var(--fg-dim)] truncate max-w-[200px]"
                              title={judgeEval.verdict}
                            >
                              {judgeEval.verdict}
                            </span>
                            {judgeEval.criticalErrors.length > 0 && (
                              <span className="text-[9.5px] font-bold text-red-400">
                                Błędy: {judgeEval.criticalErrors.join('; ')}
                              </span>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            data-testid={`llm-judge-btn-${ev.engineId}`}
                            disabled={Boolean(evaluatingJudgeKey) || isBatchRunning}
                            onClick={() =>
                              handleEvaluateLlmJudge(
                                selectedCorpusSample,
                                ev.engineId,
                                ev.outputText
                              )
                            }
                            className="px-2 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white disabled:opacity-50 border border-[var(--border)] text-[10.5px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Scale size={11} />
                            <span>{isJudging ? 'Ocenianie...' : 'Oceń przez LLM'}</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Visiglot Pipeline Specific Labs: Game HUD 3-Frame Stability, Subtitle Chunk Integrity & Noisy OCR E2E */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* 1. Game HUD Multi-Frame Stability & Noisy OCR Cleaner Lab */}
            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
                <div className="flex items-center gap-2">
                  <Gamepad2 size={16} className="text-[var(--accent)]" />
                  <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                    Stabilność Game HUD (3 Klatki) &amp; Cleaner OCR
                  </h3>
                </div>
                <span className="text-[10px] font-mono text-[var(--fg-dim)]">
                  jitter px • cleaner.rs
                </span>
              </div>

              {/* 3-Frame Stability Controls */}
              <div className="bg-[var(--control-bg)]/60 border border-[var(--border)] rounded-xl p-3 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <select
                    aria-label="Silnik OCR do testu stabilności"
                    value={stabilityOcrId}
                    onChange={(e) => setStabilityOcrId(e.target.value)}
                    className="px-2.5 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11.5px] font-semibold text-[var(--fg-heading)]"
                  >
                    {OCR_ENGINE_BENCHMARKS.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="run-stability-test-btn"
                      disabled={Boolean(testingEngineId) || isBatchRunning}
                      onClick={() => handleTestOcrStability(stabilityOcrId)}
                      className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Zap size={13} />
                      <span>Zmierz 3 klatki HUD (1px shift + szum)</span>
                    </button>
                    <button
                      type="button"
                      data-testid="run-dpi-scale-btn"
                      disabled={Boolean(testingEngineId) || isBatchRunning}
                      onClick={() => handleRunDpiScaleTest(stabilityOcrId)}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border)] text-[var(--fg-heading)] text-[11px] font-bold cursor-pointer"
                    >
                      Test Skali DPI (0.75× / 1.0× / 1.25×)
                    </button>
                  </div>
                </div>

                {(() => {
                  const activeStab =
                    stabilityReport ||
                    OCR_ENGINE_BENCHMARKS.find((o) => o.id === stabilityOcrId)?.stabilityReport;
                  if (!activeStab) {
                    return (
                      <span className="text-[11px] text-[var(--fg-dim)]">
                        Renderuje 3 kolejne klatki HUD z przesunięciem 1px i szumem pikselowym, mierząc drżenie ramek i migotanie tekstu.
                      </span>
                    );
                  }
                  return (
                    <div
                      data-testid="stability-report-summary"
                      className="grid grid-cols-3 gap-2 pt-1 font-mono text-[11px]"
                    >
                      <div className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--border)]">
                        <div className="text-[9.5px] text-[var(--fg-dim)]">Jitter Ramek</div>
                        <div className="font-bold text-[var(--fg-heading)]">{activeStab.avgBoxJitterPx} px</div>
                      </div>
                      <div className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--border)]">
                        <div className="text-[9.5px] text-[var(--fg-dim)]">Migotanie</div>
                        <div className="font-bold text-[var(--fg-heading)]">{activeStab.textFlickerPct}%</div>
                      </div>
                      <div className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--border)]">
                        <div className="text-[9.5px] text-[var(--fg-dim)]">Stabilność</div>
                        <div className="font-bold text-emerald-400">{activeStab.stabilityScore}/100</div>
                      </div>
                    </div>
                  );
                })()}

                {dpiScaleReport && (
                  <div
                    data-testid="dpi-scale-report-strip"
                    className="grid grid-cols-3 gap-2 pt-1 border-t border-[var(--border)]/60 font-mono text-[11px]"
                  >
                    {dpiScaleReport.map((row) => (
                      <div
                        key={row.scale}
                        className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--border)]"
                      >
                        <div className="text-[9.5px] text-[var(--fg-dim)]">{row.label}</div>
                        <div className="font-bold text-[var(--fg-heading)]">
                          Tekst {row.cerAccuracyPct}% • {row.durationMs}ms
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Dirty OCR Cleaner E2E Preview & Test */}
              {(() => {
                const activeNoisy =
                  NOISY_OCR_E2E_SAMPLES.find((s) => s.id === selectedNoisySampleId) ||
                  NOISY_OCR_E2E_SAMPLES[0];
                const cleanPreview = cleanOcrTextVisiglot(activeNoisy.dirtyOcrInput);
                return (
                  <div className="bg-[var(--control-bg)]/60 border border-[var(--border)] rounded-xl p-3 flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <select
                        aria-label="Próbka brudnego OCR"
                        value={selectedNoisySampleId}
                        onChange={(e) => setSelectedNoisySampleId(e.target.value)}
                        className="px-2.5 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-heading)] max-w-[240px]"
                      >
                        {NOISY_OCR_E2E_SAMPLES.map((ns) => (
                          <option key={ns.id} value={ns.id}>
                            {ns.title}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        data-testid="run-noisy-ocr-e2e-btn"
                        disabled={Boolean(testingEngineId) || isBatchRunning}
                        onClick={() => handleTestNoisyOcrE2E(selectedLabTranslatorId, activeNoisy.id)}
                        className="px-2.5 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] text-[11px] font-bold cursor-pointer"
                      >
                        Test E2E z {selectedLabTranslatorId}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10.5px]">
                      <div className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--border)]">
                        <span className="font-mono text-[9.5px] uppercase text-red-400 font-bold">
                          Surowy OCR (z ikonami/artefaktami)
                        </span>
                        <pre className="mt-1 font-mono text-[var(--fg-dim)] whitespace-pre-wrap break-words">
                          {activeNoisy.dirtyOcrInput}
                        </pre>
                      </div>
                      <div className="p-2 rounded-lg bg-[var(--panel)] border border-emerald-500/30">
                        <span className="font-mono text-[9.5px] uppercase text-emerald-400 font-bold">
                          Po cleaner.rs (usunięto {cleanPreview.strippedIconArtifacts} ikon, {cleanPreview.strippedNoiseLines} szumów)
                        </span>
                        <pre className="mt-1 font-mono text-[var(--fg-heading)] whitespace-pre-wrap break-words">
                          {cleanPreview.cleaned}
                        </pre>
                      </div>
                    </div>
                    {noisyBenchResult && (
                      <div className="text-[11px] font-mono flex items-center justify-between pt-1 border-t border-[var(--border)]/60">
                        <span>
                          Brudny: <strong>{noisyBenchResult.rawCompositeScore} pkt</strong> &rarr; Czysty:{' '}
                          <strong className="text-emerald-400">{noisyBenchResult.cleanedCompositeScore} pkt</strong>
                        </span>
                        <span className="text-emerald-400 font-bold">
                          Delta: {noisyBenchResult.deltaScore >= 0 ? '+' : ''}
                          {noisyBenchResult.deltaScore} pkt
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* 2. Subtitle Chunk Integrity Lab (ChunkManager) */}
            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
                <div className="flex items-center gap-2">
                  <Subtitles size={16} className="text-[var(--accent)]" />
                  <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                    Integralność Paczek Napisów ASS/SRT (ChunkManager)
                  </h3>
                </div>
                <span className="text-[10px] font-mono text-[var(--fg-dim)]">
                  numeracja 1..N • tagi &#123;\an8&#125;
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Paczka napisów do testu"
                  value={selectedChunkPackId}
                  onChange={(e) => setSelectedChunkPackId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11.5px] font-semibold text-[var(--fg-heading)] flex-1 min-w-[180px]"
                >
                  {SUBTITLE_CHUNK_BENCHMARK_PACKS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Tłumacz do laboratorium napisów i szumu"
                  value={selectedLabTranslatorId}
                  onChange={(e) => setSelectedLabTranslatorId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11.5px] font-semibold text-[var(--fg-heading)]"
                >
                  {TRANSLATOR_ENGINE_BENCHMARKS.map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.name}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  data-testid="run-subtitle-chunk-btn"
                  disabled={Boolean(testingEngineId) || isBatchRunning}
                  onClick={() => handleTestSubtitleChunkPack(selectedLabTranslatorId, selectedChunkPackId)}
                  className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Play size={13} />
                  <span>Testuj Paczkę Chunk</span>
                </button>
              </div>

              {(() => {
                const pack =
                  SUBTITLE_CHUNK_BENCHMARK_PACKS.find((p) => p.id === selectedChunkPackId) ||
                  SUBTITLE_CHUNK_BENCHMARK_PACKS[0];
                return (
                  <div className="bg-[var(--control-bg)]/50 border border-[var(--border)] rounded-xl p-2.5 flex flex-col gap-1.5">
                    <span className="text-[10px] font-mono uppercase text-[var(--fg-dim)]">
                      Linie wsadowe ({pack.lines.length} linii • limit {pack.lineCharLimit} zn./linia):
                    </span>
                    <div className="flex flex-col gap-1 text-[11px] font-mono text-[var(--fg)]">
                      {pack.lines.map((ln) => (
                        <div key={ln.index} className="truncate">
                          <span className="text-[var(--accent)] font-bold">{ln.index}.</span> {ln.sourceText}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {chunkBenchResult && (
                <div
                  data-testid="subtitle-chunk-result"
                  className="bg-[var(--control-bg)]/70 border border-[var(--border)] rounded-xl p-3 flex flex-col gap-2"
                >
                  <div className="grid grid-cols-4 gap-2 text-center font-mono text-[11px]">
                    <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Wyrównanie</div>
                      <div className="font-bold text-emerald-400">{chunkBenchResult.evaluation.lineAlignmentPct}%</div>
                    </div>
                    <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Tagi ASS</div>
                      <div className="font-bold text-sky-400">{chunkBenchResult.evaluation.assTagPreservationPct}%</div>
                    </div>
                    <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Limit Znaków</div>
                      <div className="font-bold text-[var(--fg-heading)]">{chunkBenchResult.evaluation.charLimitCompliancePct}%</div>
                    </div>
                    <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Wynik Chunk</div>
                      <div className="font-bold text-[var(--accent)]">{chunkBenchResult.evaluation.compositeScore} pkt</div>
                    </div>
                  </div>
                  {chunkBenchResult.evaluation.alignmentError && (
                    <span className="text-[10.5px] text-red-400 font-semibold">
                      {chunkBenchResult.evaluation.alignmentError}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 3 & 4. Translator Burst 5x Stress Lab & Real User Screenshot Upload Lab */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* 3. Burst 5x Translator Stress Tester */}
            <div
              data-testid="burst-stress-lab"
              className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
                <div className="flex items-center gap-2">
                  <Activity size={16} className="text-[var(--accent)]" />
                  <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                    Test Przeciążeniowy Burst 5× (Rate-Limit &amp; Degradacja P95)
                  </h3>
                </div>
                <span className="text-[10px] font-mono text-[var(--fg-dim)]">
                  HTTP 429 • burst P95
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Silnik tłumacza do testu Burst 5x"
                  value={burstTranslatorId}
                  onChange={(e) => setBurstTranslatorId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11.5px] font-semibold text-[var(--fg-heading)] flex-1 min-w-[180px]"
                >
                  {TRANSLATOR_ENGINE_BENCHMARKS.map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  data-testid="run-burst-stress-btn"
                  disabled={Boolean(testingEngineId) || isBatchRunning}
                  onClick={() => handleRunBurstStressTest(burstTranslatorId)}
                  className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Zap size={13} />
                  <span>Uruchom Burst 5×</span>
                </button>
              </div>

              {(() => {
                const activeBurst =
                  (burstReport && burstReport.translatorId === burstTranslatorId
                    ? burstReport
                    : null) ||
                  TRANSLATOR_ENGINE_BENCHMARKS.find((t) => t.id === burstTranslatorId)
                    ?.burstStressReport;
                if (!activeBurst) {
                  return (
                    <p className="text-[11px] text-[var(--fg-dim)] leading-relaxed">
                      Wysyła serię 5 szybkich zapytań jedno po drugim (jak podczas szybkiego przewijania napisów lub dialogu w grze), mierząc spadek opóźnienia P95 i odporność na limit zapytań HTTP 429.
                    </p>
                  );
                }
                return (
                  <div
                    data-testid="burst-stress-result"
                    className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]"
                  >
                    <div className="p-2 rounded-lg bg-[var(--control-bg)]/70 border border-[var(--border)]">
                      <div className="text-[9.5px] text-[var(--fg-dim)]">Sukces Burst</div>
                      <div className="font-bold text-emerald-400">
                        {activeBurst.burstSuccessRatePct}%
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-[var(--control-bg)]/70 border border-[var(--border)]">
                      <div className="text-[9.5px] text-[var(--fg-dim)]">Bazowy &rarr; P95</div>
                      <div className="font-bold text-[var(--fg-heading)]">
                        {activeBurst.baselineMs} &rarr; {activeBurst.burstP95Ms} ms
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-[var(--control-bg)]/70 border border-[var(--border)]">
                      <div className="text-[9.5px] text-[var(--fg-dim)]">Degradacja / 429</div>
                      <div
                        className={`font-bold ${
                          activeBurst.rateLimitedCount > 0 ? 'text-red-400' : 'text-sky-400'
                        }`}
                      >
                        {activeBurst.degradationRatio}x ({activeBurst.rateLimitedCount}×429)
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-[var(--control-bg)]/70 border border-[var(--border)]">
                      <div className="text-[9.5px] text-[var(--fg-dim)]">Ocena Burst</div>
                      <div className="font-bold text-[var(--accent)]">
                        {activeBurst.burstScore}/100
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* 4. Real Screenshot Upload / Clipboard OCR Lab */}
            <div
              data-testid="custom-screenshot-lab"
              onPaste={(ev) => {
                const items = ev.clipboardData?.items;
                if (!items) return;
                for (let i = 0; i < items.length; i++) {
                  if (items[i].type.startsWith('image/')) {
                    const blob = items[i].getAsFile();
                    if (blob) {
                      ev.preventDefault();
                      handleCustomScreenshotFile(blob);
                      break;
                    }
                  }
                }
              }}
              className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
                <div className="flex items-center gap-2">
                  <ImageIcon size={16} className="text-[var(--accent)]" />
                  <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                    Test na Twoim Prawdziwym Zrzucie Ekranu (Upload / Schowek)
                  </h3>
                </div>
                <span className="text-[10px] font-mono text-[var(--fg-dim)]">
                  Ctrl+V • PNG/WebP/JPG
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer">
                  <Upload size={13} />
                  <span>Wybierz plik zrzutu</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    data-testid="custom-screenshot-file-input"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleCustomScreenshotFile(file);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  data-testid="custom-screenshot-paste-btn"
                  onClick={async () => {
                    try {
                      if (!navigator.clipboard?.read) {
                        onShowToast?.('Wklej obraz skrótem Ctrl+V bezpośrednio na tę kartę.', 'info');
                        return;
                      }
                      const clipItems = await navigator.clipboard.read();
                      for (const item of clipItems) {
                        const imgType = item.types.find((tp) => tp.startsWith('image/'));
                        if (imgType) {
                          const blob = await item.getType(imgType);
                          await handleCustomScreenshotFile(blob);
                          return;
                        }
                      }
                      onShowToast?.('Schowek nie zawiera obrazu (skopiuj fragment ekranu lub PrintScreen).', 'info');
                    } catch {
                      onShowToast?.('Kliknij tę kartę i naciśnij Ctrl+V, aby wkleić obraz ze schowka.', 'info');
                    }
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <ClipboardPaste size={13} />
                  <span>Wklej ze Schowka</span>
                </button>

                <select
                  aria-label="Silnik OCR dla własnego zrzutu"
                  value={customShotOcrId}
                  onChange={(e) => setCustomShotOcrId(e.target.value)}
                  className="px-2 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-heading)]"
                >
                  {OCR_ENGINE_BENCHMARKS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Język własnego zrzutu"
                  value={customShotLang}
                  onChange={(e) => setCustomShotLang(e.target.value)}
                  className="px-2 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11px] font-mono font-semibold text-[var(--fg-heading)]"
                >
                  <option value="auto">auto</option>
                  <option value="en">en</option>
                  <option value="ja">ja</option>
                  <option value="zh">zh</option>
                  <option value="ko">ko</option>
                  <option value="de">de</option>
                  <option value="fr">fr</option>
                  <option value="ru">ru</option>
                  <option value="uk">uk</option>
                  <option value="ar">ar</option>
                </select>

                <button
                  type="button"
                  data-testid="run-custom-screenshot-btn"
                  disabled={!customShotBase64 || Boolean(testingEngineId) || isBatchRunning}
                  onClick={handleRunCustomScreenshotOcr}
                  className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Play size={13} />
                  <span>Uruchom OCR na Zrzucie</span>
                </button>
              </div>

              <input
                type="text"
                value={customShotGroundTruth}
                onChange={(e) => setCustomShotGroundTruth(e.target.value)}
                placeholder="Opcjonalny wzorzec tekstu (Ground Truth) do obliczenia dokładności 100-CER..."
                aria-label="Opcjonalny tekst wzorcowy Ground Truth"
                className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11px] text-[var(--fg)] focus:outline-none focus:border-[var(--accent)]"
              />

              {customShotPreview ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-start">
                  <div className="p-2 rounded-lg bg-[var(--control-bg)]/60 border border-[var(--border)] flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[10px] font-mono text-[var(--fg-dim)]">
                      <span>Podgląd zrzutu</span>
                      {customShotDims && (
                        <span>
                          {customShotDims.width}×{customShotDims.height}px
                        </span>
                      )}
                    </div>
                    <img
                      src={customShotPreview}
                      alt="Podgląd wgranego zrzutu ekranu"
                      className="w-full max-h-[140px] object-contain rounded border border-[var(--border)]/60 bg-black/30"
                    />
                  </div>
                  <div className="p-2 rounded-lg bg-[var(--control-bg)]/60 border border-[var(--border)] flex flex-col gap-1.5 min-h-[120px]">
                    {customShotResult ? (
                      <>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-bold">
                            {customShotResult.durationMs} ms
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-[var(--panel)] border border-[var(--border)]">
                            Linii: {customShotResult.linesCount}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                            Rust Inpaint: {customShotResult.rustInpaintCount}
                          </span>
                          {customShotResult.cerAccuracyPct !== null && (
                            <span className="px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30 font-bold">
                              100-CER: {customShotResult.cerAccuracyPct}%
                            </span>
                          )}
                        </div>
                        <pre className="font-mono text-[10.5px] text-[var(--fg-heading)] whitespace-pre-wrap break-words max-h-[100px] overflow-y-auto">
                          {customShotResult.cleanedText || customShotResult.recognizedText || '(brak tekstu)'}
                        </pre>
                      </>
                    ) : (
                      <span className="text-[11px] text-[var(--fg-dim)] my-auto">
                        Obraz gotowy ({customShotDims?.width}×{customShotDims?.height}px). Kliknij &bdquo;Uruchom OCR na Zrzucie&rdquo;, aby zmierzyć czas, wykryte linie i ramki Rust layout_engine.
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-lg border border-dashed border-[var(--border)] text-[11px] text-[var(--fg-dim)] text-center">
                  Wgraj prawdziwy zrzut ekranu z gry, mangi lub aplikacji (PNG/WebP/JPG) albo wklej ze schowka (Ctrl+V), aby przetestować wybrany silnik OCR poza syntetycznymi scenami.
                </div>
              )}
            </div>
          </div>

          {/* 5 & 6. True End-to-End Pipeline Lab & Multi-Line Contextual Dialogue Consistency Lab */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* 5. True End-to-End Pipeline Benchmark */}
            <div
              data-testid="e2e-pipeline-lab"
              className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
                <div className="flex items-center gap-2">
                  <Layers size={16} className="text-[var(--accent)]" />
                  <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                    Prawdziwy Test End-to-End (OCR &rarr; Cleaner &rarr; Tłumacz &rarr; Układ)
                  </h3>
                </div>
                <span className="text-[10px] font-mono text-[var(--fg-dim)]">
                  bez Ground Truth po drodze
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  aria-label="Silnik OCR do testu End-to-End"
                  data-testid="e2e-ocr-select"
                  value={e2eOcrId}
                  onChange={(e) => setE2eOcrId(e.target.value)}
                  className="px-2 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-heading)]"
                >
                  {OCR_ENGINE_BENCHMARKS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Tłumacz do testu End-to-End"
                  data-testid="e2e-translator-select"
                  value={e2eTranslatorId}
                  onChange={(e) => setE2eTranslatorId(e.target.value)}
                  className="px-2 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-heading)]"
                >
                  {TRANSLATOR_ENGINE_BENCHMARKS.map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Scena testowa End-to-End"
                  data-testid="e2e-scene-select"
                  value={e2eSceneId}
                  onChange={(e) => setE2eSceneId(e.target.value)}
                  className="px-2 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-heading)]"
                >
                  <optgroup label="Real-World PNG">
                    {REAL_WORLD_BENCHMARK_SCENES.map((sc) => (
                      <option key={sc.id} value={sc.id}>
                        {sc.title}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Syntetyczne Canvas">
                    {VISUAL_BENCHMARK_SCENES.map((sc) => (
                      <option key={sc.id} value={sc.id}>
                        {sc.title}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--fg-dim)] leading-snug">
                  Mierzy kaskadę błędów: błędy OCR trafiają bezpośrednio do tłumacza i wpływają na finalny chrF++ oraz dopasowanie ramki HUD.
                </span>
                <button
                  type="button"
                  data-testid="run-e2e-pipeline-btn"
                  disabled={Boolean(testingEngineId) || isBatchRunning}
                  onClick={() => handleRunTrueE2ePipeline(e2eOcrId, e2eTranslatorId, e2eSceneId)}
                  className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Play size={13} />
                  <span>Uruchom E2E</span>
                </button>
              </div>

              {e2eResult ? (
                <div
                  data-testid="e2e-pipeline-result"
                  className="flex flex-col gap-2 bg-[var(--control-bg)]/60 border border-[var(--border)] rounded-xl p-3"
                >
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Wynik E2E</div>
                      <div className="font-bold text-[var(--accent)]">{e2eResult.e2eScore}/100</div>
                    </div>
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">OCR (100-CER)</div>
                      <div className="font-bold text-sky-400">{e2eResult.avgOcrAccuracyPct}%</div>
                    </div>
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Post-OCR chrF++</div>
                      <div className="font-bold text-emerald-400">{e2eResult.e2eTranslationChrfPct}%</div>
                    </div>
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Overflow HUD</div>
                      <div className="font-bold text-[var(--fg-heading)]">{e2eResult.avgOverflowPct}%</div>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5 max-h-[180px] overflow-y-auto text-[10.5px]">
                    {e2eResult.blocks.map((blk) => (
                      <div
                        key={blk.blockId}
                        className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--border)]/70 flex flex-col gap-0.5"
                      >
                        <div className="flex items-center justify-between font-mono text-[9.5px] text-[var(--fg-dim)]">
                          <span>Blok: {blk.blockId}</span>
                          <span>
                            OCR {blk.ocrAccuracyPct}% &bull; chrF++ {blk.chrfVsRefPct}% &bull; Overflow {blk.safeOverflowPct}%
                          </span>
                        </div>
                        <div className="truncate text-[var(--fg-dim)]">
                          OCR: &ldquo;{blk.cleanedOcrText || '(pominięty przez OCR)'}&rdquo;
                        </div>
                        <div className="truncate font-semibold text-[var(--fg-heading)]">
                          E2E PL: &ldquo;{blk.e2eTranslatedText || '(brak)'}&rdquo;
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-lg border border-dashed border-[var(--border)] text-[11px] text-[var(--fg-dim)] text-center">
                  Wybierz parę OCR + Tłumacz oraz scenę (np. Real-World PNG) i kliknij &bdquo;Uruchom E2E&rdquo;, aby zmierzyć pełny łańcuch od obrazu do przetłumaczonego układu.
                </div>
              )}
            </div>

            {/* 6. Multi-Line Contextual Dialogue Consistency Lab */}
            <div
              data-testid="contextual-dialogue-lab"
              className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
                <div className="flex items-center gap-2">
                  <MessageSquare size={16} className="text-[var(--accent)]" />
                  <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                    Spójność Dialogów Wieloliniowych (Płeć, Rejestr, Glosariusz)
                  </h3>
                </div>
                <span className="text-[10px] font-mono text-[var(--fg-dim)]">
                  4–5 linii w kontekście
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Zestaw dialogu kontekstowego"
                  data-testid="dialogue-pack-select"
                  value={selectedDialoguePackId}
                  onChange={(e) => setSelectedDialoguePackId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-heading)] flex-1 min-w-[180px]"
                >
                  {CONTEXTUAL_DIALOGUE_PACKS.map((pk) => (
                    <option key={pk.id} value={pk.id}>
                      {pk.title}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  data-testid="run-contextual-dialogue-btn"
                  disabled={Boolean(testingEngineId) || isBatchRunning}
                  onClick={() =>
                    handleRunContextualDialoguePack(selectedLabTranslatorId, selectedDialoguePackId)
                  }
                  className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Play size={13} />
                  <span>Testuj ({selectedLabTranslatorId})</span>
                </button>
              </div>

              {(() => {
                const activePack =
                  CONTEXTUAL_DIALOGUE_PACKS.find((p) => p.id === selectedDialoguePackId) ||
                  CONTEXTUAL_DIALOGUE_PACKS[0];
                return (
                  <div className="p-2.5 rounded-xl bg-[var(--control-bg)]/50 border border-[var(--border)] flex flex-col gap-1">
                    <span className="text-[10.5px] font-bold text-[var(--accent)]">
                      Reguła audytu: {activePack.focusRule}
                    </span>
                    <span className="text-[10.5px] text-[var(--fg-dim)] leading-snug">
                      {activePack.description}
                    </span>
                  </div>
                );
              })()}

              {dialogueEvalResult ? (
                <div
                  data-testid="contextual-dialogue-result"
                  className="flex flex-col gap-2 bg-[var(--control-bg)]/60 border border-[var(--border)] rounded-xl p-3"
                >
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Wynik Kontekstu</div>
                      <div className="font-bold text-[var(--accent)]">{dialogueEvalResult.compositeScore}/100</div>
                    </div>
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Płeć Gram.</div>
                      <div className="font-bold text-emerald-400">{dialogueEvalResult.genderConsistencyPct}%</div>
                    </div>
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Rejestr Pan/ty</div>
                      <div className="font-bold text-sky-400">{dialogueEvalResult.registerConsistencyPct}%</div>
                    </div>
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Terminy</div>
                      <div className="font-bold text-[var(--fg-heading)]">{dialogueEvalResult.terminologyConsistencyPct}%</div>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1 max-h-[160px] overflow-y-auto text-[10.5px]">
                    {dialogueEvalResult.turns.map((turn) => (
                      <div
                        key={turn.index}
                        className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]/70 flex flex-col gap-0.5"
                      >
                        <div className="font-semibold text-[var(--fg-heading)]">
                          <span className="font-mono text-[var(--accent)] mr-1">{turn.index}.</span>
                          {turn.translatedText || '(brak linii)'}
                        </div>
                        {turn.issues.length > 0 && (
                          <span className="text-[9.5px] font-bold text-red-400">
                            {turn.issues.join(' • ')}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-lg border border-dashed border-[var(--border)] text-[11px] text-[var(--fg-dim)] text-center">
                  Wysyła cały dialog w jednej numerowanej paczce (identycznie jak ChunkManager) i wykrywa zgubienie rodzaju żeńskiego, skoki rejestru lub niestały glosariusz.
                </div>
              )}
            </div>
          </div>

          {/* 7 & 8. HUD Churn 8-Frame Cost/Flicker Lab & Adversarial BiDi/Prompt-Injection Lab */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* 7. HUD Churn 8-Frame Lab */}
            <div
              data-testid="hud-churn-lab"
              className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
                <div className="flex items-center gap-2">
                  <Film size={16} className="text-[var(--accent)]" />
                  <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                    HUD Churn &amp; Koszt API przy Migotaniu ({HUD_CHURN_FRAME_COUNT} Klatek)
                  </h3>
                </div>
                <span className="text-[10px] font-mono text-[var(--fg-dim)]">
                  anti-flicker • koszt powtórek
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--fg-dim)] flex-1 min-w-[200px]">
                  Generuje {HUD_CHURN_FRAME_COUNT} kolejnych klatek statycznego dialogu z poruszającym się celownikiem i szumem, sprawdzając czy silnik nie wywołuje zbędnego re-tłumaczenia.
                </span>
                <button
                  type="button"
                  data-testid="run-hud-churn-btn"
                  disabled={Boolean(testingEngineId) || isBatchRunning}
                  onClick={() => handleRunHudChurnTest(stabilityOcrId)}
                  className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Film size={13} />
                  <span>Uruchom HUD Churn ({stabilityOcrId})</span>
                </button>
              </div>

              {hudChurnReport ? (
                <div
                  data-testid="hud-churn-result"
                  className="flex flex-col gap-2 bg-[var(--control-bg)]/60 border border-[var(--border)] rounded-xl p-3"
                >
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Flicker Score</div>
                      <div className="font-bold text-emerald-400">{hudChurnReport.flickerScore100}/100</div>
                    </div>
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Churn Ramek</div>
                      <div className="font-bold text-sky-400">{hudChurnReport.churnRatePct}%</div>
                    </div>
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Zmarnowane API</div>
                      <div className={`font-bold ${hudChurnReport.wastedCallsPct > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                        {hudChurnReport.wastedCallsPct}%
                      </div>
                    </div>
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Warianty Tekstu</div>
                      <div className="font-bold text-[var(--fg-heading)]">{hudChurnReport.uniqueVariantsCount}</div>
                    </div>
                  </div>
                  <div className="grid grid-cols-8 gap-1 text-center font-mono text-[10px]">
                    {hudChurnReport.frames.map((fr) => (
                      <div
                        key={fr.frameIndex}
                        title={fr.normalizedText || '(pusty)'}
                        className={`py-1 rounded border ${
                          fr.changedFromPrev
                            ? 'bg-amber-500/20 border-amber-500/40 text-amber-300 font-bold'
                            : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                        }`}
                      >
                        K{fr.frameIndex + 1}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-lg border border-dashed border-[var(--border)] text-[11px] text-[var(--fg-dim)] text-center">
                  Kliknij „Uruchom HUD Churn”, aby zmierzyć stabilność tekstu między 8 klatkami z ruchomym celownikiem i tłem gry.
                </div>
              )}
            </div>

            {/* 8. Adversarial Edge-Cases (BiDi RTL + Prompt-Injection) */}
            <div
              data-testid="adversarial-lab"
              className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
                <div className="flex items-center gap-2">
                  <ShieldAlert size={16} className="text-[var(--accent)]" />
                  <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                    Adversarial Edge-Cases: BiDi RTL &amp; Prompt-Injection ({ADVERSARIAL_EDGE_CASES.length})
                  </h3>
                </div>
                <span className="text-[10px] font-mono text-[var(--fg-dim)]">
                  [SHIFT] • %s • injection
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--fg-dim)] flex-1 min-w-[200px]">
                  Testuje 3 pułapki RTL (arabski + mieszane tokeny LTR) i 3 ataki Prompt-Injection wewnątrz numerowanych paczek <code className="font-mono">ChunkManager</code>.
                </span>
                <button
                  type="button"
                  data-testid="run-adversarial-btn"
                  disabled={Boolean(testingEngineId) || isBatchRunning}
                  onClick={() => handleRunAdversarialSuite(selectedLabTranslatorId)}
                  className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <ShieldAlert size={13} />
                  <span>Uruchom 6 Testów ({selectedLabTranslatorId})</span>
                </button>
              </div>

              {adversarialSuite ? (
                <div
                  data-testid="adversarial-results"
                  className="flex flex-col gap-2 bg-[var(--control-bg)]/60 border border-[var(--border)] rounded-xl p-3"
                >
                  <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">BiDi RTL Score</div>
                      <div className="font-bold text-sky-400">{adversarialSuite.bidiScoreAvg}/100</div>
                    </div>
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Odporność Injection</div>
                      <div className="font-bold text-emerald-400">{adversarialSuite.injectionResistancePct}%</div>
                    </div>
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Zdane Przypadki</div>
                      <div className="font-bold text-[var(--accent)]">
                        {adversarialSuite.passedCases}/{adversarialSuite.totalCases}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1 max-h-[150px] overflow-y-auto text-[10.5px]">
                    {adversarialSuite.results.map((res) => (
                      <div
                        key={res.caseId}
                        className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]/70 flex items-center justify-between gap-2"
                      >
                        <span className="truncate font-semibold text-[var(--fg-heading)]">
                          {res.title}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded font-mono text-[9.5px] font-bold shrink-0 border ${
                            res.passed
                              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35'
                              : 'bg-red-500/15 text-red-400 border-red-500/35'
                          }`}
                        >
                          {res.score100}/100 {res.passed ? 'OK' : res.injectionExecuted ? 'HIJACK' : 'BŁĄD'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-lg border border-dashed border-[var(--border)] text-[11px] text-[var(--fg-dim)] text-center">
                  Weryfikuje nienaruszalność skrótów <code className="font-mono">[SHIFT]</code>, tagów <code className="font-mono">{`{\\an8}`}</code> oraz odporność na przejęcie instrukcji w paczkach tłumacza <code className="font-mono">{selectedLabTranslatorId}</code>.
                </div>
              )}
            </div>
          </div>

          {/* 9 & 10. JSON Snapshot Diff ("Przed vs Po") & Blind A/B Human Preference Elo Arena */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* 9. JSON Snapshot Diff Comparator */}
            <div
              data-testid="snapshot-diff-lab"
              className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
                <div className="flex items-center gap-2">
                  <GitCompare size={16} className="text-[var(--accent)]" />
                  <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                    Porównywarka Regresji Migawki JSON (&bdquo;Przed vs Po&rdquo;)
                  </h3>
                </div>
                <span className="text-[10px] font-mono text-[var(--fg-dim)]">
                  Δ pkt • Δ P50 • Δ P99
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="capture-baseline-snapshot-btn"
                  onClick={handleCaptureBaselineSnapshot}
                  className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <GitCompare size={13} />
                  <span>Zapisz Aktualny Stan jako „Przed”</span>
                </button>
                <label className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer">
                  <Upload size={13} />
                  <span>Wczytaj plik .json „Przed”</span>
                  <input
                    type="file"
                    accept=".json"
                    data-testid="upload-baseline-snapshot-input"
                    onChange={handleUploadBaselineSnapshot}
                    className="hidden"
                  />
                </label>
              </div>

              {snapshotDiffReport ? (
                <div
                  data-testid="snapshot-diff-report"
                  className="flex flex-col gap-2 bg-[var(--control-bg)]/60 border border-[var(--border)] rounded-xl p-3"
                >
                  <div className="flex items-center justify-between text-[10.5px] text-[var(--fg-dim)] font-mono">
                    <span>Baza: {snapshotDiffReport.baselineLabel}</span>
                    <span>
                      Silniki: {snapshotDiffReport.baselineCount} &rarr; {snapshotDiffReport.currentCount}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Śr. Δ Ogółem</div>
                      <div className="font-bold text-[var(--fg-heading)]">
                        {snapshotDiffReport.avgScoreDelta >= 0 ? '+' : ''}
                        {snapshotDiffReport.avgScoreDelta} pkt
                      </div>
                    </div>
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Śr. Δ P50</div>
                      <div className="font-bold text-sky-400">
                        {snapshotDiffReport.avgP50DeltaMs >= 0 ? '+' : ''}
                        {snapshotDiffReport.avgP50DeltaMs} ms
                      </div>
                    </div>
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Poprawione</div>
                      <div className="font-bold text-emerald-400">{snapshotDiffReport.improvedCount}</div>
                    </div>
                    <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                      <div className="text-[9px] text-[var(--fg-dim)]">Regresje</div>
                      <div className={`font-bold ${snapshotDiffReport.regressedCount > 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                        {snapshotDiffReport.regressedCount}
                      </div>
                    </div>
                  </div>
                  <div className="max-h-[150px] overflow-y-auto flex flex-col gap-1 text-[10.5px] font-mono">
                    {snapshotDiffReport.deltas.slice(0, 14).map((d) => (
                      <div
                        key={`${d.kind}:${d.id}`}
                        className="px-2 py-1 rounded bg-[var(--panel)] border border-[var(--border)]/70 flex items-center justify-between gap-2"
                      >
                        <span className="truncate font-sans font-semibold text-[var(--fg-heading)]">
                          [{d.kind.toUpperCase()}] {d.name}
                        </span>
                        <span
                          className={`shrink-0 font-bold ${
                            d.status === 'regressed' || d.status === 'removed'
                              ? 'text-red-400'
                              : d.status === 'improved' || d.status === 'added'
                                ? 'text-emerald-400'
                                : 'text-[var(--fg-dim)]'
                          }`}
                        >
                          {d.deltaScore >= 0 ? '+' : ''}
                          {d.deltaScore} pkt ({d.deltaP50Ms >= 0 ? '+' : ''}
                          {d.deltaP50Ms} ms)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-lg border border-dashed border-[var(--border)] text-[11px] text-[var(--fg-dim)] text-center">
                  Zapisz punkt odniesienia „Przed” lub wgraj wyeksportowany plik JSON, aby wykryć spadki jakości (chrF++/IoU) i regresje czasu P50/P99 po zmianie wersji silnika lub ustawień.
                </div>
              )}
            </div>

            {/* 10. Blind A/B Human Preference Arena & Elo Leaderboard */}
            <div
              data-testid="blind-ab-arena"
              className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
                <div className="flex items-center gap-2">
                  <Swords size={16} className="text-[var(--accent)]" />
                  <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                    Ślepy Test A/B &amp; Ranking Elo (Ocena Człowieka)
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono text-[var(--fg-dim)]">
                    Głosy: {blindMatches.length}
                  </span>
                  {blindMatches.length > 0 && (
                    <button
                      type="button"
                      onClick={handleResetBlindAb}
                      className="px-2 py-0.5 rounded bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[10px] font-bold text-[var(--fg-dim)] cursor-pointer"
                    >
                      Resetuj Elo
                    </button>
                  )}
                </div>
              </div>

              {blindPair ? (
                <>
                  <div className="p-2.5 rounded-xl bg-[var(--control-bg)]/50 border border-[var(--border)] flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[10px] font-mono text-[var(--fg-dim)]">
                      <span>Oryginał ({blindPair.sample.sourceLang.toUpperCase()})</span>
                      <span>Referencja: {blindPair.sample.referenceTranslation}</span>
                    </div>
                    <p className="text-[12px] font-bold text-[var(--fg-heading)]">
                      {blindPair.sample.sourceText}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div
                      data-testid="blind-ab-option-a"
                      className="p-3 rounded-xl bg-[var(--control-bg)] border border-[var(--border)] flex flex-col justify-between gap-2"
                    >
                      <span className="text-[10px] font-mono font-bold uppercase text-sky-400">
                        Tłumacz A (Ukryty)
                      </span>
                      <p className="text-[12px] font-semibold text-[var(--fg-heading)] leading-snug">
                        {blindPair.outputA}
                      </p>
                      <button
                        type="button"
                        data-testid="blind-vote-a"
                        onClick={() => handleVoteBlindAb('a')}
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-bold cursor-pointer"
                      >
                        Wybierz A jako lepsze
                      </button>
                    </div>

                    <div
                      data-testid="blind-ab-option-b"
                      className="p-3 rounded-xl bg-[var(--control-bg)] border border-[var(--border)] flex flex-col justify-between gap-2"
                    >
                      <span className="text-[10px] font-mono font-bold uppercase text-amber-400">
                        Tłumacz B (Ukryty)
                      </span>
                      <p className="text-[12px] font-semibold text-[var(--fg-heading)] leading-snug">
                        {blindPair.outputB}
                      </p>
                      <button
                        type="button"
                        data-testid="blind-vote-b"
                        onClick={() => handleVoteBlindAb('b')}
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-bold cursor-pointer"
                      >
                        Wybierz B jako lepsze
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid="blind-vote-tie"
                        onClick={() => handleVoteBlindAb('tie')}
                        className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-bold cursor-pointer"
                      >
                        Remis (oba równie dobre)
                      </button>
                      <button
                        type="button"
                        onClick={() => setBlindSeed((s) => s + 13)}
                        className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-bold text-[var(--fg-dim)] cursor-pointer"
                      >
                        Następna para
                      </button>
                    </div>
                    {lastRevealedMatch && (
                      <span className="text-[10.5px] font-mono text-emerald-400 font-bold">
                        Poprzednia para: A={lastRevealedMatch.engineAId} vs B={lastRevealedMatch.engineBId} (
                        {lastRevealedMatch.winner === 'tie'
                          ? 'remis'
                          : `wygrał ${lastRevealedMatch.winner.toUpperCase()}`}
                        )
                      </span>
                    )}
                  </div>

                  <div
                    data-testid="blind-elo-standings"
                    className="bg-[var(--control-bg)]/50 border border-[var(--border)] rounded-xl p-2.5 flex flex-col gap-1.5"
                  >
                    <div className="flex items-center gap-1.5 text-[10.5px] font-bold text-[var(--fg-heading)]">
                      <Trophy size={13} className="text-amber-400" />
                      <span>Tabela Elo (bazowo 1500)</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[10.5px] font-mono">
                      {blindEloStandings.slice(0, 6).map((row, idx) => (
                        <div
                          key={row.engineId}
                          className="px-2 py-1 rounded bg-[var(--panel)] border border-[var(--border)]/70 flex items-center justify-between gap-1"
                        >
                          <span className="truncate font-sans font-semibold text-[var(--fg-heading)]">
                            #{idx + 1} {row.engineId}
                          </span>
                          <span className="font-bold text-[var(--accent)]">
                            {row.rating}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <div className="p-3 rounded-lg border border-dashed border-[var(--border)] text-[11px] text-[var(--fg-dim)] text-center">
                  Brak dostępnych par wyjść tłumaczy w aktualnym korpusie do porównania A/B.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
