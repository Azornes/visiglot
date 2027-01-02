import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Columns2,
  Eye,
  Languages,
  Sliders,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import { HelpTip } from '../../shared-ui';
import {
  ALL_VISUAL_BENCHMARK_SCENES,
  DIACRITICS_RTL_OCR_SCENES,
  EMPTY_FRAME_BENCHMARK_SCENES,
  evaluateEmptyFrameFalsePositives,
  evaluateLayoutSettingsAb,
  getMergedEmpiricalStore,
  getUserCustomScenes,
  isBenchmarkConfigError,
  LAYOUT_SETTINGS_PRESETS,
  OCR_ENGINE_BENCHMARKS,
  REAL_WORLD_BENCHMARK_SCENES,
  SCALE_STRESS_BENCHMARK_SCENES,
  TATEGAKI_SFX_BENCHMARK_SCENES,
  TRANSLATOR_ENGINE_BENCHMARKS,
  VISUAL_BENCHMARK_SCENES,
  type BlockOverlayEvaluation,
  type PixelInpaintQualityResult,
  type VisualBenchmarkScene,
  type VisualOverlayEvaluation,
  type WcagFrameReadabilitySummary,
} from '../../services/benchmarkEngine';
import {
  OverlayInspectorCanvas,
  type InspectorLayerMode,
} from './OverlayInspectorCanvas';
import { formatGhostingVerdict } from './benchmarkPresentation';

export interface OverlayInspectorTabProps {
  selectedSceneId: string;
  onChangeSceneId: (id: string) => void;
  selectedScene: VisualBenchmarkScene;
  inspectorOcrId: string;
  onChangeInspectorOcrId: (id: string) => void;
  inspectorTranslatorId: string;
  onChangeInspectorTranslatorId: (id: string) => void;
  layerMode: InspectorLayerMode;
  onChangeLayerMode: (mode: InspectorLayerMode) => void;
  fontSizeOffset: number;
  onChangeFontSizeOffset: (offset: number) => void;
  selectedBlockId: string | null;
  onSelectBlock: (id: string | null) => void;
  inspectorEvaluation: VisualOverlayEvaluation;
  activeBlockEval: BlockOverlayEvaluation | null;
  pixelInpaintQuality: PixelInpaintQualityResult | null;
  onPixelQualityComputed: (quality: PixelInpaintQualityResult | null) => void;
  testingEngineId: string | null;
  isBatchRunning: boolean;
  onRunSceneOcr: (ocrId: string, sceneId: string) => void;
  onFillMissingScenesForOcr: (ocrId: string) => void;
  onTranslateInspectorScene?: (sceneId: string, translatorId: string) => void;
  onRunBatchPixelAudit?: (ocrId: string) => void;
  isRunningBatchPixelAudit?: boolean;
  customScenes?: VisualBenchmarkScene[];
}

