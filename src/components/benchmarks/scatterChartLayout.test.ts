import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeScatterLayout,
  rectsOverlap,
  type ScatterPointInput,
} from './scatterChartLayout.ts';

const REAL_OCR_POINTS: ScatterPointInput[] = [
  { id: 'pp_ocrv6:medium', name: 'PP-OCRv6 Medium (~139 MB)', latencyMs: 484, score: 77.8, category: 'offline', isSelected: true },
  { id: 'rapid_ocr', name: 'RapidOCR (Natywny ONNX)', latencyMs: 619, score: 77, category: 'offline', isSelected: false },
  { id: 'pp_ocrv6:tiny', name: 'PP-OCRv6 Tiny (~6 MB)', latencyMs: 2565, score: 69.5, category: 'offline', isSelected: false },
  { id: 'pp_ocrv6', name: 'PP-OCRv6 Small (~31 MB)', latencyMs: 4279, score: 63.7, category: 'offline', isSelected: false },
  { id: 'windows_ocr', name: 'Windows Media OCR (WinRT)', latencyMs: 274, score: 56.7, category: 'offline', isSelected: true },
  { id: 'mirage_ocr', name: 'Mirage OCR (Cactus VLM)', latencyMs: 3211, score: 47, category: 'offline', isSelected: false },
  { id: 'pp_doclayout', name: 'PP-DocLayout-S (Układ i Dymki)', latencyMs: 1132, score: 42.5, category: 'offline', isSelected: false },
  { id: 'tesseract', name: 'Tesseract OCR (CLI / .DLL)', latencyMs: 785, score: 28.7, category: 'offline', isSelected: false },
  { id: 'capture2text', name: 'Capture2Text CLI', latencyMs: 997, score: 28.1, category: 'offline', isSelected: false },
];

const REAL_TRANSLATOR_POINTS: ScatterPointInput[] = [
  { id: 'GoogleFree', name: 'Google Translate (Free .DLL / API)', latencyMs: 410, score: 89.6, category: 'web_free', isSelected: true },
  { id: 'modernmt', name: 'ModernMT', latencyMs: 285, score: 87.2, category: 'web_free', isSelected: false },
  { id: 'bing', name: 'Bing Translator', latencyMs: 1046, score: 85.4, category: 'web_free', isSelected: false },
  { id: 'lingvanex', name: 'Lingvanex', latencyMs: 434, score: 83.1, category: 'web_free', isSelected: false },
  { id: 'lara', name: 'Lara Translate', latencyMs: 602, score: 81.9, category: 'web_free', isSelected: false },
  { id: 'tartunlp', name: 'TartuNLP', latencyMs: 258, score: 79.4, category: 'web_free', isSelected: false },
  { id: 'translatecom', name: 'Translate.com', latencyMs: 313, score: 77.2, category: 'web_free', isSelected: false },
  { id: 'opus_mt', name: 'OPUS-MT (Marian Offline ONNX)', latencyMs: 1012, score: 70.6, category: 'offline', isSelected: false },
  { id: 'Grok', name: 'Grok API (x.ai)', latencyMs: 24, score: 36.3, category: 'api_key', isSelected: false },
];

