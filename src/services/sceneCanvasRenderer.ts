import type { Rect } from '../types/index.ts';
import type { PixelInpaintQualityResult, VisualBenchmarkScene } from './benchmarkEngine';
import {
  buildPerimeterCleanReferenceRgba,
  computePixelInpaintingQuality,
} from './benchmarkAdvanced.ts';
import { inpaintGlyphStrokesRgba, parseHexRgba } from '../layoutSolver.ts';
import { stripDataUrlPrefix } from '../utils/imageClipboard.ts';

export interface RenderSceneOptions {
  offsetX?: number;
  offsetY?: number;
  noiseSeed?: number;
  realismLevel?: 'clean' | 'compressed_hud';
  /** Resolution / DPI scale factor (e.g. 0.75 for 720p tiny HUD, 1.0 native, 1.25 high-DPI) */
  scale?: number;
  /** Optional Gaussian blur filter radius in pixels for OCR degradation testing */
  blurPx?: number;
  /** When true, renders the clean HUD/container background WITHOUT drawing text glyphs (true inpainting ground truth) */
  omitTextBlocks?: boolean;
}

/**
 * Renders the clean original source scene (without overlays) onto an HTML5 Canvas
 * at exact 1:1 (or scaled DPI) pixel coordinates (`scene.width * scale` x `scene.height * scale`)
 * and returns the base64-encoded PNG payload (without `data:image/png;base64,` prefix).
 *
 * When `realismLevel === 'compressed_hud'`, adds real-world game capture / screentone
 * grain, 8x8 macroblock luminance variance, translucent HUD scanlines, and slight haloing
 * around strokes so OCR robustness against lossy frames is genuinely stress-tested.
 */
