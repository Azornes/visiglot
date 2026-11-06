import type { DetectedLine, Rect } from './types';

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
  const canvas = document.createElement('canvas');
  return canvas.getContext('2d') as unknown as TextMeasureContext;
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
