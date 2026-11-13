import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Columns2,
  Eye,
  Sliders,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import { HelpTip } from '../common/HelpTip';
import {
  ALL_VISUAL_BENCHMARK_SCENES,
  EMPTY_FRAME_BENCHMARK_SCENES,
  evaluateEmptyFrameFalsePositives,
  getMergedEmpiricalStore,
  isBenchmarkConfigError,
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
}) => {
  const { t } = useTranslation();
  const [splitCompare, setSplitCompare] = useState<boolean>(true);
  const [splitPercent, setSplitPercent] = useState<number>(48);
  const [showTechDetails, setShowTechDetails] = useState<boolean>(false);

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

  return (
    <div className="flex flex-col gap-3">
      {/* Compact Single-Row Controls Toolbar */}
      <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
        <div className="lg:col-span-4 flex flex-col gap-1">
          <label
            htmlFor="inspector-scene-select"
            className="text-[10.5px] font-bold text-[var(--fg-dim)] uppercase"
          >
            Scena testowa
          </label>
          <select
            id="inspector-scene-select"
            data-testid="inspector-scene-select"
            value={selectedSceneId}
            onChange={(e) => {
              onChangeSceneId(e.target.value);
              onSelectBlock(null);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[12px] text-[var(--fg-heading)] font-semibold focus:outline-none focus:border-[var(--accent)]"
          >
            <optgroup label={`Sceny syntetyczne Canvas (${VISUAL_BENCHMARK_SCENES.length})`}>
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
            <optgroup label={`Puste Klatki FP (${EMPTY_FRAME_BENCHMARK_SCENES.length})`}>
              {EMPTY_FRAME_BENCHMARK_SCENES.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {isSceneMeasured(sc.id) ? '✓ ' : '○ '}
                  {sc.title}
                </option>
              ))}
            </optgroup>
            <optgroup label={`Pionowe CJK & SFX (${TATEGAKI_SFX_BENCHMARK_SCENES.length})`}>
              {TATEGAKI_SFX_BENCHMARK_SCENES.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {isSceneMeasured(sc.id) ? '✓ ' : '○ '}
                  {sc.title}
                </option>
              ))}
            </optgroup>
            <optgroup label={`Skalowanie & Mały HUD 1440p (${SCALE_STRESS_BENCHMARK_SCENES.length})`}>
              {SCALE_STRESS_BENCHMARK_SCENES.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {isSceneMeasured(sc.id) ? '✓ ' : '○ '}
                  {sc.title}
                </option>
              ))}
            </optgroup>
          </select>
        </div>

        <div className="lg:col-span-3 flex flex-col gap-1">
          <label
            htmlFor="inspector-ocr-select"
            className="text-[10.5px] font-bold text-[var(--fg-dim)] uppercase"
          >
            Silnik OCR
          </label>
          <select
            id="inspector-ocr-select"
            data-testid="inspector-ocr-select"
            value={inspectorOcrId}
            onChange={(e) => onChangeInspectorOcrId(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[12px] text-[var(--fg-heading)] font-semibold focus:outline-none focus:border-[var(--accent)]"
          >
            {OCR_ENGINE_BENCHMARKS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}{' '}
                {o.tested
                  ? !o.supportsWordBoxes || o.scores.boundsIoU === 0
                    ? `(IoU ${o.scores.boundsIoU}% • ${t('benchmarks.textOnlyShort', { defaultValue: 'tylko tekst' })})`
                    : `(IoU ${o.scores.boundsIoU}%)`
                  : '(Oczekuje)'}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-3 flex flex-col gap-1">
          <label
            htmlFor="inspector-translator-select"
            className="text-[10.5px] font-bold text-[var(--fg-dim)] uppercase"
          >
            Tłumacz
          </label>
          <select
            id="inspector-translator-select"
            data-testid="inspector-translator-select"
            value={inspectorTranslatorId}
            onChange={(e) => onChangeInspectorTranslatorId(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[12px] text-[var(--fg-heading)] font-semibold focus:outline-none focus:border-[var(--accent)]"
          >
            {TRANSLATOR_ENGINE_BENCHMARKS.map((tr) => (
              <option key={tr.id} value={tr.id}>
                {tr.name}{' '}
                {tr.tested
                  ? `(HUD ${tr.scores.hudLengthFit}%)`
                  : tr.failedOnUserPc
                    ? isBenchmarkConfigError(tr.pendingReason)
                      ? '(Konfiguracja)'
                      : '(Błąd)'
                    : '(Oczekuje)'}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-2 flex flex-col gap-1">
          <label
            htmlFor="inspector-font-offset"
            className="text-[10.5px] font-bold text-[var(--fg-dim)] uppercase flex items-center justify-between"
          >
            <span>Czcionka</span>
            <span className="font-mono text-[var(--accent)] tabular-nums">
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
            onChange={(e) => onChangeFontSizeOffset(Number(e.target.value))}
            className="accent-[var(--accent)] cursor-pointer h-7"
          />
        </div>
      </div>

      {/* Compact 4-KPI Strip + Real OCR Status Action */}
      <div className="grid grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_minmax(285px,1.7fr)] gap-2.5 items-stretch">
        <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl px-3 py-2 flex flex-col justify-center">
          <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-[var(--fg-dim)]">
            <span>Czystość tła</span>
            <HelpTip text="Ghosting oznacza stopień przebijania oryginalnych liter przez łatkę tłumaczenia. 0% to idealne zakrycie." size={11} />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span
              data-testid="metric-ghosting-pct"
              className={`text-[17px] font-mono font-bold tabular-nums ${
                inspectorEvaluation.avgGhostingBleedPct <= 3
                  ? 'text-emerald-400'
                  : inspectorEvaluation.avgGhostingBleedPct <= 9
                    ? 'text-amber-400'
                    : 'text-red-400'
              }`}
            >
              {inspectorEvaluation.avgGhostingBleedPct}%
            </span>
            <span className="text-[10.5px] text-[var(--fg-dim)] truncate">
              {t(ghostVerdict.labelKey, { defaultValue: ghostVerdict.defaultLabel })}
            </span>
          </div>
        </div>

        <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl px-3 py-2 flex flex-col justify-center">
          <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-[var(--fg-dim)]">
            <span>Trafność ramek</span>
            <HelpTip text="IoU określa dokładność pokrycia wykrytej ramki OCR względem wzorca; CER to odsetek błędnych znaków." size={11} />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span
              data-testid="metric-bbox-iou"
              className="text-[17px] font-mono font-bold text-sky-400 tabular-nums"
            >
              {inspectorEvaluation.avgBboxIoUPct}%
            </span>
            <span className="text-[10.5px] text-[var(--fg-dim)] font-mono tabular-nums">
              CER {inspectorEvaluation.avgCerPct}%
            </span>
          </div>
        </div>

        <div
          className={`bg-[var(--panel)] border rounded-xl px-3 py-2 flex flex-col justify-center ${
            isTextOnlyScan ? 'border-amber-500/35' : 'border-[var(--border)]'
          }`}
        >
          <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-[var(--fg-dim)]">
            <span>Układ tekstu</span>
            <HelpTip text="Jakość automatycznego dopasowania czcionki i separacji sąsiadujących bloków bez nakładania." size={11} />
          </div>
          <div className="flex items-baseline justify-between gap-1.5 min-w-0">
            <span
              data-testid="metric-typography-score"
              className={`text-[16px] font-mono font-bold tabular-nums whitespace-nowrap shrink-0 ${
                isTextOnlyScan ? 'text-amber-400' : 'text-[var(--accent)]'
              }`}
            >
              {inspectorEvaluation.avgTypographyScore}/100
              {isTextOnlyScan && (
                <span className="ml-1 text-[10px] font-semibold opacity-90">(GT)</span>
              )}
            </span>
            <span
              className={`text-[10px] font-mono tabular-nums whitespace-nowrap truncate ${
                isTextOnlyScan ? 'text-amber-400' : 'text-emerald-400'
              }`}
            >
              {isTextOnlyScan
                ? t('benchmarks.noBoxesLabel', { defaultValue: 'Brak ramek' })
                : `Sep ${inspectorEvaluation.separationScore}%`}
            </span>
          </div>
        </div>

        <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl px-3 py-2 flex flex-col justify-center">
          <span className="text-[10px] font-bold uppercase text-[var(--fg-dim)]">
            Ocena wizualna
          </span>
          <div className="flex items-baseline justify-between gap-2">
            <span
              data-testid="metric-overall-visual"
              className={`text-[17px] font-mono font-bold tabular-nums ${
                isTextOnlyScan ? 'text-amber-400' : 'text-emerald-400'
              }`}
            >
              {inspectorEvaluation.overallVisualScore} pkt
            </span>
            <span className="text-[10.5px] text-[var(--fg-dim)] font-mono tabular-nums">
              {inspectorEvaluation.estimatedWarmTotalLatencyMs > 0
                ? `~${inspectorEvaluation.estimatedWarmTotalLatencyMs} ms`
                : 'Brak ms'}
            </span>
          </div>
        </div>

        <div
          className={`col-span-2 lg:col-span-1 rounded-xl px-3 py-2 border flex items-center justify-between gap-2 ${
            isTextOnlyScan
              ? 'bg-amber-500/12 border-amber-500/40'
              : inspectorEvaluation.hasRealOcrSceneData
                ? 'bg-emerald-500/10 border-emerald-500/30'
                : 'bg-amber-500/10 border-amber-500/30'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {isTextOnlyScan ? (
              <AlertTriangle size={15} className="text-amber-400 shrink-0" />
            ) : inspectorEvaluation.hasRealOcrSceneData ? (
              <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
            ) : (
              <Clock size={15} className="text-amber-400 shrink-0" />
            )}
            <span className="text-[11px] font-semibold truncate text-[var(--fg-heading)]">
              {inspectorEvaluation.hasRealOcrSceneData
                ? inspectorEvaluation.hasRealOcrBoundingBoxes === false
                  ? t('benchmarks.realTextOnlyScanActive', {
                      defaultValue: 'Realny skan (tylko tekst)',
                    })
                  : t('benchmarks.realScanActive', {
                      defaultValue: 'Realny skan aktywny',
                    })
                : t('benchmarks.scenePending', {
                    defaultValue: 'Scena oczekuje',
                  })}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={Boolean(testingEngineId) || isBatchRunning}
              onClick={() => onRunSceneOcr(inspectorOcrId, selectedScene.id)}
              className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white font-bold text-[10.5px] flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap"
            >
              <Eye size={12} />
              <span>{testingEngineId === inspectorOcrId ? 'Skan...' : 'Skanuj'}</span>
            </button>
            {missingScenesCount > 0 && (
              <button
                type="button"
                data-testid="inspector-fill-missing-scenes-btn"
                disabled={Boolean(testingEngineId) || isBatchRunning}
                onClick={() => onFillMissingScenesForOcr(inspectorOcrId)}
                className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border)] text-[var(--fg-heading)] font-bold text-[10.5px] flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap tabular-nums"
              >
                <span>
                  {t('benchmarks.fillMissingScenesBtn', {
                    count: missingScenesCount,
                    defaultValue: `Brakujące (${missingScenesCount})`,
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
                'Ten silnik zwraca wyłącznie tekst bez współrzędnych ramek (IoU 0%). Podgląd nakładki oraz wskaźnik układu wykorzystują wzorcowe ramki sceny (Ground Truth) — w praktyce silnik nie wykrywa położenia bloków na ekranie.',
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
                  { id: 'final_overlay', label: 'Wynik Nakładki' },
                  { id: 'ghosting_heatmap', label: 'Mapa Przebijania' },
                  { id: 'bounds_geometry', label: 'Geometria Ramek' },
                  { id: 'original_source', label: 'Oryginał' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  data-testid={`layer-mode-${m.id}`}
                  onClick={() => onChangeLayerMode(m.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                    layerMode === m.id
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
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
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border flex items-center gap-1.5 cursor-pointer transition-colors ${
                  splitCompare
                    ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)]'
                    : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                <Columns2 size={13} />
                <span>{t('benchmarks.splitCompare', { defaultValue: 'Suwak Przed / Po' })}</span>
              </button>
            )}
          </div>

          <OverlayInspectorCanvas
            scene={selectedScene}
            evaluation={inspectorEvaluation}
            layerMode={layerMode}
            selectedBlockId={activeBlockEval?.blockId ?? null}
            onSelectBlock={onSelectBlock}
            onPixelQualityComputed={onPixelQualityComputed}
            splitCompare={splitCompare}
            splitPercent={splitPercent}
            onSplitPercentChange={setSplitPercent}
            originalBadgeText={t('benchmarks.splitOriginal', { defaultValue: 'Oryginał' })}
            overlayBadgeText={t('benchmarks.splitOverlay', { defaultValue: 'Nakładka Tłumaczenia' })}
            textOnlyCanvasBadge={t('benchmarks.textOnlyCanvasBadge', {
              defaultValue: 'Symulacja na ramkach GT (brak ramek OCR)',
            })}
          />

          {/* Compact Footer Info + Technical Pixel Telemetry */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--fg-dim)]">
            <span className="truncate max-w-full sm:max-w-[60%]">{selectedScene.description}</span>

            <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] tabular-nums">
              {inspectorEvaluation.usesRustLayoutGeometry && (
                <span data-testid="rust-layout-geometry-badge" className="text-emerald-400 font-semibold">
                  Rust layout_engine.rs
                </span>
              )}
              {pixelInpaintQuality && (
                <span data-testid="pixel-inpaint-telemetry" className="text-[var(--fg)]">
                  PSNR {pixelInpaintQuality.psnrDb} dB • SSIM {pixelInpaintQuality.ssimPct}% • Czystość {pixelInpaintQuality.cleanScore100}/100
                </span>
              )}
              {inspectorEvaluation.readingOrderAccuracyPct !== null &&
                inspectorEvaluation.readingOrderAccuracyPct !== undefined && (
                  <span data-testid="reading-order-badge" className="text-sky-400 font-semibold">
                    Czytanie: {inspectorEvaluation.readingOrderAccuracyPct}%
                  </span>
                )}
            </div>
          </div>
        </div>

        {/* Right Column: Active Block Inspector & Block Selector */}
        <div className="lg:col-span-4 bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3.5 flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
            <div className="flex items-center gap-1.5">
              <Sliders size={15} className="text-[var(--accent)]" />
              <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                Bloki Tekstu ({inspectorEvaluation.blocks.length})
              </h3>
            </div>
            <span className="text-[10.5px] text-[var(--fg-dim)]">
              Kliknij na obrazie
            </span>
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
                    Test Anty-Halucynacji (0 znaków)
                  </span>
                  {fp ? (
                    <span className="text-[11px] font-mono font-bold tabular-nums">
                      {fp.falsePositiveScore}/100
                    </span>
                  ) : (
                    <span className="text-[10px] font-mono text-amber-400">Oczekuje</span>
                  )}
                </div>
                {fp ? (
                  fp.falsePositiveDetected ? (
                    <span className="text-[11px] text-red-300">
                      Wykryto {fp.hallucinatedLinesCount} fałszywych linii.
                    </span>
                  ) : (
                    <span className="text-[11px] text-emerald-300">
                      Czysty wynik — brak fałszywego tekstu.
                    </span>
                  )
                ) : (
                  <span className="text-[11px] text-[var(--fg-dim)]">
                    Kliknij „Skanuj”, aby sprawdzić halucynacje na pustym tle.
                  </span>
                )}
              </div>
            );
          })()}

          {/* Selected Block Primary Readout */}
          {activeBlockEval && (
            <div className="bg-[var(--control-bg)]/55 border border-[var(--accent)]/60 rounded-xl p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-mono font-bold text-[var(--accent)] tabular-nums">
                  Czcionka {activeBlockEval.solvedLayout.fontSizePx}px (skala {activeBlockEval.solvedLayout.fontStretchPct}%)
                </span>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    activeBlockEval.ghostingBleedPct <= 2.5 ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  Ghosting {activeBlockEval.ghostingBleedPct}%
                </span>
              </div>

              <div className="flex flex-col gap-1 text-[11.5px]">
                <div className="text-[var(--fg-dim)]">
                  <span className="text-[10px] uppercase font-bold block">OCR:</span>
                  <span className="select-text text-[var(--fg)]">
                    &ldquo;{activeBlockEval.recognizedText || '(brak)'}&rdquo;
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-[var(--fg-dim)] block">Tłumaczenie:</span>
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
                    ? t('benchmarks.hideDetails', { defaultValue: 'Ukryj szczegóły' })
                    : t('benchmarks.showDetails', { defaultValue: 'Szczegóły pomiaru' })}
                </span>
                {showTechDetails ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>

              {showTechDetails && (
                <div className="grid grid-cols-3 gap-1.5 pt-1.5 border-t border-[var(--border)]/60 text-[10.5px] font-mono tabular-nums text-[var(--fg-dim)]">
                  <span>IoU: {activeBlockEval.bboxIoUPct}%</span>
                  <span>CER: {activeBlockEval.cerPct}%</span>
                  <span>
                    {activeBlockEval.detectedTightBounds.w}×{activeBlockEval.detectedTightBounds.h}px
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Compact List of All Blocks */}
          <div className="flex flex-col gap-1.5 max-h-[300px] overflow-y-auto pr-1">
            {inspectorEvaluation.blocks.map((blk) => {
              const isSel = activeBlockEval?.blockId === blk.blockId;
              return (
                <button
                  key={blk.blockId}
                  type="button"
                  onClick={() => onSelectBlock(blk.blockId)}
                  className={`px-2.5 py-2 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                    isSel
                      ? 'bg-[var(--accent)]/12 border-[var(--accent)] text-[var(--fg-heading)]'
                      : 'bg-[var(--control-bg)]/35 border-[var(--border)] text-[var(--fg)] hover:bg-[var(--panel-hover)]'
                  }`}
                >
                  <span className="text-[11.5px] font-medium truncate">
                    {blk.translatedText || blk.recognizedText || blk.blockId}
                  </span>
                  <span
                    className={`text-[10.5px] font-mono font-bold shrink-0 tabular-nums ${
                      blk.ghostingBleedPct <= 2.5 ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {blk.ghostingBleedPct}%
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
