import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAndAuditBlockPixelInpaint,
  drawSceneBlockText,
  getCachedSceneAssetImage,
  loadSceneAssetImage,
  renderSceneCleanBackgroundToCanvas,
  renderSceneSourceToCanvas,
} from './sceneCanvasRenderer.ts';
import type { VisualBenchmarkScene } from './benchmarkEngine.ts';

function createMock2dContext() {
  const fillTextCalls: Array<{ text: string; x: number; y: number; fillStyle: string }> = [];
  const strokeTextCalls: Array<{ text: string; x: number; y: number }> = [];
  const fillRectCalls: Array<{ x: number; y: number; w: number; h: number; alpha: number }> = [];
  const strokeRectCalls: Array<{ x: number; y: number; w: number; h: number }> = [];
  const roundRectCalls: Array<{ x: number; y: number; w: number; h: number; r: number }> = [];
  const ellipseCalls: Array<{ x: number; y: number; rx: number; ry: number }> = [];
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
    filter: 'none',
    save() {
      saveCount++;
    },
    restore() {
      restoreCount++;
    },
    scale() {},
    translate() {},
    rotate() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    ellipse(x: number, y: number, rx: number, ry: number) {
      ellipseCalls.push({ x, y, rx, ry });
    },
    fill() {},
    stroke() {},
    clearRect() {},
    strokeRect(x: number, y: number, w: number, h: number) {
      strokeRectCalls.push({ x, y, w, h });
    },
    roundRect(x: number, y: number, w: number, h: number, r: number) {
      roundRectCalls.push({ x, y, w, h, r });
    },
    createLinearGradient() {
      return { addColorStop() {} };
    },
    createRadialGradient() {
      return { addColorStop() {} };
    },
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
    strokeRectCalls,
    roundRectCalls,
    ellipseCalls,
    getBalance: () => ({ saveCount, restoreCount }),
  };
}

