import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from '../../i18n';
import {
  applyAndAuditBlockPixelInpaint,
  drawSceneBlockText,
  getCachedSceneAssetImage,
  loadSceneAssetImage,
  renderSceneCleanBackgroundToCanvas,
  renderSceneSourceToCanvas,
} from '../../services/sceneCanvasRenderer';
import {
  aggregateFrameWcagReadability,
  evaluateBlockWcagReadability,
  sampleAverageRgbFromRgba,
  type BlockOverlayEvaluation,
  type PixelInpaintQualityResult,
  type VisualBenchmarkScene,
  type VisualOverlayEvaluation,
  type WcagBlockReadability,
  type WcagFrameReadabilitySummary,
} from '../../services/benchmarkEngine';

export type InspectorLayerMode =
  | 'final_overlay'
  | 'ghosting_heatmap'
  | 'bounds_geometry'
  | 'original_source';

import { clampSplitPercent } from './benchmarkPresentation';

export interface OverlayInspectorCanvasProps {
  scene: VisualBenchmarkScene;
  evaluation: VisualOverlayEvaluation;
  layerMode: InspectorLayerMode;
  selectedBlockId: string | null;
  onSelectBlock: (blockId: string) => void;
  onPixelQualityComputed?: (quality: PixelInpaintQualityResult | null) => void;
  onWcagContrastComputed?: (summary: WcagFrameReadabilitySummary | null) => void;
  splitCompare?: boolean;
  splitPercent?: number;
  onSplitPercentChange?: (pct: number) => void;
  originalBadgeText?: string;
  overlayBadgeText?: string;
  textOnlyCanvasBadge?: string;
}