function assertNoOverlapsAndInBounds(points: ScatterPointInput[]) {
  const layout = computeScatterLayout(points);

  // 1. X ticks must have at least 45px spacing so labels never squish
  for (let i = 1; i < layout.xTicks.length; i++) {
    const gap = layout.xTicks[i].pos - layout.xTicks[i - 1].pos;
    assert.ok(
      gap >= 45,
      `X ticks ${layout.xTicks[i - 1].label} and ${layout.xTicks[i].label} too close: ${gap.toFixed(1)}px`
    );
  }
  assert.ok(
    layout.xTicks[layout.xTicks.length - 1].value >= Math.max(...points.map((p) => p.latencyMs)),
    'X axis max tick must cover the slowest measured engine'
  );

  // 2. Y ticks must cover from minScore up to 100 with >= 18px vertical spacing
  assert.equal(layout.yTicks[layout.yTicks.length - 1].value, 100);
  assert.ok(
    layout.minScore <= Math.min(...points.map((p) => p.score)),
    'Y axis minScore must be below or equal to the lowest engine score'
  );
  for (let i = 1; i < layout.yTicks.length; i++) {
    const vGap = Math.abs(layout.yTicks[i - 1].pos - layout.yTicks[i].pos);
    assert.ok(
      vGap >= 18,
      `Y ticks ${layout.yTicks[i - 1].label} and ${layout.yTicks[i].label} too close: ${vGap.toFixed(1)}px`
    );
  }

  // 3. No label overlaps any point circle/selection ring or another label, and stays within plot bounds
  const circleBoxes = layout.points.map((pt) => {
    const r = pt.isSelected ? 9.5 : 5.5;
    return {
      id: pt.id,
      box: { x1: pt.cx - r, y1: pt.cy - r, x2: pt.cx + r, y2: pt.cy + r },
    };
  });

  for (let i = 0; i < layout.points.length; i++) {
    const p = layout.points[i];
    const b = p.placement.box;

    assert.ok(
      b.x1 >= layout.padL && b.x2 <= layout.width - layout.padR,
      `Label "${p.placement.shortName}" horizontally out of bounds: [${b.x1.toFixed(1)}, ${b.x2.toFixed(1)}]`
    );
    assert.ok(
      b.y1 >= layout.padT && b.y2 <= layout.height - layout.padB,
      `Label "${p.placement.shortName}" vertically out of bounds: [${b.y1.toFixed(1)}, ${b.y2.toFixed(1)}]`
    );

    for (const c of circleBoxes) {
      assert.equal(
        rectsOverlap(b, c.box),
        false,
        `Label "${p.placement.shortName}" overlaps point circle "${c.id}"`
      );
    }

    for (let j = i + 1; j < layout.points.length; j++) {
      const other = layout.points[j];
      assert.equal(
        rectsOverlap(b, other.placement.box),
        false,
        `Label "${p.placement.shortName}" overlaps label "${other.placement.shortName}"`
      );
    }
  }
}

test('computeScatterLayout produces non-overlapping axes and labels for real OCR measurements', () => {
  assertNoOverlapsAndInBounds(REAL_OCR_POINTS);
});

test('computeScatterLayout produces non-overlapping axes and labels for translator measurements', () => {
  assertNoOverlapsAndInBounds(REAL_TRANSLATOR_POINTS);
});

test('computeScatterLayout produces non-overlapping axes and labels for Warm P50 OCR latencies', () => {
  const warmPoints: ScatterPointInput[] = [
    { id: 'pp_ocrv6:medium', name: 'PP-OCRv6 Medium (~139 MB)', latencyMs: 455, warmP50Ms: 455, coldStartMs: 2810, score: 77.8, category: 'offline', isSelected: true },
    { id: 'rapid_ocr', name: 'RapidOCR (Natywny ONNX)', latencyMs: 520, warmP50Ms: 520, coldStartMs: 2450, score: 77, category: 'offline', isSelected: false },
    { id: 'pp_ocrv6:tiny', name: 'PP-OCRv6 Tiny (~6 MB)', latencyMs: 285, warmP50Ms: 285, coldStartMs: 27400, score: 69.5, category: 'offline', isSelected: false },
    { id: 'pp_ocrv6', name: 'PP-OCRv6 Small (~31 MB)', latencyMs: 410, warmP50Ms: 410, coldStartMs: 29200, score: 63.7, category: 'offline', isSelected: false },
    { id: 'windows_ocr', name: 'Windows Media OCR (WinRT)', latencyMs: 274, warmP50Ms: 274, score: 56.7, category: 'offline', isSelected: true },
    { id: 'mirage_ocr', name: 'Mirage OCR (Cactus VLM)', latencyMs: 1180, warmP50Ms: 1180, coldStartMs: 24800, score: 47, category: 'offline', isSelected: false },
    { id: 'pp_doclayout', name: 'PP-DocLayout-S (Układ i Dymki)', latencyMs: 240, warmP50Ms: 240, coldStartMs: 1132, score: 42.5, category: 'offline', role: 'layout_detector', isSelected: false },
    { id: 'tesseract', name: 'Tesseract OCR (CLI / .DLL)', latencyMs: 785, warmP50Ms: 785, score: 28.7, category: 'offline', isSelected: false },
    { id: 'capture2text', name: 'Capture2Text CLI', latencyMs: 997, warmP50Ms: 997, score: 28.1, category: 'offline', isSelected: false },
  ];
  assertNoOverlapsAndInBounds(warmPoints);
});

test('computeScatterLayout handles empty points safely', () => {
  const layout = computeScatterLayout([]);
  assert.equal(layout.points.length, 0);
  assert.ok(layout.xTicks.length >= 2);
  assert.ok(layout.yTicks.length >= 2);
});
