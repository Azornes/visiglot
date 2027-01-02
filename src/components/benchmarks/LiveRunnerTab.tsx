import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  ClipboardPaste,
  Cpu,
  Download,
  Eye,
  FlaskConical,
  Image as ImageIcon,
  Play,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import type { AppSettings } from '../../types';
import {
  ALL_VISUAL_BENCHMARK_SCENES,
  BENCHMARK_SCHEMA_VERSION,
  EMPTY_FRAME_BENCHMARK_SCENES,
  OCR_ENGINE_BENCHMARKS,
  REAL_WORLD_BENCHMARK_SCENES,
  TRANSLATION_BENCHMARK_CORPUS,
  TRANSLATOR_ENGINE_BENCHMARKS,
  VISUAL_BENCHMARK_SCENES,
  type AdversarialSuiteSummary,
  type AssSrtDeepAuditResult,
  type BlindAbPairChoice,
  type BurstStressReport,
  type ContextualDialogueEvaluation,
  type ContrastiveSuiteResult,
  type DegradationSweepReport,
  type DiacriticsRtlOcrReport,
  type E2ePipelineBenchmarkResult,
  type FrameStabilityReport,
  type FuzzyCacheBenchmarkResult,
  type GlossaryComplianceResult,
  type HardwareTelemetryInfo,
  type HudBatchBenchmarkResult,
  type HudChurnReport,
  type HybridVsSingleComparison,
  type LiveBenchmarkRunSummary,
  type LlmJudgeEvaluation,
  type NoisyOcrE2eResult,
  type PairwiseLlmJudgeResult,
  type ProcessResourceDelta,
  type ScraperPreflightReport,
  type SttBenchmarkResult,
  type SubtitleChunkBenchmarkResult,
  type TranslationBenchmarkSample,
  type TranslationSampleEvaluation,
  type TtsBenchmarkResult,
  type DubbingLoopBenchmarkResult,
  type VisualBenchmarkScene,
} from '../../services/benchmarkEngine';
import type { MissingBenchmarksSummary } from './benchmarkPresentation';
import { formatLocaleDecimal } from './benchmarkPresentation';
import { Switch } from '../../shared-ui';
import type { BenchmarkRepeatMode, MultiRunStats } from '../../services/benchmarkEnhancements';
import type { DetailedSnapshotDiffReport } from '../../services/benchmarkSnapshotDiff';
import { CorpusLlmLabsSection } from './labs/CorpusLlmLabsSection';
import { HudStabilityLabsSection } from './labs/HudStabilityLabsSection';
import { SubtitlesSpeechLabsSection } from './labs/SubtitlesSpeechLabsSection';
import { RegressionArenaLabsSection } from './labs/RegressionArenaLabsSection';

type LabGroup = 'all' | 'corpus' | 'hud' | 'subtitles' | 'regression';

