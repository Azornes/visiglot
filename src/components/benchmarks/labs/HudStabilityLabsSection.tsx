import React from 'react';
import {
  Database,
  Film,
  Gamepad2,
  Languages,
  Layers,
  Play,
  Radar,
  TrendingDown,
  Zap,
} from 'lucide-react';
import { useTranslation } from '../../../i18n';
import {
  ALL_VISUAL_BENCHMARK_SCENES,
  cleanOcrTextVisiglot,
  DIACRITICS_RTL_OCR_SCENES,
  FUZZY_CACHE_SCENARIOS,
  HUD_BATCH_BENCHMARK_PACKS,
  HUD_CHURN_FRAME_COUNT,
  HYBRID_COMBO_PRESETS,
  NOISY_OCR_E2E_SAMPLES,
  OCR_ENGINE_BENCHMARKS,
  SCRAPER_PREFLIGHT_ENGINES,
  TRANSLATOR_ENGINE_BENCHMARKS,
} from '../../../services/benchmarkEngine';
import type { LiveRunnerTabProps } from '../LiveRunnerTab';

export type HudStabilityLabsSectionProps = Pick<
  LiveRunnerTabProps,
  | 'testingEngineId'
  | 'isBatchRunning'
  | 'stabilityOcrId'
  | 'onChangeStabilityOcrId'
  | 'stabilityReport'
  | 'dpiScaleReport'
  | 'onTestOcrStability'
  | 'onRunDpiScaleTest'
  | 'selectedNoisySampleId'
  | 'onChangeSelectedNoisySampleId'
  | 'selectedLabTranslatorId'
  | 'noisyBenchResult'
  | 'onTestNoisyOcrE2E'
  | 'e2eOcrId'
  | 'onChangeE2eOcrId'
  | 'e2eTranslatorId'
  | 'onChangeE2eTranslatorId'
  | 'e2eSceneId'
  | 'onChangeE2eSceneId'
  | 'e2eResult'
  | 'onRunTrueE2ePipeline'
  | 'hudChurnReport'
  | 'onRunHudChurnTest'
  | 'selectedHudBatchPackId'
  | 'onChangeSelectedHudBatchPackId'
  | 'hudBatchResult'
  | 'onRunHudBatchTest'
  | 'diacriticsRtlReport'
  | 'onRunDiacriticsRtlTest'
  | 'degradationSweepReport'
  | 'onRunDegradationSweep'
  | 'fuzzyCacheReport'
  | 'onRunFuzzyCacheBenchmark'
  | 'customScenes'
  | 'preflightReport'
  | 'onRunScraperPreflight'
  | 'selectedHybridComboId'
  | 'onChangeSelectedHybridComboId'
  | 'hybridVsSingleComparison'
  | 'onRunHybridVsSingleBenchmark'
>;