export const OverlayInspectorCanvas: React.FC<OverlayInspectorCanvasProps> = ({
  scene,
  evaluation,
  layerMode,
  selectedBlockId,
  onSelectBlock,
  onPixelQualityComputed,
  onWcagContrastComputed,
  splitCompare = false,
  splitPercent = 50,
  onSplitPercentChange,
  originalBadgeText,
  overlayBadgeText,
  textOnlyCanvasBadge,
}) => {
  const { t } = useTranslation();
  const resolvedOriginalBadge =
    originalBadgeText ?? t('benchmarks.inspector.originalBadge', { defaultValue: 'Original' });
  const resolvedOverlayBadge =
    overlayBadgeText ?? t('benchmarks.inspector.overlayBadge', { defaultValue: 'Translation' });
  const resolvedTextOnlyBadge =
    textOnlyCanvasBadge ??
    t('benchmarks.inspector.textOnlyCanvasBadge', {
      defaultValue: 'Simulation on GT boxes (no OCR boxes)',
    });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onPixelQualityComputedRef = useRef(onPixelQualityComputed);
  const onWcagContrastComputedRef = useRef(onWcagContrastComputed);
  const [loadedAssetRev, setLoadedAssetRev] = useState(0);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const clampedSplit = clampSplitPercent(splitPercent);

  useEffect(() => {
    onPixelQualityComputedRef.current = onPixelQualityComputed;
    onWcagContrastComputedRef.current = onWcagContrastComputed;
  }, [onPixelQualityComputed, onWcagContrastComputed]);

  useEffect(() => {
    const urlsToLoad = [scene.assetUrl, scene.cleanAssetUrl].filter(
      (u): u is string => Boolean(u && !getCachedSceneAssetImage(u))
    );
    if (urlsToLoad.length === 0 || typeof Image === 'undefined') {
      return;
    }
    const token = { aborted: false };
    for (const url of urlsToLoad) {
      void loadSceneAssetImage(url).then((img) => {
        if (!token.aborted && img) {
          setLoadedAssetRev((r) => r + 1);
        }
      });
    }
    return () => {
      token.aborted = true;
    };
  }, [scene.assetUrl, scene.cleanAssetUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const w = scene.width;
    const h = scene.height;

    const loadedAssetImg = getCachedSceneAssetImage(scene.assetUrl);
    const loadedCleanAssetImg = getCachedSceneAssetImage(scene.cleanAssetUrl);

    if (loadedAssetImg) {
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.drawImage(loadedAssetImg, 0, 0, w, h);
    } else {
      renderSceneCleanBackgroundToCanvas(canvas, scene, { pixelRatio: dpr });
      ctx.save();
      ctx.scale(dpr, dpr);
    }

    if (scene.isEmptyFrame && scene.blocks.length === 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.6)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(14, h - 38, 354, 24, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 11px monospace';
      ctx.fillText(
        t('benchmarks.inspector.antiHallucinationCanvasBanner', {
          defaultValue: 'ANTI-HALLUCINATION TEST: 0 TEXT CHARACTERS ON SCENE',
        }),
        24,
        h - 22
      );
      ctx.restore();
    }

    // Snapshot pristine background (I_clean / HUD OFF) before original text is drawn for live PSNR/SSIM pixel audit
    let cleanFrameSnapshot: ImageData | null = null;
    if (!scene.isEmptyFrame && scene.blocks.length > 0 && onPixelQualityComputedRef.current) {
      if (!loadedAssetImg) {
        try {
          cleanFrameSnapshot = ctx.getImageData(0, 0, canvas.width, canvas.height);
        } catch {
          cleanFrameSnapshot = null;
        }
      } else if (loadedCleanAssetImg) {
        try {
          const cleanCanvas = document.createElement('canvas');
          cleanCanvas.width = canvas.width;
          cleanCanvas.height = canvas.height;
          const cctx = cleanCanvas.getContext('2d', { willReadFrequently: true });
          if (cctx) {
            cctx.scale(dpr, dpr);
            cctx.drawImage(loadedCleanAssetImg, 0, 0, w, h);
            cleanFrameSnapshot = cctx.getImageData(0, 0, cleanCanvas.width, cleanCanvas.height);
          }
        } catch {
          cleanFrameSnapshot = null;
        }
      }
    }

    const pixelQualitySamples: PixelInpaintQualityResult[] = [];
    const wcagSamples: WcagBlockReadability[] = [];

    // 2. Render according to selected diagnostic layerMode
    for (let i = 0; i < scene.blocks.length; i++) {
      const gt = scene.blocks[i];
      const ev: BlockOverlayEvaluation | undefined = evaluation.blocks[i];
      if (!ev) continue;

      if (layerMode === 'original_source') {
        if (!loadedAssetImg) {
          drawSceneBlockText(ctx, gt, { preset: 'inspector', alpha: 1.0 });
        }
        continue;
      }

      // First draw the original source text on the canvas (unless raster PNG already contains authentic glyphs)
      if (!loadedAssetImg) {
        drawSceneBlockText(ctx, gt, { preset: 'inspector', alpha: 1.0 });
      }

      // Next, apply Visiglot's real pixel-exact Onion-Peel per-letter Inpainting inside `ev.inpaintBounds`
      const rx = Math.max(0, Math.min(w - 1, Math.round(ev.inpaintBounds.x)));
      const ry = Math.max(0, Math.min(h - 1, Math.round(ev.inpaintBounds.y)));
      const rw = Math.max(1, Math.min(w - rx, Math.round(ev.inpaintBounds.w)));
      const rh = Math.max(1, Math.min(h - ry, Math.round(ev.inpaintBounds.h)));
      const flatFillAlpha = ev.ghostingBleedPct > 8 ? 0.84 : 0.98;

      if (rw > 2 && rh > 2) {
        try {
          const auditSample = applyAndAuditBlockPixelInpaint({
            ctx,
            canvasWidth: canvas.width,
            canvasHeight: canvas.height,
            logicalWidth: w,
            logicalHeight: h,
            dpr,
            inpaintBounds: ev.inpaintBounds,
            textColor: gt.textColor,
            bgColor: gt.bgColor,
            layerMode: layerMode === 'final_overlay' ? 'final_overlay' : 'flat_fill',
            flatFillAlpha,
            cleanReference: cleanFrameSnapshot,
            computeAudit:
              layerMode === 'final_overlay' && Boolean(onPixelQualityComputedRef.current),
          });
          if (auditSample) {
            pixelQualitySamples.push(auditSample);
          }
        } catch {
          ctx.save();
          ctx.fillStyle = gt.bgColor;
          ctx.globalAlpha = flatFillAlpha;
          ctx.fillRect(rx, ry, rw, rh);
          ctx.restore();
        }
      } else {
        ctx.save();
        ctx.fillStyle = gt.bgColor;
        ctx.globalAlpha = flatFillAlpha;
        ctx.fillRect(rx, ry, rw, rh);
        ctx.restore();
      }

      // If in Ghosting Heatmap mode, highlight all regions where original text/shadows bleed through!
      if (layerMode === 'ghosting_heatmap') {
        // Draw faint translated text so user sees how translation sits relative to bleeding regions
        drawSolvedTranslation(ctx, gt, ev, 0.45);

        if (ev.ghostingRegions.length > 0 || ev.ghostingBleedPct > 1.0) {
          for (const reg of ev.ghostingRegions) {
            ctx.save();
            ctx.fillStyle = 'rgba(239, 68, 68, 0.42)';
            ctx.strokeStyle = '#ef4444';
            ctx.lineWidth = 1.5;
            ctx.fillRect(reg.x, reg.y, reg.w, reg.h);
            ctx.strokeRect(reg.x, reg.y, reg.w, reg.h);
            ctx.restore();
          }

          // Badge anchored cleanly outside/below the block (selected block + every severe bleed >6% to match the legend)
          const showBleedPill =
            selectedBlockId === gt.id || ev.ghostingBleedPct > 6;
          if (showBleedPill) {
            ctx.save();
            const badgeText = t('benchmarks.inspector.bleedBadge', {
              pct: ev.ghostingBleedPct.toFixed(1),
              defaultValue: 'Bleed: {{pct}}%',
            });
            ctx.font = 'bold 9.5px monospace';
            const bw = ctx.measureText(badgeText).width + 8;
            const bx = Math.max(
              4,
              Math.min(w - bw - 4, ev.detectedTightBounds.x + ev.detectedTightBounds.w - bw)
            );
            const preferredAbove = ev.detectedTightBounds.y - 18;
            const by =
              preferredAbove >= 4
                ? preferredAbove
                : Math.min(h - 17, ev.detectedTightBounds.y + ev.detectedTightBounds.h + 3);
            ctx.fillStyle = ev.ghostingBleedPct > 6 ? '#991b1b' : '#92400e';
            ctx.beginPath();
            ctx.roundRect(bx, by, bw, 14, 3);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.fillText(badgeText, bx + 4, by + 10.5);
            ctx.restore();
          }
        } else {
          // 0% Ghosting clean badge (only for selected block to avoid visual clutter)
          if (selectedBlockId === gt.id) {
            ctx.save();
            const badgeText = t('benchmarks.inspector.cleanBadge', {
              pct: ev.ghostingBleedPct,
              defaultValue: 'Clean ({{pct}}%)',
            });
            ctx.font = 'bold 9.5px monospace';
            const bw = ctx.measureText(badgeText).width + 8;
            const bx = Math.max(
              4,
              Math.min(w - bw - 4, ev.detectedTightBounds.x + ev.detectedTightBounds.w - bw)
            );
            const preferredAbove = ev.detectedTightBounds.y - 18;
            const by =
              preferredAbove >= 4
                ? preferredAbove
                : Math.min(h - 17, ev.detectedTightBounds.y + ev.detectedTightBounds.h + 3);
            ctx.fillStyle = '#059669';
            ctx.beginPath();
            ctx.roundRect(bx, by, bw, 14, 3);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.fillText(badgeText, bx + 4, by + 10.5);
            ctx.restore();
          }
        }
        continue;
      }

      // Sample inpainted canvas background pixels inside solvedLayout.renderBox for WCAG 2.1 contrast audit
      // Strictly gate to 'final_overlay' so debug layers never corrupt reported readability metrics
      if (layerMode === 'final_overlay' && onWcagContrastComputedRef.current) {
        try {
          const rbx = Math.max(0, Math.min(w - 1, Math.round(ev.solvedLayout.renderBox.x)));
          const rby = Math.max(0, Math.min(h - 1, Math.round(ev.solvedLayout.renderBox.y)));
          const rbw = Math.max(1, Math.min(w - rbx, Math.round(ev.solvedLayout.renderBox.w)));
          const rbh = Math.max(1, Math.min(h - rby, Math.round(ev.solvedLayout.renderBox.h)));
          const bgImgData = ctx.getImageData(
            Math.round(rbx * dpr),
            Math.round(rby * dpr),
            Math.max(1, Math.round(rbw * dpr)),
            Math.max(1, Math.round(rbh * dpr))
          );
          const bgSampleRgb = sampleAverageRgbFromRgba(bgImgData.data);
          wcagSamples.push(
            evaluateBlockWcagReadability({
              blockId: gt.id,
              fontSizePx: ev.solvedLayout.fontSizePx,
              isBold: ev.solvedLayout.fontWeight >= 600,
              textColorHex: gt.textColor,
              bgSampleRgb,
              strokeColorHex: gt.strokeColor || gt.bgColor,
              hasStrokeHalo: true,
            })
          );
        } catch {
          // Ignore canvas read errors
        }
      }

      // Draw solved translated text (for 'final_overlay' and 'bounds_geometry')
      drawSolvedTranslation(ctx, gt, ev, 1.0);

      // If in Bounds Geometry mode, overlay tight_bounds, safe_bounds, and solved renderBox
      if (layerMode === 'bounds_geometry') {
        ctx.save();
        // 1. Safe bounds (Emerald dashed)
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(ev.safeBounds.x, ev.safeBounds.y, ev.safeBounds.w, ev.safeBounds.h);

        // 2. Detected OCR Tight bounds (Cyan solid)
        ctx.strokeStyle = '#06b6d4';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([]);
        ctx.strokeRect(
          ev.detectedTightBounds.x,
          ev.detectedTightBounds.y,
          ev.detectedTightBounds.w,
          ev.detectedTightBounds.h
        );

        // 3. Solved Layout RenderBox (Amber solid)
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(
          ev.solvedLayout.renderBox.x,
          ev.solvedLayout.renderBox.y,
          ev.solvedLayout.renderBox.w,
          ev.solvedLayout.renderBox.h
        );

        // 4. Over-Merge Warning Ring if OCR merged across neighboring blocks/columns
        if ((ev.overMergedWith?.length ?? 0) > 0) {
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 2;
          ctx.setLineDash([2, 2]);
          ctx.strokeRect(
            ev.detectedTightBounds.x - 2,
            ev.detectedTightBounds.y - 2,
            ev.detectedTightBounds.w + 4,
            ev.detectedTightBounds.h + 4
          );
        }
        ctx.restore();
      }

      // Highlight currently selected block
      if (selectedBlockId === gt.id) {
        ctx.save();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 2]);
        ctx.strokeRect(
          ev.solvedLayout.renderBox.x - 4,
          ev.solvedLayout.renderBox.y - 4,
          ev.solvedLayout.renderBox.w + 8,
          ev.solvedLayout.renderBox.h + 8
        );
        ctx.restore();
      }
    }

    ctx.restore();

    // Only overwrite pixel-audit / WCAG telemetry when viewing the real 'final_overlay' layer
    if (layerMode === 'final_overlay' && onPixelQualityComputedRef.current) {
      if (pixelQualitySamples.length === 0) {
        onPixelQualityComputedRef.current(null);
      } else {
        const n = pixelQualitySamples.length;
        onPixelQualityComputedRef.current({
          psnrDb: Number(
            (pixelQualitySamples.reduce((s, x) => s + x.psnrDb, 0) / n).toFixed(1)
          ),
          ssimPct: Number(
            (pixelQualitySamples.reduce((s, x) => s + x.ssimPct, 0) / n).toFixed(1)
          ),
          perimeterDeltaE: Number(
            (pixelQualitySamples.reduce((s, x) => s + x.perimeterDeltaE, 0) / n).toFixed(1)
          ),
          cleanScore100: Math.round(
            pixelQualitySamples.reduce((s, x) => s + x.cleanScore100, 0) / n
          ),
          evaluatedPixels: pixelQualitySamples.reduce((s, x) => s + x.evaluatedPixels, 0),
          referenceMode:
            cleanFrameSnapshot ? 'true_clean_bg' : 'perimeter_estimate',
        });
      }
    }

    if (layerMode === 'final_overlay' && onWcagContrastComputedRef.current) {
      onWcagContrastComputedRef.current(
        wcagSamples.length > 0 ? aggregateFrameWcagReadability(wcagSamples) : null
      );
    }

    // Composite interactive Before / After Split-View if enabled
    if (splitCompare && layerMode !== 'original_source' && typeof document !== 'undefined') {
      const origCanvas = document.createElement('canvas');
      origCanvas.width = canvas.width;
      origCanvas.height = canvas.height;
      const octx = origCanvas.getContext('2d');
      if (octx) {
        if (loadedAssetImg) {
          octx.save();
          octx.scale(dpr, dpr);
          octx.drawImage(loadedAssetImg, 0, 0, w, h);
          octx.restore();
        } else if (cleanFrameSnapshot) {
          octx.save();
          octx.scale(dpr, dpr);
          const tempClean = document.createElement('canvas');
          tempClean.width = canvas.width;
          tempClean.height = canvas.height;
          const tcCtx = tempClean.getContext('2d');
          if (tcCtx) {
            tcCtx.putImageData(cleanFrameSnapshot, 0, 0);
            octx.drawImage(tempClean, 0, 0, canvas.width, canvas.height, 0, 0, w, h);
          }
          for (let i = 0; i < scene.blocks.length; i++) {
            drawSceneBlockText(octx, scene.blocks[i], { preset: 'inspector', alpha: 1.0 });
          }
          octx.restore();
        } else {
          renderSceneSourceToCanvas(origCanvas, scene, {
            pixelRatio: dpr,
            textPreset: 'inspector',
          });
        }

        const splitW = Math.round((w * clampedSplit) / 100);
        const splitSrcW = Math.round((canvas.width * clampedSplit) / 100);
        if (splitSrcW > 0 && splitW > 0) {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.drawImage(
            origCanvas,
            0,
            0,
            splitSrcW,
            canvas.height,
            0,
            0,
            splitSrcW,
            canvas.height
          );
          ctx.restore();
        }
      }
    }
  }, [scene, evaluation, layerMode, selectedBlockId, loadedAssetRev, splitCompare, clampedSplit, t]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = scene.width / rect.width;
    const scaleY = scene.height / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;

    for (const blk of evaluation.blocks) {
      const s = blk.safeBounds;
      if (x >= s.x - 8 && x <= s.x + s.w + 8 && y >= s.y - 8 && y <= s.y + s.h + 8) {
        onSelectBlock(blk.blockId);
        return;
      }
    }
  };

  const updateSplitFromClientX = (clientX: number) => {
    const el = containerRef.current;
    if (!el || !onSplitPercentChange) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    onSplitPercentChange(clampSplitPercent(pct));
  };

  useEffect(() => {
    if (!isDraggingSplit) return;
    const handleMove = (e: PointerEvent) => {
      updateSplitFromClientX(e.clientX);
    };
    const handleUp = () => setIsDraggingSplit(false);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  });

  return (
    <div
      ref={containerRef}
      dir="ltr"
      className="relative w-full overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] shadow-xs"
    >
      <canvas
        ref={canvasRef}
        onClick={handleCanvasClick}
        data-testid="benchmark-inspector-canvas"
        aria-label={t('benchmarks.inspector.canvasAria', {
          title: scene.title,
          defaultValue: 'Visual text overlay inspector: {{title}}',
        })}
        className="w-full h-auto block cursor-pointer"
        style={{ aspectRatio: `${scene.width} / ${scene.height}` }}
      />

      {splitCompare && layerMode !== 'original_source' && (
        <>
          <div className="pointer-events-none absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-black/75 text-white text-[10px] font-bold tracking-wide border border-white/20">
            {resolvedOriginalBadge}
          </div>
          <div
            style={{ backgroundColor: 'color-mix(in srgb, var(--accent) 65%, #1f0701)' }}
            className="pointer-events-none absolute top-2.5 right-2.5 px-2 py-0.5 rounded text-white text-[10px] font-bold tracking-wide border border-white/20"
          >
            {resolvedOverlayBadge}
          </div>

          <div
            role="slider"
            tabIndex={0}
            data-testid="inspector-split-slider"
            aria-label={resolvedOverlayBadge}
            aria-valuemin={5}
            aria-valuemax={95}
            aria-valuenow={clampedSplit}
            onPointerDown={(e) => {
              e.stopPropagation();
              setIsDraggingSplit(true);
              updateSplitFromClientX(e.clientX);
            }}
            onKeyDown={(e) => {
              if (!onSplitPercentChange) return;
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                onSplitPercentChange(clampSplitPercent(clampedSplit - 5));
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                onSplitPercentChange(clampSplitPercent(clampedSplit + 5));
              }
            }}
            style={{ left: `${clampedSplit}%` }}
            className="absolute inset-y-0 -ml-[1px] w-[2px] bg-white shadow-[0_0_8px_rgba(0,0,0,0.85)] cursor-ew-resize z-10 flex items-center justify-center focus:outline-none"
          >
            <div
              style={{ backgroundColor: 'color-mix(in srgb, var(--accent) 65%, #1f0701)' }}
              className="w-7 h-7 rounded-full border-2 border-white shadow-md flex items-center justify-center text-white text-[10px] font-bold select-none"
            >
              &#8596;
            </div>
          </div>
        </>
      )}

      {evaluation.hasRealOcrSceneData &&
        evaluation.hasRealOcrBoundingBoxes === false &&
        !scene.isEmptyFrame &&
        layerMode !== 'original_source' && (
          <div
            data-testid="canvas-text-only-gt-badge"
            className="pointer-events-none absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded bg-[var(--bg-card)]/95 text-[var(--fg-heading)] text-[10px] font-bold tracking-wide border border-[var(--c-processing)]/60 shadow-sm"
          >
            {resolvedTextOnlyBadge}
          </div>
        )}
    </div>
  );
};