export function renderSceneSourceToCanvas(
  canvas: HTMLCanvasElement,
  scene: VisualBenchmarkScene,
  options?: RenderSceneOptions
): void {
  const scale = Math.max(0.5, Math.min(2.0, options?.scale ?? 1));
  const scaledW = Math.max(16, Math.round(scene.width * scale));
  const scaledH = Math.max(16, Math.round(scene.height * scale));
  canvas.width = scaledW;
  canvas.height = scaledH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = scene.width;
  const h = scene.height;
  const isCompressedHud = options?.realismLevel === 'compressed_hud';
  ctx.clearRect(0, 0, scaledW, scaledH);

  ctx.save();
  if (scale !== 1) {
    ctx.scale(scale, scale);
  }

  const offsetX = options?.offsetX ?? 0;
  const offsetY = options?.offsetY ?? 0;
  ctx.save();
  if (offsetX !== 0 || offsetY !== 0) {
    ctx.translate(offsetX, offsetY);
  }

  // 1. Draw scene background
  if (scene.backgroundKind === 'dark_ui_cards') {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(1, '#090d16');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  } else if (scene.backgroundKind === '3d_game_banner') {
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.38, 20, w * 0.5, h * 0.5, w * 0.65);
    grad.addColorStop(0, '#422006');
    grad.addColorStop(0.55, '#1c1917');
    grad.addColorStop(1, '#09090b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  } else if (scene.backgroundKind === 'manga_screentone') {
    ctx.fillStyle = '#f4f4f0';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d4d4cc';
    for (let y = 8; y < h; y += 10) {
      for (let x = 8; x < w; x += 10) {
        ctx.beginPath();
        ctx.arc(x, y, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (scene.backgroundKind === 'rpg_tooltip') {
    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 16, w - 48, h - 32);
  } else if (scene.backgroundKind === 'two_column_doc') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w / 2, 76);
    ctx.lineTo(w / 2, h - 24);
    ctx.stroke();
  } else if (scene.backgroundKind === 'code_editor') {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, 34, h);
  } else if (scene.backgroundKind === 'visual_novel_hud') {
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    skyGrad.addColorStop(0, '#1e1b4b');
    skyGrad.addColorStop(0.6, '#311042');
    skyGrad.addColorStop(1, '#090a0f');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);
  } else {
    const lowGrad = ctx.createLinearGradient(0, 0, w, h);
    lowGrad.addColorStop(0, '#334155');
    lowGrad.addColorStop(0.5, '#475569');
    lowGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = lowGrad;
    ctx.fillRect(0, 0, w, h);
  }

  // Optional 3D backdrop light streaks / HUD scanline texture under text in compressed_hud mode
  if (isCompressedHud) {
    ctx.save();
    ctx.strokeStyle =
      scene.backgroundKind === 'manga_screentone' || scene.backgroundKind === 'two_column_doc'
        ? 'rgba(15, 23, 42, 0.045)'
        : 'rgba(148, 163, 184, 0.07)';
    ctx.lineWidth = 1;
    for (let y = 0; y < h; y += 6) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    // Simulated 8x8 macroblock compression tiles behind UI elements
    let tileSeed = (options?.noiseSeed ?? 13) * 7919 + 104729;
    for (let by = 0; by < h; by += 16) {
      for (let bx = 0; bx < w; bx += 16) {
        tileSeed = (tileSeed * 1664525 + 1013904223) >>> 0;
        const alpha = ((tileSeed % 100) / 100) * 0.045;
        ctx.fillStyle =
          (tileSeed & 1) === 0
            ? `rgba(255,255,255,${alpha.toFixed(3)})`
            : `rgba(0,0,0,${alpha.toFixed(3)})`;
        ctx.fillRect(bx, by, 16, 16);
      }
    }
    ctx.restore();
  }

  // 2. Empty-frame procedural zero-text chrome (bars, radar, icons, empty bubbles — 0 glyphs!)
  if (scene.isEmptyFrame && scene.blocks.length === 0) {
    drawEmptyFrameProceduralChrome(ctx, scene, w, h);
  }

  // Optional frosted translucent HUD panel for scale_stress scenes
  if (scene.sceneOrigin === 'scale_stress' && scene.backgroundKind === 'rpg_tooltip') {
    ctx.save();
    ctx.fillStyle = 'rgba(19, 26, 41, 0.94)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(228, 66, 286, 146, 8);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  } else if (scene.sceneOrigin === 'scale_stress' && scene.backgroundKind === 'low_contrast_noisy') {
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.56)';
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(18, 248, 348, 102, 8);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  if (options?.blurPx && options.blurPx > 0 && 'filter' in ctx) {
    ctx.filter = `blur(${options.blurPx}px)`;
  }

  // 3. Draw UI containers & original ground-truth text blocks
  for (const gt of scene.blocks) {
    ctx.save();
    if (gt.direction && 'direction' in ctx) {
      ctx.direction = gt.direction;
    }

    // Draw container background
    if (gt.blockKind === 'single_line_widget') {
      if (scene.sceneOrigin === 'scale_stress') {
        ctx.fillStyle = scene.backgroundKind === 'low_contrast_noisy'
          ? 'rgba(25, 35, 52, 0.42)'
          : 'rgba(19, 26, 41, 0.78)';
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      } else {
        ctx.fillStyle = isCompressedHud ? 'rgba(15, 23, 42, 0.72)' : gt.bgColor;
        ctx.strokeStyle = '#475569';
      }
      ctx.lineWidth = scene.sceneOrigin === 'scale_stress' ? 1 : 1.5;
      ctx.beginPath();
      ctx.roundRect(gt.safeBounds.x, gt.safeBounds.y, gt.safeBounds.w, gt.safeBounds.h, 6);
      ctx.fill();
      ctx.stroke();
    } else if (scene.backgroundKind === 'manga_screentone') {
      const isDarkNarration =
        gt.bgColor.toLowerCase() === '#18181b' ||
        gt.id.includes('narration') ||
        gt.id.includes('narrator');
      ctx.fillStyle = isDarkNarration ? gt.bgColor : isCompressedHud ? '#f7f7f2' : '#ffffff';
      ctx.strokeStyle = isDarkNarration ? '#fbbf24' : '#18181b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(gt.safeBounds.x, gt.safeBounds.y, gt.safeBounds.w, gt.safeBounds.h, isDarkNarration ? 6 : 16);
      ctx.fill();
      ctx.stroke();
    } else if (scene.backgroundKind === 'visual_novel_hud') {
      ctx.fillStyle = isCompressedHud ? 'rgba(9, 13, 22, 0.74)' : 'rgba(9, 13, 22, 0.88)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(gt.safeBounds.x, gt.safeBounds.y, gt.safeBounds.w, gt.safeBounds.h, 6);
      ctx.fill();
      ctx.stroke();
    }

    if (!options?.omitTextBlocks) {
      drawSceneBlockText(ctx, gt, {
        preset: 'scene_source',
        isCompressedHud,
      });
    }

    ctx.restore();
  }

  ctx.restore();
  if ('filter' in ctx) {
    ctx.filter = 'none';
  }

  const noiseSeed = options?.noiseSeed ?? (isCompressedHud ? 42 : 0);
  if (noiseSeed > 0 || isCompressedHud) {
    ctx.save();
    let seed = (noiseSeed || 42) * 9301 + 49297;
    const count = isCompressedHud ? 260 : 42;
    for (let i = 0; i < count; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const nx = seed % Math.max(1, w);
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const ny = seed % Math.max(1, h);
      ctx.fillStyle =
        isCompressedHud && (i & 1) === 0
          ? 'rgba(15, 23, 42, 0.06)'
          : isCompressedHud
            ? 'rgba(255, 255, 255, 0.055)'
            : 'rgba(255, 255, 255, 0.03)';
      ctx.fillRect(nx, ny, isCompressedHud ? 3 : 2, isCompressedHud ? 2 : 2);
    }
    ctx.restore();
  }

  ctx.restore();
}

