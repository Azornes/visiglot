import test from 'node:test';
import assert from 'node:assert/strict';
import {
  colorDeltaSq,
  parseHexRgba,
  inpaintGlyphStrokesRgba,
  buildGlyphStrokeTextShadow,
} from './layoutSolver.ts';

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
  assert.equal(getPixel(2, 2)[3], 0);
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

test('parseHexRgba and buildGlyphStrokeTextShadow helpers format accurately', () => {
  assert.deepEqual(parseHexRgba('#1c1e22'), [28, 30, 34, 255]);
  assert.deepEqual(parseHexRgba('rgba(16, 20, 26, 0.92)'), [16, 20, 26, 255]);
  assert.ok(colorDeltaSq(255, 255, 255, 0, 0, 0) > 60000);
  const shadow = buildGlyphStrokeTextShadow('#191918');
  assert.ok(shadow.includes('#191918'));
  assert.equal(shadow.split(',').length, 12);
});
