import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from '../../i18n';
import { inpaintGlyphStrokesRgba } from '../../layoutSolver';
import { drawEmptyFrameProceduralChrome } from '../../services/sceneCanvasRenderer';
import {
  aggregateFrameWcagReadability,
  buildPerimeterCleanReferenceRgba,
  computePixelInpaintingQuality,
  evaluateBlockWcagReadability,
  sampleAverageRgbFromRgba,
  type BlockOverlayEvaluation,
  type PixelInpaintQualityResult,
  type VisualBenchmarkScene,
  type VisualOverlayEvaluation,
  type WcagBlockReadability,
  type WcagFrameReadabilitySummary,
} from '../../services/benchmarkEngine';

function parseHexRgba(hex: string): [number, number, number, number] {
  const clean = (hex || '#000000').replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) || 0;
    const g = parseInt(clean[1] + clean[1], 16) || 0;
    const b = parseInt(clean[2] + clean[2], 16) || 0;
    return [r, g, b, 255];
  }
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return [r, g, b, 255];
}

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
  const imageCacheRef = useRef<Record<string, HTMLImageElement>>({});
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
      (u): u is string => Boolean(u && !imageCacheRef.current[u])
    );
    if (urlsToLoad.length === 0 || typeof Image === 'undefined') {
      return;
    }
    const token = { aborted: false };
    for (const url of urlsToLoad) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (token.aborted) return;
        imageCacheRef.current[url] = img;
        setLoadedAssetRev((r) => r + 1);
      };
      img.src = url;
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

    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    const loadedAssetImg = scene.assetUrl ? imageCacheRef.current[scene.assetUrl] : undefined;
    const loadedCleanAssetImg = scene.cleanAssetUrl
      ? imageCacheRef.current[scene.cleanAssetUrl]
      : undefined;

    if (loadedAssetImg) {
      ctx.drawImage(loadedAssetImg, 0, 0, w, h);
    } else {
      // 1. Draw Scene Background (I_clean)
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, scene.primaryBgHex);
      grad.addColorStop(1, scene.secondaryBgHex);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      if (scene.isEmptyFrame && scene.blocks.length === 0) {
        drawEmptyFrameProceduralChrome(ctx, scene, w, h);
      }

      // Draw scene-specific structural decorations (buttons, cards, screentone, code gutter, etc.)
      if (!scene.isEmptyFrame && scene.backgroundKind === '3d_game_banner') {
        if (scene.sceneOrigin === 'tategaki_sfx') {
          // Subtle radial speed/impact rays for angled SFX action scenes (no slicing box)
          ctx.save();
          ctx.strokeStyle = 'rgba(249, 115, 22, 0.16)';
          ctx.lineWidth = 1.5;
          const originX = w * 0.5;
          const originY = h * 0.42;
          for (let a = 0; a < 16; a++) {
            const rad = (a * Math.PI) / 8;
            ctx.beginPath();
            ctx.moveTo(originX + Math.cos(rad) * 140, originY + Math.sin(rad) * 90);
            ctx.lineTo(originX + Math.cos(rad) * 390, originY + Math.sin(rad) * 240);
            ctx.stroke();
          }
          ctx.restore();
        } else {
          // Decorative fantasy banner border (RPG main menu)
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
          ctx.lineWidth = 2;
          ctx.strokeRect(64, 24, 632, 78);
        }

        for (const blk of scene.blocks) {
          if (blk.blockKind === 'single_line_widget') {
            ctx.fillStyle = blk.bgColor;
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.roundRect(blk.safeBounds.x, blk.safeBounds.y, blk.safeBounds.w, blk.safeBounds.h, 8);
            ctx.fill();
            ctx.stroke();
          }
        }
    } else if (scene.backgroundKind === 'dark_ui_cards') {
      // Top toolbar pills with icons & 2 dark mode cards
      for (const blk of scene.blocks) {
        if (blk.blockKind === 'single_line_widget') {
          ctx.fillStyle = blk.bgColor;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(blk.safeBounds.x - 24, blk.safeBounds.y, blk.safeBounds.w + 34, blk.safeBounds.h, 8);
          ctx.fill();
          ctx.stroke();

          // Draw UI icon inside pill (magnifying glass or chevron) to verify icon protection!
          ctx.fillStyle = '#d97757';
          ctx.font = 'bold 12px sans-serif';
          if (blk.id.includes('search')) {
            ctx.fillText('🔍', blk.safeBounds.x - 16, blk.safeBounds.y + 23);
          } else if (blk.id.includes('filter')) {
            ctx.fillText('▼', blk.safeBounds.x + blk.safeBounds.w - 4, blk.safeBounds.y + 23);
          }
        }
      }
      // Card 1 & Card 2 containers
      ctx.fillStyle = '#222220';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(38, 100, 684, 130, 10);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.roundRect(38, 248, 684, 134, 10);
      ctx.fill();
      ctx.stroke();
    } else if (scene.backgroundKind === 'manga_screentone') {
      // Draw comic screentone dot pattern on background
      ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
      for (let y = 8; y < h; y += 10) {
        for (let x = 8; x < w; x += 10) {
          ctx.beginPath();
          ctx.arc(x, y, 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Draw speech bubbles around bubble blocks
      for (const blk of scene.blocks) {
        const isDarkNarration =
          blk.bgColor.toLowerCase() === '#18181b' ||
          blk.id.includes('narration') ||
          blk.id.includes('narrator');
        if (blk.id.includes('bubble')) {
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#18181b';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.ellipse(
            blk.safeBounds.x + blk.safeBounds.w / 2,
            blk.safeBounds.y + blk.safeBounds.h / 2,
            blk.safeBounds.w / 2 + 12,
            blk.safeBounds.h / 2 + 14,
            0,
            0,
            Math.PI * 2
          );
          ctx.fill();
          ctx.stroke();
        } else if (isDarkNarration) {
          ctx.fillStyle = blk.bgColor || '#27272a';
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 2;
          ctx.fillRect(blk.safeBounds.x, blk.safeBounds.y, blk.safeBounds.w, blk.safeBounds.h);
          ctx.strokeRect(blk.safeBounds.x, blk.safeBounds.y, blk.safeBounds.w, blk.safeBounds.h);
        }
      }
    } else if (scene.backgroundKind === 'rpg_tooltip') {
      ctx.fillStyle = '#181f2c';
      ctx.strokeStyle = scene.sceneOrigin === 'scale_stress' ? '#38bdf8' : '#a855f7';
      ctx.lineWidth = scene.sceneOrigin === 'scale_stress' ? 1.5 : 2;
      ctx.beginPath();
      if (scene.sceneOrigin === 'scale_stress') {
        ctx.roundRect(228, 66, 286, 146, 8);
      } else {
        ctx.roundRect(156, 20, 448, 355, 10);
      }
      ctx.fill();
      ctx.stroke();

      if (scene.sceneOrigin !== 'scale_stress') {
        // Horizontal dividers inside tooltip
        ctx.strokeStyle = 'rgba(168, 85, 247, 0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(172, 108);
        ctx.lineTo(588, 108);
        ctx.moveTo(172, 252);
        ctx.lineTo(588, 252);
        ctx.stroke();
      }
    } else if (scene.backgroundKind === 'two_column_doc') {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.fillRect(32, 18, 696, 384);
      ctx.strokeRect(32, 18, 696, 384);

      // Column divider line
      ctx.strokeStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(380, 90);
      ctx.lineTo(380, 275);
      ctx.stroke();
    } else if (scene.backgroundKind === 'visual_novel_hud') {
      // Atmospheric background rays
      ctx.fillStyle = 'rgba(236, 72, 153, 0.08)';
      ctx.beginPath();
      ctx.arc(380, 140, 110, 0, Math.PI * 2);
      ctx.fill();

      // Nameplate & Dialogue box
      ctx.fillStyle = 'rgba(31, 25, 48, 0.94)';
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(58, 230, 224, 44, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = 'rgba(19, 17, 28, 0.92)';
      ctx.strokeStyle = 'rgba(244, 114, 182, 0.45)';
      ctx.beginPath();
      ctx.roundRect(52, 278, 656, 112, 10);
      ctx.fill();
      ctx.stroke();
    } else if (scene.backgroundKind === 'code_editor') {
      // Line numbers gutter (must never merge with code!)
      ctx.fillStyle = '#161b22';
      ctx.fillRect(0, 0, 56, h);
      ctx.fillStyle = '#484f58';
      ctx.font = '13px monospace';
      const linesY = [72, 104, 136, 168, 200, 232, 288];
      linesY.forEach((ly, idx) => {
        ctx.fillText(String(idx + 10), 20, ly);
      });
    } else if (!scene.isEmptyFrame && scene.backgroundKind === 'low_contrast_noisy') {
      // Subtle diagonal noise bands
      ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
      for (let i = 0; i < w; i += 24) {
        ctx.fillRect(i, 0, 12, h);
      }
      if (scene.sceneOrigin === 'scale_stress') {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.56)';
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(18, 248, 348, 102, 8);
        ctx.fill();
        ctx.stroke();
      }
    }
    } // end procedural fallback when !loadedAssetImg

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

    // Helper to draw original source text for a block (simulating I_text)
    const drawOriginalBlockText = (blkIdx: number, alpha = 1.0) => {
      const gt = scene.blocks[blkIdx];
      ctx.save();
      ctx.globalAlpha = alpha;

      const angleRad = gt.rotationDeg ? (gt.rotationDeg * Math.PI) / 180 : 0;
      if (angleRad !== 0) {
        const cx = gt.tightBounds.x + gt.tightBounds.w / 2;
        const cy = gt.tightBounds.y + gt.tightBounds.h / 2;
        ctx.translate(cx, cy);
        ctx.rotate(angleRad);
        ctx.translate(-cx, -cy);
      }

      const weight = gt.isBold ? 700 : 400;
      ctx.font = `${weight} ${gt.fontSize}px "Roboto Condensed", system-ui, sans-serif`;

      if (gt.writingMode === 'vertical-rl') {
        const cols = gt.sourceText.split('\n');
        const colStep = Math.max(gt.fontSize + 6, gt.tightBounds.w / Math.max(1, cols.length));
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        cols.forEach((colStr, colIdx) => {
          const chars = Array.from(colStr.trim());
          const cx = gt.tightBounds.x + gt.tightBounds.w - colStep * (colIdx + 0.5);
          const charStep = Math.min(
            gt.fontSize + 3,
            (gt.tightBounds.h - 4) / Math.max(1, chars.length)
          );
          const startY =
            gt.tightBounds.y + Math.max(0, (gt.tightBounds.h - charStep * chars.length) / 2);
          chars.forEach((ch, chIdx) => {
            const cy = startY + chIdx * charStep;
            if (gt.hasDropShadow || gt.strokeColor) {
              ctx.fillStyle = gt.strokeColor || 'rgba(0, 0, 0, 0.8)';
              ctx.fillText(ch, cx + 1.5, cy + 1.5);
            }
            ctx.fillStyle = gt.textColor;
            ctx.fillText(ch, cx, cy);
          });
        });
        ctx.restore();
        return;
      }

      if (gt.direction && 'direction' in ctx) {
        ctx.direction = gt.direction;
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';

      // Break original text into gt.lineCount lines inside gt.tightBounds
      const explicitLines = gt.sourceText.includes('\n') ? gt.sourceText.split('\n') : null;
      const lines: string[] = [];
      if (explicitLines) {
        lines.push(...explicitLines);
      } else {
        const words = gt.sourceText.split(' ');
        if (gt.lineCount <= 1 || words.length <= 1) {
          lines.push(gt.sourceText);
        } else {
          const perLine = Math.ceil(words.length / gt.lineCount);
          for (let i = 0; i < words.length; i += perLine) {
            lines.push(words.slice(i, i + perLine).join(' '));
          }
        }
      }

      const lh = gt.tightBounds.h / Math.max(1, lines.length);
      lines.forEach((lineStr, idx) => {
        const ly = gt.tightBounds.y + idx * lh;
        let lx = gt.tightBounds.x;
        if (gt.alignment === 'center') {
          const mw = ctx.measureText(lineStr).width;
          lx = gt.tightBounds.x + (gt.tightBounds.w - mw) / 2;
        } else if (gt.alignment === 'right') {
          const mw = ctx.measureText(lineStr).width;
          lx = gt.tightBounds.x + gt.tightBounds.w - mw;
        }

        if (gt.hasDropShadow) {
          ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
          const dx = gt.shadowOffsetPx?.dx ?? 3;
          const dy = gt.shadowOffsetPx?.dy ?? 3;
          ctx.fillText(lineStr, lx + dx, ly + dy);
        }
        if (gt.strokeColor) {
          ctx.strokeStyle = gt.strokeColor;
          ctx.lineWidth = 3;
          ctx.lineJoin = 'round';
          ctx.strokeText(lineStr, lx, ly);
        }
        ctx.fillStyle = gt.textColor;
        ctx.fillText(lineStr, lx, ly);
      });
      ctx.restore();
    };

    const pixelQualitySamples: PixelInpaintQualityResult[] = [];
    const wcagSamples: WcagBlockReadability[] = [];

    // 2. Render according to selected diagnostic layerMode
    for (let i = 0; i < scene.blocks.length; i++) {
      const gt = scene.blocks[i];
      const ev: BlockOverlayEvaluation | undefined = evaluation.blocks[i];
      if (!ev) continue;

      if (layerMode === 'original_source') {
        if (!loadedAssetImg) {
          drawOriginalBlockText(i, 1.0);
        }
        continue;
      }

      // First draw the original source text on the canvas (unless raster PNG already contains authentic glyphs)
      if (!loadedAssetImg) {
        drawOriginalBlockText(i, 1.0);
      }

      // Next, apply Visiglot's real pixel-exact Onion-Peel per-letter Inpainting inside `ev.inpaintBounds`
      const rx = Math.max(0, Math.min(w - 1, Math.round(ev.inpaintBounds.x)));
      const ry = Math.max(0, Math.min(h - 1, Math.round(ev.inpaintBounds.y)));
      const rw = Math.max(1, Math.min(w - rx, Math.round(ev.inpaintBounds.w)));
      const rh = Math.max(1, Math.min(h - ry, Math.round(ev.inpaintBounds.h)));

      if (rw > 2 && rh > 2) {
        try {
          const padPx = Math.round(4 * dpr);
          const sx = Math.max(0, Math.round(rx * dpr) - padPx);
          const sy = Math.max(0, Math.round(ry * dpr) - padPx);
          const sw = Math.max(1, Math.min(canvas.width - sx, Math.round(rw * dpr) + padPx * 2));
          const sh = Math.max(1, Math.min(canvas.height - sy, Math.round(rh * dpr) + padPx * 2));
          const boxLocalX = Math.max(0, Math.round(rx * dpr) - sx);
          const boxLocalY = Math.max(0, Math.round(ry * dpr) - sy);
          const boxLocalW = Math.max(1, Math.min(sw - boxLocalX, Math.round(rw * dpr)));
          const boxLocalH = Math.max(1, Math.min(sh - boxLocalY, Math.round(rh * dpr)));

          const imgData = ctx.getImageData(
            Math.round(rx * dpr),
            Math.round(ry * dpr),
            Math.max(1, Math.round(rw * dpr)),
            Math.max(1, Math.round(rh * dpr))
          );
          const pw = imgData.width;
          const ph = imgData.height;
          const patchRgba = inpaintGlyphStrokesRgba(
            imgData.data,
            pw,
            ph,
            parseHexRgba(gt.textColor),
            parseHexRgba(gt.bgColor)
          );

          if (layerMode === 'final_overlay') {
            const patchCanvas = document.createElement('canvas');
            patchCanvas.width = pw;
            patchCanvas.height = ph;
            const pctx = patchCanvas.getContext('2d');
            if (pctx) {
              const outData = pctx.createImageData(pw, ph);
              outData.data.set(patchRgba);
              pctx.putImageData(outData, 0, 0);
              ctx.drawImage(patchCanvas, 0, 0, pw, ph, rx, ry, rw, rh);
            }
          } else {
            ctx.save();
            ctx.fillStyle = gt.bgColor;
            ctx.globalAlpha = ev.ghostingBleedPct > 8 ? 0.84 : 0.98;
            ctx.fillRect(rx, ry, rw, rh);
            ctx.restore();
          }

          if (onPixelQualityComputedRef.current) {
            if (cleanFrameSnapshot && layerMode === 'final_overlay') {
              const afterFull = ctx.getImageData(sx, sy, sw, sh).data;
              const cleanCrop = new Uint8ClampedArray(sw * sh * 4);
              const fullW = cleanFrameSnapshot.width;
              const fullData = cleanFrameSnapshot.data;
              for (let yy = 0; yy < sh; yy++) {
                const srcRow = ((sy + yy) * fullW + sx) * 4;
                const dstRow = yy * sw * 4;
                cleanCrop.set(fullData.subarray(srcRow, srcRow + sw * 4), dstRow);
              }
              pixelQualitySamples.push(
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
            } else {
              const contextCrop = ctx.getImageData(sx, sy, sw, sh).data;
              const cleanEst = buildPerimeterCleanReferenceRgba(contextCrop, sw, sh, {
                x: boxLocalX,
                y: boxLocalY,
                w: boxLocalW,
                h: boxLocalH,
              });
              const mergedInp = new Uint8ClampedArray(contextCrop);
              for (let yy = 0; yy < Math.min(ph, boxLocalH); yy++) {
                for (let xx = 0; xx < Math.min(pw, boxLocalW); xx++) {
                  const sIdx = (yy * pw + xx) * 4;
                  const dIdx = ((boxLocalY + yy) * sw + (boxLocalX + xx)) * 4;
                  mergedInp[dIdx] = patchRgba[sIdx];
                  mergedInp[dIdx + 1] = patchRgba[sIdx + 1];
                  mergedInp[dIdx + 2] = patchRgba[sIdx + 2];
                  mergedInp[dIdx + 3] = patchRgba[sIdx + 3];
                }
              }
              pixelQualitySamples.push(
                computePixelInpaintingQuality(
                  cleanEst,
                  mergedInp,
                  sw,
                  sh,
                  {
                    x: boxLocalX,
                    y: boxLocalY,
                    w: boxLocalW,
                    h: boxLocalH,
                  },
                  'perimeter_estimate'
                )
              );
            }
          }
        } catch {
          ctx.save();
          ctx.fillStyle = gt.bgColor;
          ctx.globalAlpha = ev.ghostingBleedPct > 8 ? 0.84 : 0.98;
          ctx.fillRect(rx, ry, rw, rh);
          ctx.restore();
        }
      } else {
        ctx.save();
        ctx.fillStyle = gt.bgColor;
        const patchOpacity = ev.ghostingBleedPct > 8 ? 0.84 : 0.98;
        ctx.globalAlpha = patchOpacity;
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

          // Badge showing exact bleed-through percentage on block
          ctx.save();
          const badgeText = t('benchmarks.inspector.bleedBadge', {
            pct: ev.ghostingBleedPct,
            defaultValue: 'Bleed: {{pct}}%',
          });
          ctx.font = 'bold 10px monospace';
          const bw = ctx.measureText(badgeText).width + 10;
          const bx = ev.detectedTightBounds.x + ev.detectedTightBounds.w - bw;
          const by = Math.max(4, ev.detectedTightBounds.y - 16);
          ctx.fillStyle = ev.ghostingBleedPct > 6 ? '#dc2626' : '#d97706';
          ctx.beginPath();
          ctx.roundRect(bx, by, bw, 15, 4);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.fillText(badgeText, bx + 5, by + 11);
          ctx.restore();
        } else {
          // 0% Ghosting clean badge
          ctx.save();
          const badgeText = t('benchmarks.inspector.cleanBadge', {
            pct: ev.ghostingBleedPct,
            defaultValue: 'Clean ({{pct}}%)',
          });
          ctx.font = 'bold 10px monospace';
          const bw = ctx.measureText(badgeText).width + 10;
          const bx = ev.detectedTightBounds.x + ev.detectedTightBounds.w - bw;
          const by = Math.max(4, ev.detectedTightBounds.y - 16);
          ctx.fillStyle = '#059669';
          ctx.beginPath();
          ctx.roundRect(bx, by, bw, 15, 4);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.fillText(badgeText, bx + 5, by + 11);
          ctx.restore();
        }
        continue;
      }

      // Sample inpainted canvas background pixels inside solvedLayout.renderBox for WCAG 2.1 contrast audit
      if (onWcagContrastComputedRef.current) {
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

    if (onPixelQualityComputedRef.current) {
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
            cleanFrameSnapshot && layerMode === 'final_overlay'
              ? 'true_clean_bg'
              : 'perimeter_estimate',
        });
      }
    }

    if (onWcagContrastComputedRef.current) {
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
        octx.save();
        octx.scale(dpr, dpr);
        if (loadedAssetImg) {
          octx.drawImage(loadedAssetImg, 0, 0, w, h);
        } else if (cleanFrameSnapshot) {
          const tempClean = document.createElement('canvas');
          tempClean.width = canvas.width;
          tempClean.height = canvas.height;
          const tcCtx = tempClean.getContext('2d');
          if (tcCtx) {
            tcCtx.putImageData(cleanFrameSnapshot, 0, 0);
            octx.drawImage(tempClean, 0, 0, canvas.width, canvas.height, 0, 0, w, h);
          }
        } else {
          const grad = octx.createLinearGradient(0, 0, w, h);
          grad.addColorStop(0, scene.primaryBgHex);
          grad.addColorStop(1, scene.secondaryBgHex);
          octx.fillStyle = grad;
          octx.fillRect(0, 0, w, h);
        }

        // Draw original source text on origCanvas if procedural scene
        if (!loadedAssetImg) {
          for (let i = 0; i < scene.blocks.length; i++) {
            const gt = scene.blocks[i];
            octx.save();
            const angleRad = gt.rotationDeg ? (gt.rotationDeg * Math.PI) / 180 : 0;
            if (angleRad !== 0) {
              const cx = gt.tightBounds.x + gt.tightBounds.w / 2;
              const cy = gt.tightBounds.y + gt.tightBounds.h / 2;
              octx.translate(cx, cy);
              octx.rotate(angleRad);
              octx.translate(-cx, -cy);
            }
            const weight = gt.isBold ? 700 : 400;
            octx.font = `${weight} ${gt.fontSize}px "Roboto Condensed", system-ui, sans-serif`;
            if (gt.writingMode === 'vertical-rl') {
              const cols = gt.sourceText.split('\n');
              const colStep = Math.max(gt.fontSize + 6, gt.tightBounds.w / Math.max(1, cols.length));
              octx.textAlign = 'center';
              octx.textBaseline = 'top';
              cols.forEach((colStr, colIdx) => {
                const chars = Array.from(colStr.trim());
                const cx = gt.tightBounds.x + gt.tightBounds.w - colStep * (colIdx + 0.5);
                const charStep = Math.min(
                  gt.fontSize + 3,
                  (gt.tightBounds.h - 4) / Math.max(1, chars.length)
                );
                const startY =
                  gt.tightBounds.y + Math.max(0, (gt.tightBounds.h - charStep * chars.length) / 2);
                chars.forEach((ch, chIdx) => {
                  const cy = startY + chIdx * charStep;
                  if (gt.hasDropShadow || gt.strokeColor) {
                    octx.fillStyle = gt.strokeColor || 'rgba(0, 0, 0, 0.8)';
                    octx.fillText(ch, cx + 1.5, cy + 1.5);
                  }
                  octx.fillStyle = gt.textColor;
                  octx.fillText(ch, cx, cy);
                });
              });
            } else {
              if (gt.direction && 'direction' in octx) {
                octx.direction = gt.direction;
              }
              octx.textAlign = 'left';
              octx.textBaseline = 'top';
              const explicitLines = gt.sourceText.includes('\n') ? gt.sourceText.split('\n') : null;
              const lines: string[] = [];
              if (explicitLines) {
                lines.push(...explicitLines);
              } else {
                const words = gt.sourceText.split(' ');
                if (gt.lineCount <= 1 || words.length <= 1) {
                  lines.push(gt.sourceText);
                } else {
                  const perLine = Math.ceil(words.length / gt.lineCount);
                  for (let k = 0; k < words.length; k += perLine) {
                    lines.push(words.slice(k, k + perLine).join(' '));
                  }
                }
              }
              const lh = gt.tightBounds.h / Math.max(1, lines.length);
              lines.forEach((lineStr, idx) => {
                const ly = gt.tightBounds.y + idx * lh;
                let lx = gt.tightBounds.x;
                if (gt.alignment === 'center') {
                  lx = gt.tightBounds.x + (gt.tightBounds.w - octx.measureText(lineStr).width) / 2;
                } else if (gt.alignment === 'right') {
                  lx = gt.tightBounds.x + gt.tightBounds.w - octx.measureText(lineStr).width;
                }
                if (gt.hasDropShadow) {
                  octx.fillStyle = 'rgba(0, 0, 0, 0.85)';
                  octx.fillText(lineStr, lx + (gt.shadowOffsetPx?.dx ?? 3), ly + (gt.shadowOffsetPx?.dy ?? 3));
                }
                if (gt.strokeColor) {
                  octx.strokeStyle = gt.strokeColor;
                  octx.lineWidth = 3;
                  octx.lineJoin = 'round';
                  octx.strokeText(lineStr, lx, ly);
                }
                octx.fillStyle = gt.textColor;
                octx.fillText(lineStr, lx, ly);
              });
            }
            octx.restore();
          }
        }
        octx.restore();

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
          <div className="pointer-events-none absolute top-2.5 right-2.5 px-2 py-0.5 rounded bg-[var(--accent)]/90 text-white text-[10px] font-bold tracking-wide border border-white/20">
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
            <div className="w-7 h-7 rounded-full bg-[var(--accent)] border-2 border-white shadow-md flex items-center justify-center text-white text-[10px] font-bold select-none">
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
            className="pointer-events-none absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded bg-amber-950/90 text-amber-300 text-[10px] font-bold tracking-wide border border-amber-500/45 shadow-sm"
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
