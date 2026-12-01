import test from 'node:test';
import assert from 'node:assert/strict';
import {
  colorDeltaSq,
  parseHexRgba,
  inpaintGlyphStrokesRgba,
  buildGlyphStrokeTextShadow,
  solveBlockLayout,
} from './layoutSolver.ts';
import type { DetectedLine } from './types/index.ts';

test('inpaintGlyphStrokesRgba masks only individual letter strokes and keeps inter-letter gaps and letter holes transparent (alpha=0)', () => {
  const w = 60;
  const h = 24;
  const bg: [number, number, number, number] = [28, 30, 34, 255];
  const fg: [number, number, number, number] = [245, 245, 250, 255];
  const src = new Uint8ClampedArray(w * h * 4);

  // Fill entire patch with dark background
  for (let i = 0; i < w * h; i++) {
    src[i * 4] = bg[0];
    src[i * 4 + 1] = bg[1];
    src[i * 4 + 2] = bg[2];
    src[i * 4 + 3] = 255;
  }

  const setPixel = (x: number, y: number, color: [number, number, number, number]) => {
    const idx = (y * w + x) * 4;
    src[idx] = color[0];
    src[idx + 1] = color[1];
    src[idx + 2] = color[2];
    src[idx + 3] = color[3];
  };

  // Draw hollow letter 'O' from x=6..16, y=5..18 (interior x=8..14, y=7..16 is untouched background)
  for (let y = 5; y <= 18; y++) {
    for (let x = 6; x <= 16; x++) {
      if (x === 6 || x === 16 || y === 5 || y === 18) {
        setPixel(x, y, fg);
      }
    }
  }

  // Leave inter-letter gap at x=17..23 untouched, draw letter 'l' stem at x=24, y=5..18
  for (let y = 5; y <= 18; y++) {
    setPixel(24, y, fg);
  }

  // Add a single isolated 1-pixel mild background grain fleck at (45, 12)
  setPixel(45, 12, [45, 48, 52, 255]);

  const out = inpaintGlyphStrokesRgba(src, w, h, fg, bg);

  const getPixel = (x: number, y: number) => {
    const idx = (y * w + x) * 4;
    return [out[idx], out[idx + 1], out[idx + 2], out[idx + 3]];
  };

  // 1. Stroke pixel on letter 'O' (6, 5) must be covered with local background color and alpha = 255
  const strokeO = getPixel(6, 5);
  assert.equal(strokeO[3], 255);
  assert.ok(Math.abs(strokeO[0] - bg[0]) <= 3);
  assert.ok(Math.abs(strokeO[1] - bg[1]) <= 3);
  assert.ok(Math.abs(strokeO[2] - bg[2]) <= 3);

  // 2. Stroke pixel on letter 'l' (24, 10) must be covered with local background color and alpha = 255
  const strokeL = getPixel(24, 10);
  assert.equal(strokeL[3], 255);
  assert.ok(Math.abs(strokeL[0] - bg[0]) <= 3);

  // 3. Hollow center inside letter 'O' (11, 11) must be 100% transparent (alpha = 0)
  const holeO = getPixel(11, 11);
  assert.equal(holeO[3], 0, 'Interior hole of letter O must not be covered');

  // 4. Gap between letter 'O' and letter 'l' (20, 11) must be 100% transparent (alpha = 0)
  const gapOL = getPixel(20, 11);
  assert.equal(gapOL[3], 0, 'Space between individual letters must not be covered');

  // 5. Background far from letters and isolated 1-px noise fleck (45, 12) must remain transparent (alpha = 0)
  assert.equal(getPixel(45, 12)[3], 0);
  assert.equal(getPixel(2, 2)[2] ?? 0, 0);
});

test('inpaintGlyphStrokesRgba samples local gradient background per letter rather than one flat color', () => {
  const w = 50;
  const h = 16;
  const src = new Uint8ClampedArray(w * h * 4);

  // Horizontal gradient background: left side is dark (20, 20, 25), right side is lighter (60, 60, 70)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const t = x / (w - 1);
      src[idx] = Math.round(20 + t * 40);
      src[idx + 1] = Math.round(20 + t * 40);
      src[idx + 2] = Math.round(25 + t * 45);
      src[idx + 3] = 255;
    }
  }

  // Draw left letter at x=8, y=4..11 and right letter at x=42, y=4..11 in bright white
  for (let y = 4; y <= 11; y++) {
    const leftIdx = (y * w + 8) * 4;
    src[leftIdx] = 250;
    src[leftIdx + 1] = 250;
    src[leftIdx + 2] = 250;

    const rightIdx = (y * w + 42) * 4;
    src[rightIdx] = 250;
    src[rightIdx + 1] = 250;
    src[rightIdx + 2] = 250;
  }

  const out = inpaintGlyphStrokesRgba(src, w, h, [250, 250, 250, 255], [35, 35, 42, 255]);

  const leftCoveredR = out[(8 * w + 8) * 4];
  const rightCoveredR = out[(8 * w + 42) * 4];

  // Left letter must be covered with local dark background (~26), right letter with local lighter background (~54)
  assert.ok(leftCoveredR < 34, `Expected left letter bg R < 34, got ${leftCoveredR}`);
  assert.ok(rightCoveredR > 46, `Expected right letter bg R > 46, got ${rightCoveredR}`);
  assert.ok(rightCoveredR - leftCoveredR >= 15, 'Each letter must sample its own local background');
});

