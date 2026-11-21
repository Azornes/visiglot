import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBatchImageItem,
  enqueueBatchImages,
  updateBatchItem,
  retryFailedBatchItems,
  removeBatchItem,
  getBatchQueueSummary,
  formatBatchResultsAsTxt,
  formatBatchResultsAsJson,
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