export function drawEmptyFrameProceduralChrome(
  ctx: CanvasRenderingContext2D,
  scene: Pick<VisualBenchmarkScene, 'backgroundKind'>,
  w: number,
  h: number
): void {
  ctx.save();
  if (scene.backgroundKind === 'manga_screentone') {
    // Panel borders & radial speedlines with zero text
    ctx.strokeStyle = '#18181b';
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 20, w - 48, h - 40);
    ctx.strokeRect(36, 32, 330, 356);
    ctx.strokeRect(384, 32, 340, 172);
    ctx.strokeRect(384, 218, 340, 170);

    // Action speedlines inside lower-right panel (no glyphs)
    ctx.strokeStyle = 'rgba(24, 24, 27, 0.35)';
    ctx.lineWidth = 1.4;
    const cx = 554;
    const cy = 304;
    for (let a = 0; a < 28; a++) {
      const ang = (a / 28) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * 48, cy + Math.sin(ang) * 32);
      ctx.lineTo(cx + Math.cos(ang) * 155, cy + Math.sin(ang) * 78);
      ctx.stroke();
    }

    // Two empty speech bubbles (pure shapes, 0 letters)
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#18181b';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(190, 128, 118, 56, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(548, 116, 124, 48, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    // Decorative 3D Game HUD chrome (Radar, HP/MP bars, empty skill icon frames, 0 letters)
    // Circular radar minimap top-right
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(672, 74, 48, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(672, 74, 28, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(672, 58);
    ctx.lineTo(681, 80);
    ctx.lineTo(672, 75);
    ctx.lineTo(663, 80);
    ctx.closePath();
    ctx.fill();

    // Portrait hexagon + HP / MP bars top-left (zero numbers/labels)
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(36, 32, 62, 62, 10);
    ctx.fill();
    ctx.stroke();

    // HP bar
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(112, 42, 236, 16);
    ctx.fillStyle = '#10b981';
    ctx.fillRect(114, 44, 184, 12);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(112, 42, 236, 16);

    // MP bar
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(112, 68, 198, 12);
    ctx.fillStyle = '#3b82f6';
    ctx.fillRect(114, 70, 142, 8);
    ctx.strokeRect(112, 68, 198, 12);

    // Bottom 5 empty weapon/skill frames with geometric icons
    for (let slot = 0; slot < 5; slot++) {
      const sx = 228 + slot * 64;
      const sy = 340;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.strokeStyle = slot === 1 ? '#f59e0b' : '#475569';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(sx, sy, 52, 52, 8);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (slot % 2 === 0) {
        ctx.moveTo(sx + 16, sy + 36);
        ctx.lineTo(sx + 36, sy + 16);
      } else {
        ctx.arc(sx + 26, sy + 26, 11, 0, Math.PI * 2);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}

const loadedSceneImageCache = new Map<string, HTMLImageElement>();

async function loadSceneAssetImage(url: string): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return null;
  const cached = loadedSceneImageCache.get(url);
  if (cached && cached.complete && cached.naturalWidth > 0) return cached;

  return await new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      loadedSceneImageCache.set(url, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export function renderSceneSourceToBase64Png(
  scene: VisualBenchmarkScene,
  options?: RenderSceneOptions
): string {
  if (typeof document === 'undefined') {
    throw new Error('renderSceneSourceToBase64Png requires a browser DOM environment');
  }
  const canvas = document.createElement('canvas');
  renderSceneSourceToCanvas(canvas, scene, options);
  const dataUrl = canvas.toDataURL('image/png');
  return stripDataUrlPrefix(dataUrl);
}

/**
 * Renders 1 of 8 HUD Churn sequence frames: text stays 100% static while animated chrome
 * (pulsing radar ring, scanline sweep, corner cursor flash, and sensor grain) changes across frames.
 */
export function renderHudChurnFrameToBase64Png(
  scene: VisualBenchmarkScene,
  frameIndex: number,
  options?: RenderSceneOptions
): string {
  if (typeof document === 'undefined') {
    throw new Error('renderHudChurnFrameToBase64Png requires a browser DOM environment');
  }
  const canvas = document.createElement('canvas');
  renderSceneSourceToCanvas(canvas, scene, {
    ...options,
    noiseSeed: (options?.noiseSeed ?? 11) + frameIndex * 17,
  });

  const ctx = canvas.getContext('2d');
  if (ctx) {
    const w = canvas.width;
    const h = canvas.height;
    ctx.save();

    // Moving faint scanline glow behind HUD margins
    const bandY = ((frameIndex * 49) % Math.max(40, h - 30)) + 10;
    const bandGrad = ctx.createLinearGradient(0, bandY - 8, 0, bandY + 8);
    bandGrad.addColorStop(0, 'rgba(56, 189, 248, 0)');
    bandGrad.addColorStop(0.5, 'rgba(56, 189, 248, 0.09)');
    bandGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = bandGrad;
    ctx.fillRect(0, bandY - 8, w, 16);

    // Animated rotating reticle emblem in top-right corner outside main text blocks
    const rx = w - 44;
    const ry = 42;
    const pulseR = 14 + (frameIndex % 4) * 2.5;
    const ang = (frameIndex / 8) * Math.PI * 2;
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(rx, ry, pulseR, ang, ang + Math.PI * 1.35);
    ctx.stroke();

    // Blinking non-text indicator bar in bottom-left margin on even frames
    if (frameIndex % 2 === 0) {
      ctx.fillStyle = 'rgba(245, 158, 11, 0.72)';
      ctx.fillRect(14, h - 18, 18, 4);
    }

    ctx.restore();
  }

  const dataUrl = canvas.toDataURL('image/png');
  return stripDataUrlPrefix(dataUrl);
}

export async function renderSceneSourceToCanvasAsync(
  canvas: HTMLCanvasElement,
  scene: VisualBenchmarkScene,
  options?: RenderSceneOptions
): Promise<void> {
  if (scene.assetUrl && typeof document !== 'undefined') {
    const img = await loadSceneAssetImage(scene.assetUrl);
    if (img) {
      const scale = Math.max(0.5, Math.min(2.0, options?.scale ?? 1));
      const scaledW = Math.max(16, Math.round(scene.width * scale));
      const scaledH = Math.max(16, Math.round(scene.height * scale));
      canvas.width = scaledW;
      canvas.height = scaledH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, scaledW, scaledH);
        ctx.save();
        if (scale !== 1) ctx.scale(scale, scale);
        const offsetX = options?.offsetX ?? 0;
        const offsetY = options?.offsetY ?? 0;
        if (offsetX !== 0 || offsetY !== 0) ctx.translate(offsetX, offsetY);
        ctx.drawImage(img, 0, 0, scene.width, scene.height);

        if (options?.realismLevel === 'compressed_hud') {
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
          ctx.lineWidth = 1;
          for (let y = 0; y < scene.height; y += 6) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(scene.width, y);
            ctx.stroke();
          }
        }
        ctx.restore();
        return;
      }
    }
  }
  renderSceneSourceToCanvas(canvas, scene, options);
}

export async function renderSceneSourceToBase64PngAsync(
  scene: VisualBenchmarkScene,
  options?: RenderSceneOptions
): Promise<string> {
  if (typeof document === 'undefined') {
    throw new Error('renderSceneSourceToBase64PngAsync requires a browser DOM environment');
  }
  const canvas = document.createElement('canvas');
  await renderSceneSourceToCanvasAsync(canvas, scene, options);
  const dataUrl = canvas.toDataURL('image/png');
  return stripDataUrlPrefix(dataUrl);
}

/**
 * Renders a cropped sub-region of a scene (used by 2-stage Hybrid PP-DocLayout -> Recognizer evaluation)
 * with optional padding so text recognizers have clean margins around each bubble/widget crop.
 */
export function renderSceneCropToBase64Png(
  scene: VisualBenchmarkScene,
  cropRect: { x: number; y: number; w: number; h: number },
  options?: RenderSceneOptions & { padPx?: number }
): string {
  if (typeof document === 'undefined') {
    throw new Error('renderSceneCropToBase64Png requires a browser DOM environment');
  }
  const fullCanvas = document.createElement('canvas');
  renderSceneSourceToCanvas(fullCanvas, scene, { ...options, scale: 1 });

  const pad = options?.padPx ?? 8;
  const sx = Math.max(0, Math.floor(cropRect.x - pad));
  const sy = Math.max(0, Math.floor(cropRect.y - pad));
  const sw = Math.max(12, Math.min(fullCanvas.width - sx, Math.ceil(cropRect.w + pad * 2)));
  const sh = Math.max(12, Math.min(fullCanvas.height - sy, Math.ceil(cropRect.h + pad * 2)));

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = sw;
  cropCanvas.height = sh;
  const cctx = cropCanvas.getContext('2d');
  if (cctx) {
    cctx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  }
  const dataUrl = cropCanvas.toDataURL('image/png');
  return stripDataUrlPrefix(dataUrl);
}

/**
 * Crops a rectangular sub-region directly from an already-rendered source HTMLCanvasElement
 * and returns a base64-encoded PNG (used by live 2-Stage Hybrid OCR detector -> recognizer).
 */
export function cropRectFromCanvasToBase64Png(
  sourceCanvas: HTMLCanvasElement,
  cropRect: { x: number; y: number; w: number; h: number },
  padPx = 8
): string {
  if (typeof document === 'undefined') {
    throw new Error('cropRectFromCanvasToBase64Png requires a browser DOM environment');
  }
  const sx = Math.max(0, Math.floor(cropRect.x - padPx));
  const sy = Math.max(0, Math.floor(cropRect.y - padPx));
  const sw = Math.max(12, Math.min(sourceCanvas.width - sx, Math.ceil(cropRect.w + padPx * 2)));
  const sh = Math.max(12, Math.min(sourceCanvas.height - sy, Math.ceil(cropRect.h + padPx * 2)));

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = sw;
  cropCanvas.height = sh;
  const cctx = cropCanvas.getContext('2d');
  if (cctx) {
    cctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  }
  const dataUrl = cropCanvas.toDataURL('image/png');
  return stripDataUrlPrefix(dataUrl);
}

/**
 * Decodes any user-supplied PNG, JPEG, or WebP screenshot Blob/File onto an HTML5 Canvas,
 * converting it to clean 1:1 base64 PNG for direct `api.ocrImageStructured` evaluation.
 */
export async function readImageBlobToBase64Png(file: Blob): Promise<{
  base64Png: string;
  previewDataUrl: string;
  width: number;
  height: number;
}> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new Error('readImageBlobToBase64Png requires a browser DOM environment');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Nie udało się odczytać pliku obrazu'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Nieprawidłowy lub uszkodzony obraz PNG/JPEG/WebP'));
    el.src = rawDataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, img.naturalWidth || img.width);
  canvas.height = Math.max(1, img.naturalHeight || img.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Brak kontekstu 2D Canvas');
  ctx.drawImage(img, 0, 0);

  const previewDataUrl = canvas.toDataURL('image/png');
  const base64Png = stripDataUrlPrefix(previewDataUrl);

  return {
    base64Png,
    previewDataUrl,
    width: canvas.width,
    height: canvas.height,
  };
}