test('inpaintGlyphStrokesRgba does not smear dark drop shadows into black silhouettes on dark backgrounds', () => {
  const w = 40;
  const h = 40;
  const bg: [number, number, number, number] = [28, 27, 25, 255]; // Charcoal background
  const fg: [number, number, number, number] = [228, 223, 211, 255]; // Cream display text
  const shadow: [number, number, number, number] = [10, 10, 9, 255]; // Dark drop shadow
  const src = new Uint8ClampedArray(w * h * 4);

  for (let i = 0; i < w * h; i++) {
    src[i * 4] = bg[0];
    src[i * 4 + 1] = bg[1];
    src[i * 4 + 2] = bg[2];
    src[i * 4 + 3] = 255;
  }

  // Draw thick display letter stroke x=12..22, y=10..28 with drop shadow at x=23..26, y=12..31
  for (let y = 12; y <= 31; y++) {
    for (let x = 23; x <= 26; x++) {
      const idx = (y * w + x) * 4;
      src[idx] = shadow[0];
      src[idx + 1] = shadow[1];
      src[idx + 2] = shadow[2];
    }
  }
  for (let y = 10; y <= 28; y++) {
    for (let x = 12; x <= 22; x++) {
      const idx = (y * w + x) * 4;
      src[idx] = fg[0];
      src[idx + 1] = fg[1];
      src[idx + 2] = fg[2];
    }
  }

  const out = inpaintGlyphStrokesRgba(src, w, h, fg, bg);
  const centerIdx = (19 * w + 17) * 4;
  // Interior of letter must be filled with charcoal background (~28), NOT pitch black shadow (10)
  assert.equal(out[centerIdx + 3], 255);
  assert.ok(out[centerIdx] >= 24, `Expected clean charcoal bg >= 24, got ${out[centerIdx]}`);
});

test('solveBlockLayout centers both short ("OPINIE") and long ("LISTA ŻYCZEŃ NA STEAM") button labels on the button center axis', () => {
  // Button spans x=72..474 (width=402, center=273)
  const wishlistButton: DetectedLine = {
    text: 'WISHLIST ON STEAM',
    translated_text: 'Lista życzeń na Steam',
    x: 175,
    y: 444,
    width: 196,
    height: 18,
    words: [],
    tight_bounds: { x: 175, y: 444, w: 196, h: 18 },
    safe_bounds: { x: 76, y: 432, w: 394, h: 42 },
    block_kind: 'single_line_widget',
  };

  const solvedWishlist = solveBlockLayout(wishlistButton);
  assert.equal(solvedWishlist.alignment, 'center');
  assert.equal(solvedWishlist.isAllCaps, true);
  assert.equal(solvedWishlist.lines[0], 'LISTA ŻYCZEŃ NA STEAM');
  const wishlistCenter = solvedWishlist.renderBox.x + solvedWishlist.renderBox.w * 0.5;
  assert.ok(
    Math.abs(wishlistCenter - 273) <= 3,
    `Expected wishlist renderBox center ~273, got ${wishlistCenter}`
  );

  const feedbackButton: DetectedLine = {
    text: 'FEEDBACK',
    translated_text: 'Opinie',
    x: 229,
    y: 500,
    width: 88,
    height: 18,
    words: [],
    tight_bounds: { x: 229, y: 500, w: 88, h: 18 },
    safe_bounds: { x: 76, y: 488, w: 394, h: 42 },
    block_kind: 'single_line_widget',
  };

  const solvedFeedback = solveBlockLayout(feedbackButton);
  assert.equal(solvedFeedback.alignment, 'center');
  assert.equal(solvedFeedback.lines[0], 'OPINIE');
  const feedbackCenter = solvedFeedback.renderBox.x + solvedFeedback.renderBox.w * 0.5;
  assert.ok(
    Math.abs(feedbackCenter - 273) <= 3,
    `Expected feedback renderBox center ~273, got ${feedbackCenter}`
  );
});

test('solveBlockLayout preserves giant display font size (>60px) and condensed aspect ratio for game titles ("WE MARCH")', () => {
  const giantTitle: DetectedLine = {
    text: 'WE MARCH',
    translated_text: 'Maszerujemy',
    x: 68,
    y: 44,
    width: 534,
    height: 92,
    words: [],
    tight_bounds: { x: 68, y: 44, w: 534, h: 92 },
    safe_bounds: { x: 60, y: 36, w: 640, h: 108 },
    block_kind: 'header',
    is_bold: true,
  };

  const solvedTitle = solveBlockLayout(giantTitle);
  assert.ok(
    solvedTitle.fontSizePx >= 60,
    `Expected giant title fontSizePx >= 60, got ${solvedTitle.fontSizePx}`
  );
  assert.equal(solvedTitle.isAllCaps, true);
  assert.equal(solvedTitle.lines[0], 'MASZERUJEMY');
  assert.equal(solvedTitle.fontWeight, 700);
});

