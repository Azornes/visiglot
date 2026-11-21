import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOpacityToColor,
  clampInpaintingOptions,
  compareNaturalFileNames,
  createBatchImageItem,
  enqueueBatchImages,
  formatBatchResultsAsJson,
  formatBatchResultsAsTxt,
  getBatchQueueSummary,
  moveBatchItem,
  removeBatchItem,
  retryFailedBatchItems,
  sortBatchItemsNaturally,
  updateBatchItem,
} from './batchOcrQueue.ts';

test('batch image queue deduplicates incoming items, tracks progress, and retries errors', () => {
  const page1 = createBatchImageItem({
    fileName: 'page-01.png',
    mimeType: 'image/png',
    sourceDataUrl: 'data:image/png;base64,AAAA',
    width: 800,
    height: 1200,
  });
  const page1Dup = createBatchImageItem({
    fileName: 'page-01.png',
    mimeType: 'image/png',
    sourceDataUrl: 'data:image/png;base64,AAAA',
  });
  const page2 = createBatchImageItem({
    fileName: 'page-02.png',
    mimeType: 'image/png',
    sourceDataUrl: 'data:image/png;base64,BBBBBB',
  });

  let queue = enqueueBatchImages([], [page1, page1Dup, page2]);
  assert.equal(queue.length, 2);

  queue = updateBatchItem(queue, page1.id, {
    status: 'done',
    recognizedText: 'Hello',
    translatedText: 'Cześć',
    durationMs: 240,
  });
  queue = updateBatchItem(queue, page2.id, {
    status: 'error',
    error: 'Rate limit',
  });

  const summary = getBatchQueueSummary(queue);
  assert.deepEqual(summary, {
    total: 2,
    queued: 0,
    processing: 0,
    done: 1,
    error: 1,
    progressPct: 100,
  });

  const retried = retryFailedBatchItems(queue);
  assert.equal(retried[1].status, 'queued');
  assert.equal(retried[1].error, undefined);

  const removed = removeBatchItem(retried, page1.id);
  assert.equal(removed.length, 1);
});

test('batch results export cleanly to TXT and JSON', () => {
  const item = {
    ...createBatchImageItem({
      fileName: 'ch01_p01.png',
      mimeType: 'image/png',
      sourceDataUrl: 'data:image/png;base64,AAAA',
    }),
    status: 'done' as const,
    recognizedText: 'Ancient Dragon Shrine Gate',
    translatedText: 'Brama Starożytnej Świątyni Smoka',
  };

  const txt = formatBatchResultsAsTxt([item]);
  assert.ok(txt.includes('ch01_p01.png'));
  assert.ok(txt.includes('Brama Starożytnej Świątyni Smoka'));

  const parsed = JSON.parse(formatBatchResultsAsJson([item]));
  assert.equal(parsed.count, 1);
  assert.equal(parsed.pages[0].fileName, 'ch01_p01.png');
  assert.equal(parsed.pages[0].translatedText, 'Brama Starożytnej Świątyni Smoka');
});

test('natural filename sorting orders page_2.png before page_10.png and respects manual move bounds', () => {
  assert.ok(compareNaturalFileNames('page_2.png', 'page_10.png') < 0);
  assert.ok(compareNaturalFileNames('ch2_p1.png', 'ch10_p1.png') < 0);

  const p10 = createBatchImageItem({
    fileName: 'page_10.png',
    mimeType: 'image/png',
    sourceDataUrl: 'data:image/png;base64,A',
  });
  const p2 = createBatchImageItem({
    fileName: 'page_2.png',
    mimeType: 'image/png',
    sourceDataUrl: 'data:image/png;base64,BB',
  });
  const p1 = createBatchImageItem({
    fileName: 'page_1.png',
    mimeType: 'image/png',
    sourceDataUrl: 'data:image/png;base64,CCC',
  });

  const sorted = sortBatchItemsNaturally([p10, p2, p1]);
  assert.deepEqual(
    sorted.map((i) => i.fileName),
    ['page_1.png', 'page_2.png', 'page_10.png']
  );

  // Move item down from index 0 -> index 1
  const movedDown = moveBatchItem(sorted, p1.id, 'down');
  assert.deepEqual(
    movedDown.map((i) => i.fileName),
    ['page_2.png', 'page_1.png', 'page_10.png']
  );

  // Boundary no-ops
  const stuckTop = moveBatchItem(sorted, p1.id, 'up');
  assert.deepEqual(
    stuckTop.map((i) => i.fileName),
    ['page_1.png', 'page_2.png', 'page_10.png']
  );
  const stuckBottom = moveBatchItem(sorted, p10.id, 'down');
  assert.deepEqual(
    stuckBottom.map((i) => i.fileName),
    ['page_1.png', 'page_2.png', 'page_10.png']
  );
});

test('inpainting options clamping and opacity color conversion handle hex, rgb, and rgba', () => {
  assert.deepEqual(clampInpaintingOptions(), { fontScalePct: 100, bgOpacityPct: 92 });
  assert.deepEqual(clampInpaintingOptions({ fontScalePct: 20, bgOpacityPct: 180 }), {
    fontScalePct: 70,
    bgOpacityPct: 100,
  });
  assert.deepEqual(clampInpaintingOptions({ fontScalePct: 190, bgOpacityPct: 15 }), {
    fontScalePct: 150,
    bgOpacityPct: 40,
  });

  assert.equal(applyOpacityToColor('#112233', 50), 'rgba(17, 34, 51, 0.5)');
  assert.equal(applyOpacityToColor('#fff', 80), 'rgba(255, 255, 255, 0.8)');
  assert.equal(applyOpacityToColor('rgba(18, 22, 30, 0.92)', 60), 'rgba(18, 22, 30, 0.6)');
  assert.equal(applyOpacityToColor('rgb(10, 20, 30)', 100), 'rgba(10, 20, 30, 1)');
  assert.equal(applyOpacityToColor('invalid-color', 75), 'rgba(18, 22, 30, 0.75)');
});
