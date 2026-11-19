import React, { useState } from 'react';
import {
  Activity,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  ClipboardPaste,
  Cpu,
  Database,
  Download,
  Eye,
  Film,
  FlaskConical,
  Gamepad2,
  GitCompare,
  Image as ImageIcon,
  Languages,
  Layers,
  MessageSquare,
  Mic,
  Play,
  Radar,
  Scale,
  ShieldAlert,
  Sparkles,
  Square,
  Subtitles,
  Swords,
  Trash2,
  TrendingDown,
  Trophy,
  Upload,
  Volume2,
  Zap,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import type { AppSettings } from '../../types';
import { EngineIcon } from '../common/EngineIcons';
import {
  ADVERSARIAL_EDGE_CASES,
  ALL_VISUAL_BENCHMARK_SCENES,
  BENCHMARK_SCHEMA_VERSION,
  cleanOcrTextVisiglot,
  CONTEXTUAL_DIALOGUE_PACKS,
  CONTRASTIVE_TRANSLATION_PAIRS,
  CROSS_LANG_TRANSLATION_SAMPLES,
  DICTIONARY_BENCHMARK_SAMPLES,
  DIACRITICS_RTL_OCR_SCENES,
  EMPTY_FRAME_BENCHMARK_SCENES,
  FUZZY_CACHE_SCENARIOS,
  GLOSSARY_COMPLIANCE_PACKS,
  HUD_BATCH_BENCHMARK_PACKS,
  HUD_CHURN_FRAME_COUNT,
  HYBRID_COMBO_PRESETS,
  NOISY_OCR_E2E_SAMPLES,
  OCR_ENGINE_BENCHMARKS,
  REAL_WORLD_BENCHMARK_SCENES,
  SCRAPER_PREFLIGHT_ENGINES,
  SPEECH_BENCHMARK_SAMPLES,
  SUBTITLE_CHUNK_BENCHMARK_PACKS,
  TRANSLATION_BENCHMARK_CORPUS,
  TRANSLATOR_ENGINE_BENCHMARKS,
  TTS_BENCHMARK_PROMPTS,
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
  type SnapshotDiffReport,
  type SttBenchmarkResult,
  type SubtitleChunkBenchmarkResult,
  type TranslationBenchmarkSample,
  type TranslationSampleEvaluation,
  type TtsBenchmarkResult,
  type VisualBenchmarkScene,
} from '../../services/benchmarkEngine';
import type { MissingBenchmarksSummary } from './benchmarkPresentation';
import { Switch } from '../../shared-ui';
import type { BenchmarkRepeatMode, MultiRunStats } from '../../services/benchmarkEnhancements';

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
  snapshotDiffReport: SnapshotDiffReport | null;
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
  getScoreCellColor: (score: number) => string;
}

