import type { VisualBenchmarkScene } from './benchmarkEngine';

export interface RenderSceneOptions {
  offsetX?: number;
  offsetY?: number;
  noiseSeed?: number;
}

/**
 * Renders the clean original source scene (without overlays) onto an HTML5 Canvas
 * at exact 1:1 pixel coordinates (`scene.width` x `scene.height`) and returns
 * the base64-encoded PNG payload (without `data:image/png;base64,` prefix).
 *
 * Used both by the live in-app OCR Benchmark Runner (sending real PNGs to
 * `api.ocrImageStructured` in Rust Tauri) and by automated verification scripts.
 */
export function renderSceneSourceToCanvas(
  canvas: HTMLCanvasElement,
  scene: VisualBenchmarkScene,
  options?: RenderSceneOptions
): void {
  canvas.width = scene.width;
  canvas.height = scene.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = scene.width;
  const h = scene.height;
  ctx.clearRect(0, 0, w, h);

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

  // 2. Draw UI containers & original ground-truth text blocks
  for (const gt of scene.blocks) {
    ctx.save();

    // Draw container background
    if (gt.blockKind === 'single_line_widget') {
      ctx.fillStyle = gt.bgColor;
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(gt.safeBounds.x, gt.safeBounds.y, gt.safeBounds.w, gt.safeBounds.h, 6);
      ctx.fill();
      ctx.stroke();
    } else if (scene.backgroundKind === 'manga_screentone') {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(gt.safeBounds.x, gt.safeBounds.y, gt.safeBounds.w, gt.safeBounds.h, 16);
      ctx.fill();
      ctx.stroke();
    } else if (scene.backgroundKind === 'visual_novel_hud') {
      ctx.fillStyle = 'rgba(9, 13, 22, 0.88)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(gt.safeBounds.x, gt.safeBounds.y, gt.safeBounds.w, gt.safeBounds.h, 6);
      ctx.fill();
      ctx.stroke();
    }

    // Draw original source text inside tightBounds
    const fontWeight = gt.isBold ? '700' : '500';
    ctx.font = `${fontWeight} ${gt.fontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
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
      if (gt.hasDropShadow) {
        const dx = gt.shadowOffsetPx?.dx ?? 2;
        const dy = gt.shadowOffsetPx?.dy ?? 2;
        ctx.fillStyle = gt.strokeColor || '#090b10';
        ctx.fillText(ln, tx + dx, ly + dy);
      }
      ctx.fillStyle = gt.textColor;
      ctx.fillText(ln, tx, ly);
    });

    ctx.restore();
  }

  ctx.restore();

  const noiseSeed = options?.noiseSeed ?? 0;
  if (noiseSeed > 0) {
    ctx.save();
    let seed = noiseSeed * 9301 + 49297;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
    for (let i = 0; i < 42; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const nx = seed % Math.max(1, w);
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const ny = seed % Math.max(1, h);
      ctx.fillRect(nx, ny, 2, 2);
    }
    ctx.restore();
  }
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
  const commaIdx = dataUrl.indexOf(',');
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
}