export const HudStabilityLabsSection: React.FC<HudStabilityLabsSectionProps> = ({
  testingEngineId,
  isBatchRunning,
  stabilityOcrId,
  onChangeStabilityOcrId,
  stabilityReport,
  dpiScaleReport,
  onTestOcrStability,
  onRunDpiScaleTest,
  selectedNoisySampleId,
  onChangeSelectedNoisySampleId,
  selectedLabTranslatorId,
  noisyBenchResult,
  onTestNoisyOcrE2E,
  e2eOcrId,
  onChangeE2eOcrId,
  e2eTranslatorId,
  onChangeE2eTranslatorId,
  e2eSceneId,
  onChangeE2eSceneId,
  e2eResult,
  onRunTrueE2ePipeline,
  hudChurnReport,
  onRunHudChurnTest,
  selectedHudBatchPackId,
  onChangeSelectedHudBatchPackId,
  hudBatchResult,
  onRunHudBatchTest,
  diacriticsRtlReport,
  onRunDiacriticsRtlTest,
  degradationSweepReport,
  onRunDegradationSweep,
  fuzzyCacheReport,
  onRunFuzzyCacheBenchmark,
  customScenes,
  preflightReport,
  onRunScraperPreflight,
  selectedHybridComboId,
  onChangeSelectedHybridComboId,
  hybridVsSingleComparison,
  onRunHybridVsSingleBenchmark,
}) => {
  const { t } = useTranslation();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Stability + DPI + Cleaner */}
      <div className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
          <div className="flex items-center gap-2">
            <Gamepad2 size={15} className="text-[var(--accent)]" />
            <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
              {t('benchmarks.labs.hudStabilityTitle', {
                defaultValue: 'Game HUD Stability (3 Frames) & Cleaner',
              })}
            </h3>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <select
            aria-label={t('benchmarks.labs.stabilityOcrAria', {
              defaultValue: 'OCR engine for stability test',
            })}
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
              className="px-3 py-1.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Zap size={13} />
              <span>{t('benchmarks.labs.measure3FramesBtn', { defaultValue: 'Measure 3 frames' })}</span>
            </button>
            <button
              type="button"
              data-testid="run-dpi-scale-btn"
              disabled={Boolean(testingEngineId) || isBatchRunning}
              onClick={() => onRunDpiScaleTest(stabilityOcrId)}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border)] text-[var(--fg-heading)] text-[11px] font-bold cursor-pointer"
            >
              {t('benchmarks.labs.dpiScalesBtn', { defaultValue: 'DPI Scales (0.75–1.25×)' })}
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
                <div className="text-[9.5px] text-[var(--fg-dim)]">
                  {t('benchmarks.labs.flickerLabel', { defaultValue: 'Flicker' })}
                </div>
                <div className="font-bold">{activeStab.textFlickerPct}%</div>
              </div>
              <div className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--border)]">
                <div className="text-[9.5px] text-[var(--fg-dim)]">
                  {t('benchmarks.labs.stabilityLabel', { defaultValue: 'Stability' })}
                </div>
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
                  aria-label={t('benchmarks.labs.noisySampleAria', {
                    defaultValue: 'Noisy OCR sample',
                  })}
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
                  className="px-2.5 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                >
                  Test cleaner.rs + {selectedLabTranslatorId}
                </button>
              </div>
              <div className="text-[10.5px] font-mono text-[var(--fg-dim)]">
                {t('benchmarks.labs.afterCleaningLabel', { defaultValue: 'After cleaning:' })}{' '}
                <span className="text-[var(--fg-heading)]">{cleanPreview.cleaned}</span>
              </div>
              {noisyBenchResult && (
                <div className="text-[11px] font-mono text-emerald-400 font-bold">
                  {noisyBenchResult.rawCompositeScore} → {noisyBenchResult.cleanedCompositeScore}{' '}
                  {t('benchmarks.ptsUnit', { defaultValue: 'pts' })}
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
              {t('benchmarks.labs.e2ePipelineTitle', {
                defaultValue: 'End-to-End Test (OCR → Cleaner → Translator → Layout)',
              })}
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select
              aria-label={t('benchmarks.labs.e2eOcrAria', {
                defaultValue: 'OCR engine for End-to-End test',
              })}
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
              aria-label={t('benchmarks.labs.e2eTranslatorAria', {
                defaultValue: 'Translator for End-to-End test',
              })}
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
              aria-label={t('benchmarks.labs.e2eSceneAria', {
                defaultValue: 'End-to-End test scene',
              })}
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
            className="self-end px-3 py-1.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Play size={13} />
            <span>{t('benchmarks.labs.runE2eBtn', { defaultValue: 'Run E2E' })}</span>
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
                {t('benchmarks.labs.hudChurnTitle', {
                  count: HUD_CHURN_FRAME_COUNT,
                  defaultValue: 'HUD Churn ({{count}} Frames)',
                })}
              </h3>
            </div>
            <button
              type="button"
              data-testid="run-hud-churn-btn"
              disabled={Boolean(testingEngineId) || isBatchRunning}
              onClick={() => onRunHudChurnTest(stabilityOcrId)}
              className="px-3 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              {t('benchmarks.labs.runChurnBtn', {
                engine: stabilityOcrId,
                defaultValue: 'Run Churn ({{engine}})',
              })}
            </button>
          </div>
          {hudChurnReport && (
            <div data-testid="hud-churn-result" className="flex items-center justify-between font-mono text-[11px] tabular-nums">
              <span>Flicker: <strong className="text-emerald-400">{hudChurnReport.flickerScore100}/100</strong></span>
              <span>
                {t('benchmarks.labs.wastedApiLabel', { defaultValue: 'Wasted API:' })}{' '}
                <strong className="text-amber-400">{hudChurnReport.wastedCallsPct}%</strong>
              </span>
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
              {t('benchmarks.labs.hudBatchTitle', {
                defaultValue: 'Game HUD Batching (1 Request vs N Lines)',
              })}
            </h3>
          </div>
          <button
            type="button"
            data-testid="run-hud-batch-btn"
            disabled={Boolean(testingEngineId) || isBatchRunning}
            onClick={() => onRunHudBatchTest(selectedLabTranslatorId, selectedHudBatchPackId)}
            className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            {t('benchmarks.labs.testHudBatchBtn', {
              engine: selectedLabTranslatorId,
              defaultValue: 'Test HUD Batch ({{engine}})',
            })}
          </button>
        </div>
        <select
          aria-label={t('benchmarks.labs.hudBatchPackAria', {
            defaultValue: 'HUD block pack for batching test',
          })}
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
              <span className="text-[9px] text-[var(--fg-dim)] block">
                {t('benchmarks.labs.integrityLabel', { defaultValue: 'Integrity' })}
              </span>
              <span className="font-bold text-emerald-400">{hudBatchResult.batchIntegrityPct}%</span>
            </div>
            <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
              <span className="text-[9px] text-[var(--fg-dim)] block">
                {t('benchmarks.labs.timeSavedLabel', { defaultValue: 'Time Saved' })}
              </span>
              <span className="font-bold text-sky-400">{hudBatchResult.latencyReductionPct}%</span>
            </div>
            <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
              <span className="text-[9px] text-[var(--fg-dim)] block">
                {t('benchmarks.labs.placeholdersLabel', { defaultValue: 'Vars %s' })}
              </span>
              <span className="font-bold">{hudBatchResult.placeholderPreservationPct}%</span>
            </div>
            <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
              <span className="text-[9px] text-[var(--fg-dim)] block">
                {t('benchmarks.labs.ratingLabel', { defaultValue: 'Rating' })}
              </span>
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
              {t('benchmarks.labs.degradationSweepTitle', {
                defaultValue: 'OCR Degradation Curve (4 Stages: PNG → Q55 → 0.75× → Noise)',
              })}
            </h3>
          </div>
          <button
            type="button"
            data-testid="run-degradation-sweep-btn"
            disabled={Boolean(testingEngineId) || isBatchRunning}
            onClick={() => onRunDegradationSweep(stabilityOcrId)}
            className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            {t('benchmarks.labs.runDegradationBtn', {
              engine: stabilityOcrId,
              defaultValue: 'Sweep ({{engine}})',
            })}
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
              <span>
                {t('benchmarks.labs.breakingPointLabel', { defaultValue: 'Breaking point (<85%):' })}{' '}
                <strong className="text-amber-400">{degradationSweepReport.breakingPointLabel}</strong>
              </span>
              <span>
                {t('benchmarks.labs.resilienceLabel', { defaultValue: 'Resilience:' })}{' '}
                <strong className="text-[var(--accent)]">{degradationSweepReport.resilienceScore100}/100</strong>
              </span>
            </div>
          </div>
        ) : (
          <span className="text-[11px] text-[var(--fg-dim)]">
            {t('benchmarks.labs.degradationSweepDesc', {
              defaultValue:
                'Measures CER accuracy drop sequentially across PNG, JPEG Q55 stream, 0.75× scale, and blurred HUD noise.',
            })}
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
              {t('benchmarks.labs.diacriticsRtlTitle', {
                count: DIACRITICS_RTL_OCR_SCENES.length,
                defaultValue: 'OCR Diacritics PL/DE/FR & Cyrillic/RTL ({{count}} scenes)',
              })}
            </h3>
          </div>
          <button
            type="button"
            data-testid="run-diacritics-rtl-btn"
            disabled={Boolean(testingEngineId) || isBatchRunning}
            onClick={() => onRunDiacriticsRtlTest(stabilityOcrId)}
            className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            {t('benchmarks.labs.runDiacriticsBtn', {
              engine: stabilityOcrId,
              defaultValue: 'Test Diacritics ({{engine}})',
            })}
          </button>
        </div>
        {diacriticsRtlReport ? (
          <div data-testid="diacritics-rtl-result" className="grid grid-cols-3 gap-2 font-mono text-[10.5px] tabular-nums">
            <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
              <span className="text-[9px] text-[var(--fg-dim)] block">
                {t('benchmarks.labs.euDiacriticsLabel', { defaultValue: 'EU Diacritics' })}
              </span>
              <span className="font-bold text-emerald-400">
                {diacriticsRtlReport.diacriticAccuracyPct}% ({diacriticsRtlReport.diacriticsPreserved}/{diacriticsRtlReport.diacriticsExpected})
              </span>
            </div>
            <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
              <span className="text-[9px] text-[var(--fg-dim)] block">
                {t('benchmarks.labs.cyrillicRtlLabel', { defaultValue: 'Cyrillic / RTL' })}
              </span>
              <span className="font-bold text-sky-400">{diacriticsRtlReport.cyrillicArabicAccuracyPct}%</span>
            </div>
            <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
              <span className="text-[9px] text-[var(--fg-dim)] block">
                {t('benchmarks.labs.overallLabel', { defaultValue: 'Overall' })}
              </span>
              <span className="font-bold text-[var(--accent)]">{diacriticsRtlReport.compositeScore}/100</span>
            </div>
          </div>
        ) : (
          <span className="text-[11px] text-[var(--fg-dim)]">
            {t('benchmarks.labs.diacriticsRtlDesc', {
              defaultValue:
                'Checks Polish diacritics, German umlauts, Cyrillic script, and Arabic RTL direction.',
            })}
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
              {t('benchmarks.labs.fuzzyCacheTitle', {
                count: FUZZY_CACHE_SCENARIOS[0].frames.length,
                defaultValue: 'Fuzzy Cache + cleaner.rs ({{count}} frames)',
              })}
            </h3>
          </div>
          <button
            type="button"
            data-testid="run-fuzzy-cache-btn"
            onClick={onRunFuzzyCacheBenchmark}
            className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            {t('benchmarks.labs.simulateFuzzyCacheBtn', { defaultValue: 'Simulate Fuzzy Cache' })}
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
              <span className="text-[9px] text-[var(--fg-dim)] block">
                {t('benchmarks.labs.apiSavedLabel', { defaultValue: 'API Saved' })}
              </span>
              <span className="font-bold text-sky-400">{fuzzyCacheReport.apiCallsSavedPct}%</span>
            </div>
            <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
              <span className="text-[9px] text-[var(--fg-dim)] block">
                {t('benchmarks.labs.falseHitLabel', { defaultValue: 'False Hits' })}
              </span>
              <span className="font-bold">{fuzzyCacheReport.falseHitCount}</span>
            </div>
          </div>
        ) : (
          <span className="text-[11px] text-[var(--fg-dim)]">
            {t('benchmarks.labs.fuzzyCacheDesc', {
              defaultValue:
                'Compares naive Exact Match cache against normalized Fuzzy Cache (Levenshtein ≤1 after cleaner.rs).',
            })}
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
              {t('benchmarks.labs.hybridPipelineTitle', {
                defaultValue: '2-Stage Hybrid Pipeline vs 1-Stage OCR',
              })}
            </h3>
          </div>
          <button
            type="button"
            data-testid="run-hybrid-pipeline-btn"
            disabled={Boolean(testingEngineId) || isBatchRunning}
            onClick={() => onRunHybridVsSingleBenchmark(selectedHybridComboId)}
            className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            {t('benchmarks.labs.compareHybridBtn', { defaultValue: 'Compare 2-Stage vs 1-Stage' })}
          </button>
        </div>

        <select
          aria-label={t('benchmarks.labs.hybridComboAria', {
            defaultValue: 'Select 2-Stage Detector + Recognizer pair',
          })}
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
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.twoStageScoreLabel', { defaultValue: '2-Stage Score' })}
                </span>
                <span className="font-bold text-emerald-400">
                  {hybridVsSingleComparison.hybrid.hybridScore}/100
                </span>
              </div>
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.oneStageScoreLabel', { defaultValue: '1-Stage Score' })}
                </span>
                <span className="font-bold text-sky-400">
                  {hybridVsSingleComparison.singleStageScore}/100
                </span>
              </div>
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.separationGainLabel', { defaultValue: 'Separation Gain' })}
                </span>
                <span className="font-bold text-[var(--accent)]">
                  {hybridVsSingleComparison.separationGainPts >= 0 ? '+' : ''}
                  {hybridVsSingleComparison.separationGainPts} {t('benchmarks.ptsUnit', { defaultValue: 'pts' })}
                </span>
              </div>
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.twoStageTimeLabel', { defaultValue: '2-Stage Time' })}
                </span>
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
            {t('benchmarks.labs.hybridPipelineDesc', {
              defaultValue:
                'Runs box detection (PP-DocLayout-S), crops bubbles on Canvas, and compares against a single 1-Stage OCR pass.',
            })}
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
              {t('benchmarks.labs.preflightTitle', {
                count: SCRAPER_PREFLIGHT_ENGINES.length,
                defaultValue: 'Pre-Flight Scraper Check ({{count}} engines)',
              })}
            </h3>
          </div>
          <button
            type="button"
            data-testid="run-scraper-preflight-btn"
            disabled={Boolean(testingEngineId) || isBatchRunning}
            onClick={onRunScraperPreflight}
            className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            {t('benchmarks.labs.runPreflightBtn', { defaultValue: 'Check Health Before Gaming' })}
          </button>
        </div>

        {preflightReport ? (
          <div
            data-testid="scraper-preflight-result"
            className="flex flex-col gap-2 text-[10.5px] font-mono tabular-nums"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
              <span>
                {t('benchmarks.labs.availableLabel', { defaultValue: 'Available:' })}{' '}
                <strong className="text-emerald-400">
                  {preflightReport.aliveCount}/{preflightReport.totalChecked}
                </strong>{' '}
                ({preflightReport.healthPct}%)
              </span>
              {preflightReport.recommendedFallbackTranslatorId && (
                <span className="text-sky-400">
                  {t('benchmarks.labs.fastestTranslatorLabel', { defaultValue: 'Fastest translator:' })}{' '}
                  <strong>{preflightReport.recommendedFallbackTranslatorId}</strong>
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
            {t('benchmarks.labs.preflightDesc', {
              defaultValue:
                'Quick ping of free scrapers and local OCR before a session. Detects Cloudflare blocks, 429 rate limits, and suggests a fallback engine.',
            })}
          </span>
        )}
      </div>
    </div>
  );
};