/**
 * Renders a scene at a specific degradation sweep stage (scale, blur, compressed HUD chrome,
 * and optional lossy JPEG Q-factor roundtrip) and returns base64-encoded PNG for OCR testing.
 */
export async function renderSceneDegradationStageToBase64Png(
  scene: VisualBenchmarkScene,
  stage: {
    scale: number;
    realismLevel: 'clean' | 'compressed_hud';
    blurPx?: number;
    jpegQuality?: number;
  }
): Promise<string> {
  if (typeof document === 'undefined') {
    throw new Error('renderSceneDegradationStageToBase64Png requires a browser DOM environment');
  }
  const canvas = document.createElement('canvas');
  await renderSceneSourceToCanvasAsync(canvas, scene, {
    scale: stage.scale,
    realismLevel: stage.realismLevel,
    blurPx: stage.blurPx,
  });

  if (stage.jpegQuality && stage.jpegQuality > 0 && stage.jpegQuality < 1 && typeof Image !== 'undefined') {
    const jpegDataUrl = canvas.toDataURL('image/jpeg', stage.jpegQuality);
    const decoded = await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = jpegDataUrl;
    });
    if (decoded) {
      const roundtrip = document.createElement('canvas');
      roundtrip.width = canvas.width;
      roundtrip.height = canvas.height;
      const rctx = roundtrip.getContext('2d');
      if (rctx) {
        rctx.drawImage(decoded, 0, 0, roundtrip.width, roundtrip.height);
        const pngUrl = roundtrip.toDataURL('image/png');
        return stripDataUrlPrefix(pngUrl);
      }
    }
  }

  const dataUrl = canvas.toDataURL('image/png');
  return stripDataUrlPrefix(dataUrl);
}

