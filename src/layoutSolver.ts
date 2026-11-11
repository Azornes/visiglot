import type { DetectedLine, Rect } from './types/index.ts';

export interface SolvedLayout {
  renderBox: Rect;
  maxAllowedW: number;
  lines: string[];
  fontSizePx: number;
  lineHeightPx: number;
  fontStretchPct: number;
  letterSpacingEm: number;
}

interface TextMeasureContext {
  font: string;
  measureText(text: string): TextMetrics;
}

const measureCtx: TextMeasureContext = (() => {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(1, 1);
    return canvas.getContext('2d') as unknown as TextMeasureContext;
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    return canvas.getContext('2d') as unknown as TextMeasureContext;
  }
  let currentFontSize = 14;
  return {
    get font() {
      return `${currentFontSize}px sans-serif`;
    },
    set font(val: string) {
      const m = val.match(/(\d+(?:\.\d+)?)px/);
      if (m) currentFontSize = parseFloat(m[1]);
    },
    measureText(text: string): TextMetrics {
      return {
        width: text.length * currentFontSize * 0.52,
        fontBoundingBoxAscent: currentFontSize * 0.82,
        actualBoundingBoxAscent: currentFontSize * 0.72,
      } as unknown as TextMetrics;
    },
  };
})();

export function measureWidth(
  text: string,
  fontSizePx: number,
  isBold: boolean,
  fontStretchPct: number,
  letterSpacingEm: number
): number {
  if (!text) return 0;
  const weight = isBold ? 600 : 400;
  // Standard CSS font shorthand for Canvas2D (must not contain percentage font-stretch)
  measureCtx.font = `${weight} ${fontSizePx}px "Roboto Condensed", "Bahnschrift", "Segoe UI Variable Text", "Arial Narrow", -apple-system, sans-serif`;
  const rawW = measureCtx.measureText(text).width;
  const stretchFactor = fontStretchPct / 100;
  const trackingW = Math.max(0, text.length - 1) * (letterSpacingEm * fontSizePx);
  return rawW * stretchFactor + trackingW;
}

/**
 * Returns exactly how many pixels to lift (`top - topTrimOffsetPx`) for this font size,
 * WITHOUT recalculating or modifying the font size itself!
 */
export function getTopTrimOffsetPx(fontSizePx: number, isBold: boolean): number {
  const weight = isBold ? 600 : 400;
  measureCtx.font = `${weight} ${fontSizePx}px "Roboto Condensed", "Bahnschrift", "Segoe UI Variable Text", "Arial Narrow", -apple-system, sans-serif`;
  const m = measureCtx.measureText('H');
  const fontAscent = m.fontBoundingBoxAscent ?? fontSizePx * 0.82;
  const capAscent = m.actualBoundingBoxAscent ?? fontSizePx * 0.72;
  return Math.max(0, Math.round(fontAscent - capAscent));
}

export function breakLinesBalanced(
  words: string[],
  maxWidth: number,
  fontSizePx: number,
  isBold: boolean,
  fontStretchPct: number,
  letterSpacingEm: number
): { lines: string[]; maxLineWidth: number } {
  const n = words.length;
  if (n === 0) return { lines: [], maxLineWidth: 0 };

  const spaceW = measureWidth(' ', fontSizePx, isBold, fontStretchPct, letterSpacingEm);
  const wordWidths = words.map((w) =>
    measureWidth(w, fontSizePx, isBold, fontStretchPct, letterSpacingEm)
  );

  const dp = new Float64Array(n + 1).fill(Infinity);
  const nextBreak = new Int32Array(n + 1).fill(n);
  dp[n] = 0;

  for (let i = n - 1; i >= 0; i--) {
    let lineW = 0;
    for (let j = i; j < n; j++) {
      lineW += wordWidths[j] + (j > i ? spaceW : 0);
      if (lineW > maxWidth && j > i) break;

      const isLastLine = j === n - 1;
      const slack = Math.max(0, maxWidth - lineW);
      const badness =
        isLastLine && n > 4
          ? Math.pow(slack * 0.2, 2)
          : Math.pow(slack, 2) + (lineW > maxWidth ? 1e9 : 0);

      const cost = badness + dp[j + 1];
      if (cost < dp[i]) {
        dp[i] = cost;
        nextBreak[i] = j + 1;
      }
    }
  }

  const lines: string[] = [];
  let maxLineWidth = 0;
  let idx = 0;
  while (idx < n) {
    const end = nextBreak[idx];
    const lineStr = words.slice(idx, end).join(' ');
    const w = measureWidth(lineStr, fontSizePx, isBold, fontStretchPct, letterSpacingEm);
    maxLineWidth = Math.max(maxLineWidth, w);
    lines.push(lineStr);
    idx = end;
  }

  return { lines, maxLineWidth };
}