export interface LiveRunnerTabProps {
  settings: AppSettings;
  hardwareInfo: HardwareTelemetryInfo;
  realismLevel: 'clean' | 'compressed_hud';
  onChangeRealismLevel: (lvl: 'clean' | 'compressed_hud') => void;
  repeatMode: BenchmarkRepeatMode;
  onChangeRepeatMode: (mode: BenchmarkRepeatMode) => void;
  lastMultiRunStats?: { engineId: string; stats: MultiRunStats } | null;
  testedOcrCount: number;
  pendingOcrCount: number;
  testedTranslatorCount: number;
  pendingTranslatorCount: number;
  testingEngineId: string | null;
  isBatchRunning: boolean;
  liveSummary: LiveBenchmarkRunSummary | null;
  missingSummary: MissingBenchmarksSummary;
  onFillAllMissingBenchmarks: (includePending: boolean) => void;
  onCancelBatch: () => void;
  onBatchTestPendingOnPc: () => void;
  onExportJson: () => void;
  onImportJson: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRunRealWorldPack: (ocrId: string) => void;
  onRunEmptyFrameFp: (ocrId: string) => void;
  // Custom Screenshot Upload
  customShotPreview: string | null;
  customShotBase64: string | null;
  customShotDims: { width: number; height: number } | null;
  customShotOcrId: string;
  onChangeCustomShotOcrId: (id: string) => void;
  customShotLang: string;
  onChangeCustomShotLang: (lang: string) => void;
  customShotGroundTruth: string;
  onChangeCustomShotGroundTruth: (val: string) => void;
  customShotResult: {
    recognizedText: string;
    cleanedText: string;
    linesCount: number;
    rustInpaintCount: number;
    durationMs: number;
    cerAccuracyPct: number | null;
    strippedIcons: number;
  } | null;
  onCustomScreenshotFile: (blob: Blob) => void;
  onRunCustomScreenshotOcr: () => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  onNavigateSettings?: () => void;
  corpusDirection: 'main' | 'cross_lang' | 'dictionary' | 'contrastive';
  onChangeCorpusDirection: (dir: 'main' | 'cross_lang' | 'dictionary' | 'contrastive') => void;
  onRunExtendedCorpusPack?: (translatorId: string, mode: 'cross_lang' | 'dictionary') => void;
  contrastiveResult?: ContrastiveSuiteResult | null;
  onRunContrastiveSuite?: (translatorId: string) => void;
  corpusDomainFilter: string;
  onChangeCorpusDomainFilter: (dom: string) => void;
  filteredCorpusSamples: TranslationBenchmarkSample[];
  selectedCorpusSample: TranslationBenchmarkSample;
  onChangeSelectedCorpusSampleId: (id: string) => void;
  corpusSampleEvaluations: TranslationSampleEvaluation[];
  llmJudgeByKey: Record<string, LlmJudgeEvaluation>;
  evaluatingJudgeKey: string | null;
  llmJudgeError: string | null;
  onEvaluateLlmJudge: (
    sample: TranslationBenchmarkSample,
    engineId: string,
    candidateTranslation: string
  ) => void;
  stabilityOcrId: string;
  onChangeStabilityOcrId: (id: string) => void;
  stabilityReport: FrameStabilityReport | null;
  dpiScaleReport: Array<{
    scale: number;
    label: string;
    durationMs: number;
    cerAccuracyPct: number;
    linesCount: number;
  }> | null;
  onTestOcrStability: (ocrId: string) => void;
  onRunDpiScaleTest: (ocrId: string) => void;
  selectedNoisySampleId: string;
  onChangeSelectedNoisySampleId: (id: string) => void;
  selectedLabTranslatorId: string;
  onChangeSelectedLabTranslatorId: (id: string) => void;
  noisyBenchResult: NoisyOcrE2eResult | null;
  onTestNoisyOcrE2E: (translatorId: string, sampleId: string) => void;
  selectedChunkPackId: string;
  onChangeSelectedChunkPackId: (id: string) => void;
  chunkBenchResult: SubtitleChunkBenchmarkResult | null;
  onTestSubtitleChunkPack: (translatorId: string, packId: string) => void;
  burstTranslatorId: string;
  onChangeBurstTranslatorId: (id: string) => void;
  burstReport: BurstStressReport | null;
  onRunBurstStressTest: (translatorId: string) => void;
  e2eOcrId: string;
  onChangeE2eOcrId: (id: string) => void;
  e2eTranslatorId: string;
  onChangeE2eTranslatorId: (id: string) => void;
  e2eSceneId: string;
  onChangeE2eSceneId: (id: string) => void;
  e2eResult: E2ePipelineBenchmarkResult | null;
  onRunTrueE2ePipeline: (ocrId: string, translatorId: string, sceneId: string) => void;
  selectedDialoguePackId: string;
  onChangeSelectedDialoguePackId: (id: string) => void;
  dialogueEvalResult: ContextualDialogueEvaluation | null;
  onRunContextualDialoguePack: (translatorId: string, packId: string) => void;
  hudChurnReport: HudChurnReport | null;
  onRunHudChurnTest: (ocrId: string) => void;
  adversarialSuite: AdversarialSuiteSummary | null;
  onRunAdversarialSuite: (translatorId: string) => void;
  snapshotDiffReport: DetailedSnapshotDiffReport | null;
  onCaptureBaselineSnapshot: () => void;
  onUploadBaselineSnapshot: (e: React.ChangeEvent<HTMLInputElement>) => void;
  blindPair: BlindAbPairChoice | null;
  blindMatchesCount: number;
  lastRevealedMatch: {
    engineAId: string;
    engineBId: string;
    winner: 'a' | 'b' | 'tie';
  } | null;
  blindEloStandings: Array<{ engineId: string; rating: number }>;
  onVoteBlindAb: (winner: 'a' | 'b' | 'tie') => void;
  onResetBlindAb: () => void;
  onNextBlindSeed: () => void;
  pairwiseJudgeResult?: PairwiseLlmJudgeResult | null;
  isRunningPairwiseJudge?: boolean;
  onRunPairwiseLlmJudge?: () => void;
  onCopyMarkdownReport: () => void;
  selectedHudBatchPackId: string;
  onChangeSelectedHudBatchPackId: (id: string) => void;
  hudBatchResult: HudBatchBenchmarkResult | null;
  onRunHudBatchTest: (translatorId: string, packId: string) => void;
  diacriticsRtlReport: DiacriticsRtlOcrReport | null;
  onRunDiacriticsRtlTest: (ocrId: string) => void;
  degradationSweepReport: DegradationSweepReport | null;
  onRunDegradationSweep: (ocrId: string) => void;
  assDeepAuditResult: AssSrtDeepAuditResult | null;
  onRunAssDeepAudit: (translatorId: string) => void;
  glossaryResult: GlossaryComplianceResult | null;
  onRunGlossaryCompliance: (translatorId: string) => void;
  fuzzyCacheReport: FuzzyCacheBenchmarkResult | null;
  onRunFuzzyCacheBenchmark: () => void;
  // Phase 3 Labs (Points 1, 4, 5, 6)
  customScenes: VisualBenchmarkScene[];
  onSaveCustomScreenshotAsScene: () => void;
  onDeleteCustomScene: (sceneId: string) => void;
  onOpenSceneInInspector: (sceneId: string) => void;
  resourceDelta: ProcessResourceDelta | null;
  onSampleResourceMetrics: () => void;
  preflightReport: ScraperPreflightReport | null;
  onRunScraperPreflight: () => void;
  selectedHybridComboId: string;
  onChangeSelectedHybridComboId: (id: string) => void;
  hybridVsSingleComparison: HybridVsSingleComparison | null;
  onRunHybridVsSingleBenchmark: (comboId: string) => void;
  sttEngineId: string;
  onChangeSttEngineId: (id: string) => void;
  sttResult: SttBenchmarkResult | null;
  onRunSttBenchmark: (engineId: string) => void;
  ttsEngineId: string;
  onChangeTtsEngineId: (id: string) => void;
  ttsResult: TtsBenchmarkResult | null;
  onRunTtsBenchmark: (engineId: string) => void;
  dubbingResult?: DubbingLoopBenchmarkResult | null;
  onRunDubbingBenchmark?: (ttsId: string, sttId: string) => void;
  getScoreCellColor: (score: number) => string;
}