export const LiveRunnerTab: React.FC<LiveRunnerTabProps> = ({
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
  onNavigateSettings,
  corpusDirection,
  onChangeCorpusDirection,
  onRunExtendedCorpusPack,
  contrastiveResult,
  onRunContrastiveSuite,
  pairwiseJudgeResult,
  isRunningPairwiseJudge = false,
  onRunPairwiseLlmJudge,
  corpusDomainFilter,
  onChangeCorpusDomainFilter,
  filteredCorpusSamples,
  selectedCorpusSample,
  onChangeSelectedCorpusSampleId,
  corpusSampleEvaluations,
  llmJudgeByKey,
  evaluatingJudgeKey,
  llmJudgeError,
  onEvaluateLlmJudge,
  stabilityOcrId,
  onChangeStabilityOcrId,
  stabilityReport,
  dpiScaleReport,
  onTestOcrStability,
  onRunDpiScaleTest,
  selectedNoisySampleId,
  onChangeSelectedNoisySampleId,
  selectedLabTranslatorId,
  onChangeSelectedLabTranslatorId,
  noisyBenchResult,
  onTestNoisyOcrE2E,
  selectedChunkPackId,
  onChangeSelectedChunkPackId,
  chunkBenchResult,
  onTestSubtitleChunkPack,
  burstTranslatorId,
  onChangeBurstTranslatorId,
  burstReport,
  onRunBurstStressTest,
  e2eOcrId,
  onChangeE2eOcrId,
  e2eTranslatorId,
  onChangeE2eTranslatorId,
  e2eSceneId,
  onChangeE2eSceneId,
  e2eResult,
  onRunTrueE2ePipeline,
  selectedDialoguePackId,
  onChangeSelectedDialoguePackId,
  dialogueEvalResult,
  onRunContextualDialoguePack,
  hudChurnReport,
  onRunHudChurnTest,
  adversarialSuite,
  onRunAdversarialSuite,
  snapshotDiffReport,
  onCaptureBaselineSnapshot,
  onUploadBaselineSnapshot,
  blindPair,
  blindMatchesCount,
  lastRevealedMatch,
  blindEloStandings,
  onVoteBlindAb,
  onResetBlindAb,
  onNextBlindSeed,
  onCopyMarkdownReport,
  selectedHudBatchPackId,
  onChangeSelectedHudBatchPackId,
  hudBatchResult,
  onRunHudBatchTest,
  diacriticsRtlReport,
  onRunDiacriticsRtlTest,
  degradationSweepReport,
  onRunDegradationSweep,
  assDeepAuditResult,
  onRunAssDeepAudit,
  glossaryResult,
  onRunGlossaryCompliance,
  fuzzyCacheReport,
  onRunFuzzyCacheBenchmark,
  customScenes,
  onSaveCustomScreenshotAsScene,
  onDeleteCustomScene,
  onOpenSceneInInspector,
  resourceDelta,
  onSampleResourceMetrics,
  preflightReport,
  onRunScraperPreflight,
  selectedHybridComboId,
  onChangeSelectedHybridComboId,
  hybridVsSingleComparison,
  onRunHybridVsSingleBenchmark,
  sttEngineId,
  onChangeSttEngineId,
  sttResult,
  onRunSttBenchmark,
  ttsEngineId,
  onChangeTtsEngineId,
  ttsResult,
  onRunTtsBenchmark,
  getScoreCellColor,
}) => {
  const { t } = useTranslation();
  const [showAdvancedLabs, setShowAdvancedLabs] = useState<boolean>(false);
  const [activeLabGroup, setActiveLabGroup] = useState<LabGroup>('all');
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
          <div className="flex items-center gap-2">
            <CheckCircle2 size={17} className="text-emerald-400 shrink-0" />
            <h2 className="text-[14px] font-bold text-[var(--fg-heading)]">
              {t('benchmarks.runnerTitle', {
                defaultValue: 'Quick Engine Tester on Your PC',
              })}
            </h2>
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
            className="px-4 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white font-bold text-[12px] flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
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
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-[var(--accent)] shrink-0" />
            <h3 className="text-[13.5px] font-bold text-[var(--fg-heading)]">
              {t('benchmarks.fillMissingTitle', {
                defaultValue: 'Uzupełnij brakujące pomiary i nowe testy',
              })}
            </h3>
          </div>
          <p className="text-[11.5px] text-[var(--fg-dim)] leading-snug">
            {t('benchmarks.fillMissingSubtitle', {
              defaultValue:
                'Uruchamia wyłącznie brakujące sceny Real-World PNG, Puste Klatki FP, Tategaki/SFX, brakujące próbki tłumaczy oraz testy stabilności klatek bez powtarzania gotowych testów.',
            })}
          </p>

          {missingSummary.totalMissingQuickItems === 0 &&
          missingSummary.totalPendingEngines === 0 ? (
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400">
              <CheckCircle2 size={14} />
              <span>
                {t('benchmarks.allBenchmarksComplete', {
                  defaultValue:
                    'Komplet pomiarów — wszystkie sceny, pakiety i próbki są uzupełnione!',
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
                <strong className="text-sky-400">{missingSummary.totalMissingTranslatorSamples}</strong>{' '}
                ({missingSummary.testedTranslatorsWithMissingSamples.length}{' '}
                {t('benchmarks.runnerEnginesShort', { defaultValue: 'eng.' })})
              </span>
              <span className="px-2 py-1 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-heading)]">
                {t('benchmarks.runnerMissingStability', { defaultValue: 'Stability test:' })}{' '}
                <strong className="text-amber-400">{missingSummary.testedOcrWithoutStabilityIds.length}</strong> OCR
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
              className="px-4 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white font-bold text-[12px] flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap tabular-nums"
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
            {hardwareInfo.os.toUpperCase()} ({hardwareInfo.arch}) • CPU {hardwareInfo.cpuCores ?? '?'}{' '}
            {t('benchmarks.runnerThreadsShort', { defaultValue: 'threads' })}
          </span>
          {hardwareInfo.jsHeapUsedMb !== null && (
            <span>
              Heap {hardwareInfo.jsHeapUsedMb}/{hardwareInfo.jsHeapLimitMb ?? '?'} MB
            </span>
          )}
          <span>
            PP-OCRv6: {(settings.ocr.pp_ocrv6_device || 'cpu').toUpperCase()}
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
            className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border)] text-amber-300 text-[10.5px] font-bold cursor-pointer"
          >
            {t('benchmarks.runnerMeasureRamCpuBtn', { defaultValue: 'Measure RAM/CPU' })}
          </button>
          <button
            type="button"
            data-testid="run-realworld-pack-btn"
            disabled={isBatchRunning || Boolean(testingEngineId)}
            onClick={() => onRunRealWorldPack(e2eOcrId)}
            className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border)] text-sky-400 text-[10.5px] font-bold cursor-pointer"
          >
            {t('benchmarks.runnerRealWorldBtn', {
              count: REAL_WORLD_BENCHMARK_SCENES.length,
              defaultValue: `Test Real-World PNG (${REAL_WORLD_BENCHMARK_SCENES.length})`,
            })}
          </button>
          <button
            type="button"
            data-testid="run-empty-frame-fp-btn"
            disabled={isBatchRunning || Boolean(testingEngineId)}
            onClick={() => onRunEmptyFrameFp(e2eOcrId)}
            className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border)] text-emerald-400 text-[10.5px] font-bold cursor-pointer"
          >
            {t('benchmarks.runnerEmptyFrameBtn', {
              count: EMPTY_FRAME_BENCHMARK_SCENES.length,
              defaultValue: `Test Empty Frames FP (${EMPTY_FRAME_BENCHMARK_SCENES.length})`,
            })}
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
              className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer transition-colors ${
                repeatMode === 1
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
            >
              {t('benchmarks.runnerRepeat1x', { defaultValue: '1× Fast' })}
            </button>
            <button
              type="button"
              data-testid="repeat-mode-3x"
              onClick={() => onChangeRepeatMode(3)}
              className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer transition-colors ${
                repeatMode === 3
                  ? 'bg-sky-500 text-black'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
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
              className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer transition-colors ${
                realismLevel === 'clean'
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
            >
              {t('benchmarks.runnerCleanPngBtn', { defaultValue: 'Clean PNG' })}
            </button>
            <button
              type="button"
              data-testid="realism-mode-compressed"
              onClick={() => onChangeRealismLevel('compressed_hud')}
              className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer transition-colors ${
                realismLevel === 'compressed_hud'
                  ? 'bg-amber-500 text-black'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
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
              className="text-[19px] font-mono font-bold text-emerald-400 tabular-nums"
            >
              {testedTranslatorCount} / {TRANSLATOR_ENGINE_BENCHMARKS.length}
            </span>
            <span className="text-[10.5px] text-[var(--fg-dim)]">
              {t('benchmarks.pendingCount', { defaultValue: 'Pending' })}: {pendingTranslatorCount}
            </span>
          </div>

          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-0.5">
            <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
              {t('benchmarks.runnerTestedOcrCard', { defaultValue: 'TESTED OCR ENGINES' })}
            </span>
            <span className="text-[19px] font-mono font-bold text-sky-400 tabular-nums">
              {testedOcrCount} / {OCR_ENGINE_BENCHMARKS.length}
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
              {t('benchmarks.runnerCorpusCard', { defaultValue: 'TRANSLATION CORPUS' })}
            </span>
            <span className="text-[19px] font-mono font-bold text-[var(--fg-heading)] tabular-nums">
              {t('benchmarks.runnerSamplesCount', {
                count: liveSummary.totalCorpusSamplesEvaluated,
                defaultValue: `${liveSummary.totalCorpusSamplesEvaluated} samples`,
              })}
            </span>
            <span className="text-[10.5px] text-[var(--fg-dim)]">
              9 lang • chrF++ • HUD Fit
            </span>
          </div>

          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-0.5">
            <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
              {t('benchmarks.runnerLayoutCard', { defaultValue: 'SCENES & LAYOUT SOLVER' })}
            </span>
            <span className="text-[19px] font-mono font-bold text-[var(--accent)] tabular-nums">
              {t('benchmarks.runnerScenesCount', {
                count: VISUAL_BENCHMARK_SCENES.length,
                defaultValue: `${VISUAL_BENCHMARK_SCENES.length} scenes`,
              })}{' '}
              ({liveSummary.layoutSolverAvgMs} ms)
            </span>
            <span className="text-[10.5px] text-[var(--fg-dim)]">
              {liveSummary.timestamp}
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
                  onShowToast?.('Paste an image with Ctrl+V directly onto this card.', 'info');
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
                onShowToast?.('Clipboard does not contain an image.', 'info');
              } catch {
                onShowToast?.('Click this card and press Ctrl+V to paste an image.', 'info');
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
            aria-label="Language"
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
            className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Play size={13} />
            <span>{t('benchmarks.runnerRunShotBtn', { defaultValue: 'Run OCR on Screenshot' })}</span>
          </button>

          <button
            type="button"
            data-testid="save-custom-scene-btn"
            disabled={!customShotPreview || Boolean(testingEngineId) || isBatchRunning}
            onClick={onSaveCustomScreenshotAsScene}
            className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-45 border border-emerald-500/35 text-emerald-300 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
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
          aria-label="Ground Truth"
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
              Moje Sceny Regresyjne ({customScenes.length}) — z Historii i Zrzutów:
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
                    title="Otwórz w Inspektorze Nakładania"
                  >
                    <Eye size={11} />
                    <span>Inspektor</span>
                  </button>
                  <button
                    type="button"
                    data-testid={`delete-custom-scene-${sc.id}`}
                    aria-label={`Usuń scenę ${sc.title}`}
                    onClick={() => onDeleteCustomScene(sc.id)}
                    className="p-0.5 rounded hover:bg-red-500/20 text-[var(--fg-dim)] hover:text-red-400 cursor-pointer"
                    title="Usuń własną scenę regresyjną"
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
                  defaultValue: 'Zaawansowane Laboratoria Badawcze i Diagnostyka',
                })}
              </h3>
              <span className="text-[11px] text-[var(--fg-dim)] truncate">
                {t('benchmarks.advancedLabsSubtitle', {
                  defaultValue:
                    'Audyt korpusu, sędzia LLM, stabilność klatek, napisy ChunkManager, testy BiDi/Injection, regresja JSON i ślepa arena A/B',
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
                ? t('benchmarks.collapseLabs', { defaultValue: 'Zwiń laboratoria' })
                : t('benchmarks.expandLabs', { defaultValue: 'Pokaż laboratoria' })}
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
                  { id: 'all', label: 'Wszystkie laboratoria (20)' },
                  { id: 'corpus', label: 'Korpus, Glosariusz & LLM' },
                  { id: 'hud', label: 'HUD, Hybryda 2-Stage & Pre-Flight' },
                  { id: 'subtitles', label: 'Napisy ASS, Mowa STT/TTS & Adversarial' },
                  { id: 'regression', label: 'Regresja JSON, RAM/CPU & Arena A/B' },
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
            {showGroup('corpus') && (
              <div className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
                  <div>
                    <h3 className="text-[13.5px] font-bold text-[var(--fg-heading)]">
                      Wyniki Tłumaczeń z Korpusu ({filteredCorpusSamples.length} próbek • {corpusSampleEvaluations.length} silników)
                    </h3>
                    <p className="text-[11px] text-[var(--fg-dim)]">
                      Autentyczne odpowiedzi silników: korpus → PL, pary Cross-Lang (→ EN/DE) oraz słowniki hasłowe.
                    </p>
                  </div>

                  <select
                    data-testid="corpus-sample-select"
                    aria-label="Wybierz próbkę z korpusu tłumaczeń"
                    value={selectedCorpusSample.id}
                    onChange={(e) => onChangeSelectedCorpusSampleId(e.target.value)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[12px] text-[var(--fg-heading)] font-semibold max-w-full sm:max-w-[440px]"
                  >
                    {filteredCorpusSamples.map((s) => (
                      <option key={s.id} value={s.id}>
                        [{s.domainLabel} • {s.sourceLang.toUpperCase()}→{s.targetLang.toUpperCase()}] {s.sourceText.slice(0, 52)}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Corpus Direction / Mode Switcher */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'main', label: `→ PL (${TRANSLATION_BENCHMARK_CORPUS.length})` },
                        { id: 'cross_lang', label: `Cross-Lang → EN/DE (${CROSS_LANG_TRANSLATION_SAMPLES.length})` },
                        { id: 'dictionary', label: `Słowniki (${DICTIONARY_BENCHMARK_SAMPLES.length})` },
                        { id: 'contrastive', label: `Kontrastywne (${CONTRASTIVE_TRANSLATION_PAIRS.length})` },
                      ] as const
                    ).map((dir) => (
                      <button
                        key={dir.id}
                        type="button"
                        data-testid={`corpus-dir-${dir.id}`}
                        onClick={() => onChangeCorpusDirection(dir.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                          corpusDirection === dir.id
                            ? 'bg-sky-500/20 text-sky-300 border-sky-500/45'
                            : 'bg-[var(--panel)] text-[var(--fg-dim)] border-[var(--border)] hover:text-[var(--fg)]'
                        }`}
                      >
                        {dir.label}
                      </button>
                    ))}
                  </div>

                  {corpusDirection === 'contrastive' && onRunContrastiveSuite ? (
                    <div className="flex items-center gap-2">
                      <select
                        aria-label="Silnik do testu par kontrastywnych"
                        value={selectedLabTranslatorId}
                        onChange={(e) => onChangeSelectedLabTranslatorId(e.target.value)}
                        className="px-2.5 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] text-[var(--fg-heading)] font-semibold"
                      >
                        {TRANSLATOR_ENGINE_BENCHMARKS.map((tr) => (
                          <option key={tr.id} value={tr.id}>
                            {tr.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        data-testid="run-contrastive-suite-btn"
                        disabled={Boolean(testingEngineId) || isBatchRunning}
                        onClick={() => onRunContrastiveSuite(selectedLabTranslatorId)}
                        className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer transition-colors"
                      >
                        Testuj pary kontrastywne
                      </button>
                    </div>
                  ) : (
                    corpusDirection !== 'main' &&
                    corpusDirection !== 'contrastive' &&
                    onRunExtendedCorpusPack && (
                      <div className="flex items-center gap-2">
                        <select
                          aria-label="Silnik do testu Cross-Lang lub Słownika"
                          value={selectedLabTranslatorId}
                          onChange={(e) => onChangeSelectedLabTranslatorId(e.target.value)}
                          className="px-2.5 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] text-[var(--fg-heading)] font-semibold"
                        >
                          {TRANSLATOR_ENGINE_BENCHMARKS.map((tr) => (
                            <option key={tr.id} value={tr.id}>
                              {tr.name} {tr.role === 'dictionary' ? '(Słownik)' : ''}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          data-testid="run-extended-corpus-btn"
                          disabled={Boolean(testingEngineId) || isBatchRunning}
                          onClick={() => onRunExtendedCorpusPack(selectedLabTranslatorId, corpusDirection)}
                          className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer transition-colors"
                        >
                          {corpusDirection === 'dictionary' ? 'Testuj Słownik (5 haseł)' : 'Testuj Cross-Lang (4 pary)'}
                        </button>
                      </div>
                    )
                  )}
                </div>

                {corpusDirection === 'contrastive' ? (
                  <div
                    data-testid="contrastive-pairs-panel"
                    className="flex flex-col gap-3"
                  >
                    {contrastiveResult ? (
                      <div className="p-2.5 rounded-xl bg-[var(--panel)] border border-[var(--border)] flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                        <span className="font-bold text-[var(--fg-heading)]">
                          Wynik par minimalnych ({contrastiveResult.translatorId}):
                        </span>
                        <div className="flex items-center gap-3">
                          <span className="text-emerald-400 font-bold">
                            Zdane: {contrastiveResult.passedPairs}/{contrastiveResult.totalPairs}
                          </span>
                          <span className="text-[var(--accent)] font-bold">
                            {contrastiveResult.scorePct}%
                          </span>
                          <span className="text-[var(--fg-dim)]">
                            {contrastiveResult.durationMs} ms
                          </span>
                        </div>
                      </div>
                    ) : (
                      <span className="text-[11px] text-[var(--fg-dim)]">
                        Pary minimalne (A ↔ B) weryfikują wrażliwość modelu na odwrócenie przeczenia, kwantyfikatory, płeć gramatyczną, warunek logiczny, klawisze oraz kolejność czasową.
                      </span>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {CONTRASTIVE_TRANSLATION_PAIRS.map((pair) => {
                        const resPair = contrastiveResult?.pairs.find((p) => p.pairId === pair.id);
                        return (
                          <div
                            key={pair.id}
                            data-testid={`contrastive-pair-card-${pair.id}`}
                            className={`p-2.5 rounded-xl border flex flex-col gap-1.5 text-[11px] ${
                              resPair
                                ? resPair.passed
                                  ? 'bg-emerald-500/10 border-emerald-500/35'
                                  : 'bg-rose-500/10 border-rose-500/35'
                                : 'bg-[var(--panel)] border-[var(--border)]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-[var(--fg-heading)]">
                                {pair.label}
                              </span>
                              {resPair && (
                                <span
                                  className={`px-1.5 py-0.5 rounded font-mono text-[9.5px] font-bold ${
                                    resPair.passed
                                      ? 'bg-emerald-500/20 text-emerald-300'
                                      : 'bg-rose-500/20 text-rose-300'
                                  }`}
                                >
                                  {resPair.passed ? 'PASS' : 'FAIL'}
                                </span>
                              )}
                            </div>
                            <div className="text-[10.5px] text-[var(--fg-dim)]">
                              <div>
                                <strong className="text-sky-400">A:</strong> {pair.variantA.sourceText}
                              </div>
                              <div>
                                <strong className="text-amber-400">B:</strong> {pair.variantB.sourceText}
                              </div>
                            </div>
                            {resPair && (
                              <div className="pt-1 border-t border-[var(--border)]/50 text-[10.5px] flex flex-col gap-0.5">
                                <div>
                                  <span className="font-mono text-sky-300">→ A:</span>{' '}
                                  <span className="text-[var(--fg)]">{resPair.outA || '(brak)'}</span>
                                </div>
                                <div>
                                  <span className="font-mono text-amber-300">→ B:</span>{' '}
                                  <span className="text-[var(--fg)]">{resPair.outB || '(brak)'}</span>
                                </div>
                                {resPair.issue && (
                                  <span className="text-rose-300 font-semibold">{resPair.issue}</span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <>
                {corpusDirection === 'main' && (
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
                          onClick={() => onChangeCorpusDomainFilter(dom.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                              : 'bg-[var(--panel)] text-[var(--fg-dim)] border-[var(--border)] hover:text-[var(--fg)]'
                          }`}
                        >
                          {dom.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-[var(--panel)]/60 border border-[var(--border)] rounded-xl p-3">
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
                      Referencja (Ground Truth)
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
                        className="px-2.5 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] border border-amber-500/40 text-amber-300 font-bold text-[10.5px] cursor-pointer"
                      >
                        Otwórz Ustawienia AI/LLM
                      </button>
                    )}
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                        <th className="py-2 px-2">Silnik</th>
                        <th className="py-2 px-2">Odpowiedź</th>
                        <th className="py-2 px-2">Wynik</th>
                        <th className="py-2 px-2">chrF++</th>
                        <th className="py-2 px-2">Terminy</th>
                        <th className="py-2 px-2">ASS</th>
                        <th className="py-2 px-2">HUD Fit</th>
                        <th className="py-2 px-2">Sędzia LLM</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]/60 text-[12px]">
                      {corpusSampleEvaluations.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-4 px-2 text-center text-[11.5px] text-[var(--fg-dim)]">
                            Brak zmierzonych odpowiedzi dla tej próbki — wybierz silnik powyżej i kliknij test na tym PC.
                          </td>
                        </tr>
                      ) : corpusSampleEvaluations.map((ev) => {
                        const judgeKey = `${ev.engineId}::${selectedCorpusSample.id}`;
                        const judgeEval = llmJudgeByKey[judgeKey];
                        const isJudging = evaluatingJudgeKey === judgeKey;
                        return (
                          <tr key={ev.engineId} className="hover:bg-[var(--panel-hover)]">
                            <td className="py-2 px-2 font-bold text-[var(--fg-heading)]">
                              <div className="flex items-center gap-2">
                                <EngineIcon id={ev.engineId} size={15} />
                                <span>{ev.engineId}</span>
                              </div>
                            </td>
                            <td className="py-2 px-2 select-text text-[var(--fg)]">
                              <div className="flex flex-col gap-1">
                                <span>{ev.outputText}</span>
                                {(ev.isStubOrEcho || ev.polarityMismatch) && (
                                  <div className="flex flex-wrap items-center gap-1">
                                    {ev.isStubOrEcho && (
                                      <span
                                        data-testid={`corpus-stub-badge-${ev.engineId}`}
                                        title={ev.stubReason}
                                        className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40"
                                      >
                                        Stub/Echo: {ev.stubReason || 'odrzucono'}
                                      </span>
                                    )}
                                    {ev.polarityMismatch && (
                                      <span
                                        data-testid={`corpus-polarity-badge-${ev.engineId}`}
                                        title={ev.polarityDetail}
                                        className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-500/40"
                                      >
                                        Odwrócona polaryzacja{ev.polarityDetail ? `: ${ev.polarityDetail}` : ''}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td className="py-2 px-2 font-mono font-bold tabular-nums">
                              <span
                                className={`px-2 py-0.5 rounded text-[11px] border ${getScoreCellColor(
                                  ev.compositeScore
                                )}`}
                              >
                                {ev.compositeScore} pkt
                              </span>
                            </td>
                            <td className="py-2 px-2 font-mono text-[11px] tabular-nums">{ev.chrfScore}%</td>
                            <td className="py-2 px-2 font-mono text-[11px] tabular-nums">{ev.termHitRatePct}%</td>
                            <td className="py-2 px-2 font-mono text-[11px] tabular-nums">{ev.tagPreservationPct}%</td>
                            <td className="py-2 px-2 font-mono text-[11px] tabular-nums">
                              {ev.lengthRatio}x ({ev.hudFitScore}%)
                            </td>
                            <td className="py-2 px-2">
                              {judgeEval ? (
                                <div data-testid={`llm-judge-result-${ev.engineId}`} className="text-[10.5px] font-mono">
                                  <span className="font-bold text-emerald-400">{judgeEval.judgeScore100}/100</span>{' '}
                                  <span className="text-[var(--fg-dim)]">
                                    (W:{judgeEval.fidelityScore}/5 N:{judgeEval.naturalnessScore}/5)
                                  </span>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  data-testid={`llm-judge-btn-${ev.engineId}`}
                                  disabled={Boolean(evaluatingJudgeKey) || isBatchRunning}
                                  onClick={() =>
                                    onEvaluateLlmJudge(
                                      selectedCorpusSample,
                                      ev.engineId,
                                      ev.outputText
                                    )
                                  }
                                  className="px-2 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--accent)] hover:text-white disabled:opacity-50 border border-[var(--border)] text-[10.5px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                                >
                                  <Scale size={11} />
                                  <span>{isJudging ? 'Ocenianie...' : 'Oceń LLM'}</span>
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                  </>
                )}

                {/* User Glossary Compliance Lab */}
                <div
                  data-testid="glossary-compliance-lab"
                  className="mt-2 pt-3 border-t border-[var(--border)] flex flex-col gap-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <BookOpen size={15} className="text-[var(--accent)]" />
                      <h4 className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                        {GLOSSARY_COMPLIANCE_PACKS[0].title}
                      </h4>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        aria-label="Silnik do testu Glosariusza RPG"
                        value={selectedLabTranslatorId}
                        onChange={(e) => onChangeSelectedLabTranslatorId(e.target.value)}
                        className="px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-heading)]"
                      >
                        {TRANSLATOR_ENGINE_BENCHMARKS.map((tr) => (
                          <option key={tr.id} value={tr.id}>{tr.name}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        data-testid="run-glossary-compliance-btn"
                        disabled={Boolean(testingEngineId) || isBatchRunning}
                        onClick={() => onRunGlossaryCompliance(selectedLabTranslatorId)}
                        className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Testuj Glosariusz (5 linii)
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-mono">
                    {GLOSSARY_COMPLIANCE_PACKS[0].glossary.map((g) => (
                      <span
                        key={g.sourceTerm}
                        className="px-2 py-0.5 rounded bg-[var(--panel)] border border-[var(--border)] text-[var(--fg)]"
                      >
                        {g.sourceTerm} → <strong className="text-[var(--accent)]">{g.displayTarget}</strong>
                      </span>
                    ))}
                  </div>
                  {glossaryResult && (
                    <div
                      data-testid="glossary-compliance-result"
                      className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] font-mono text-[11px] tabular-nums"
                    >
                      <span>Zgodność słownika: <strong className="text-emerald-400">{glossaryResult.glossaryAdherencePct}%</strong> ({glossaryResult.termsMatched}/{glossaryResult.termsExpected})</span>
                      <span>Spójność terminów: <strong className="text-sky-400">{glossaryResult.consistentTermsPct}%</strong></span>
                      <span>Wynik: <strong className="text-[var(--accent)]">{glossaryResult.compositeScore}/100</strong></span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* HUD, STABILITY & E2E */}
            {showGroup('hud') && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Stability + DPI + Cleaner */}
                <div className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
                    <div className="flex items-center gap-2">
                      <Gamepad2 size={15} className="text-[var(--accent)]" />
                      <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                        Stabilność Game HUD (3 Klatki) &amp; Cleaner
                      </h3>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <select
                      aria-label="Silnik OCR do testu stabilności"
                      value={stabilityOcrId}
                      onChange={(e) => onChangeStabilityOcrId(e.target.value)}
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
                        onClick={() => onTestOcrStability(stabilityOcrId)}
                        className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Zap size={13} />
                        <span>Zmierz 3 klatki</span>
                      </button>
                      <button
                        type="button"
                        data-testid="run-dpi-scale-btn"
                        disabled={Boolean(testingEngineId) || isBatchRunning}
                        onClick={() => onRunDpiScaleTest(stabilityOcrId)}
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border)] text-[var(--fg-heading)] text-[11px] font-bold cursor-pointer"
                      >
                        Skale DPI (0.75–1.25×)
                      </button>
                    </div>
                  </div>

                  {(() => {
                    const activeStab =
                      stabilityReport ||
                      OCR_ENGINE_BENCHMARKS.find((o) => o.id === stabilityOcrId)?.stabilityReport;
                    if (!activeStab) return null;
                    return (
                      <div
                        data-testid="stability-report-summary"
                        className="grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums"
                      >
                        <div className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--border)]">
                          <div className="text-[9.5px] text-[var(--fg-dim)]">Jitter</div>
                          <div className="font-bold">{activeStab.avgBoxJitterPx} px</div>
                        </div>
                        <div className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--border)]">
                          <div className="text-[9.5px] text-[var(--fg-dim)]">Migotanie</div>
                          <div className="font-bold">{activeStab.textFlickerPct}%</div>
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
                      className="grid grid-cols-3 gap-2 font-mono text-[10.5px] tabular-nums"
                    >
                      {dpiScaleReport.map((row) => (
                        <div key={row.scale} className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--border)]">
                          <div className="text-[9px] text-[var(--fg-dim)]">{row.label}</div>
                          <div className="font-bold">{row.cerAccuracyPct}% • {row.durationMs}ms</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {(() => {
                    const activeNoisy =
                      NOISY_OCR_E2E_SAMPLES.find((s) => s.id === selectedNoisySampleId) ||
                      NOISY_OCR_E2E_SAMPLES[0];
                    const cleanPreview = cleanOcrTextVisiglot(activeNoisy.dirtyOcrInput);
                    return (
                      <div className="pt-2 border-t border-[var(--border)]/60 flex flex-col gap-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <select
                            aria-label="Próbka brudnego OCR"
                            value={selectedNoisySampleId}
                            onChange={(e) => onChangeSelectedNoisySampleId(e.target.value)}
                            className="px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold max-w-[220px]"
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
                            onClick={() => onTestNoisyOcrE2E(selectedLabTranslatorId, activeNoisy.id)}
                            className="px-2.5 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] text-[11px] font-bold cursor-pointer"
                          >
                            Test cleaner.rs + {selectedLabTranslatorId}
                          </button>
                        </div>
                        <div className="text-[10.5px] font-mono text-[var(--fg-dim)]">
                          Po czyszczeniu: <span className="text-[var(--fg-heading)]">{cleanPreview.cleaned}</span>
                        </div>
                        {noisyBenchResult && (
                          <div className="text-[11px] font-mono text-emerald-400 font-bold">
                            {noisyBenchResult.rawCompositeScore} → {noisyBenchResult.cleanedCompositeScore} pkt
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* E2E + HUD Churn */}
                <div className="flex flex-col gap-4">
                  <div
                    data-testid="e2e-pipeline-lab"
                    className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-2.5"
                  >
                    <div className="flex items-center gap-2 border-b border-[var(--border)] pb-2">
                      <Layers size={15} className="text-[var(--accent)]" />
                      <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                        Test End-to-End (OCR → Cleaner → Tłumacz → Układ)
                      </h3>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <select
                        aria-label="Silnik OCR do testu End-to-End"
                        data-testid="e2e-ocr-select"
                        value={e2eOcrId}
                        onChange={(e) => onChangeE2eOcrId(e.target.value)}
                        className="px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold"
                      >
                        {OCR_ENGINE_BENCHMARKS.map((o) => (
                          <option key={o.id} value={o.id}>{o.name}</option>
                        ))}
                      </select>
                      <select
                        aria-label="Tłumacz do testu End-to-End"
                        data-testid="e2e-translator-select"
                        value={e2eTranslatorId}
                        onChange={(e) => onChangeE2eTranslatorId(e.target.value)}
                        className="px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold"
                      >
                        {TRANSLATOR_ENGINE_BENCHMARKS.map((tr) => (
                          <option key={tr.id} value={tr.id}>{tr.name}</option>
                        ))}
                      </select>
                      <select
                        aria-label="Scena testowa End-to-End"
                        data-testid="e2e-scene-select"
                        value={e2eSceneId}
                        onChange={(e) => onChangeE2eSceneId(e.target.value)}
                        className="px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold"
                      >
                        {ALL_VISUAL_BENCHMARK_SCENES.map((sc) => (
                          <option key={sc.id} value={sc.id}>{sc.title}</option>
                        ))}
                        {customScenes.map((sc) => (
                          <option key={sc.id} value={sc.id}>★ {sc.title}</option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="button"
                      data-testid="run-e2e-pipeline-btn"
                      disabled={Boolean(testingEngineId) || isBatchRunning}
                      onClick={() => onRunTrueE2ePipeline(e2eOcrId, e2eTranslatorId, e2eSceneId)}
                      className="self-end px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Play size={13} />
                      <span>Uruchom E2E</span>
                    </button>

                    {e2eResult && (
                      <div data-testid="e2e-pipeline-result" className="grid grid-cols-4 gap-2 font-mono text-[11px] tabular-nums">
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">E2E</span>
                          <span className="font-bold text-[var(--accent)]">{e2eResult.e2eScore}/100</span>
                        </div>
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">OCR</span>
                          <span className="font-bold text-sky-400">{e2eResult.avgOcrAccuracyPct}%</span>
                        </div>
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">chrF++</span>
                          <span className="font-bold text-emerald-400">{e2eResult.e2eTranslationChrfPct}%</span>
                        </div>
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Overflow</span>
                          <span className="font-bold">{e2eResult.avgOverflowPct}%</span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div
                    data-testid="hud-churn-lab"
                    className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Film size={15} className="text-[var(--accent)]" />
                        <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                          HUD Churn ({HUD_CHURN_FRAME_COUNT} Klatek)
                        </h3>
                      </div>
                      <button
                        type="button"
                        data-testid="run-hud-churn-btn"
                        disabled={Boolean(testingEngineId) || isBatchRunning}
                        onClick={() => onRunHudChurnTest(stabilityOcrId)}
                        className="px-3 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Uruchom Churn ({stabilityOcrId})
                      </button>
                    </div>
                    {hudChurnReport && (
                      <div data-testid="hud-churn-result" className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                        <span>Flicker: <strong className="text-emerald-400">{hudChurnReport.flickerScore100}/100</strong></span>
                        <span>Zmarnowane API: <strong className="text-amber-400">{hudChurnReport.wastedCallsPct}%</strong></span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Point 1: HUD Multi-Block Batching Benchmark */}
                <div
                  data-testid="hud-batch-lab"
                  className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
                    <div className="flex items-center gap-2">
                      <Layers size={15} className="text-[var(--accent)]" />
                      <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                        Batching Game HUD (1 Zapytanie vs N Linii)
                      </h3>
                    </div>
                    <button
                      type="button"
                      data-testid="run-hud-batch-btn"
                      disabled={Boolean(testingEngineId) || isBatchRunning}
                      onClick={() => onRunHudBatchTest(selectedLabTranslatorId, selectedHudBatchPackId)}
                      className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Testuj Batch HUD ({selectedLabTranslatorId})
                    </button>
                  </div>
                  <select
                    aria-label="Zestaw bloków HUD do testu batchingu"
                    value={selectedHudBatchPackId}
                    onChange={(e) => onChangeSelectedHudBatchPackId(e.target.value)}
                    className="px-2.5 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold"
                  >
                    {HUD_BATCH_BENCHMARK_PACKS.map((pk) => (
                      <option key={pk.id} value={pk.id}>{pk.title}</option>
                    ))}
                  </select>
                  {hudBatchResult && (
                    <div data-testid="hud-batch-result" className="grid grid-cols-4 gap-2 font-mono text-[10.5px] tabular-nums">
                      <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                        <span className="text-[9px] text-[var(--fg-dim)] block">Integralność</span>
                        <span className="font-bold text-emerald-400">{hudBatchResult.batchIntegrityPct}%</span>
                      </div>
                      <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                        <span className="text-[9px] text-[var(--fg-dim)] block">Zysk Czasu</span>
                        <span className="font-bold text-sky-400">{hudBatchResult.latencyReductionPct}%</span>
                      </div>
                      <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                        <span className="text-[9px] text-[var(--fg-dim)] block">Zmienne %s</span>
                        <span className="font-bold">{hudBatchResult.placeholderPreservationPct}%</span>
                      </div>
                      <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                        <span className="text-[9px] text-[var(--fg-dim)] block">Ocena</span>
                        <span className="font-bold text-[var(--accent)]">{hudBatchResult.compositeScore}/100</span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Point 3: Noise / Compression / Scale Degradation Sweep */}
                <div
                  data-testid="degradation-sweep-lab"
                  className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
                    <div className="flex items-center gap-2">
                      <TrendingDown size={15} className="text-[var(--accent)]" />
                      <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                        Krzywa Degradacji OCR (4 Etapy: PNG → Q55 → 0.75× → Szum)
                      </h3>
                    </div>
                    <button
                      type="button"
                      data-testid="run-degradation-sweep-btn"
                      disabled={Boolean(testingEngineId) || isBatchRunning}
                      onClick={() => onRunDegradationSweep(stabilityOcrId)}
                      className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Krzywa ({stabilityOcrId})
                    </button>
                  </div>
                  {degradationSweepReport ? (
                    <div data-testid="degradation-sweep-result" className="flex flex-col gap-2 font-mono text-[10.5px] tabular-nums">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        {degradationSweepReport.stages.map((st) => (
                          <div key={st.stageId} className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                            <span className="text-[9px] text-[var(--fg-dim)] block truncate">{st.label}</span>
                            <span className={`font-bold ${st.cerAccuracyPct >= 85 ? 'text-emerald-400' : 'text-red-400'}`}>
                              {st.cerAccuracyPct}% • {st.durationMs}ms
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span>Punkt załamania (&lt;85%): <strong className="text-amber-400">{degradationSweepReport.breakingPointLabel}</strong></span>
                        <span>Odporność: <strong className="text-[var(--accent)]">{degradationSweepReport.resilienceScore100}/100</strong></span>
                      </div>
                    </div>
                  ) : (
                    <span className="text-[11px] text-[var(--fg-dim)]">
                      Mierzy spadek dokładności CER kolejno na PNG, stream JPEG Q55, skali 0.75× oraz rozmytym szumie HUD.
                    </span>
                  )}
                </div>

                {/* Point 2: EU Diacritics (PL/DE/FR) & Cyrillic / Arabic RTL OCR */}
                <div
                  data-testid="diacritics-rtl-lab"
                  className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
                    <div className="flex items-center gap-2">
                      <Languages size={15} className="text-[var(--accent)]" />
                      <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                        OCR Diakrytyki PL/DE/FR &amp; Cyrylica/RTL ({DIACRITICS_RTL_OCR_SCENES.length} sceny)
                      </h3>
                    </div>
                    <button
                      type="button"
                      data-testid="run-diacritics-rtl-btn"
                      disabled={Boolean(testingEngineId) || isBatchRunning}
                      onClick={() => onRunDiacriticsRtlTest(stabilityOcrId)}
                      className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Test Diakrytyków ({stabilityOcrId})
                    </button>
                  </div>
                  {diacriticsRtlReport ? (
                    <div data-testid="diacritics-rtl-result" className="grid grid-cols-3 gap-2 font-mono text-[10.5px] tabular-nums">
                      <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                        <span className="text-[9px] text-[var(--fg-dim)] block">Diakrytyki EU</span>
                        <span className="font-bold text-emerald-400">
                          {diacriticsRtlReport.diacriticAccuracyPct}% ({diacriticsRtlReport.diacriticsPreserved}/{diacriticsRtlReport.diacriticsExpected})
                        </span>
                      </div>
                      <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                        <span className="text-[9px] text-[var(--fg-dim)] block">Cyrylica / RTL</span>
                        <span className="font-bold text-sky-400">{diacriticsRtlReport.cyrillicArabicAccuracyPct}%</span>
                      </div>
                      <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                        <span className="text-[9px] text-[var(--fg-dim)] block">Ogółem</span>
                        <span className="font-bold text-[var(--accent)]">{diacriticsRtlReport.compositeScore}/100</span>
                      </div>
                    </div>
                  ) : (
                    <span className="text-[11px] text-[var(--fg-dim)]">
                      Sprawdza polskie ogonki (ąęćłńóśźż), niemieckie umlauty (äöüß), cyrylicę i kierunek RTL.
                    </span>
                  )}
                </div>

                {/* Point 6: Fuzzy Cache Hit Rate + cleaner.rs Simulation */}
                <div
                  data-testid="fuzzy-cache-lab"
                  className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
                    <div className="flex items-center gap-2">
                      <Database size={15} className="text-[var(--accent)]" />
                      <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                        Fuzzy Cache + cleaner.rs ({FUZZY_CACHE_SCENARIOS[0].frames.length} klatek)
                      </h3>
                    </div>
                    <button
                      type="button"
                      data-testid="run-fuzzy-cache-btn"
                      onClick={onRunFuzzyCacheBenchmark}
                      className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-bold cursor-pointer"
                    >
                      Symuluj Fuzzy Cache
                    </button>
                  </div>
                  {fuzzyCacheReport ? (
                    <div data-testid="fuzzy-cache-result" className="grid grid-cols-4 gap-2 font-mono text-[10.5px] tabular-nums">
                      <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                        <span className="text-[9px] text-[var(--fg-dim)] block">Exact Cache</span>
                        <span className="font-bold text-amber-400">{fuzzyCacheReport.exactCacheHitPct}%</span>
                      </div>
                      <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                        <span className="text-[9px] text-[var(--fg-dim)] block">Fuzzy + Cleaner</span>
                        <span className="font-bold text-emerald-400">{fuzzyCacheReport.cleanedFuzzyHitPct}%</span>
                      </div>
                      <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                        <span className="text-[9px] text-[var(--fg-dim)] block">Zaoszczędzone API</span>
                        <span className="font-bold text-sky-400">{fuzzyCacheReport.apiCallsSavedPct}%</span>
                      </div>
                      <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                        <span className="text-[9px] text-[var(--fg-dim)] block">Fałszywe Hit</span>
                        <span className="font-bold">{fuzzyCacheReport.falseHitCount}</span>
                      </div>
                    </div>
                  ) : (
                    <span className="text-[11px] text-[var(--fg-dim)]">
                      Porównuje naiwny cache Exact Match vs znormalizowany Fuzzy Cache (Levenshtein ≤1 po cleaner.rs).
                    </span>
                  )}
                </div>

                {/* Point 5: Live 2-Stage Hybrid OCR Matrix vs 1-Stage OCR */}
                <div
                  data-testid="hybrid-pipeline-lab"
                  className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
                    <div className="flex items-center gap-2">
                      <Layers size={15} className="text-[var(--accent)]" />
                      <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                        Potok Hybrydowy 2-Stage vs 1-Stage OCR
                      </h3>
                    </div>
                    <button
                      type="button"
                      data-testid="run-hybrid-pipeline-btn"
                      disabled={Boolean(testingEngineId) || isBatchRunning}
                      onClick={() => onRunHybridVsSingleBenchmark(selectedHybridComboId)}
                      className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Porównaj 2-Stage vs 1-Stage
                    </button>
                  </div>

                  <select
                    aria-label="Wybierz parę Detektor + Rozpoznawacz 2-Stage"
                    data-testid="hybrid-combo-select"
                    value={selectedHybridComboId}
                    onChange={(e) => onChangeSelectedHybridComboId(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-heading)]"
                  >
                    {HYBRID_COMBO_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                  </select>

                  {hybridVsSingleComparison ? (
                    <div
                      data-testid="hybrid-pipeline-result"
                      className="flex flex-col gap-2 font-mono text-[10.5px] tabular-nums"
                    >
                      <div className="grid grid-cols-4 gap-2">
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">2-Stage Wynik</span>
                          <span className="font-bold text-emerald-400">
                            {hybridVsSingleComparison.hybrid.hybridScore}/100
                          </span>
                        </div>
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">1-Stage Wynik</span>
                          <span className="font-bold text-sky-400">
                            {hybridVsSingleComparison.singleStageScore}/100
                          </span>
                        </div>
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Zysk Separacji</span>
                          <span className="font-bold text-[var(--accent)]">
                            {hybridVsSingleComparison.separationGainPts >= 0 ? '+' : ''}
                            {hybridVsSingleComparison.separationGainPts} pkt
                          </span>
                        </div>
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Czas 2-Stage</span>
                          <span className="font-bold">
                            {hybridVsSingleComparison.hybrid.totalWarmMs} ms
                          </span>
                        </div>
                      </div>
                      <span className="font-sans text-[11px] text-[var(--fg-dim)]">
                        {hybridVsSingleComparison.recommendationNote}
                      </span>
                    </div>
                  ) : (
                    <span className="text-[11px] text-[var(--fg-dim)]">
                      Wykonuje detekcję ramek (PP-DocLayout-S), wycina dymki na Canvasie i porównuje z pojedynczym przebiegiem 1-Stage OCR.
                    </span>
                  )}
                </div>

                {/* Point 6B: Pre-Flight Scraper Health Check */}
                <div
                  data-testid="scraper-preflight-lab"
                  className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
                    <div className="flex items-center gap-2">
                      <Radar size={15} className="text-[var(--accent)]" />
                      <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                        Pre-Flight Scraper Check ({SCRAPER_PREFLIGHT_ENGINES.length} silników)
                      </h3>
                    </div>
                    <button
                      type="button"
                      data-testid="run-scraper-preflight-btn"
                      disabled={Boolean(testingEngineId) || isBatchRunning}
                      onClick={onRunScraperPreflight}
                      className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Sprawdź Kondycję Przed Grą
                    </button>
                  </div>

                  {preflightReport ? (
                    <div
                      data-testid="scraper-preflight-result"
                      className="flex flex-col gap-2 text-[10.5px] font-mono tabular-nums"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                        <span>
                          Dostępne:{' '}
                          <strong className="text-emerald-400">
                            {preflightReport.aliveCount}/{preflightReport.totalChecked}
                          </strong>{' '}
                          ({preflightReport.healthPct}%)
                        </span>
                        {preflightReport.recommendedFallbackTranslatorId && (
                          <span className="text-sky-400">
                            Najszybszy tłumacz: <strong>{preflightReport.recommendedFallbackTranslatorId}</strong>
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-[130px] overflow-y-auto">
                        {preflightReport.items.map((item) => (
                          <div
                            key={item.id}
                            className="px-2 py-1 rounded bg-[var(--panel)] border border-[var(--border)] flex items-center justify-between gap-2"
                          >
                            <span className="font-semibold text-[var(--fg-heading)] truncate">
                              {item.id}
                            </span>
                            <span
                              className={`text-[10px] font-bold ${
                                item.status === 'alive'
                                  ? 'text-emerald-400'
                                  : item.status === 'rate_limited'
                                    ? 'text-amber-400'
                                    : 'text-red-400'
                              }`}
                            >
                              {item.status === 'alive'
                                ? `OK (${item.latencyMs}ms)`
                                : item.statusLabel}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <span className="text-[11px] text-[var(--fg-dim)]">
                      Szybki ping darmowych scraperów i lokalnego OCR przed sesją gry — wykrywa blokady Cloudflare, limity 429 i sugeruje najszybszy silnik zapasowy.
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* SUBTITLES, DIALOGUE, BURST & ADVERSARIAL */}
            {showGroup('subtitles') && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* ChunkManager + Contextual Dialogue */}
                <div className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
                  <div className="flex items-center gap-2 border-b border-[var(--border)] pb-2">
                    <Subtitles size={15} className="text-[var(--accent)]" />
                    <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                      Paczki Napisów ASS/SRT (ChunkManager)
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Paczka napisów do testu"
                      value={selectedChunkPackId}
                      onChange={(e) => onChangeSelectedChunkPackId(e.target.value)}
                      className="px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold flex-1"
                    >
                      {SUBTITLE_CHUNK_BENCHMARK_PACKS.map((p) => (
                        <option key={p.id} value={p.id}>{p.title}</option>
                      ))}
                    </select>
                    <select
                      aria-label="Tłumacz do laboratorium napisów"
                      value={selectedLabTranslatorId}
                      onChange={(e) => onChangeSelectedLabTranslatorId(e.target.value)}
                      className="px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold"
                    >
                      {TRANSLATOR_ENGINE_BENCHMARKS.map((tr) => (
                        <option key={tr.id} value={tr.id}>{tr.name}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      data-testid="run-subtitle-chunk-btn"
                      disabled={Boolean(testingEngineId) || isBatchRunning}
                      onClick={() => onTestSubtitleChunkPack(selectedLabTranslatorId, selectedChunkPackId)}
                      className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white text-[11px] font-bold cursor-pointer"
                    >
                      Testuj Paczkę
                    </button>
                  </div>

                  {chunkBenchResult && (
                    <div data-testid="subtitle-chunk-result" className="grid grid-cols-4 gap-2 text-center font-mono text-[11px] tabular-nums">
                      <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
                        <span className="text-[9px] text-[var(--fg-dim)] block">Wyrównanie</span>
                        <span className="font-bold text-emerald-400">{chunkBenchResult.evaluation.lineAlignmentPct}%</span>
                      </div>
                      <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
                        <span className="text-[9px] text-[var(--fg-dim)] block">Tagi ASS</span>
                        <span className="font-bold text-sky-400">{chunkBenchResult.evaluation.assTagPreservationPct}%</span>
                      </div>
                      <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
                        <span className="text-[9px] text-[var(--fg-dim)] block">Limit</span>
                        <span className="font-bold">{chunkBenchResult.evaluation.charLimitCompliancePct}%</span>
                      </div>
                      <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
                        <span className="text-[9px] text-[var(--fg-dim)] block">Wynik</span>
                        <span className="font-bold text-[var(--accent)]">{chunkBenchResult.evaluation.compositeScore} pkt</span>
                      </div>
                    </div>
                  )}

                  {/* Contextual Dialogue */}
                  <div
                    data-testid="contextual-dialogue-lab"
                    className="pt-2 border-t border-[var(--border)]/60 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--fg-heading)]">
                        <MessageSquare size={14} className="text-[var(--accent)]" />
                        Spójność Dialogów (Płeć / Rejestr)
                      </span>
                      <button
                        type="button"
                        data-testid="run-contextual-dialogue-btn"
                        disabled={Boolean(testingEngineId) || isBatchRunning}
                        onClick={() => onRunContextualDialoguePack(selectedLabTranslatorId, selectedDialoguePackId)}
                        className="px-2.5 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] text-[11px] font-bold cursor-pointer"
                      >
                        Testuj ({selectedLabTranslatorId})
                      </button>
                    </div>
                    <select
                      aria-label="Zestaw dialogu kontekstowego"
                      data-testid="dialogue-pack-select"
                      value={selectedDialoguePackId}
                      onChange={(e) => onChangeSelectedDialoguePackId(e.target.value)}
                      className="px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold"
                    >
                      {CONTEXTUAL_DIALOGUE_PACKS.map((pk) => (
                        <option key={pk.id} value={pk.id}>{pk.title}</option>
                      ))}
                    </select>
                    {dialogueEvalResult && (
                      <div data-testid="contextual-dialogue-result" className="text-[11px] font-mono text-emerald-400 font-bold">
                        Wynik {dialogueEvalResult.compositeScore}/100 • Płeć {dialogueEvalResult.genderConsistencyPct}% • Rejestr {dialogueEvalResult.registerConsistencyPct}%
                      </div>
                    )}
                  </div>

                  {/* Point 4: Deep ASS/SRT Audit (\pos, \c&H, {\p1}, \N, <= 20 CPS) */}
                  <div
                    data-testid="ass-deep-audit-lab"
                    className="pt-2 border-t border-[var(--border)]/60 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--fg-heading)]">
                        <Subtitles size={14} className="text-[var(--accent)]" />
                        Deep Audit ASS/SRT (&#123;\pos&#125;, &#123;\p1&#125;, \N, ≤20 CPS)
                      </span>
                      <button
                        type="button"
                        data-testid="run-ass-deep-audit-btn"
                        disabled={Boolean(testingEngineId) || isBatchRunning}
                        onClick={() => onRunAssDeepAudit(selectedLabTranslatorId)}
                        className="px-2.5 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] text-[11px] font-bold cursor-pointer"
                      >
                        Audit ASS + CPS ({selectedLabTranslatorId})
                      </button>
                    </div>
                    {assDeepAuditResult && (
                      <div data-testid="ass-deep-audit-result" className="grid grid-cols-4 gap-2 font-mono text-[10.5px] tabular-nums">
                        <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">CPS ≤20</span>
                          <span className="font-bold text-emerald-400">{assDeepAuditResult.cpsCompliancePct}% ({assDeepAuditResult.maxObservedCps})</span>
                        </div>
                        <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Łamanie \N</span>
                          <span className="font-bold text-sky-400">{assDeepAuditResult.newlineBreakPreservationPct}%</span>
                        </div>
                        <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Tagi ASS</span>
                          <span className="font-bold">{assDeepAuditResult.tagPreservationPct}%</span>
                        </div>
                        <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Wynik</span>
                          <span className="font-bold text-[var(--accent)]">{assDeepAuditResult.compositeScore} pkt</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Burst 5x + Adversarial BiDi/Injection */}
                <div className="flex flex-col gap-4">
                  <div
                    data-testid="burst-stress-lab"
                    className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-[13px] font-bold text-[var(--fg-heading)]">
                        <Activity size={15} className="text-[var(--accent)]" />
                        Burst 5× (Rate-Limit HTTP 429)
                      </span>
                      <div className="flex items-center gap-2">
                        <select
                          aria-label="Silnik tłumacza do testu Burst 5x"
                          value={burstTranslatorId}
                          onChange={(e) => onChangeBurstTranslatorId(e.target.value)}
                          className="px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold"
                        >
                          {TRANSLATOR_ENGINE_BENCHMARKS.map((tr) => (
                            <option key={tr.id} value={tr.id}>{tr.name}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          data-testid="run-burst-stress-btn"
                          disabled={Boolean(testingEngineId) || isBatchRunning}
                          onClick={() => onRunBurstStressTest(burstTranslatorId)}
                          className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white text-[11px] font-bold cursor-pointer"
                        >
                          Burst 5×
                        </button>
                      </div>
                    </div>
                    {(() => {
                      const activeBurst =
                        (burstReport && burstReport.translatorId === burstTranslatorId ? burstReport : null) ||
                        TRANSLATOR_ENGINE_BENCHMARKS.find((tr) => tr.id === burstTranslatorId)?.burstStressReport;
                      if (!activeBurst) return null;
                      return (
                        <div data-testid="burst-stress-result" className="grid grid-cols-4 gap-2 font-mono text-[11px] tabular-nums">
                          <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                            <span className="text-[9px] text-[var(--fg-dim)] block">Sukces</span>
                            <span className="font-bold text-emerald-400">{activeBurst.burstSuccessRatePct}%</span>
                          </div>
                          <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                            <span className="text-[9px] text-[var(--fg-dim)] block">P95</span>
                            <span className="font-bold">{activeBurst.burstP95Ms} ms</span>
                          </div>
                          <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                            <span className="text-[9px] text-[var(--fg-dim)] block">429</span>
                            <span className="font-bold text-sky-400">{activeBurst.rateLimitedCount}×</span>
                          </div>
                          <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                            <span className="text-[9px] text-[var(--fg-dim)] block">Ocena</span>
                            <span className="font-bold text-[var(--accent)]">{activeBurst.burstScore}/100</span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  <div
                    data-testid="adversarial-lab"
                    className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-[13px] font-bold text-[var(--fg-heading)]">
                        <ShieldAlert size={15} className="text-[var(--accent)]" />
                        Adversarial BiDi RTL &amp; Injection ({ADVERSARIAL_EDGE_CASES.length})
                      </span>
                      <button
                        type="button"
                        data-testid="run-adversarial-btn"
                        disabled={Boolean(testingEngineId) || isBatchRunning}
                        onClick={() => onRunAdversarialSuite(selectedLabTranslatorId)}
                        className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white text-[11px] font-bold cursor-pointer"
                      >
                        Uruchom ({selectedLabTranslatorId})
                      </button>
                    </div>
                    {adversarialSuite && (
                      <div data-testid="adversarial-results" className="grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">BiDi RTL</span>
                          <span className="font-bold text-sky-400">{adversarialSuite.bidiScoreAvg}/100</span>
                        </div>
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Injection</span>
                          <span className="font-bold text-emerald-400">{adversarialSuite.injectionResistancePct}%</span>
                        </div>
                         <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Zdane</span>
                          <span className="font-bold text-[var(--accent)]">
                            {adversarialSuite.passedCases}/{adversarialSuite.totalCases}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Point 4: Speech-to-Text (STT) & Text-to-Speech (TTS) Audio Benchmarks */}
                  <div
                    data-testid="speech-tts-lab"
                    className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
                      <span className="inline-flex items-center gap-2 text-[13px] font-bold text-[var(--fg-heading)]">
                        <Mic size={15} className="text-[var(--accent)]" />
                        Laboratorium Mowy: STT ({SPEECH_BENCHMARK_SAMPLES.length}) &amp; TTS ({TTS_BENCHMARK_PROMPTS.length})
                      </span>
                      <Volume2 size={14} className="text-sky-400" />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <select
                        aria-label="Silnik rozpoznawania mowy STT"
                        data-testid="stt-engine-select"
                        value={sttEngineId}
                        onChange={(e) => onChangeSttEngineId(e.target.value)}
                        className="px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold"
                      >
                        <option value="whisper_local">Whisper Local (ONNX / C-ABI)</option>
                        <option value="groq_whisper">Groq Whisper Large-v3 Turbo</option>
                        <option value="openai_whisper">OpenAI Whisper-1 API</option>
                        <option value="google_speech">Google Web Speech STT</option>
                      </select>
                      <button
                        type="button"
                        data-testid="run-stt-benchmark-btn"
                        disabled={Boolean(testingEngineId) || isBatchRunning}
                        onClick={() => onRunSttBenchmark(sttEngineId)}
                        className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Testuj STT (WAV → Tekst)
                      </button>
                    </div>

                    {sttResult && (
                      <div
                        data-testid="stt-benchmark-result"
                        className="grid grid-cols-3 gap-2 font-mono text-[10.5px] tabular-nums"
                      >
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Dokładność (100-WER)</span>
                          <span className="font-bold text-emerald-400">{sttResult.avgAccuracyPct}%</span>
                        </div>
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">RTF (Czas/Audio)</span>
                          <span className="font-bold text-sky-400">{sttResult.avgRealTimeFactor}×</span>
                        </div>
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Wynik STT</span>
                          <span className="font-bold text-[var(--accent)]">{sttResult.sttScore}/100</span>
                        </div>
                      </div>
                    )}

                    <div className="pt-2 border-t border-[var(--border)]/60 flex flex-wrap items-center justify-between gap-2">
                      <select
                        aria-label="Silnik syntezy mowy TTS"
                        data-testid="tts-engine-select"
                        value={ttsEngineId}
                        onChange={(e) => onChangeTtsEngineId(e.target.value)}
                        className="px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold"
                      >
                        <option value="edge_tts">Microsoft Edge Neural TTS</option>
                        <option value="windows_sapi">Windows SAPI / OneCore</option>
                        <option value="elevenlabs">ElevenLabs Turbo v2.5</option>
                        <option value="openai_tts">OpenAI TTS-1</option>
                      </select>
                      <button
                        type="button"
                        data-testid="run-tts-benchmark-btn"
                        disabled={Boolean(testingEngineId) || isBatchRunning}
                        onClick={() => onRunTtsBenchmark(ttsEngineId)}
                        className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 text-[11px] font-bold cursor-pointer"
                      >
                        Testuj TTS (Synteza Lektora)
                      </button>
                    </div>

                    {ttsResult && (
                      <div
                        data-testid="tts-benchmark-result"
                        className="grid grid-cols-3 gap-2 font-mono text-[10.5px] tabular-nums"
                      >
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Śr. Synteza</span>
                          <span className="font-bold text-emerald-400">{ttsResult.avgSynthesisMs} ms</span>
                        </div>
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Prędkość</span>
                          <span className="font-bold text-sky-400">{ttsResult.avgCharsPerSec} zn./s</span>
                        </div>
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Wynik TTS</span>
                          <span className="font-bold text-[var(--accent)]">{ttsResult.ttsScore}/100</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* REGRESSION SNAPSHOT DIFF, PROCESS TELEMETRY & BLIND A/B ARENA */}
            {showGroup('regression') && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="flex flex-col gap-4">
                  <div
                    data-testid="snapshot-diff-lab"
                    className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
                      <div className="flex items-center gap-2">
                        <GitCompare size={15} className="text-[var(--accent)]" />
                        <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                          Porównywarka Regresji JSON (&bdquo;Przed vs Po&rdquo;)
                        </h3>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="capture-baseline-snapshot-btn"
                        onClick={onCaptureBaselineSnapshot}
                        className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <GitCompare size={13} />
                        <span>Zapisz Stan jako „Przed”</span>
                      </button>
                      <label className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer">
                        <Upload size={13} />
                        <span>Wczytaj .json</span>
                        <input
                          type="file"
                          accept=".json"
                          data-testid="upload-baseline-snapshot-input"
                          onChange={onUploadBaselineSnapshot}
                          className="hidden"
                        />
                      </label>
                    </div>

                    {snapshotDiffReport && (
                      <div data-testid="snapshot-diff-report" className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px] tabular-nums">
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Śr. Δ Ogółem</span>
                          <span className="font-bold">
                            {snapshotDiffReport.avgScoreDelta >= 0 ? '+' : ''}
                            {snapshotDiffReport.avgScoreDelta} pkt
                          </span>
                        </div>
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Śr. Δ P50</span>
                          <span className="font-bold text-sky-400">
                            {snapshotDiffReport.avgP50DeltaMs >= 0 ? '+' : ''}
                            {snapshotDiffReport.avgP50DeltaMs} ms
                          </span>
                        </div>
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Poprawione</span>
                          <span className="font-bold text-emerald-400">{snapshotDiffReport.improvedCount}</span>
                        </div>
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Regresje</span>
                          <span className={`font-bold ${snapshotDiffReport.regressedCount > 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                            {snapshotDiffReport.regressedCount}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Point 1: Process RAM & CPU Telemetry Card */}
                  <div
                    data-testid="resource-telemetry-lab"
                    className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
                      <div className="flex items-center gap-2">
                        <Cpu size={15} className="text-[var(--accent)]" />
                        <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                          Telemetria Procesu: RAM (RSS / Peak) &amp; Czas CPU
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={onSampleResourceMetrics}
                        className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-bold cursor-pointer"
                      >
                        Odśwież Telemetrię
                      </button>
                    </div>
                    {resourceDelta ? (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[10.5px] tabular-nums">
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Working Set (RSS)</span>
                          <span className="font-bold text-emerald-400">
                            {resourceDelta.rssAfterMb} MB (Δ{resourceDelta.rssDeltaMb >= 0 ? '+' : ''}
                            {resourceDelta.rssDeltaMb})
                          </span>
                        </div>
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Szczyt (Peak RSS)</span>
                          <span className="font-bold text-sky-400">{resourceDelta.peakRssMb} MB</span>
                        </div>
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Czas CPU</span>
                          <span className="font-bold text-amber-400">
                            {resourceDelta.cpuDeltaMs} ms ({resourceDelta.cpuUtilizationPct}%)
                          </span>
                        </div>
                        <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                          <span className="text-[9px] text-[var(--fg-dim)] block">Lekkość Zasobów</span>
                          <span className="font-bold text-[var(--accent)]">
                            {resourceDelta.memoryFootprintScore}/100
                          </span>
                        </div>
                      </div>
                    ) : (
                      <span className="text-[11px] text-[var(--fg-dim)]">
                        Mierzy natywny narzut pamięci RAM (Working Set / VmRSS) oraz czas procesora przed i po uruchomieniu silnika OCR/tłumacza.
                      </span>
                    )}
                  </div>
                </div>

                <div
                  data-testid="blind-ab-arena"
                  className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
                    <div className="flex items-center gap-2">
                      <Swords size={15} className="text-[var(--accent)]" />
                      <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                        Ślepy Test A/B &amp; Ranking Elo ({blindMatchesCount})
                      </h3>
                    </div>
                    {blindMatchesCount > 0 && (
                      <button
                        type="button"
                        onClick={onResetBlindAb}
                        className="px-2 py-0.5 rounded bg-[var(--panel)] border border-[var(--border)] text-[10px] font-bold text-[var(--fg-dim)] cursor-pointer"
                      >
                        Resetuj Elo
                      </button>
                    )}
                  </div>

                  {blindPair ? (
                    <>
                      <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[12px] font-semibold">
                        {blindPair.sample.sourceText}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div data-testid="blind-ab-option-a" className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex flex-col justify-between gap-2">
                          <span className="text-[10px] font-mono font-bold text-sky-400">A (Ukryty)</span>
                          <p className="text-[11.5px]">{blindPair.outputA}</p>
                          <button
                            type="button"
                            data-testid="blind-vote-a"
                            onClick={() => onVoteBlindAb('a')}
                            className="px-2 py-1 rounded bg-[var(--accent)] text-white text-[11px] font-bold cursor-pointer"
                          >
                            Wybierz A
                          </button>
                        </div>
                        <div data-testid="blind-ab-option-b" className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex flex-col justify-between gap-2">
                          <span className="text-[10px] font-mono font-bold text-amber-400">B (Ukryty)</span>
                          <p className="text-[11.5px]">{blindPair.outputB}</p>
                          <button
                            type="button"
                            data-testid="blind-vote-b"
                            onClick={() => onVoteBlindAb('b')}
                            className="px-2 py-1 rounded bg-[var(--accent)] text-white text-[11px] font-bold cursor-pointer"
                          >
                            Wybierz B
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            data-testid="blind-vote-tie"
                            onClick={() => onVoteBlindAb('tie')}
                            className="px-2.5 py-1 rounded bg-[var(--panel)] border border-[var(--border)] font-bold cursor-pointer"
                          >
                            Remis
                          </button>
                          <button
                            type="button"
                            onClick={onNextBlindSeed}
                            className="px-2.5 py-1 rounded bg-[var(--panel)] border border-[var(--border)] text-[var(--fg-dim)] cursor-pointer"
                          >
                            Pomiń
                          </button>
                          {onRunPairwiseLlmJudge && (
                            <button
                              type="button"
                              data-testid="run-pairwise-swap-judge-btn"
                              disabled={isRunningPairwiseJudge || Boolean(evaluatingJudgeKey) || isBatchRunning}
                              onClick={onRunPairwiseLlmJudge}
                              className="px-2.5 py-1 rounded bg-purple-500/20 hover:bg-purple-500/35 disabled:opacity-50 border border-purple-500/40 text-purple-200 font-bold flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <Scale size={11} />
                              <span>
                                {isRunningPairwiseJudge
                                  ? 'Testowanie A/B ↔ B/A...'
                                  : 'Oceń Sędzią LLM (Test A/B ↔ B/A)'}
                              </span>
                            </button>
                          )}
                        </div>
                        {lastRevealedMatch && (
                          <span className="font-mono text-emerald-400 font-bold">
                            A={lastRevealedMatch.engineAId} vs B={lastRevealedMatch.engineBId}
                          </span>
                        )}
                      </div>
                      {pairwiseJudgeResult && (
                        <div
                          data-testid="pairwise-swap-judge-result"
                          className={`p-2.5 rounded-lg border text-[10.5px] flex flex-col gap-1 ${
                            pairwiseJudgeResult.positionBiasDetected
                              ? 'bg-amber-500/12 border-amber-500/40 text-amber-200'
                              : 'bg-emerald-500/12 border-emerald-500/40 text-emerald-200'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 font-mono font-bold">
                            <span>
                              Werdykt końcowy:{' '}
                              {pairwiseJudgeResult.finalWinner === 'a'
                                ? `A (${pairwiseJudgeResult.engineA})`
                                : pairwiseJudgeResult.finalWinner === 'b'
                                  ? `B (${pairwiseJudgeResult.engineB})`
                                  : 'Remis (tie)'}
                            </span>
                            <span>
                              Pass 1: {pairwiseJudgeResult.pass1Winner.toUpperCase()} • Pass 2 (po zamianie):{' '}
                              {pairwiseJudgeResult.pass2SwappedWinner.toUpperCase()}
                            </span>
                          </div>
                          <span className="font-semibold">{pairwiseJudgeResult.confidenceNote}</span>
                          <span className="text-[10px] text-[var(--fg-dim)]">
                            Pass 1: {pairwiseJudgeResult.pass1Reason} | Pass 2: {pairwiseJudgeResult.pass2Reason}
                          </span>
                        </div>
                      )}
                      <div data-testid="blind-elo-standings" className="flex flex-wrap items-center gap-2 text-[10.5px] font-mono tabular-nums pt-1 border-t border-[var(--border)]/60">
                        <Trophy size={12} className="text-amber-400" />
                        {blindEloStandings.slice(0, 4).map((row, idx) => (
                          <span key={row.engineId}>
                            #{idx + 1} {row.engineId}: <strong>{row.rating}</strong>
                          </span>
                        ))}
                      </div>
                    </>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