export const OverlayInspectorTab: React.FC<OverlayInspectorTabProps> = ({
  selectedSceneId,
  onChangeSceneId,
  selectedScene,
  inspectorOcrId,
  onChangeInspectorOcrId,
  inspectorTranslatorId,
  onChangeInspectorTranslatorId,
  layerMode,
  onChangeLayerMode,
  fontSizeOffset,
  onChangeFontSizeOffset,
  onSelectBlock,
  inspectorEvaluation,
  activeBlockEval,
  pixelInpaintQuality,
  onPixelQualityComputed,
  testingEngineId,
  isBatchRunning,
  onRunSceneOcr,
  onFillMissingScenesForOcr,
  onTranslateInspectorScene,
  onRunBatchPixelAudit,
  isRunningBatchPixelAudit = false,
  customScenes,
}) => {
  const { t } = useTranslation();
  const [splitCompare, setSplitCompare] = useState<boolean>(true);
  const [splitPercent, setSplitPercent] = useState<number>(26);
  const [showTechDetails, setShowTechDetails] = useState<boolean>(false);
  const [wcagSummary, setWcagSummary] = useState<WcagFrameReadabilitySummary | null>(null);
  const resolvedCustomScenes = customScenes ?? getUserCustomScenes();
  const [abVariantAId, setAbVariantAId] = useState<string>(LAYOUT_SETTINGS_PRESETS[0].id);
  const [abVariantBId, setAbVariantBId] = useState<string>(LAYOUT_SETTINGS_PRESETS[1].id);
  const [abScope, setAbScope] = useState<'current' | 'all_12'>('current');

  const abVariantA =
    LAYOUT_SETTINGS_PRESETS.find((v) => v.id === abVariantAId) || LAYOUT_SETTINGS_PRESETS[0];
  const abVariantB =
    LAYOUT_SETTINGS_PRESETS.find((v) => v.id === abVariantBId) || LAYOUT_SETTINGS_PRESETS[1];
  const abReport = React.useMemo(() => {
    const pool =
      abScope === 'all_12'
        ? VISUAL_BENCHMARK_SCENES
        : selectedScene.blocks.length > 0
          ? [selectedScene]
          : VISUAL_BENCHMARK_SCENES.slice(0, 1);
    return evaluateLayoutSettingsAb({
      scenes: pool,
      translatorId: inspectorTranslatorId,
      variantA: abVariantA,
      variantB: abVariantB,
    });
  }, [abScope, selectedScene, inspectorTranslatorId, abVariantA, abVariantB]);

  const ghostVerdict = formatGhostingVerdict(inspectorEvaluation.avgGhostingBleedPct);
  const recordedScenesForOcr = getMergedEmpiricalStore().ocr[inspectorOcrId]?.scenes || {};
  const isSceneMeasured = (sceneId: string) => Boolean(recordedScenesForOcr[sceneId]?.success);
  const missingScenesCount = ALL_VISUAL_BENCHMARK_SCENES.filter(
    (sc) => !isSceneMeasured(sc.id)
  ).length;
  const isTextOnlyScan =
    inspectorEvaluation.hasRealOcrSceneData &&
    inspectorEvaluation.hasRealOcrBoundingBoxes === false &&
    !selectedScene.isEmptyFrame;
  const activeOcrProfile = OCR_ENGINE_BENCHMARKS.find((o) => o.id === inspectorOcrId);
  const pixelAuditCount = activeOcrProfile?.pixelAuditScenesCount ?? 0;

  return (
    <div className="flex flex-col gap-3">
      {/* Compact Single-Row Controls Toolbar */}
      <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl px-3 py-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2 items-end">
        <div className="lg:col-span-4 flex flex-col gap-1 min-w-0">
          <label
            htmlFor="inspector-scene-select"
            className="text-[10.5px] font-bold text-[var(--fg-dim)] uppercase"
          >
            {t('benchmarks.inspectorSceneLabel', { defaultValue: 'Test Scene' })}
          </label>
          <select
            id="inspector-scene-select"
            data-testid="inspector-scene-select"
            value={selectedSceneId}
            onChange={(e) => {
              onChangeSceneId(e.target.value);
              onSelectBlock(null);
            }}
            className="w-full min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[12px] text-[var(--fg-heading)] font-semibold focus:outline-none focus:border-[var(--accent)]"
          >
            <optgroup label={`Canvas (${VISUAL_BENCHMARK_SCENES.length})`}>
              {VISUAL_BENCHMARK_SCENES.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {isSceneMeasured(sc.id) ? '✓ ' : '○ '}
                  {sc.title}
                </option>
              ))}
            </optgroup>
            <optgroup label={`Real-World PNG (${REAL_WORLD_BENCHMARK_SCENES.length})`}>
              {REAL_WORLD_BENCHMARK_SCENES.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {isSceneMeasured(sc.id) ? '✓ ' : '○ '}
                  {sc.title}
                </option>
              ))}
            </optgroup>
            <optgroup label={`Empty Frames FP (${EMPTY_FRAME_BENCHMARK_SCENES.length})`}>
              {EMPTY_FRAME_BENCHMARK_SCENES.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {isSceneMeasured(sc.id) ? '✓ ' : '○ '}
                  {sc.title}
                </option>
              ))}
            </optgroup>
            <optgroup label={`Vertical CJK & SFX (${TATEGAKI_SFX_BENCHMARK_SCENES.length})`}>
              {TATEGAKI_SFX_BENCHMARK_SCENES.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {isSceneMeasured(sc.id) ? '✓ ' : '○ '}
                  {sc.title}
                </option>
              ))}
            </optgroup>
            <optgroup label={`Scale Stress 1440p (${SCALE_STRESS_BENCHMARK_SCENES.length})`}>
              {SCALE_STRESS_BENCHMARK_SCENES.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {isSceneMeasured(sc.id) ? '✓ ' : '○ '}
                  {sc.title}
                </option>
              ))}
            </optgroup>
            <optgroup label={`Diacritics, Cyrillic & RTL (${DIACRITICS_RTL_OCR_SCENES.length})`}>
              {DIACRITICS_RTL_OCR_SCENES.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {isSceneMeasured(sc.id) ? '✓ ' : '○ '}
                  {sc.title}
                </option>
              ))}
            </optgroup>
            {resolvedCustomScenes.length > 0 && (
              <optgroup label={`Custom Regression (${resolvedCustomScenes.length})`}>
                {resolvedCustomScenes.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {isSceneMeasured(sc.id) ? '✓ ' : '★ '}
                    {sc.title}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>

        <div className="lg:col-span-3 flex flex-col gap-1 min-w-0">
          <label
            htmlFor="inspector-ocr-select"
            className="text-[10.5px] font-bold text-[var(--fg-dim)] uppercase"
          >
            {t('benchmarks.ocrLabel', { defaultValue: 'OCR Engine' })}
          </label>
          <select
            id="inspector-ocr-select"
            data-testid="inspector-ocr-select"
            value={inspectorOcrId}
            onChange={(e) => onChangeInspectorOcrId(e.target.value)}
            className="w-full min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[12px] text-[var(--fg-heading)] font-semibold focus:outline-none focus:border-[var(--accent)]"
          >
            {OCR_ENGINE_BENCHMARKS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}{' '}
                {o.tested
                  ? !o.supportsWordBoxes || o.scores.boundsIoU === 0
                    ? `(${t('benchmarks.textOnlyShort', { defaultValue: 'text only' })})`
                    : `(${o.scores.boundsIoU}%)`
                  : `(${t('benchmarks.pendingCount', { defaultValue: 'Pending' })})`}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-3 flex flex-col gap-1 min-w-0">
          <label
            htmlFor="inspector-translator-select"
            className="text-[10.5px] font-bold text-[var(--fg-dim)] uppercase"
          >
            {t('benchmarks.translatorLabel', { defaultValue: 'Translator' })}
          </label>
          <select
            id="inspector-translator-select"
            data-testid="inspector-translator-select"
            value={inspectorTranslatorId}
            onChange={(e) => onChangeInspectorTranslatorId(e.target.value)}
            className="w-full min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[12px] text-[var(--fg-heading)] font-semibold focus:outline-none focus:border-[var(--accent)]"
          >
            {TRANSLATOR_ENGINE_BENCHMARKS.map((tr) => (
              <option key={tr.id} value={tr.id}>
                {tr.name}{' '}
                {tr.tested
                  ? `(${tr.scores.hudLengthFit}%)`
                  : tr.failedOnUserPc
                    ? isBenchmarkConfigError(tr.pendingReason)
                      ? '(API)'
                      : '(Err)'
                    : `(${t('benchmarks.pendingCount', { defaultValue: 'Pending' })})`}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-2 flex flex-col gap-1">
          <label
            htmlFor="inspector-font-offset"
            className="text-[10.5px] font-bold text-[var(--fg-dim)] uppercase flex items-center justify-between"
          >
            <span>{t('benchmarks.inspectorFontLabel', { defaultValue: 'Font' })}</span>
            <button
              type="button"
              onClick={() => onChangeFontSizeOffset(0)}
              disabled={fontSizeOffset === 0}
              title={t('benchmarks.fontResetTooltip', { defaultValue: 'Click to reset font offset to 0px' })}
              className={`font-mono normal-case tabular-nums ${
                fontSizeOffset !== 0
                  ? 'text-[var(--accent)] hover:underline cursor-pointer'
                  : 'text-[var(--fg-dim)] cursor-default'
              }`}
            >
              <bdi dir="ltr">{fontSizeOffset >= 0 ? `+${fontSizeOffset}px` : `${fontSizeOffset}px`}</bdi>
            </button>
          </label>
          <input
            id="inspector-font-offset"
            type="range"
            min={-4}
            max={4}
            step={1}
            value={fontSizeOffset}
            onChange={(e) => onChangeFontSizeOffset(Number(e.target.value))}
            className="accent-[var(--accent)] cursor-pointer h-6"
          />
        </div>
      </div>

      {/* Unified Flat 5-KPI Strip + Real OCR Status Action */}
      <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-y md:divide-y-0 md:divide-x divide-[var(--border)] items-stretch overflow-hidden">
        <div className="px-3 py-2 flex flex-col justify-between gap-0.5 min-w-0">
          <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-[var(--fg-dim)]">
            <span>{t('benchmarks.inspectorBgCleanKpi', { defaultValue: 'Background' })}</span>
            <HelpTip text={t('benchmarks.inspector.ghostingHelpTip')} size={11} />
          </div>
          <div className="flex items-baseline justify-between gap-1.5 flex-wrap">
            <span
              data-testid="metric-ghosting-pct"
              className={`text-[16px] font-mono font-bold tabular-nums ${
                inspectorEvaluation.avgGhostingBleedPct <= 3
                  ? 'text-emerald-400'
                  : inspectorEvaluation.avgGhostingBleedPct <= 9
                    ? 'text-amber-300'
                    : 'text-red-300'
              }`}
            >
              {inspectorEvaluation.avgGhostingBleedPct}%
            </span>
            <span className="text-[10px] text-[var(--fg-dim)] leading-snug whitespace-nowrap">
              {t(ghostVerdict.labelKey, { defaultValue: ghostVerdict.defaultLabel })}
            </span>
          </div>
        </div>

        <div className="px-3 py-2 flex flex-col justify-between gap-0.5 min-w-0">
          <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-[var(--fg-dim)]">
            <span>{t('benchmarks.inspectorBboxKpi', { defaultValue: 'Box Accuracy' })}</span>
            <HelpTip text={t('benchmarks.inspector.bboxHelpTip')} size={11} />
          </div>
          <div className="flex items-baseline justify-between gap-1.5 flex-wrap">
            <span
              data-testid="metric-bbox-iou"
              className={`font-mono font-bold tabular-nums ${
                isTextOnlyScan ? 'text-[12.5px] text-amber-400' : 'text-[16px] text-[var(--fg-heading)]'
              }`}
            >
              {isTextOnlyScan
                ? `N/A (${t('benchmarks.noBoxesLabel', { defaultValue: 'No boxes' })})`
                : `${inspectorEvaluation.avgBboxIoUPct}%`}
            </span>
            <span className="text-[10px] text-[var(--fg-dim)] font-mono tabular-nums">
              CER {inspectorEvaluation.avgCerPct}%
            </span>
          </div>
        </div>

        <div className="px-3 py-2 flex flex-col justify-between gap-0.5 min-w-0">
          <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-[var(--fg-dim)]">
            <span>{t('benchmarks.inspectorLayoutKpi', { defaultValue: 'Text Layout' })}</span>
            <HelpTip text={t('benchmarks.inspector.layoutHelpTip')} size={11} />
          </div>
          <div className="flex items-baseline justify-between gap-1.5 flex-wrap">
            <span
              data-testid="metric-typography-score"
              className={`text-[16px] font-mono font-bold tabular-nums whitespace-nowrap ${
                isTextOnlyScan
                  ? 'text-amber-400'
                  : inspectorEvaluation.avgTypographyScore >= 85
                    ? 'text-emerald-400'
                    : 'text-[var(--fg-heading)]'
              }`}
            >
              {inspectorEvaluation.avgTypographyScore}/100
              {isTextOnlyScan && (
                <span className="ms-1 text-[10px] font-semibold opacity-90">(GT)</span>
              )}
            </span>
            <span
              className={`text-[10px] font-mono tabular-nums whitespace-nowrap ${
                isTextOnlyScan ? 'text-amber-400' : 'text-[var(--fg-dim)]'
              }`}
            >
              {isTextOnlyScan
                ? t('benchmarks.noBoxesLabel', { defaultValue: 'No boxes' })
                : `Sep ${inspectorEvaluation.separationScore}%`}
            </span>
          </div>
        </div>

        <div className="px-3 py-2 flex flex-col justify-between gap-0.5 min-w-0">
          <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-[var(--fg-dim)]">
            <span>{t('benchmarks.inspectorVisualKpi', { defaultValue: 'Visual Score' })}</span>
            <HelpTip text={t('benchmarks.inspector.visualHelpTip')} size={11} />
          </div>
          <div className="flex items-baseline justify-between gap-1.5 flex-wrap">
            <span
              data-testid="metric-overall-visual"
              className={`text-[16px] font-mono font-bold tabular-nums ${
                isTextOnlyScan ? 'text-amber-400' : 'text-[var(--fg-heading)]'
              }`}
            >
              {inspectorEvaluation.overallVisualScore} {t('benchmarks.ptsShort', { defaultValue: 'pts' })}
            </span>
            <span className="text-[10px] text-[var(--fg-dim)] font-mono tabular-nums">
              {inspectorEvaluation.estimatedWarmTotalLatencyMs > 0 ? (
                <bdi dir="ltr">{`~${inspectorEvaluation.estimatedWarmTotalLatencyMs} ms`}</bdi>
              ) : (
                '—'
              )}
            </span>
          </div>
        </div>

        <div
          data-testid="wcag-contrast-kpi"
          className="px-3 py-2 flex flex-col justify-between gap-0.5 min-w-0"
        >
          <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-[var(--fg-dim)]">
            <span>{t('benchmarks.inspectorWcagKpi', { defaultValue: 'WCAG Contrast' })}</span>
            <HelpTip
              text={t('benchmarks.inspector.wcagHelpTip')}
              size={11}
            />
          </div>
          <div className="flex items-baseline justify-between gap-1 flex-wrap">
            <span
              data-testid="metric-wcag-ratio"
              className={`text-[15.5px] font-mono font-bold tabular-nums ${
                !wcagSummary || wcagSummary.overallGrade === 'AAA' || wcagSummary.overallGrade === 'AA'
                  ? 'text-emerald-300'
                  : wcagSummary.overallGrade === 'AA Large'
                    ? 'text-amber-300'
                    : 'text-red-300'
              }`}
            >
              {wcagSummary && wcagSummary.totalBlocks > 0
                ? `${wcagSummary.minContrastRatio}:1`
                : '—'}
            </span>
            <span
              className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold whitespace-nowrap ${
                !wcagSummary || wcagSummary.overallGrade === 'AAA' || wcagSummary.overallGrade === 'AA'
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : wcagSummary.overallGrade === 'AA Large'
                    ? 'bg-amber-500/15 text-amber-300'
                    : 'bg-red-500/15 text-red-300'
              }`}
            >
              {wcagSummary && wcagSummary.totalBlocks > 0
                ? `${wcagSummary.overallGrade} (${wcagSummary.aaPassCount}/${wcagSummary.totalBlocks})`
                : 'N/A'}
            </span>
          </div>
        </div>

        <div
          className={`px-3 py-2 flex flex-col justify-between gap-1.5 min-w-0 ${
            isTextOnlyScan
              ? 'bg-amber-500/10'
              : inspectorEvaluation.hasRealOcrSceneData
                ? 'bg-emerald-500/8'
                : 'bg-amber-500/8'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {isTextOnlyScan ? (
              <AlertTriangle size={13} className="text-amber-400 shrink-0" />
            ) : inspectorEvaluation.hasRealOcrSceneData ? (
              <CheckCircle2 size={13} className="text-emerald-400 shrink-0" />
            ) : (
              <Clock size={13} className="text-amber-400 shrink-0" />
            )}
            <span className="text-[10.5px] font-semibold text-[var(--fg-heading)] leading-tight">
              {inspectorEvaluation.hasRealOcrSceneData
                ? inspectorEvaluation.hasRealOcrBoundingBoxes === false
                  ? t('benchmarks.realTextOnlyScanActive', {
                      defaultValue: 'Real scan (text only)',
                    })
                  : t('benchmarks.realScanActive', {
                      defaultValue: 'Real scan active',
                    })
                : t('benchmarks.scenePending', {
                    defaultValue: 'Scene pending',
                  })}
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              disabled={Boolean(testingEngineId) || isBatchRunning}
              onClick={() => onRunSceneOcr(inspectorOcrId, selectedScene.id)}
              className="btn-primary px-2 py-0.5 rounded-md disabled:opacity-50 font-bold text-[10.5px] flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap"
            >
              <Eye size={11} />
              <span>
                {testingEngineId === inspectorOcrId
                  ? t('benchmarks.inspectorScanningBtn', { defaultValue: 'Scanning...' })
                  : t('benchmarks.inspectorScanBtn', { defaultValue: 'Scan' })}
              </span>
            </button>
            {missingScenesCount > 0 && (
              <button
                type="button"
                data-testid="inspector-fill-missing-scenes-btn"
                title={t('benchmarks.fillMissingScenesTooltip', {
                  defaultValue: 'Run the missing test scenes for the currently selected OCR engine',
                })}
                disabled={Boolean(testingEngineId) || isBatchRunning}
                onClick={() => onFillMissingScenesForOcr(inspectorOcrId)}
                className="px-2 py-0.5 rounded-md bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border)] text-[var(--fg-heading)] font-bold text-[10.5px] flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap tabular-nums"
              >
                <span>
                  {t('benchmarks.fillMissingScenesBtn', {
                    count: missingScenesCount,
                    defaultValue: `Missing (${missingScenesCount})`,
                  })}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {isTextOnlyScan && (
        <div
          data-testid="text-only-gt-banner"
          className="rounded-xl px-3.5 py-2.5 border border-amber-500/40 bg-amber-500/10 flex items-start gap-2.5 text-[11.5px] text-[var(--fg)]"
        >
          <AlertTriangle size={16} className="text-amber-400 shrink-0 mt-0.5" />
          <span>
            {t('benchmarks.textOnlyOverlayNotice', {
              defaultValue:
                'This engine outputs plain text without bounding-box coordinates (IoU 0%). The overlay preview and layout score are simulated on Ground-Truth reference boxes, because the engine cannot locate text blocks on screen.',
            })}
          </span>
        </div>
      )}

      {/* Main Stage: Canvas (8 cols) + Block Inspector (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3.5 flex flex-col gap-3">
          {/* Layer Switcher + Split Compare Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    id: 'final_overlay',
                    label: t('benchmarks.inspectorLayerOverlay', { defaultValue: 'Overlay Result' }),
                  },
                  {
                    id: 'ghosting_heatmap',
                    label: t('benchmarks.inspectorLayerGhosting', { defaultValue: 'Ghosting Map' }),
                  },
                  {
                    id: 'bounds_geometry',
                    label: t('benchmarks.inspectorLayerGeometry', { defaultValue: 'Box Geometry' }),
                  },
                  {
                    id: 'original_source',
                    label: t('benchmarks.inspectorLayerOriginal', { defaultValue: 'Original' }),
                  },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  data-testid={`layer-mode-${m.id}`}
                  onClick={() => onChangeLayerMode(m.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors border ${
                    layerMode === m.id
                      ? 'bg-[var(--control-bg)] border-[var(--border-strong)] text-[var(--fg-heading)] shadow-xs'
                      : 'bg-transparent border-transparent text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--control-bg)]/50'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {layerMode !== 'original_source' && (
              <button
                type="button"
                data-testid="toggle-split-compare-btn"
                aria-pressed={splitCompare}
                onClick={() => setSplitCompare((v) => !v)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border flex items-center gap-1.5 cursor-pointer transition-colors ${
                  splitCompare
                    ? 'bg-[var(--panel)] border-[var(--border-strong)] text-[var(--fg-heading)] shadow-xs'
                    : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                <Columns2 size={13} className={splitCompare ? 'text-[var(--accent)]' : ''} />
                <span>{t('benchmarks.splitCompare', { defaultValue: 'Before / After Split' })}</span>
              </button>
            )}
          </div>

          {layerMode === 'bounds_geometry' && (
            <div
              data-testid="inspector-geometry-legend"
              className="flex flex-wrap items-center gap-x-4 gap-y-1 px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)]/50 border border-[var(--border)]/70 text-[10.5px] text-[var(--fg-dim)]"
            >
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-0 border-t-2 border-dashed border-emerald-400" aria-hidden="true" />
                <span>{t('benchmarks.inspector.legendSafeBounds', { defaultValue: 'Safe area' })}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-0 border-t-2 border-cyan-400" aria-hidden="true" />
                <span>{t('benchmarks.inspector.legendOcrBounds', { defaultValue: 'OCR tight box' })}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-0 border-t-2 border-amber-400" aria-hidden="true" />
                <span>{t('benchmarks.inspector.legendRenderBox', { defaultValue: 'Solved render box' })}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-0 border-t-2 border-dotted border-red-400" aria-hidden="true" />
                <span>{t('benchmarks.inspector.legendOverMerge', { defaultValue: 'Over-merge warning' })}</span>
              </span>
            </div>
          )}

          {layerMode === 'ghosting_heatmap' && (
            <div
              data-testid="inspector-ghosting-legend"
              className="flex flex-wrap items-center gap-x-4 gap-y-1 px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)]/50 border border-[var(--border)]/70 text-[10.5px] text-[var(--fg-dim)]"
            >
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-red-500/50 border border-red-500" aria-hidden="true" />
                <span>{t('benchmarks.inspector.legendBleedZone', { defaultValue: 'Original text bleed (>6% highlighted; click block for exact value)' })}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" aria-hidden="true" />
                <span>{t('benchmarks.inspector.legendCleanZone', { defaultValue: 'Clean inpainting (≤1%)' })}</span>
              </span>
            </div>
          )}

          <OverlayInspectorCanvas
            scene={selectedScene}
            evaluation={inspectorEvaluation}
            layerMode={layerMode}
            selectedBlockId={activeBlockEval?.blockId ?? null}
            onSelectBlock={onSelectBlock}
            onPixelQualityComputed={onPixelQualityComputed}
            onWcagContrastComputed={setWcagSummary}
            splitCompare={splitCompare}
            splitPercent={splitPercent}
            onSplitPercentChange={setSplitPercent}
            originalBadgeText={t('benchmarks.splitOriginal', { defaultValue: 'Original' })}
            overlayBadgeText={t('benchmarks.splitOverlay', { defaultValue: 'Translated Overlay' })}
            textOnlyCanvasBadge={t('benchmarks.textOnlyCanvasBadge', {
              defaultValue: 'Simulated on GT boxes (no OCR boxes)',
            })}
          />

          {/* Compact Footer Info + Technical Pixel Telemetry */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--fg-dim)]">
            <span className="truncate max-w-full sm:max-w-[60%]">{selectedScene.description}</span>

            <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] tabular-nums">
              {inspectorEvaluation.usesRustLayoutGeometry && (
                <span
                  data-testid="rust-layout-geometry-badge"
                  title="Rust layout_engine.rs"
                  className="text-emerald-400 font-semibold font-sans"
                >
                  {t('benchmarks.inspectorLayoutEngineLabel', { defaultValue: 'Layout Engine (Rust)' })}
                </span>
              )}
              {pixelInpaintQuality && (
                <>
                  <span data-testid="pixel-inpaint-telemetry" className="text-[var(--fg)]">
                    PSNR {pixelInpaintQuality.psnrDb} dB · SSIM {pixelInpaintQuality.ssimPct}% · {pixelInpaintQuality.cleanScore100}/100
                  </span>
                  <span
                    data-testid="pixel-reference-mode-badge"
                    title={
                      pixelInpaintQuality.referenceMode === 'true_clean_bg'
                        ? t('benchmarks.pixelRefCleanBgTooltip', {
                            defaultValue:
                              'Patch-to-clean-background reference (HUD ON/OFF GT) — differs from raw pre-mask OCR bleed shown in the top KPI.',
                          })
                        : t('benchmarks.pixelRefPerimeterTooltip', {
                            defaultValue: 'Estimated from surrounding border pixels.',
                          })
                    }
                    className={`px-1.5 py-0.5 rounded border text-[9.5px] font-semibold font-sans ${
                      pixelInpaintQuality.referenceMode === 'true_clean_bg'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                        : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                    }`}
                  >
                    {pixelInpaintQuality.referenceMode === 'true_clean_bg'
                      ? t('benchmarks.inspector.refCleanBg', { defaultValue: 'Ref: Clean-BG' })
                      : t('benchmarks.inspector.refPerimeter', { defaultValue: 'Perimeter Ref' })}
                  </span>
                </>
              )}
              {inspectorEvaluation.readingOrderAccuracyPct !== null &&
                inspectorEvaluation.readingOrderAccuracyPct !== undefined && (
                  <span data-testid="reading-order-badge" className="text-sky-400 font-semibold">
                    {t('benchmarks.inspector.orderLabel', { defaultValue: 'Order' })}:{' '}
                    <bdi dir="ltr">{inspectorEvaluation.readingOrderAccuracyPct}%</bdi>
                  </span>
                )}
            </div>
          </div>

          {onRunBatchPixelAudit && (
            <div className="pt-2 border-t border-[var(--border)]/60 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-[var(--fg-dim)]">
                  {t('benchmarks.pixelAuditAvgLabel', {
                    defaultValue: 'Audit avg:',
                  })}
                </span>
                <span
                  data-testid="inspector-pixel-audit-count"
                  className={`px-1.5 py-0.5 rounded font-mono font-bold tabular-nums border ${
                    pixelAuditCount > 0
                      ? 'bg-[var(--control-bg)] text-[var(--fg)] border-[var(--border)]'
                      : 'bg-amber-500/12 text-amber-300 border-amber-500/35'
                  }`}
                >
                  {t('benchmarks.pixelAuditMeasuredCount', {
                    done: pixelAuditCount,
                    defaultValue: `${pixelAuditCount}/12 scenes measured`,
                  })}
                </span>
                {activeOcrProfile?.avgPixelPsnrDb !== null &&
                  activeOcrProfile?.avgPixelPsnrDb !== undefined && (
                    <span className="font-mono text-[var(--fg-dim)] tabular-nums">
                      PSNR {activeOcrProfile.avgPixelPsnrDb} dB • SSIM {activeOcrProfile.avgPixelSsimPct}%
                    </span>
                  )}
              </div>

              <button
                type="button"
                data-testid="batch-pixel-audit-btn"
                disabled={isRunningBatchPixelAudit || Boolean(testingEngineId) || isBatchRunning}
                onClick={() => onRunBatchPixelAudit(inspectorOcrId)}
                className="px-2.5 py-1 rounded-md bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border)] text-[var(--fg)] font-semibold text-[10.5px] cursor-pointer transition-colors whitespace-nowrap"
              >
                {isRunningBatchPixelAudit
                  ? t('benchmarks.pixelAuditRunningBtn', {
                      defaultValue: 'Computing pixel audit...',
                    })
                  : t('benchmarks.pixelAuditRunAllBtn', {
                      defaultValue: 'Run pixel audit (all scenes)',
                    })}
              </button>
            </div>
          )}
        </div>

        {/* Right Column: Active Block Inspector & Block Selector */}
        <div className="lg:col-span-4 bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3.5 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
            <div className="flex items-center gap-1.5">
              <Sliders size={15} className="text-[var(--accent)]" />
              <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                {t('benchmarks.inspectorTextBlocksTitle', {
                  count: inspectorEvaluation.blocks.length,
                  defaultValue: `Text Blocks (${inspectorEvaluation.blocks.length})`,
                })}
              </h3>
            </div>
            {!selectedScene.isEmptyFrame && onTranslateInspectorScene ? (
              <button
                type="button"
                data-testid="translate-scene-blocks-btn"
                disabled={Boolean(testingEngineId) || isBatchRunning}
                onClick={() =>
                  onTranslateInspectorScene(selectedScene.id, inspectorTranslatorId)
                }
                className="px-2 py-0.5 rounded-md bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border)] text-[var(--fg-heading)] text-[10px] font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
              >
                <Languages size={11} />
                <span>
                  {t('benchmarks.inspectorTranslateBlocksBtn', {
                    defaultValue: 'Translate scene blocks',
                  })}
                </span>
              </button>
            ) : (
              <span className="text-[10.5px] text-[var(--fg-dim)]">
                {t('benchmarks.inspectorClickImageHint', { defaultValue: 'Click a block on the image' })}
              </span>
            )}
          </div>

          {selectedScene.isEmptyFrame && (() => {
            const store = getMergedEmpiricalStore();
            const rawEmpty = store.ocr[inspectorOcrId]?.scenes?.[selectedScene.id];
            const fp =
              rawEmpty && rawEmpty.success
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
                    {t('benchmarks.inspector.antiHallucinationTitle', {
                      defaultValue: 'Anti-Hallucination Test (0 chars)',
                    })}
                  </span>
                  {fp ? (
                    <span className="text-[11px] font-mono font-bold tabular-nums">
                      {fp.falsePositiveScore}/100
                    </span>
                  ) : (
                    <span className="text-[10px] font-mono text-amber-400">
                      {t('benchmarks.pendingCount', { defaultValue: 'Pending' })}
                    </span>
                  )}
                </div>
                {fp ? (
                  fp.falsePositiveDetected ? (
                    <span className="text-[11px] text-red-300">
                      {t('benchmarks.inspector.falsePositivesDetected', {
                        count: fp.hallucinatedLinesCount,
                        defaultValue: 'Detected {{count}} hallucinated lines.',
                      })}
                    </span>
                  ) : (
                    <span className="text-[11px] text-emerald-300">
                      {t('benchmarks.inspector.cleanNoFalseText', {
                        defaultValue: 'Clean result: no hallucinated text.',
                      })}
                    </span>
                  )
                ) : (
                  <span className="text-[11px] text-[var(--fg-dim)]">
                    {t('benchmarks.inspector.clickScanForHallucinations', {
                      defaultValue: 'Click "Scan" to check for hallucinations on an empty background.',
                    })}
                  </span>
                )}
              </div>
            );
          })()}

          {/* Selected Block Primary Readout */}
          {activeBlockEval && (
            <div className="bg-[var(--control-bg)]/55 border border-[var(--accent)]/60 rounded-xl p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-mono font-bold text-[var(--fg-heading)] tabular-nums">
                  {t('benchmarks.inspectorFontLabel', { defaultValue: 'Font' })}{' '}
                  {activeBlockEval.solvedLayout.fontSizePx}px ({activeBlockEval.solvedLayout.fontStretchPct}%)
                </span>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    activeBlockEval.ghostingBleedPct <= 2.5 ? 'text-emerald-400' : 'text-red-300'
                  }`}
                >
                  {t('benchmarks.inspector.ghostColShort', { defaultValue: 'Bleed' })}:{' '}
                  <bdi dir="ltr">{activeBlockEval.ghostingBleedPct.toFixed(1)}%</bdi>
                </span>
              </div>

              <div className="flex flex-col gap-1 text-[11.5px]">
                <div className="text-[var(--fg-dim)]">
                  <span className="text-[10px] uppercase font-bold block"><bdi dir="ltr">OCR:</bdi></span>
                  <span className="select-text text-[var(--fg)]">
                    &ldquo;{activeBlockEval.recognizedText || '—'}&rdquo;
                  </span>
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-0.5 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] uppercase font-bold text-[var(--fg-dim)]">
                        {t('benchmarks.translatorLabel', { defaultValue: 'Translator' })}
                      </span>
                      <span
                        data-testid="block-translation-provenance-badge"
                        className={`px-1.5 py-0.5 rounded border font-mono text-[9.5px] font-bold ${
                          activeBlockEval.isTranslationFallback
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                            : 'bg-[var(--control-bg)] text-[var(--fg)] border-[var(--border-strong)]'
                        }`}
                      >
                        {(() => {
                          const srcId =
                            activeBlockEval.translationSourceEngineId ||
                            (activeBlockEval.isTranslationFallback ? 'GoogleFree' : inspectorTranslatorId);
                          const friendly =
                            TRANSLATOR_ENGINE_BENCHMARKS.find((tr) => tr.id === srcId)?.name || srcId;
                          return activeBlockEval.isTranslationFallback
                            ? `${t('benchmarks.inspectorRefPrefix', { defaultValue: 'Ref' })}: ${friendly} (${t('benchmarks.inspectorFallbackShort', { defaultValue: 'fallback' })})`
                            : `${t('benchmarks.inspectorLivePrefix', { defaultValue: 'Live' })}: ${friendly}`;
                        })()}
                      </span>
                    </div>
                  </div>
                  <span className="font-bold text-[var(--fg-heading)] select-text">
                    &ldquo;{activeBlockEval.translatedText}&rdquo;
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowTechDetails((v) => !v)}
                className="text-[10.5px] font-semibold text-[var(--accent)] hover:underline flex items-center gap-1 cursor-pointer self-start pt-0.5"
              >
                <span>
                  {showTechDetails
                    ? t('benchmarks.hideDetails', { defaultValue: 'Hide details' })
                    : t('benchmarks.showDetails', { defaultValue: 'Measurement details' })}
                </span>
                {showTechDetails ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>

              {showTechDetails && (
                <div className="grid grid-cols-3 gap-1.5 pt-1.5 border-t border-[var(--border)]/60 text-[10.5px] font-mono tabular-nums text-[var(--fg-dim)]">
                  <span>IoU: {isTextOnlyScan ? 'N/A' : `${activeBlockEval.bboxIoUPct}%`}</span>
                  <span>CER: {activeBlockEval.cerPct}%</span>
                  <span>
                    {activeBlockEval.detectedTightBounds.w}×{activeBlockEval.detectedTightBounds.h}px
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Compact List of All Blocks */}
          <div className="flex flex-col gap-1.5 max-h-[300px] overflow-y-auto pe-1">
            {inspectorEvaluation.blocks.length > 0 && (
              <div className="flex items-center justify-between px-2.5 text-[9.5px] font-semibold uppercase tracking-wider text-[var(--fg-dim)]">
                <span>{t('benchmarks.inspector.blockColHeader', { defaultValue: 'Block' })}</span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <span className="min-w-[54px] text-center">WCAG</span>
                  <span className="min-w-[40px] text-end">
                    {t('benchmarks.inspector.ghostColShort', { defaultValue: 'Bleed' })}
                  </span>
                </span>
              </div>
            )}
            {inspectorEvaluation.blocks.map((blk) => {
              const isSel = activeBlockEval?.blockId === blk.blockId;
              const blkWcag = wcagSummary?.blocks.find((w) => w.blockId === blk.blockId);
              return (
                <button
                  key={blk.blockId}
                  type="button"
                  onClick={() => onSelectBlock(blk.blockId)}
                  className={`px-2.5 py-2 rounded-lg border text-start transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                    isSel
                      ? 'bg-[var(--accent)]/12 border-[var(--accent)] text-[var(--fg-heading)]'
                      : 'bg-[var(--control-bg)]/35 border-[var(--border)] text-[var(--fg)] hover:bg-[var(--panel-hover)]'
                  }`}
                >
                  <span className="text-[11.5px] font-medium truncate">
                    {blk.translatedText || blk.recognizedText || blk.blockId}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px] tabular-nums">
                    {blkWcag && (
                      <span
                        title={t('benchmarks.inspector.wcagContrastTooltip', {
                          ratio: blkWcag.effectiveContrastRatio,
                          grade: blkWcag.grade,
                          defaultValue: 'WCAG Contrast: {{ratio}}:1 ({{grade}})',
                        })}
                        className={`min-w-[54px] text-center px-1 py-0.5 rounded border ${
                          blkWcag.grade === 'AAA' || blkWcag.grade === 'AA'
                            ? 'border-emerald-500/40 text-emerald-300 bg-emerald-500/15'
                            : blkWcag.grade === 'AA Large'
                              ? 'border-amber-500/40 text-amber-300 bg-amber-500/15'
                              : 'border-red-500/40 text-red-300 bg-red-500/15'
                        }`}
                      >
                        {blkWcag.effectiveContrastRatio.toFixed(2)}:1
                      </span>
                    )}
                    <span
                      className={`min-w-[40px] text-end font-bold ${
                        blk.ghostingBleedPct <= 2.5 ? 'text-emerald-300' : 'text-red-300'
                      }`}
                    >
                      {blk.ghostingBleedPct.toFixed(1)}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Visiglot Settings A/B Comparator */}
      <div
        data-testid="inspector-settings-ab-card"
        className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3.5 flex flex-col gap-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border)] pb-2.5">
          <div className="flex items-center gap-2">
            <Sliders size={15} className="text-[var(--accent)]" />
            <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
              {t('benchmarks.inspector.settingsAbTitle', {
                defaultValue: 'Visiglot Settings A/B Test (Layout Engine & Inpainting)',
              })}
            </h3>
            <span
              data-testid="ab-winner-badge"
              title={
                abReport.recommendedWinner === 'tie' &&
                (abReport.deltaGhostingPct < 0 || abReport.deltaPsnrDb > 0)
                  ? t('benchmarks.inspector.abMinorGainHint', {
                      defaultValue: 'Minor improvement below the 0.8 pt weighted winner threshold',
                    })
                  : undefined
              }
              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                abReport.recommendedWinner === 'B'
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35'
                  : abReport.recommendedWinner === 'A'
                    ? 'bg-sky-500/15 text-sky-400 border-sky-500/35'
                    : 'bg-[var(--control-bg)] text-[var(--fg-dim)] border-[var(--border)]'
              }`}
            >
              {abReport.recommendedWinner === 'B'
                ? t('benchmarks.inspector.abWinnerB', { defaultValue: 'Variant B wins' })
                : abReport.recommendedWinner === 'A'
                  ? t('benchmarks.inspector.abWinnerA', { defaultValue: 'Variant A wins' })
                  : abReport.deltaGhostingPct < 0 || abReport.deltaPsnrDb > 0
                    ? t('benchmarks.inspector.abSlightEdgeB', { defaultValue: 'Tie (slight edge B)' })
                    : t('benchmarks.inspector.abTie', { defaultValue: 'Tie (≈0 pts)' })}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              data-testid="ab-variant-a-select"
              aria-label={t('benchmarks.inspector.abVariantAAria', {
                defaultValue: 'Visiglot settings variant A',
              })}
              value={abVariantAId}
              onChange={(e) => setAbVariantAId(e.target.value)}
              className="px-2 py-1 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-heading)]"
            >
              {LAYOUT_SETTINGS_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  A: {p.label}
                </option>
              ))}
            </select>
            <span className="text-[11px] font-mono text-[var(--fg-dim)]">vs</span>
            <select
              data-testid="ab-variant-b-select"
              aria-label={t('benchmarks.inspector.abVariantBAria', {
                defaultValue: 'Visiglot settings variant B',
              })}
              value={abVariantBId}
              onChange={(e) => setAbVariantBId(e.target.value)}
              className="px-2 py-1 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-heading)]"
            >
              {LAYOUT_SETTINGS_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  B: {p.label}
                </option>
              ))}
            </select>

            <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--control-bg)] p-0.5">
              <button
                type="button"
                data-testid="ab-scope-current"
                onClick={() => setAbScope('current')}
                className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer transition-colors ${
                  abScope === 'current'
                    ? 'btn-primary'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                {t('benchmarks.inspector.abScopeCurrent', { defaultValue: 'Current scene' })}
              </button>
              <button
                type="button"
                data-testid="ab-scope-12"
                onClick={() => setAbScope('all_12')}
                className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer transition-colors ${
                  abScope === 'all_12'
                    ? 'btn-primary'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                {t('benchmarks.inspector.abScopeHudScenes', {
                  count: VISUAL_BENCHMARK_SCENES.length,
                  defaultValue: '{{count}} HUD scenes',
                })}
              </button>
            </div>
          </div>
        </div>

        <p
          data-testid="ab-reference-scope-note"
          className="text-[10.5px] text-[var(--fg-dim)] -mt-1"
        >
          {t('benchmarks.inspector.abReferenceScopeNote', {
            defaultValue:
              'Simulated on ideal ground-truth boxes to compare Visiglot layout presets independently of the selected OCR engine errors shown above.',
          })}
        </p>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 font-mono text-[11px] tabular-nums">
          <div className="p-2.5 rounded-lg bg-[var(--control-bg)]/60 border border-[var(--border)]">
            <span className="text-[9.5px] uppercase text-[var(--fg-dim)] block">
              {t('benchmarks.inspector.abBleedLabel', { defaultValue: 'Bleed (A → B)' })}
            </span>
            <div className="flex items-baseline justify-between gap-2 mt-0.5">
              <span className="font-bold text-[var(--fg-heading)]">
                <bdi dir="ltr">{abReport.metricsA.avgGhostingPct}% → {abReport.metricsB.avgGhostingPct}%</bdi>
              </span>
              <span
                data-testid="ab-delta-ghosting"
                className={`font-bold ${
                  abReport.deltaGhostingPct < 0
                    ? 'text-emerald-400'
                    : abReport.deltaGhostingPct > 0
                      ? 'text-red-400'
                      : 'text-[var(--fg-dim)]'
                }`}
              >
                <bdi dir="ltr">
                  ({abReport.deltaGhostingPct >= 0 ? '+' : ''}
                  {abReport.deltaGhostingPct}%)
                </bdi>
              </span>
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-[var(--control-bg)]/60 border border-[var(--border)]">
            <span className="text-[9.5px] uppercase text-[var(--fg-dim)] block">
              {t('benchmarks.inspector.abTextLayoutLabel', { defaultValue: 'Text Layout (A → B)' })}
            </span>
            <div className="flex items-baseline justify-between gap-2 mt-0.5">
              <span className="font-bold text-[var(--fg-heading)]">
                <bdi dir="ltr">{abReport.metricsA.avgTypographyScore} → {abReport.metricsB.avgTypographyScore}</bdi>{' '}
                {t('benchmarks.ptsShort', { defaultValue: 'pts' })}
              </span>
              <span
                data-testid="ab-delta-typography"
                className={`font-bold ${
                  abReport.deltaTypographyScore > 0
                    ? 'text-emerald-400'
                    : abReport.deltaTypographyScore < 0
                      ? 'text-red-400'
                      : 'text-[var(--fg-dim)]'
                }`}
              >
                <bdi dir="ltr">
                  ({abReport.deltaTypographyScore >= 0 ? '+' : ''}
                  {abReport.deltaTypographyScore})
                </bdi>{' '}
                {t('benchmarks.ptsShort', { defaultValue: 'pts' })}
              </span>
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-[var(--control-bg)]/60 border border-[var(--border)]">
            <span className="text-[9.5px] uppercase text-[var(--fg-dim)] block">
              {t('benchmarks.inspector.abOverflowLabel', { defaultValue: 'Overflow (A → B)' })}
            </span>
            <div className="flex items-baseline justify-between gap-2 mt-0.5">
              <span className="font-bold text-[var(--fg-heading)]">
                <bdi dir="ltr">{abReport.metricsA.avgOverflowPct}% → {abReport.metricsB.avgOverflowPct}%</bdi>
              </span>
              <span
                data-testid="ab-delta-overflow"
                className={`font-bold ${
                  abReport.deltaOverflowPct < 0
                    ? 'text-emerald-400'
                    : abReport.deltaOverflowPct > 0
                      ? 'text-red-400'
                      : 'text-[var(--fg-dim)]'
                }`}
              >
                <bdi dir="ltr">
                  ({abReport.deltaOverflowPct >= 0 ? '+' : ''}
                  {abReport.deltaOverflowPct}%)
                </bdi>
              </span>
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-[var(--control-bg)]/60 border border-[var(--border)]">
            <span className="text-[9.5px] uppercase text-[var(--fg-dim)] block">
              {t('benchmarks.inspector.abPatchPsnrLabel', { defaultValue: 'Patch PSNR (A → B)' })}
            </span>
            <div className="flex items-baseline justify-between gap-2 mt-0.5">
              <span className="font-bold text-[var(--fg-heading)]">
                <bdi dir="ltr">{abReport.metricsA.estimatedPsnrDb} → {abReport.metricsB.estimatedPsnrDb} dB</bdi>
              </span>
              <span
                data-testid="ab-delta-psnr"
                className={`font-bold ${
                  abReport.deltaPsnrDb > 0
                    ? 'text-emerald-400'
                    : abReport.deltaPsnrDb < 0
                      ? 'text-red-400'
                      : 'text-[var(--fg-dim)]'
                }`}
              >
                <bdi dir="ltr">
                  ({abReport.deltaPsnrDb >= 0 ? '+' : ''}
                  {abReport.deltaPsnrDb} dB)
                </bdi>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
