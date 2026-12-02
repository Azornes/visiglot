import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAndAuditBlockPixelInpaint,
  drawSceneBlockText,
} from './sceneCanvasRenderer.ts';
import type { VisualBenchmarkScene } from './benchmarkEngine.ts';

function createMock2dContext() {
  const fillTextCalls: Array<{ text: string; x: number; y: number; fillStyle: string }> = [];
  const strokeTextCalls: Array<{ text: string; x: number; y: number }> = [];
  const fillRectCalls: Array<{ x: number; y: number; w: number; h: number; alpha: number }> = [];
  let saveCount = 0;
  let restoreCount = 0;

  const ctx = {
    font: '',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineJoin: 'miter',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    direction: 'ltr',
    globalAlpha: 1,
    save() {
      saveCount++;
    },
    restore() {
      restoreCount++;
    },
    translate() {},
    rotate() {},
    measureText(str: string) {
      return { width: str.length * 8 };
    },
    fillText(text: string, x: number, y: number) {
      fillTextCalls.push({ text, x, y, fillStyle: String(this.fillStyle) });
    },
    strokeText(text: string, x: number, y: number) {
      strokeTextCalls.push({ text, x, y });
    },
    fillRect(x: number, y: number, w: number, h: number) {
      fillRectCalls.push({ x, y, w, h, alpha: this.globalAlpha });
    },
  };

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    fillTextCalls,
    strokeTextCalls,
    fillRectCalls,
    getBalance: () => ({ saveCount, restoreCount }),
  };
}

const sampleBlock: VisualBenchmarkScene['blocks'][number] = {
  id: 'b1',
  sourceText: 'Hello world',
  lang: 'en',
  tightBounds: { x: 10, y: 20, w: 120, h: 40 },
  safeBounds: { x: 4, y: 14, w: 132, h: 52 },
  fontSize: 16,
  isBold: true,
  lineCount: 2,
  blockKind: 'dialogue',
  alignment: 'center',
  textColor: '#ffffff',
  bgColor: '#111111',
  strokeColor: '#000000',
  hasDropShadow: true,
  translations: { pl: 'Witaj świecie' },
};

test('drawSceneBlockText renders horizontal inspector and scene_source presets with balanced save/restore', () => {
  const mockInspector = createMock2dContext();
  drawSceneBlockText(mockInspector.ctx, sampleBlock, { preset: 'inspector', alpha: 0.75 });
  assert.deepEqual(mockInspector.getBalance(), { saveCount: 1, restoreCount: 1 });
  // 2 lines (split by lineCount=2), each draws shadow + main fillText
  assert.equal(mockInspector.fillTextCalls.length, 4);
  assert.equal(mockInspector.strokeTextCalls.length, 2);

  const mockScene = createMock2dContext();
  drawSceneBlockText(mockScene.ctx, sampleBlock, { preset: 'scene_source', isCompressedHud: true });
  assert.deepEqual(mockScene.getBalance(), { saveCount: 1, restoreCount: 1 });
  assert.equal(mockScene.fillTextCalls.length, 2);
});

test('drawSceneBlockText renders vertical-rl column glyphs right-to-left', () => {
  const mock = createMock2dContext();
  drawSceneBlockText(
    mock.ctx,
    { ...sampleBlock, sourceText: 'AB\nCD', writingMode: 'vertical-rl', rotationDeg: 10 },
    { preset: 'inspector' }
  );
  assert.deepEqual(mock.getBalance(), { saveCount: 1, restoreCount: 1 });
  // 4 characters * (shadow + fill) = 8 calls
  assert.equal(mock.fillTextCalls.length, 8);
  const firstMainX = mock.fillTextCalls[1].x;
  const thirdMainX = mock.fillTextCalls[5].x;
  assert.ok(firstMainX > thirdMainX, 'vertical-rl columns should progress right-to-left');
});

test('applyAndAuditBlockPixelInpaint handles flat_fill mode and returns null when box is tiny or audit disabled', () => {
  const mock = createMock2dContext();
  const tiny = applyAndAuditBlockPixelInpaint({
    ctx: mock.ctx,
    canvasWidth: 200,
    canvasHeight: 100,
    logicalWidth: 200,
    logicalHeight: 100,
    inpaintBounds: { x: 10, y: 10, w: 2, h: 2 },
    textColor: '#ffffff',
    bgColor: '#000000',
  });
  assert.equal(tiny, null);

  const dataBuffer = new Uint8ClampedArray(200 * 100 * 4);
  const mockWithPixels = {
    ...(mock.ctx as unknown as Record<string, unknown>),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      width: w,
      height: h,
      data: dataBuffer.subarray(0, w * h * 4),
    }),
  } as unknown as CanvasRenderingContext2D;

  const noAudit = applyAndAuditBlockPixelInpaint({
    ctx: mockWithPixels,
    canvasWidth: 200,
    canvasHeight: 100,
    logicalWidth: 200,
    logicalHeight: 100,
    inpaintBounds: { x: 10, y: 10, w: 30, h: 20 },
    textColor: '#ffffff',
    bgColor: '#222222',
    layerMode: 'flat_fill',
    flatFillAlpha: 0.84,
    computeAudit: false,
  });
  assert.equal(noAudit, null);
  assert.equal(mock.fillRectCalls.length, 1);
  assert.equal(mock.fillRectCalls[0].alpha, 0.84);

  const cleanRef = { width: 200, data: new Uint8ClampedArray(200 * 100 * 4) };
  const withAudit = applyAndAuditBlockPixelInpaint({
    ctx: mockWithPixels,
    canvasWidth: 200,
    canvasHeight: 100,
    logicalWidth: 200,
    logicalHeight: 100,
    inpaintBounds: { x: 10, y: 10, w: 30, h: 20 },
    textColor: '#ffffff',
    bgColor: '#000000',
    layerMode: 'flat_fill',
    cleanReference: cleanRef,
    computeAudit: true,
  });
  assert.ok(withAudit);
  assert.equal(withAudit.referenceMode, 'perimeter_estimate');
});