export function solveBlockLayout(line: DetectedLine, fontSizeOffset = 0): SolvedLayout {
  const text = (line.translated_text || line.text || '').trim();
  const tight: Rect = line.tight_bounds || {
    x: line.x,
    y: line.y,
    w: line.width,
    h: line.height,
  };
  const safe: Rect = line.safe_bounds || {
    x: Math.max(0, tight.x - 10),
    y: Math.max(0, tight.y - 6),
    w: tight.w + 30,
    h: tight.h + 20,
  };

  const isBold = line.is_bold ?? false;
  const originalLineCount = line.line_count ?? 1;
  const kind = line.block_kind ?? (originalLineCount > 1 || text.length >= 50 ? 'paragraph' : 'single_line_widget');
  const alignment = line.alignment ?? 'left';

  // Alignment-aware maximum horizontal expansion inside safe_bounds
  const leftSlack = Math.max(0, tight.x - safe.x);
  const rightSlack = Math.max(0, safe.x + safe.w - (tight.x + tight.w));

  // Determine if this is a bounded button, pill, chip, or widget
  const isButtonOrWidget =
    kind === 'single_line_widget' &&
    (tight.h <= 40 || line.text.length < 35);

  let maxAllowedW = safe.w;
  if (kind === 'paragraph') {
    // Multi-line paragraphs must preserve the original reading column width (tight.w)
    // so that text wraps into balanced lines instead of stretching into an unreadable single line!
    maxAllowedW = Math.max(tight.w, Math.min(tight.w * 1.05, safe.w));
  } else if (isButtonOrWidget) {
    // Buttons, pills, chips, and bounded UI widgets:
    // Strictly contain expansion within the button's physical boundaries (max +15% of width or +12px)
    // so translated text never spills over button borders or into neighboring icons (e.g. arrow, chevron)!
    const maxButtonSlack = Math.min(rightSlack, Math.max(8, tight.w * 0.15));
    maxAllowedW = tight.w + maxButtonSlack;
  } else if (alignment === 'center') {
    maxAllowedW = tight.w + 2 * Math.min(leftSlack, rightSlack);
  } else if (alignment === 'left') {
    maxAllowedW = tight.w + Math.min(rightSlack, 60);
  } else if (alignment === 'right') {
    maxAllowedW = tight.w + Math.min(leftSlack, 60);
  }

  maxAllowedW = Math.max(tight.w, Math.min(maxAllowedW, safe.w));
  // For paragraphs, allow vertical expansion downwards into obstacle-free safe area
  const maxAllowedH = kind === 'paragraph'
    ? Math.max(tight.h * 1.6, safe.h)
    : Math.max(tight.h * 1.35, safe.h);

  // Single-line only for short widgets / buttons
  const isSingleLinePreferred =
    originalLineCount === 1 &&
    kind !== 'paragraph' &&
    text.length < 45 &&
    !text.includes('\n');

  // Base font size: strictly based on backend-measured font size or single line height!
  const singleLineH = tight.h / Math.max(1, originalLineCount);
  const detectedFs = line.font_size ?? Math.round(singleLineH * 0.82);
  const baseSize = Math.max(10, Math.min(36, detectedFs + fontSizeOffset));
  const baseLhRatio = 1.22;

  const words = text.split(/\s+/);

  const evaluateCandidate = (
    fontSize: number,
    stretchPct: number,
    trackingEm: number,
    lhRatio: number
  ) => {
    const lineHeightPx = isSingleLinePreferred ? fontSize : Math.round(fontSize * lhRatio);

    if (isSingleLinePreferred) {
      const w = measureWidth(text, fontSize, isBold, stretchPct, trackingEm);
      return {
        fits: w <= maxAllowedW,
        lines: [text],
        usedW: Math.min(Math.max(tight.w, w), maxAllowedW),
        usedH: lineHeightPx,
        lineHeightPx,
      };
    }

    const { lines, maxLineWidth } = breakLinesBalanced(
      words,
      maxAllowedW,
      fontSize,
      isBold,
      stretchPct,
      trackingEm
    );
    const totalH = lines.length * lineHeightPx;
    return {
      fits: maxLineWidth <= maxAllowedW && totalH <= maxAllowedH,
      lines,
      usedW: Math.min(Math.max(tight.w, maxLineWidth), maxAllowedW),
      usedH: totalH,
      lineHeightPx,
    };
  };

  // TIER 1: Original Font Size (100% width)
  let attempt = evaluateCandidate(baseSize, 100, 0, baseLhRatio);
  if (attempt.fits) {
    return finalizeLayout(tight, safe, maxAllowedW, alignment, attempt, baseSize, 100, 0, isBold, isSingleLinePreferred);
  }

  // TIER 2: Variable Font Width (wdth: 92% -> 82%) + subtle tracking
  for (const stretch of [92, 86, 82]) {
    attempt = evaluateCandidate(baseSize, stretch, -0.02, baseLhRatio * 0.95);
    if (attempt.fits) {
      return finalizeLayout(tight, safe, maxAllowedW, alignment, attempt, baseSize, stretch, -0.02, isBold, isSingleLinePreferred);
    }
  }

  // TIER 3: Binary Search on Font Size (down to 55% of baseSize, min 8.5px, so buttons NEVER overflow!)
  let low = Math.max(8.5, baseSize * 0.55);
  let high = baseSize;
  let bestSize = low;
  let bestEval = evaluateCandidate(low, 82, -0.025, 1.12);

  for (let iter = 0; iter < 6; iter++) {
    const mid = (low + high) * 0.5;
    const cand = evaluateCandidate(mid, 82, -0.025, 1.12);
    if (cand.fits) {
      bestSize = mid;
      bestEval = cand;
      low = mid;
    } else {
      high = mid;
    }
  }

  return finalizeLayout(tight, safe, maxAllowedW, alignment, bestEval, bestSize, 82, -0.025, isBold, isSingleLinePreferred);
}