test('parseHexRgba and buildGlyphStrokeTextShadow helpers format accurately', () => {
  assert.deepEqual(parseHexRgba('#1c1e22'), [28, 30, 34, 255]);
  assert.deepEqual(parseHexRgba('#abc'), [170, 187, 204, 255]);
  assert.deepEqual(parseHexRgba('rgba(16, 20, 26, 0.92)'), [16, 20, 26, 255]);
  assert.ok(colorDeltaSq(255, 255, 255, 0, 0, 0) > 60000);
  const shadow = buildGlyphStrokeTextShadow('#191918');
  assert.ok(shadow.includes('#191918'));
  assert.equal(shadow.split(',').length, 12);
});

test('solveBlockLayout preserves normal body fontSize and regular weight even when tight_bounds.h is tall from inter-line gap or over-merge', () => {
  const overTallParagraph: DetectedLine = {
    text: 'Hardware Acceleration (CUDA / DirectML) Executes neural OCR and local ONNX translation models directly on your graphics card to keep latency',
    translated_text:
      'Wykonuje neuronowe modele OCR i lokalne tłumaczenia ONNX bezpośrednio na karcie graficznej, aby utrzymać opóźnienie poniżej 50 milisekund podczas gry.',
    x: 56,
    y: 118,
    width: 703,
    height: 66,
    words: [
      { text: 'Hardware Acceleration (CUDA / DirectML)', x: 56, y: 118, width: 360, height: 20 },
      { text: 'Executes neural OCR...', x: 56, y: 163, width: 703, height: 21 },
    ],
    font_size: 15,
    is_bold: false,
    line_count: 2,
    block_kind: 'paragraph',
    tight_bounds: { x: 56, y: 118, w: 703, h: 66 },
    safe_bounds: { x: 24, y: 76, w: 736, h: 184 },
  };

  const solved = solveBlockLayout(overTallParagraph, 0);
  assert.ok(
    solved.fontSizePx <= 16,
    `Expected body paragraph fontSizePx <= 16, got ${solved.fontSizePx}`
  );
  assert.equal(solved.fontWeight, 400, 'Body paragraph must stay regular weight (400)');
});

test('solveBlockLayout keeps single-line renderBox vertically centered on tight_bounds without upward topTrim drift', () => {
  const titleLine: DetectedLine = {
    text: 'CHRONICLES OF AETHERIA',
    translated_text: 'KRONIKI ETERII',
    x: 109,
    y: 43,
    width: 543,
    height: 40,
    words: [],
    font_size: 42,
    is_bold: true,
    line_count: 1,
    block_kind: 'header',
    alignment: 'center',
    tight_bounds: { x: 109, y: 43, w: 543, h: 40 },
    safe_bounds: { x: 70, y: 28, w: 620, h: 72 },
  };
  const solvedTitle = solveBlockLayout(titleLine, 0);
  const titleCenter = solvedTitle.renderBox.y + solvedTitle.renderBox.h * 0.5;
  const origCenter = 43 + 40 * 0.5;
  assert.ok(
    Math.abs(titleCenter - origCenter) <= 1,
    `Single-line renderBox center (${titleCenter}) must match tight_bounds center (${origCenter})`
  );

  const btnLine: DetectedLine = {
    text: 'CONTINUE CAMPAIGN',
    translated_text: 'KONTYNUUJ KAMPANIĘ',
    x: 270,
    y: 143,
    width: 221,
    height: 20,
    words: [],
    font_size: 20,
    is_bold: true,
    line_count: 1,
    block_kind: 'single_line_widget',
    alignment: 'center',
    tight_bounds: { x: 270, y: 143, w: 221, h: 20 },
    safe_bounds: { x: 220, y: 132, w: 320, h: 44 },
  };
  const solvedBtn = solveBlockLayout(btnLine, 0);
  assert.equal(solvedBtn.renderBox.y, 143, '20px button renderBox.y must not lift above tight_bounds.y');

  const multiLine: DetectedLine = {
    text: 'Break the obsidian seal before\nthe Wardens awaken the titan.',
    translated_text: 'Złam obsydianową pieczęć,\nzanim Strażnicy obudzą tytana.',
    x: 78,
    y: 95,
    width: 236,
    height: 47,
    words: [],
    font_size: 16,
    is_bold: false,
    line_count: 2,
    block_kind: 'paragraph',
    alignment: 'left',
    tight_bounds: { x: 78, y: 95, w: 236, h: 47 },
    safe_bounds: { x: 74, y: 90, w: 368, h: 66 },
  };
  const solvedMulti = solveBlockLayout(multiLine, 0);
  assert.equal(solvedMulti.renderBox.y, 95, 'Multi-line paragraph renderBox.y must anchor to tight_bounds.y');
});