export const LiveRunnerTab: React.FC<LiveRunnerTabProps> = (props) => {
  const {
    settings,
    hardwareInfo,
    realismLevel,
    onChangeRealismLevel,
    repeatMode,
    onChangeRepeatMode,
    lastMultiRunStats,
    testedOcrCount,
    pendingOcrCount,
    testedTranslatorCount,
    pendingTranslatorCount,
    testingEngineId,
    isBatchRunning,
    liveSummary,
    missingSummary,
    onFillAllMissingBenchmarks,
    onCancelBatch,
    onBatchTestPendingOnPc,
    onExportJson,
    onImportJson,
    onRunRealWorldPack,
    onRunEmptyFrameFp,
    customShotPreview,
    customShotBase64,
    customShotDims,
    customShotOcrId,
    onChangeCustomShotOcrId,
    customShotLang,
    onChangeCustomShotLang,
    customShotGroundTruth,
    onChangeCustomShotGroundTruth,
    customShotResult,
    onCustomScreenshotFile,
    onRunCustomScreenshotOcr,
    onShowToast,
    e2eOcrId,
    onCopyMarkdownReport,
    customScenes,
    onSaveCustomScreenshotAsScene,
    onDeleteCustomScene,
    onOpenSceneInInspector,
    resourceDelta,
    onSampleResourceMetrics,
  } = props;
  const { t, i18n } = useTranslation();
  const [showAdvancedLabs, setShowAdvancedLabs] = useState<boolean>(false);
  const [activeLabGroup, setActiveLabGroup] = useState<LabGroup>('corpus');
  const [includePendingInMissing, setIncludePendingInMissing] = useState<boolean>(false);

  const showGroup = (group: Exclude<LabGroup, 'all'>) =>
    activeLabGroup === 'all' || activeLabGroup === group;

  const missingActionCount =
    missingSummary.totalMissingQuickItems +
    (includePendingInMissing ? missingSummary.totalPendingEngines : 0);

  return (
    <div className="flex flex-col gap-4">
      {/* PRIMARY ZONE 1: Quick Test Action Banner */}
      <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-col gap-1 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <CheckCircle2 size={17} className="text-emerald-400 shrink-0" />
            <h2 className="text-[14px] font-bold text-[var(--fg-heading)]">
              {t('benchmarks.runnerTitle', {
                defaultValue: 'Quick Engine Tester on Your PC',
              })}
            </h2>
            <span className="px-2 py-0.5 rounded-md bg-[var(--control-bg)] border border-[var(--border)] text-[10px] font-semibold text-[var(--fg-dim)]">
              {t('benchmarks.runnerModeNewBadge', { defaultValue: 'Mode 1 · Untested engines' })}
            </span>
          </div>
          <p className="text-[12px] text-[var(--fg-dim)]">
            {t('benchmarks.runnerSubtitle', {
              scenes: ALL_VISUAL_BENCHMARK_SCENES.length,
              samples: TRANSLATION_BENCHMARK_CORPUS.length,
              defaultValue: `Runs local and web OCR engines (${ALL_VISUAL_BENCHMARK_SCENES.length} test scenes) and translators (${TRANSLATION_BENCHMARK_CORPUS.length} samples in 9 languages), measuring real latency and quality on your hardware.`,
            })}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 max-w-full xl:shrink-0">
          <button
            type="button"
            data-testid="run-live-benchmark-btn"
            disabled={isBatchRunning || Boolean(testingEngineId)}
            onClick={onBatchTestPendingOnPc}
            className="btn-primary px-4 py-2.5 rounded-xl font-bold text-[12px] flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Play size={15} />
            <span>
              {isBatchRunning
                ? t('benchmarks.runnerTestingPendingBtn', {
                    defaultValue: 'Testing pending engines...',
                  })
                : t('benchmarks.runnerTestPendingBtn', {
                    count: pendingOcrCount + pendingTranslatorCount,
                    defaultValue: `Test pending (${pendingOcrCount + pendingTranslatorCount})`,
                  })}
            </span>
          </button>

          <button
            type="button"
            data-testid="copy-markdown-report-btn"
            onClick={onCopyMarkdownReport}
            className="px-3 py-2.5 rounded-xl bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11.5px] font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <ClipboardCopy size={14} className="text-[var(--accent)]" />
            <span>
              {t('benchmarks.runnerCopyMarkdownBtn', {
                defaultValue: 'Copy Markdown Report',
              })}
            </span>
          </button>

          <button
            type="button"
            onClick={onExportJson}
            className="px-3 py-2.5 rounded-xl bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11.5px] font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Download size={14} />
            <span>{t('benchmarks.exportJson', { defaultValue: 'Export JSON' })}</span>
          </button>

          <label className="px-3 py-2.5 rounded-xl bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11.5px] font-bold flex items-center gap-1.5 cursor-pointer">
            <Upload size={14} />
            <span>{t('benchmarks.runnerImportJsonBtn', { defaultValue: 'Import JSON' })}</span>
            <input
              type="file"
              accept=".json"
              onChange={onImportJson}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* PRIMARY ZONE 1B: One-Click Fill Missing Benchmarks */}
      <div
        data-testid="missing-benchmarks-panel"
        className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5"
      >
        <div className="flex flex-col gap-2 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles size={16} className="text-[var(--accent)] shrink-0" />
            <h3 className="text-[13.5px] font-bold text-[var(--fg-heading)]">
              {t('benchmarks.fillMissingTitle', {
                defaultValue: 'Fill missing measurements and new tests',
              })}
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-[var(--control-bg)] border border-[var(--border)] text-[10px] font-semibold text-[var(--fg-dim)]">
              {t('benchmarks.runnerModeGapsBadge', { defaultValue: 'Mode 2 · Missing runs only' })}
            </span>
          </div>
          <p className="text-[11.5px] text-[var(--fg-dim)] leading-snug">
            {t('benchmarks.fillMissingSubtitle', {
              defaultValue:
                'Runs only missing Real-World PNG scenes, Empty FP frames, Tategaki/SFX, missing translator samples, and frame stability tests without repeating completed tests.',
            })}
          </p>

          {missingSummary.totalMissingQuickItems === 0 &&
          missingSummary.totalPendingEngines === 0 ? (
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400">
              <CheckCircle2 size={14} />
              <span>
                {t('benchmarks.allBenchmarksComplete', {
                  defaultValue:
                    'All measurements complete: all scenes and corpus samples are up to date.',
                })}
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-mono tabular-nums">
              <span className="px-2 py-1 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-heading)]">
                {t('benchmarks.runnerMissingOcrScenes', { defaultValue: 'OCR scenes:' })}{' '}
                <strong className="text-[var(--accent)]">{missingSummary.totalMissingOcrScenes}</strong>{' '}
                ({missingSummary.testedOcrWithMissingScenes.length}{' '}
                {t('benchmarks.runnerEnginesShort', { defaultValue: 'eng.' })})
              </span>
              <span className="px-2 py-1 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-heading)]">
                {t('benchmarks.runnerMissingTrSamples', { defaultValue: 'Translator samples:' })}{' '}
                <strong className="text-sky-300">{missingSummary.totalMissingTranslatorSamples}</strong>{' '}
                ({missingSummary.testedTranslatorsWithMissingSamples.length}{' '}
                {t('benchmarks.runnerEnginesShort', { defaultValue: 'eng.' })})
              </span>
              <span className="px-2 py-1 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-heading)]">
                {t('benchmarks.runnerMissingStability', { defaultValue: 'Stability test:' })}{' '}
                <strong className="text-amber-300">{missingSummary.testedOcrWithoutStabilityIds.length}</strong> OCR
              </span>
              {missingSummary.totalPendingEngines > 0 && (
                <span className="px-2 py-1 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)]">
                  {t('benchmarks.runnerMissingPendingEngines', { defaultValue: 'Pending engines:' })}{' '}
                  <strong>{missingSummary.totalPendingEngines}</strong>
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 lg:shrink-0">
          {missingSummary.totalPendingEngines > 0 && (
            <div className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg)] select-none">
              <Switch
                checked={includePendingInMissing}
                disabled={isBatchRunning || Boolean(testingEngineId)}
                onChange={setIncludePendingInMissing}
                data-testid="include-pending-toggle"
              />
              <span className="tabular-nums">
                {t('benchmarks.fillMissingIncludePending', {
                  count: missingSummary.totalPendingEngines,
                  defaultValue: `Also try untested engines (${missingSummary.totalPendingEngines})`,
                })}
              </span>
            </div>
          )}

          <div className="flex items-center gap-2">
            {isBatchRunning && (
              <button
                type="button"
                data-testid="stop-batch-btn"
                onClick={onCancelBatch}
                className="px-3.5 py-2.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-red-300 font-bold text-[12px] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Square size={13} />
                <span>{t('benchmarks.stopBatchBtn', { defaultValue: 'Stop' })}</span>
              </button>
            )}

            <button
              type="button"
              data-testid="fill-missing-benchmarks-btn"
              disabled={isBatchRunning || Boolean(testingEngineId) || missingActionCount === 0}
              onClick={() => onFillAllMissingBenchmarks(includePendingInMissing)}
              className="px-4 py-2.5 rounded-xl bg-[var(--panel)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)] text-[var(--fg-heading)] font-bold text-[12px] flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap tabular-nums"
            >
              <Play size={14} />
              <span>
                {t('benchmarks.fillMissingBtn', {
                  count: missingActionCount,
                  defaultValue: `Fill missing (${missingActionCount})`,
                })}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Hardware, Repeat Mode & Realism Strip */}
      <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div
          data-testid="hardware-telemetry-strip"
          className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[var(--fg-dim)] font-mono text-[10.5px] tabular-nums"
        >
          <span className="inline-flex items-center gap-1.5 font-sans font-bold text-[var(--fg-heading)]">
            <Cpu size={14} className="text-[var(--accent)]" />
            {t('benchmarks.runnerEnvironmentLabel', {
              version: BENCHMARK_SCHEMA_VERSION,
              defaultValue: `Environment (${BENCHMARK_SCHEMA_VERSION}):`,
            })}
          </span>
          <span>
            {hardwareInfo.os.toLowerCase() === 'browser'
              ? t('benchmarks.runnerBrowserPreviewEnv', { defaultValue: 'Browser preview' })
              : `${hardwareInfo.os.toUpperCase()} (${hardwareInfo.arch})`}{' '}
            • CPU {hardwareInfo.cpuCores ?? '?'}{' '}
            {t('benchmarks.runnerThreadsShort', { defaultValue: 'threads' })}
          </span>
          {hardwareInfo.jsHeapUsedMb !== null && (
            <span>
              <span className="me-1.5 opacity-60" aria-hidden="true">•</span>
              Heap {formatLocaleDecimal(hardwareInfo.jsHeapUsedMb, i18n.language)}/{hardwareInfo.jsHeapLimitMb ?? '?'} MB
            </span>
          )}
          <span>
            <span className="me-1.5 opacity-60" aria-hidden="true">•</span>
            PP-OCRv6: {(settings.ocr.pp_ocrv6_device || 'cpu').toUpperCase()} (
            {t('benchmarks.runnerConfiguredDeviceSuffix', { defaultValue: 'cfg' })})
          </span>
          {lastMultiRunStats && (
            <span
              data-testid="multi-run-stats-badge"
              className="px-2 py-0.5 rounded bg-sky-500/12 border border-sky-500/35 text-sky-300 font-semibold"
            >
              {lastMultiRunStats.engineId} ({lastMultiRunStats.stats.runs}×): med{' '}
              {lastMultiRunStats.stats.median} ms • IQR {lastMultiRunStats.stats.iqr} ms
            </span>
          )}
          {resourceDelta && (
            <span
              data-testid="live-resource-telemetry"
              className="px-2 py-0.5 rounded bg-emerald-500/12 border border-emerald-500/30 text-emerald-300 font-semibold"
              title={`RSS ${resourceDelta.rssAfterMb} MB (Δ ${resourceDelta.rssDeltaMb >= 0 ? '+' : ''}${resourceDelta.rssDeltaMb} MB) • Peak ${resourceDelta.peakRssMb} MB • CPU ${resourceDelta.cpuDeltaMs} ms (${resourceDelta.cpuUtilizationPct}%)`}
            >
              RAM {resourceDelta.rssAfterMb} MB (Δ{resourceDelta.rssDeltaMb >= 0 ? '+' : ''}
              {resourceDelta.rssDeltaMb} MB) • CPU {resourceDelta.cpuDeltaMs} ms
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="sample-resource-metrics-btn"
            disabled={isBatchRunning || Boolean(testingEngineId)}
            onClick={onSampleResourceMetrics}
            className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)]/70 text-[var(--fg-heading)] text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
          >
            <Cpu size={11} className="text-[var(--fg-dim)]" />
            <span>{t('benchmarks.runnerMeasureRamCpuBtn', { defaultValue: 'Measure RAM/CPU' })}</span>
          </button>
          <button
            type="button"
            data-testid="run-realworld-pack-btn"
            disabled={isBatchRunning || Boolean(testingEngineId)}
            onClick={() => onRunRealWorldPack(e2eOcrId)}
            className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)]/70 text-[var(--fg-heading)] text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
          >
            <Play size={10} className="text-[var(--fg-dim)]" />
            <span>
              {t('benchmarks.runnerRealWorldBtn', {
                count: REAL_WORLD_BENCHMARK_SCENES.length,
                defaultValue: `Test Real-World PNG (${REAL_WORLD_BENCHMARK_SCENES.length})`,
              })}
            </span>
          </button>
          <button
            type="button"
            data-testid="run-empty-frame-fp-btn"
            disabled={isBatchRunning || Boolean(testingEngineId)}
            onClick={() => onRunEmptyFrameFp(e2eOcrId)}
            className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)]/70 text-[var(--fg-heading)] text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
          >
            <Play size={10} className="text-[var(--fg-dim)]" />
            <span>
              {t('benchmarks.runnerEmptyFrameBtn', {
                count: EMPTY_FRAME_BENCHMARK_SCENES.length,
                defaultValue: `Test Empty Frames FP (${EMPTY_FRAME_BENCHMARK_SCENES.length})`,
              })}
            </span>
          </button>
          <div
            className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--control-bg)] p-0.5"
            title={t('benchmarks.runnerRepeatHint', {
              defaultValue: '3× runs each test 3 times to compute median latency and IQR variance.',
            })}
          >
            <button
              type="button"
              data-testid="repeat-mode-1x"
              onClick={() => onChangeRepeatMode(1)}
              className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition-colors ${
                repeatMode === 1
                  ? 'bg-[var(--panel)] text-[var(--fg-heading)] border border-[var(--border-strong)]'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)] border border-transparent'
              }`}
            >
              {t('benchmarks.runnerRepeat1x', { defaultValue: '1× Fast' })}
            </button>
            <button
              type="button"
              data-testid="repeat-mode-3x"
              onClick={() => onChangeRepeatMode(3)}
              className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition-colors ${
                repeatMode === 3
                  ? 'bg-[var(--panel)] text-[var(--fg-heading)] border border-[var(--border-strong)]'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)] border border-transparent'
              }`}
            >
              {t('benchmarks.runnerRepeat3x', { defaultValue: '3× Median+IQR' })}
            </button>
          </div>
          <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--control-bg)] p-0.5">
            <button
              type="button"
              data-testid="realism-mode-clean"
              onClick={() => onChangeRealismLevel('clean')}
              className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition-colors ${
                realismLevel === 'clean'
                  ? 'bg-[var(--panel)] text-[var(--fg-heading)] border border-[var(--border-strong)]'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)] border border-transparent'
              }`}
            >
              {t('benchmarks.runnerCleanPngBtn', { defaultValue: 'Clean PNG' })}
            </button>
            <button
              type="button"
              data-testid="realism-mode-compressed"
              onClick={() => onChangeRealismLevel('compressed_hud')}
              className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition-colors ${
                realismLevel === 'compressed_hud'
                  ? 'bg-[var(--panel)] text-[var(--fg-heading)] border border-[var(--border-strong)]'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)] border border-transparent'
              }`}
            >
              {t('benchmarks.runnerRealisticHudBtn', { defaultValue: 'Realistic HUD' })}
            </button>
          </div>
        </div>
      </div>

      {/* Summary 4 KPIs */}
      {liveSummary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-0.5">
            <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
              {t('benchmarks.runnerTestedTranslatorsCard', { defaultValue: 'TESTED TRANSLATORS' })}
            </span>
            <span
              data-testid="live-scenes-count"
              dir="ltr"
              className="text-[19px] font-mono font-bold text-[var(--fg-heading)] tabular-nums self-start"
            >
              {`${testedTranslatorCount} / ${TRANSLATOR_ENGINE_BENCHMARKS.length}`}
            </span>
            <span className="text-[10.5px] text-[var(--fg-dim)]">
              {t('benchmarks.pendingCount', { defaultValue: 'Pending' })}: {pendingTranslatorCount}
            </span>
          </div>

          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-0.5">
            <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
              {t('benchmarks.runnerTestedOcrCard', { defaultValue: 'TESTED OCR ENGINES' })}
            </span>
            <span
              dir="ltr"
              className="text-[19px] font-mono font-bold text-[var(--fg-heading)] tabular-nums self-start"
            >
              {`${testedOcrCount} / ${OCR_ENGINE_BENCHMARKS.length}`}
            </span>
            <span className="text-[10.5px] text-[var(--fg-dim)]">
              {t('benchmarks.runnerWaitingPc', {
                count: pendingOcrCount,
                defaultValue: `Awaiting PC: ${pendingOcrCount}`,
              })}
            </span>
          </div>

          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-0.5">
            <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
              {t('benchmarks.runnerCorpusEvaluationsCard', { defaultValue: 'CORPUS EVALUATIONS' })}
            </span>
            <span className="text-[19px] font-mono font-bold text-[var(--fg-heading)] tabular-nums">
              {t('benchmarks.runnerSamplesCount', {
                count: liveSummary.totalCorpusSamplesEvaluated,
                defaultValue: `${liveSummary.totalCorpusSamplesEvaluated} samples`,
              })}
            </span>
            <span className="text-[10.5px] text-[var(--fg-dim)]">
              <bdi dir="ltr">
                {TRANSLATION_BENCHMARK_CORPUS.length} × {t('benchmarks.runnerLangsUnit', { defaultValue: '9 langs' })} • chrF++ • {t('benchmarks.metricHudFit', { defaultValue: 'HUD fit' })}
              </bdi>
            </span>
          </div>

          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-0.5">
            <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
              {t('benchmarks.runnerLayoutCard', { defaultValue: 'SCENES & LAYOUT SOLVER' })}
            </span>
            <span className="text-[19px] font-mono font-bold text-[var(--fg-heading)] tabular-nums">
              {t('benchmarks.runnerScenesCount', {
                count: VISUAL_BENCHMARK_SCENES.length,
                defaultValue: `${VISUAL_BENCHMARK_SCENES.length} scenes`,
              })}{' '}
              <bdi dir="ltr">({formatLocaleDecimal(Number(liveSummary.layoutSolverAvgMs), i18n.language, 1)} ms)</bdi>
            </span>
            <span className="text-[10.5px] text-[var(--fg-dim)]">
              {t('benchmarks.runnerLayoutCardSub', {
                extra: Math.max(0, ALL_VISUAL_BENCHMARK_SCENES.length - VISUAL_BENCHMARK_SCENES.length),
                defaultValue: `+${Math.max(0, ALL_VISUAL_BENCHMARK_SCENES.length - VISUAL_BENCHMARK_SCENES.length)} extended OCR tests`,
              })}{' '}
              · {t('benchmarks.runnerLastRunLabel', { defaultValue: 'Last run:' })} {liveSummary.timestamp}
            </span>
          </div>
        </div>
      )}

      {/* PRIMARY ZONE 2: Custom User Screenshot OCR Lab */}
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
                onCustomScreenshotFile(blob);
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
              {t('benchmarks.runnerCustomShotTitle', {
                defaultValue: 'Test Your Own Screenshot (Upload / Ctrl+V)',
              })}
            </h3>
          </div>
          <span className="text-[10.5px] text-[var(--fg-dim)]">
            {t('benchmarks.runnerCustomShotSubtitle', {
              defaultValue: 'Check OCR speed and accuracy on your own game or manga screenshot',
            })}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer">
            <Upload size={13} />
            <span>{t('benchmarks.runnerUploadShotBtn', { defaultValue: 'Choose screenshot' })}</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              data-testid="custom-screenshot-file-input"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onCustomScreenshotFile(file);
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
                  onShowToast?.(
                    t('benchmarks.runnerPasteUnavailable', {
                      defaultValue: 'Paste an image with Ctrl+V directly onto this card.',
                    }),
                    'info'
                  );
                  return;
                }
                const clipItems = await navigator.clipboard.read();
                for (const item of clipItems) {
                  const imgType = item.types.find((tp) => tp.startsWith('image/'));
                  if (imgType) {
                    const blob = await item.getType(imgType);
                    onCustomScreenshotFile(blob);
                    return;
                  }
                }
                onShowToast?.(
                  t('benchmarks.runnerClipboardNoImage', {
                    defaultValue: 'Clipboard does not contain an image.',
                  }),
                  'info'
                );
              } catch {
                onShowToast?.(
                  t('benchmarks.runnerPasteFallbackHint', {
                    defaultValue: 'Click this card and press Ctrl+V to paste an image.',
                  }),
                  'info'
                );
              }
            }}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <ClipboardPaste size={13} />
            <span>{t('benchmarks.runnerPasteShotBtn', { defaultValue: 'Paste from Clipboard' })}</span>
          </button>

          <select
            aria-label={t('benchmarks.ocrLabel', { defaultValue: 'OCR Engine' })}
            value={customShotOcrId}
            onChange={(e) => onChangeCustomShotOcrId(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-heading)]"
          >
            {OCR_ENGINE_BENCHMARKS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>

          <select
            aria-label={t('benchmarks.runnerShotLangAria', { defaultValue: 'Screenshot OCR language' })}
            value={customShotLang}
            onChange={(e) => onChangeCustomShotLang(e.target.value)}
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
            onClick={onRunCustomScreenshotOcr}
            className="btn-primary px-3 py-1.5 rounded-lg disabled:opacity-75 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Play size={13} />
            <span>{t('benchmarks.runnerRunShotBtn', { defaultValue: 'Run OCR on Screenshot' })}</span>
          </button>

          <button
            type="button"
            data-testid="save-custom-scene-btn"
            disabled={!customShotPreview || Boolean(testingEngineId) || isBatchRunning}
            onClick={onSaveCustomScreenshotAsScene}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border)] text-[var(--fg)] text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles size={13} />
            <span>
              {t('benchmarks.runnerSaveRegressionBtn', {
                defaultValue: 'Save as Regression Scene',
              })}
            </span>
          </button>
        </div>

        <input
          type="text"
          value={customShotGroundTruth}
          onChange={(e) => onChangeCustomShotGroundTruth(e.target.value)}
          placeholder={t('benchmarks.runnerShotGtPlaceholder', {
            defaultValue: 'Optional ground-truth text to compute 100-CER accuracy...',
          })}
          aria-label={t('benchmarks.runnerShotGtAria', { defaultValue: 'Ground truth text' })}
          className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11px] text-[var(--fg)] focus:outline-none focus:border-[var(--accent)]"
        />

        {customShotPreview ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-start">
            <div className="p-2 rounded-lg bg-[var(--control-bg)]/60 border border-[var(--border)] flex flex-col gap-1">
              <div className="flex items-center justify-between text-[10px] font-mono text-[var(--fg-dim)]">
                <span>Preview</span>
                {customShotDims && (
                  <span>
                    {customShotDims.width}×{customShotDims.height}px
                  </span>
                )}
              </div>
              <img
                src={customShotPreview}
                alt="Uploaded screenshot preview"
                className="w-full max-h-[140px] object-contain rounded border border-[var(--border)]/60 bg-black/30"
              />
            </div>
            <div className="p-2 rounded-lg bg-[var(--control-bg)]/60 border border-[var(--border)] flex flex-col gap-1.5 min-h-[120px]">
              {customShotResult ? (
                <>
                  <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-mono tabular-nums">
                    <span className="text-emerald-400 font-bold">{customShotResult.durationMs} ms</span>
                    <span>• Lines: {customShotResult.linesCount}</span>
                    <span className="text-sky-400">Inpaint: {customShotResult.rustInpaintCount}</span>
                    {customShotResult.cerAccuracyPct !== null && (
                      <span className="text-[var(--accent)] font-bold">
                        100-CER: {customShotResult.cerAccuracyPct}%
                      </span>
                    )}
                  </div>
                  <pre className="font-mono text-[10.5px] text-[var(--fg-heading)] whitespace-pre-wrap break-words max-h-[100px] overflow-y-auto">
                    {customShotResult.cleanedText || customShotResult.recognizedText || '(no text)'}
                  </pre>
                </>
              ) : (
                <span className="text-[11px] text-[var(--fg-dim)] my-auto">
                  {customShotDims?.width}×{customShotDims?.height}px ready.
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="p-3 rounded-lg border border-dashed border-[var(--border)] text-[11px] text-[var(--fg-dim)] text-center">
            {t('benchmarks.runnerShotDropHint', {
              defaultValue:
                'Upload a screenshot (PNG/WebP/JPG) or paste from clipboard (Ctrl+V) to test OCR on your own graphics.',
            })}
          </div>
        )}

        {customScenes.length > 0 && (
          <div
            data-testid="custom-scenes-list"
            className="pt-2 border-t border-[var(--border)]/60 flex flex-col gap-1.5"
          >
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--fg-dim)]">
              {t('benchmarks.labs.customScenesHeading', {
                count: customScenes.length,
                defaultValue: 'My Regression Scenes ({{count}}), from History & Captures:',
              })}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {customScenes.map((sc) => (
                <div
                  key={sc.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11px]"
                >
                  <span className="font-semibold text-[var(--fg-heading)] truncate max-w-[220px]">
                    {sc.title}
                  </span>
                  <button
                    type="button"
                    data-testid={`open-custom-scene-${sc.id}`}
                    onClick={() => onOpenSceneInInspector(sc.id)}
                    className="px-1.5 py-0.5 rounded bg-[var(--accent)]/15 hover:bg-[var(--accent)]/30 text-[var(--accent)] text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                    title={t('benchmarks.labs.openInOverlayInspector', {
                      defaultValue: 'Open in Overlay Inspector',
                    })}
                  >
                    <Eye size={11} />
                    <span>{t('benchmarks.labs.inspectorShort', { defaultValue: 'Inspector' })}</span>
                  </button>
                  <button
                    type="button"
                    data-testid={`delete-custom-scene-${sc.id}`}
                    aria-label={t('benchmarks.labs.deleteSceneAria', {
                      title: sc.title,
                      defaultValue: 'Delete scene {{title}}',
                    })}
                    onClick={() => onDeleteCustomScene(sc.id)}
                    className="p-0.5 rounded hover:bg-red-500/20 text-[var(--fg-dim)] hover:text-red-400 cursor-pointer"
                    title={t('benchmarks.labs.deleteCustomSceneTitle', {
                      defaultValue: 'Delete custom regression scene',
                    })}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* COLLAPSIBLE EXPERT SECTION: Advanced Research Labs */}
      <div
        data-testid="advanced-labs-section"
        className="bg-[var(--panel)] border border-[var(--border)] rounded-xl overflow-hidden"
      >
        <div
          onClick={() => setShowAdvancedLabs((v) => !v)}
          className="p-3.5 flex flex-wrap items-center justify-between gap-2.5 cursor-pointer hover:bg-[var(--panel-hover)] transition-colors select-none"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--accent)]/12 text-[var(--accent)] flex items-center justify-center shrink-0">
              <FlaskConical size={16} />
            </div>
            <div className="flex flex-col min-w-0">
              <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                {t('benchmarks.advancedLabsTitle', {
                  defaultValue: 'Advanced Research Labs & Diagnostics',
                })}
              </h3>
              <span className="text-[11px] text-[var(--fg-dim)] truncate">
                {t('benchmarks.advancedLabsSubtitle', {
                  defaultValue:
                    'Corpus audit, LLM judge, frame stability, ChunkManager subtitles, BiDi/Injection tests, JSON regression & blind A/B arena',
                })}
              </span>
            </div>
          </div>

          <button
            type="button"
            data-testid="toggle-advanced-labs-btn"
            onClick={(e) => {
              e.stopPropagation();
              setShowAdvancedLabs((v) => !v);
            }}
            className="px-3 py-1.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-bold text-[var(--fg-heading)] flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <span>
              {showAdvancedLabs
                ? t('benchmarks.collapseLabs', { defaultValue: 'Hide labs' })
                : t('benchmarks.expandLabs', { defaultValue: 'Show labs' })}
            </span>
            {showAdvancedLabs ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>

        {showAdvancedLabs && (
          <div className="p-4 pt-2 border-t border-[var(--border)] flex flex-col gap-4">
            {/* Lab Group Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: t('benchmarks.labs.groupAll', { defaultValue: 'All labs' }) },
                  { id: 'corpus', label: t('benchmarks.labs.groupCorpus', { defaultValue: 'Corpus, Glossary & LLM' }) },
                  { id: 'hud', label: t('benchmarks.labs.groupHud', { defaultValue: 'HUD, 2-Stage Hybrid & Pre-Flight' }) },
                  { id: 'subtitles', label: t('benchmarks.labs.groupSubtitles', { defaultValue: 'ASS Subtitles, STT/TTS Speech & Adversarial' }) },
                  { id: 'regression', label: t('benchmarks.labs.groupRegression', { defaultValue: 'JSON Regression, RAM/CPU & A/B Arena' }) },
                ] as const
              ).map((grp) => (
                <button
                  key={grp.id}
                  type="button"
                  onClick={() => setActiveLabGroup(grp.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                    activeLabGroup === grp.id
                      ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                      : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                >
                  {grp.label}
                </button>
              ))}
            </div>

            {/* CORPUS & LLM JUDGE */}
            {showGroup('corpus') && <CorpusLlmLabsSection {...props} />}

            {/* HUD, STABILITY & E2E */}
            {showGroup('hud') && <HudStabilityLabsSection {...props} />}

            {/* SUBTITLES, DIALOGUE, BURST & ADVERSARIAL */}
            {showGroup('subtitles') && <SubtitlesSpeechLabsSection {...props} />}

            {/* REGRESSION SNAPSHOT DIFF, PROCESS TELEMETRY & BLIND A/B ARENA */}
            {showGroup('regression') && <RegressionArenaLabsSection {...props} />}
          </div>
        )}
      </div>
    </div>
  );
};