function finalizeLayout(
  tight: Rect,
  safe: Rect,
  maxAllowedW: number,
  alignment: 'left' | 'center' | 'right',
  evalResult: { lines: string[]; usedW: number; usedH: number; lineHeightPx: number },
  solvedFontSizePx: number,
  fontStretchPct: number,
  letterSpacingEm: number,
  isBold: boolean,
  isSingleLine: boolean
): SolvedLayout {
  // Generous cushion (up to maxAllowedW) so subpixel rendering in webview never clips
  const targetW = Math.min(maxAllowedW, Math.max(tight.w, evalResult.usedW + 4));

  let x = tight.x;
  if (alignment === 'center') {
    x = Math.max(safe.x, tight.x + tight.w * 0.5 - targetW * 0.5);
  } else if (alignment === 'right') {
    x = Math.max(safe.x, tight.x + tight.w - targetW);
  } else {
    // Left-aligned: strictly anchor to tight.x
    x = tight.x;
  }

  const topTrim = getTopTrimOffsetPx(solvedFontSizePx, isBold);
  const y = Math.max(0, Math.round(tight.y - topTrim));

  return {
    renderBox: {
      x: Math.max(0, Math.round(x)),
      y,
      w: Math.round(targetW),
      h: Math.round(evalResult.usedH),
    },
    maxAllowedW: Math.round(maxAllowedW),
    lines: evalResult.lines,
    fontSizePx: Math.round(solvedFontSizePx * 10) / 10,
    lineHeightPx: isSingleLine ? Math.round(solvedFontSizePx) : evalResult.lineHeightPx,
    fontStretchPct,
    letterSpacingEm,
  };
}