function createMockCanvas(mock2d: ReturnType<typeof createMock2dContext>) {
  return {
    width: 0,
    height: 0,
    getContext: (kind: string) => (kind === '2d' ? mock2d.ctx : null),
  } as unknown as HTMLCanvasElement;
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

test('renderSceneSourceToCanvas vs renderSceneCleanBackgroundToCanvas omits text glyphs cleanly and respects scale', () => {
  const scene: VisualBenchmarkScene = {
    id: 'test_scene_source',
    title: 'Test',
    categoryLabel: 'Test',
    description: 'Desc',
    width: 760,
    height: 420,
    backgroundKind: '3d_game_banner',
    primaryBgHex: '#161922',
    secondaryBgHex: '#232938',
    accentHex: '#f59e0b',
    blocks: [sampleBlock],
  };

  const fullMock = createMock2dContext();
  const fullCanvas = createMockCanvas(fullMock);
  renderSceneSourceToCanvas(fullCanvas, scene, { scale: 1.25 });
  assert.equal(fullCanvas.width, 950);
  assert.equal(fullCanvas.height, 525);
  assert.equal(fullMock.getBalance().saveCount, fullMock.getBalance().restoreCount);
  assert.ok(
    fullMock.fillTextCalls.some((c) => c.text.includes('Hello')),
    'renderSceneSourceToCanvas should draw scene block text'
  );

  const cleanMock = createMock2dContext();
  const cleanCanvas = createMockCanvas(cleanMock);
  renderSceneCleanBackgroundToCanvas(cleanCanvas, scene, { scale: 0.75 });
  assert.equal(cleanCanvas.width, 570);
  assert.equal(cleanCanvas.height, 315);
  assert.equal(cleanMock.getBalance().saveCount, cleanMock.getBalance().restoreCount);
  assert.equal(
    cleanMock.fillTextCalls.some((c) => c.text.includes('Hello')),
    false,
    'renderSceneCleanBackgroundToCanvas must omit block text glyphs'
  );
});

test('renderSceneSourceToCanvas handles all backgroundKind variants and compressed_hud mode cleanly', () => {
  const kinds: VisualBenchmarkScene['backgroundKind'][] = [
    '3d_game_banner',
    'dark_ui_cards',
    'manga_screentone',
    'rpg_tooltip',
    'two_column_doc',
    'visual_novel_hud',
    'code_editor',
    'low_contrast_noisy',
  ];

  for (const kind of kinds) {
    const mock = createMock2dContext();
    const canvas = createMockCanvas(mock);
    const scene: VisualBenchmarkScene = {
      id: `scene_${kind}`,
      title: kind,
      categoryLabel: kind,
      description: kind,
      width: 760,
      height: 420,
      backgroundKind: kind,
      primaryBgHex: '#141413',
      secondaryBgHex: '#242422',
      accentHex: '#38bdf8',
      blocks: [
        {
          ...sampleBlock,
          id: 'blk_pill_search_bubble',
          blockKind: 'single_line_widget',
        },
      ],
    };
    renderSceneSourceToCanvas(canvas, scene, { realismLevel: 'compressed_hud' });
    assert.equal(
      mock.getBalance().saveCount,
      mock.getBalance().restoreCount,
      `Balanced save/restore failed for ${kind}`
    );
    assert.ok(mock.fillRectCalls.length > 0, `Expected background fills for ${kind}`);

    if (kind === 'dark_ui_cards') {
      assert.ok(
        mock.fillTextCalls.some((c) => c.text === '🔍'),
        'dark_ui_cards should draw search pill icon'
      );
      assert.ok(
        mock.roundRectCalls.some((r) => r.w === 684 && r.h === 130),
        'dark_ui_cards should draw rich container cards'
      );
    } else if (kind === 'manga_screentone') {
      assert.ok(mock.ellipseCalls.length >= 1, 'manga_screentone should draw speech bubble ellipse');
    } else if (kind === 'code_editor') {
      assert.ok(
        mock.fillRectCalls.some((r) => r.x === 0 && r.y === 0 && r.w === 56),
        'code_editor should draw 56px gutter'
      );
      assert.ok(
        mock.fillTextCalls.some((c) => c.text === '10'),
        'code_editor should draw gutter line numbers'
      );
    }
  }
});

test('renderSceneCleanBackgroundToCanvas supports pixelRatio scaling and loadSceneAssetImage populates cache', async () => {
  const scene: VisualBenchmarkScene = {
    id: 'dpr_test_scene',
    title: 'DPR',
    categoryLabel: 'DPR',
    description: 'DPR',
    width: 760,
    height: 420,
    backgroundKind: 'two_column_doc',
    primaryBgHex: '#f6f4ed',
    secondaryBgHex: '#ffffff',
    accentHex: '#2563eb',
    blocks: [sampleBlock],
  };

  const mock = createMock2dContext();
  const canvas = createMockCanvas(mock);
  renderSceneCleanBackgroundToCanvas(canvas, scene, { pixelRatio: 2 });
  assert.equal(canvas.width, 1520);
  assert.equal(canvas.height, 840);
  assert.equal(mock.getBalance().saveCount, mock.getBalance().restoreCount);

  assert.equal(getCachedSceneAssetImage('/nonexistent.png'), undefined);
  const originalImage = (globalThis as { Image?: unknown }).Image;
  try {
    class MockImage {
      crossOrigin = '';
      complete = false;
      naturalWidth = 0;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      private _src = '';
      set src(val: string) {
        this._src = val;
        queueMicrotask(() => {
          this.complete = true;
          this.naturalWidth = 760;
          this.onload?.();
        });
      }
      get src() {
        return this._src;
      }
    }
    (globalThis as { Image?: unknown }).Image = MockImage;
    const loaded = await loadSceneAssetImage('/benchmarks/mock_scene.png');
    assert.ok(loaded);
    assert.equal(getCachedSceneAssetImage('/benchmarks/mock_scene.png'), loaded);
  } finally {
    (globalThis as { Image?: unknown }).Image = originalImage;
  }
});