/**
 * Renders the text-free HUD background (HUD OFF ground truth) for true pixel-level inpainting comparison.
 */
export function renderSceneCleanBackgroundToCanvas(
  canvas: HTMLCanvasElement,
  scene: VisualBenchmarkScene,
  options?: Omit<RenderSceneOptions, 'omitTextBlocks'>
): void {
  renderSceneSourceToCanvas(canvas, scene, {
    ...options,
    omitTextBlocks: true,
  });
}

export type SceneBlockTextPreset = 'scene_source' | 'inspector';

export interface DrawSceneBlockTextOptions {
  preset?: SceneBlockTextPreset;
  isCompressedHud?: boolean;
  alpha?: number;
}

/**
 * Draws a scene block's original source glyphs (supporting rotation, vertical-rl columns,
 * alignment, drop-shadow, and stroke halo) onto a 2D canvas context.
 */
export function drawSceneBlockText(
  ctx: CanvasRenderingContext2D,
  gt: VisualBenchmarkScene['blocks'][number],
  options?: DrawSceneBlockTextOptions
): void {
  const preset = options?.preset ?? 'scene_source';
  const isCompressedHud = options?.isCompressedHud ?? false;

  ctx.save();
  if (typeof options?.alpha === 'number') {
    ctx.globalAlpha = options.alpha;
  }

  const angleRad = gt.rotationDeg ? (gt.rotationDeg * Math.PI) / 180 : 0;
  if (angleRad !== 0) {
    const cx = gt.tightBounds.x + gt.tightBounds.w / 2;
    const cy = gt.tightBounds.y + gt.tightBounds.h / 2;
    ctx.translate(cx, cy);
    ctx.rotate(angleRad);
    ctx.translate(-cx, -cy);
  }

  const weight = preset === 'inspector' ? (gt.isBold ? '700' : '400') : gt.isBold ? '700' : '500';
  ctx.font =
    preset === 'inspector'
      ? `${weight} ${gt.fontSize}px "Roboto Condensed", system-ui, sans-serif`
      : `${weight} ${gt.fontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;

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
      const totalColH = charStep * chars.length;
      const startY = gt.tightBounds.y + Math.max(0, (gt.tightBounds.h - totalColH) / 2);
      chars.forEach((ch, chIdx) => {
        const cy = startY + chIdx * charStep;
        if (gt.hasDropShadow || gt.strokeColor) {
          ctx.fillStyle =
            gt.strokeColor || (preset === 'inspector' ? 'rgba(0, 0, 0, 0.8)' : 'rgba(9, 11, 16, 0.72)');
          ctx.fillText(ch, cx + 1.5, cy + 1.5);
        }
        ctx.fillStyle = gt.textColor;
        ctx.fillText(ch, cx, cy);
      });
    });
    ctx.restore();
    return;
  }

  if (preset === 'inspector') {
    if (gt.direction && 'direction' in ctx) {
      ctx.direction = gt.direction;
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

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
        lx = gt.tightBounds.x + (gt.tightBounds.w - ctx.measureText(lineStr).width) / 2;
      } else if (gt.alignment === 'right') {
        lx = gt.tightBounds.x + gt.tightBounds.w - ctx.measureText(lineStr).width;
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
    return;
  }

  ctx.textBaseline = 'middle';
  const align = gt.alignment || 'left';
  ctx.textAlign = align;
  const tx =
    align === 'center'
      ? gt.tightBounds.x + gt.tightBounds.w / 2
      : align === 'right'
        ? gt.tightBounds.x + gt.tightBounds.w
        : gt.tightBounds.x;

  const lines = gt.sourceText.split('\n');
  const lineHeight = gt.tightBounds.h / Math.max(1, lines.length);

  lines.forEach((ln, idx) => {
    const ly = gt.tightBounds.y + lineHeight * (idx + 0.5);
    if (gt.hasDropShadow || isCompressedHud) {
      const dx = gt.shadowOffsetPx?.dx ?? (isCompressedHud ? 1.5 : 2);
      const dy = gt.shadowOffsetPx?.dy ?? (isCompressedHud ? 1.5 : 2);
      ctx.fillStyle = gt.strokeColor || 'rgba(9, 11, 16, 0.65)';
      ctx.fillText(ln, tx + dx, ly + dy);
    }
    if (gt.strokeColor) {
      ctx.strokeStyle = gt.strokeColor;
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.strokeText(ln, tx, ly);
    }
    ctx.fillStyle = gt.textColor;
    ctx.fillText(ln, tx, ly);
  });
  ctx.restore();
}

export interface BlockPixelInpaintAuditParams {
  ctx: CanvasRenderingContext2D;
  canvasWidth: number;
  canvasHeight: number;
  logicalWidth: number;
  logicalHeight: number;
  dpr?: number;
  inpaintBounds: Rect;
  textColor: string;
  bgColor: string;
  layerMode?: 'final_overlay' | 'flat_fill';
  flatFillAlpha?: number;
  cleanReference?: { width: number; data: Uint8ClampedArray } | null;
  computeAudit?: boolean;
}

/**
 * Applies pixel-exact per-letter glyph inpainting (or flat fill fallback) inside `inpaintBounds`
 * and optionally computes a pixel-level PSNR/SSIM/perimeter delta audit sample.
 */
export function applyAndAuditBlockPixelInpaint(
  params: BlockPixelInpaintAuditParams
): PixelInpaintQualityResult | null {
  const {
    ctx,
    canvasWidth,
    canvasHeight,
    logicalWidth,
    logicalHeight,
    dpr = 1,
    inpaintBounds,
    textColor,
    bgColor,
    layerMode = 'final_overlay',
    flatFillAlpha = 0.98,
    cleanReference = null,
    computeAudit = true,
  } = params;

  const rx = Math.max(0, Math.min(logicalWidth - 1, Math.round(inpaintBounds.x)));
  const ry = Math.max(0, Math.min(logicalHeight - 1, Math.round(inpaintBounds.y)));
  const rw = Math.max(1, Math.min(logicalWidth - rx, Math.round(inpaintBounds.w)));
  const rh = Math.max(1, Math.min(logicalHeight - ry, Math.round(inpaintBounds.h)));

  if (rw <= 2 || rh <= 2) {
    return null;
  }

  const padPx = Math.round(4 * dpr);
  const sx = Math.max(0, Math.round(rx * dpr) - padPx);
  const sy = Math.max(0, Math.round(ry * dpr) - padPx);
  const sw = Math.max(1, Math.min(canvasWidth - sx, Math.round(rw * dpr) + padPx * 2));
  const sh = Math.max(1, Math.min(canvasHeight - sy, Math.round(rh * dpr) + padPx * 2));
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
    parseHexRgba(textColor, [0, 0, 0, 255]),
    parseHexRgba(bgColor, [0, 0, 0, 255])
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
    ctx.fillStyle = bgColor;
    ctx.globalAlpha = flatFillAlpha;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.restore();
  }

  if (!computeAudit) {
    return null;
  }

  if (cleanReference && layerMode === 'final_overlay') {
    const afterFull = ctx.getImageData(sx, sy, sw, sh).data;
    const cleanCrop = new Uint8ClampedArray(sw * sh * 4);
    const fullW = cleanReference.width;
    const fullData = cleanReference.data;
    for (let yy = 0; yy < sh; yy++) {
      const srcRow = ((sy + yy) * fullW + sx) * 4;
      const dstRow = yy * sw * 4;
      cleanCrop.set(fullData.subarray(srcRow, srcRow + sw * 4), dstRow);
    }
    return computePixelInpaintingQuality(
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
    );
  }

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
  return computePixelInpaintingQuality(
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
  );
}