export function colorDeltaSq(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114;
}

export function parseHexRgba(
  hex?: string,
  fallback: [number, number, number, number] = [28, 30, 34, 255]
): [number, number, number, number] {
  if (!hex) return fallback;
  const trimmed = hex.trim();
  if (trimmed.length === 7 && trimmed.startsWith('#')) {
    const r = parseInt(trimmed.slice(1, 3), 16);
    const g = parseInt(trimmed.slice(3, 5), 16);
    const b = parseInt(trimmed.slice(5, 7), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b, 255];
    }
  }
  const rgbaMatch = trimmed.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbaMatch) {
    return [
      Number(rgbaMatch[1]) || 0,
      Number(rgbaMatch[2]) || 0,
      Number(rgbaMatch[3]) || 0,
      255,
    ];
  }
  return fallback;
}

function dilateBinaryMask(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  const out = new Uint8Array(mask);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) {
        for (let dy = -radius; dy <= radius; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -radius; dx <= radius; dx++) {
            const nx = x + dx;
            if (nx >= 0 && nx < w) {
              out[ny * w + nx] = 1;
            }
          }
        }
      }
    }
  }
  return out;
}

/**
 * Per-letter pixel-exact stroke detection and local background inpainting.
 * Detects each individual letter's strokes, fills them with the immediate surrounding
 * background color via Onion-Peel propagation, and sets `alpha = 0` everywhere outside
 * the detected letter strokes (leaving inter-letter spaces and hollow letter interiors transparent).
 */