function drawSolvedTranslation(
  ctx: CanvasRenderingContext2D,
  gt: VisualBenchmarkScene['blocks'][number],
  ev: BlockOverlayEvaluation,
  alpha: number
) {
  const { solvedLayout } = ev;
  ctx.save();
  ctx.globalAlpha = alpha;

  const stretchScaleX = (solvedLayout.fontStretchPct || 100) / 100;
  ctx.font = `${solvedLayout.fontWeight} ${solvedLayout.fontSizePx}px "Roboto Condensed", system-ui, sans-serif`;
  ctx.textBaseline = 'top';

  const totalTextH = solvedLayout.lines.length * solvedLayout.lineHeightPx;
  const verticalPad =
    solvedLayout.lines.length === 1
      ? Math.max(0, (solvedLayout.renderBox.h - solvedLayout.fontSizePx) * 0.5)
      : Math.max(0, (solvedLayout.renderBox.h - totalTextH) * 0.5);

  solvedLayout.lines.forEach((lineStr, idx) => {
    const lineY =
      solvedLayout.renderBox.y + verticalPad + idx * solvedLayout.lineHeightPx;
    const rawLineW = ctx.measureText(lineStr).width * stretchScaleX;

    let lineX = solvedLayout.renderBox.x;
    if (solvedLayout.alignment === 'center') {
      lineX = solvedLayout.renderBox.x + (solvedLayout.renderBox.w - rawLineW) / 2;
    } else if (solvedLayout.alignment === 'right') {
      lineX = solvedLayout.renderBox.x + solvedLayout.renderBox.w - rawLineW;
    }

    ctx.save();
    ctx.translate(lineX, lineY);
    if (stretchScaleX !== 1) {
      ctx.scale(stretchScaleX, 1);
    }

    // Contrast stroke halo around translated glyphs (mirrors buildGlyphStrokeTextShadow in layoutSolver.ts)
    ctx.strokeStyle = gt.strokeColor || gt.bgColor;
    ctx.lineWidth = gt.hasDropShadow ? 3.2 : 2.2;
    ctx.lineJoin = 'round';
    ctx.strokeText(lineStr, 0, 0);

    ctx.fillStyle = gt.textColor;
    ctx.fillText(lineStr, 0, 0);
    ctx.restore();
  });

  ctx.restore();
}