export function inpaintGlyphStrokesRgba(
  srcRgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  fgColor: [number, number, number, number],
  bgColor: [number, number, number, number]
): Uint8ClampedArray {
  const totalPx = w * h;
  const work = new Uint8ClampedArray(srcRgba);
  const rawMask = new Uint8Array(totalPx);

  const fgBgDist = Math.max(
    1,
    colorDeltaSq(fgColor[0], fgColor[1], fgColor[2], bgColor[0], bgColor[1], bgColor[2])
  );
  const strokeThresh = Math.max(52, fgBgDist * 0.12);
  const fringeThresh = Math.max(24, fgBgDist * 0.045);
  const strongDistSq = Math.max(180, fgBgDist * 0.45);

  // 1. Detect individual letter stroke pixels
  for (let i = 0; i < totalPx; i++) {
    const p = i * 4;
    const r = work[p];
    const g = work[p + 1];
    const b = work[p + 2];
    const distBg = colorDeltaSq(r, g, b, bgColor[0], bgColor[1], bgColor[2]);
    const distFg = colorDeltaSq(r, g, b, fgColor[0], fgColor[1], fgColor[2]);
    if (distBg > strokeThresh && (distFg <= distBg * 3.0 || distBg > 110)) {
      rawMask[i] = 1;
    }
  }

  // 2. Despeckle isolated 1-pixel texture noise
  const coreMask = new Uint8Array(rawMask);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!rawMask[idx]) continue;
      const p = idx * 4;
      const distBg = colorDeltaSq(
        work[p],
        work[p + 1],
        work[p + 2],
        bgColor[0],
        bgColor[1],
        bgColor[2]
      );
      if (distBg >= strongDistSq) continue;

      let neighbors = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx >= 0 && nx < w && rawMask[ny * w + nx]) {
            neighbors++;
          }
        }
      }
      if (neighbors === 0) {
        coreMask[idx] = 0;
      }
    }
  }

  // 3. Tight per-letter halo (1px inner AA dilation + selective 2nd pixel AA fringe)
  const innerMask = dilateBinaryMask(coreMask, w, h, 1);
  const outerCandidates = dilateBinaryMask(innerMask, w, h, 1);
  const outerFringeMask = new Uint8Array(totalPx);
  const coverMask = new Uint8Array(totalPx);

  for (let i = 0; i < totalPx; i++) {
    if (innerMask[i]) {
      coverMask[i] = 1;
    } else if (outerCandidates[i]) {
      const p = i * 4;
      const distBg = colorDeltaSq(
        work[p],
        work[p + 1],
        work[p + 2],
        bgColor[0],
        bgColor[1],
        bgColor[2]
      );
      if (distBg > fringeThresh) {
        outerFringeMask[i] = 1;
        coverMask[i] = 1;
      }
    }
  }

  // 4. Onion-Peel propagation strictly from unmasked background pixels surrounding each letter
  const activeMask = new Uint8Array(coverMask);
  const offsets: Array<[number, number, number]> = [
    [-1, 0, 2],
    [1, 0, 2],
    [0, -1, 2],
    [0, 1, 2],
    [-1, -1, 1],
    [1, -1, 1],
    [-1, 1, 1],
    [1, 1, 1],
  ];

  for (let layer = 0; layer < 16; layer++) {
    const nextMask = new Uint8Array(activeMask);
    let anyChanged = false;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (!activeMask[idx]) continue;

        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let wSum = 0;

        for (const [dx, dy, weight] of offsets) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
            const nIdx = ny * w + nx;
            if (!activeMask[nIdx]) {
              const np = nIdx * 4;
              rSum += work[np] * weight;
              gSum += work[np + 1] * weight;
              bSum += work[np + 2] * weight;
              wSum += weight;
            }
          }
        }

        if (wSum > 0) {
          const p = idx * 4;
          work[p] = Math.round(rSum / wSum);
          work[p + 1] = Math.round(gSum / wSum);
          work[p + 2] = Math.round(bSum / wSum);
          work[p + 3] = 255;
          nextMask[idx] = 0;
          anyChanged = true;
        }
      }
    }

    activeMask.set(nextMask);
    if (!anyChanged) break;
  }

  for (let i = 0; i < totalPx; i++) {
    if (activeMask[i]) {
      const p = i * 4;
      work[p] = bgColor[0];
      work[p + 1] = bgColor[1];
      work[p + 2] = bgColor[2];
      work[p + 3] = 255;
    }
  }

  // 5. Smooth inside covered letter strokes and write alpha-masked output (alpha = 0 outside letters)
  const out = new Uint8ClampedArray(totalPx * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!coverMask[idx]) {
        continue; // Leaves [0, 0, 0, 0] (100% transparent) outside detected letters
      }

      let r = 0;
      let g = 0;
      let b = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx >= 0 && nx < w) {
            const np = (ny * w + nx) * 4;
            r += work[np];
            g += work[np + 1];
            b += work[np + 2];
            count++;
          }
        }
      }

      const p = idx * 4;
      out[p] = Math.round(r / count);
      out[p + 1] = Math.round(g / count);
      out[p + 2] = Math.round(b / count);
      out[p + 3] = innerMask[idx] ? 255 : 215;
    }
  }

  return out;
}

/**
 * Builds a tight per-character contour halo shadow using the local background color
 * so rendered glyphs cover only their own letter outlines without any rectangular box.
 */
export function buildGlyphStrokeTextShadow(bgColor: string): string {
  const offsets: Array<[number, number]> = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
    [-1.5, 0],
    [1.5, 0],
    [0, -1.5],
    [0, 1.5],
  ];
  return offsets.map(([dx, dy]) => `${dx}px ${dy}px 0 ${bgColor}`).join(', ');
}

