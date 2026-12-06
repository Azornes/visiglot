import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRecycledTableWindow,
  resolveSubtitleTableLayout,
  resolveSubtitleDisplayText,
  shouldShowOriginalSubtitleColumn,
} from './subtitleTableLayout.ts';

test('shouldShowOriginalSubtitleColumn hides Original only in dubbing-only mode', () => {
  assert.equal(shouldShowOriginalSubtitleColumn(true, false), true);
  assert.equal(shouldShowOriginalSubtitleColumn(true, true), true);
  assert.equal(shouldShowOriginalSubtitleColumn(false, true), false);
  assert.equal(shouldShowOriginalSubtitleColumn(false, false), true);
});

test('resolveSubtitleTableLayout computes grid columns for all four combinations', () => {
  assert.deepEqual(
    resolveSubtitleTableLayout({ showOriginalColumn: true, showDubbingColumns: false }),
    {
      showOriginalCol: true,
      showDubCols: false,
      gridColsClass: 'grid-cols-[54px_180px_1fr_1fr]',
    }
  );

  assert.deepEqual(
    resolveSubtitleTableLayout({ showOriginalColumn: true, showDubbingColumns: true }),
    {
      showOriginalCol: true,
      showDubCols: true,
      gridColsClass: 'grid-cols-[54px_155px_minmax(0,1fr)_minmax(0,1fr)_135px_130px_140px]',
    }
  );

  assert.deepEqual(
    resolveSubtitleTableLayout({ showOriginalColumn: false, showDubbingColumns: true }),
    {
      showOriginalCol: false,
      showDubCols: true,
      gridColsClass: 'grid-cols-[54px_155px_minmax(0,1fr)_135px_130px_140px]',
    }
  );

  assert.deepEqual(
    resolveSubtitleTableLayout({ showOriginalColumn: false, showDubbingColumns: false }),
    {
      showOriginalCol: false,
      showDubCols: false,
      gridColsClass: 'grid-cols-[54px_180px_minmax(0,1fr)]',
    }
  );
});

test('resolveSubtitleDisplayText falls back to original text only when Original column is hidden', () => {
  const translatedEntry = {
    original_text: 'Hello',
    translated_text: 'Cześć',
    is_translated: true,
  };
  assert.deepEqual(resolveSubtitleDisplayText(translatedEntry, true), {
    text: 'Cześć',
    isFallbackOriginal: false,
    isEmpty: false,
  });
  assert.deepEqual(resolveSubtitleDisplayText(translatedEntry, false), {
    text: 'Cześć',
    isFallbackOriginal: false,
    isEmpty: false,
  });

  const untranslatedEntry = {
    original_text: 'Tekst po polsku',
    translated_text: '',
    is_translated: false,
  };
  assert.deepEqual(resolveSubtitleDisplayText(untranslatedEntry, true), {
    text: '',
    isFallbackOriginal: false,
    isEmpty: true,
  });
  assert.deepEqual(resolveSubtitleDisplayText(untranslatedEntry, false), {
    text: 'Tekst po polsku',
    isFallbackOriginal: true,
    isEmpty: false,
  });
});

test('computeRecycledTableWindow handles empty and non-virtualized lists', () => {
  const empty = computeRecycledTableWindow({
    itemCount: 0,
    rowHeight: 32,
    viewportHeight: 600,
    scrollTop: 0,
    overscan: 48,
    directRenderThreshold: 80,
  });
  assert.deepEqual(empty, {
    isVirtualized: false,
    totalHeight: 0,
    startIndex: 0,
    endIndex: 0,
    poolSize: 0,
    slots: [],
  });

  const small = computeRecycledTableWindow({
    itemCount: 50,
    rowHeight: 32,
    viewportHeight: 600,
    scrollTop: 400,
    overscan: 48,
    directRenderThreshold: 80,
  });
  assert.equal(small.isVirtualized, false);
  assert.equal(small.totalHeight, 1600);
  assert.equal(small.poolSize, 50);
  assert.equal(small.slots.length, 50);
  assert.deepEqual(small.slots[0], { slot: 0, index: 0 });
  assert.deepEqual(small.slots[49], { slot: 49, index: 49 });
});

test('computeRecycledTableWindow recycles fixed ring-buffer slots without changing slot order', () => {
  const win1 = computeRecycledTableWindow({
    itemCount: 1003,
    rowHeight: 32,
    viewportHeight: 640,
    scrollTop: 32 * 150,
    overscan: 48,
    directRenderThreshold: 80,
  });
  assert.equal(win1.isVirtualized, true);
  assert.equal(win1.poolSize, 116); // ceil(640/32)=20 + 48*2
  assert.equal(win1.startIndex, 102);
  assert.equal(win1.endIndex, 218);
  assert.deepEqual(
    win1.slots.map((s) => s.slot),
    Array.from({ length: win1.poolSize }, (_, i) => i)
  );
  assert.deepEqual(
    [...win1.slots.map((s) => s.index)].sort((a, b) => a - b),
    Array.from({ length: win1.poolSize }, (_, i) => win1.startIndex + i)
  );

  // Advance by 8 rows: 108 slots keep exact same row index, only 8 slots recycle
  const win2 = computeRecycledTableWindow({
    itemCount: 1003,
    rowHeight: 32,
    viewportHeight: 640,
    scrollTop: 32 * 158,
    overscan: 48,
    directRenderThreshold: 80,
  });
  assert.equal(win2.poolSize, win1.poolSize);
  assert.equal(win2.startIndex, 110);
  assert.equal(win2.endIndex, 226);

  let unchangedSlots = 0;
  for (let i = 0; i < win1.poolSize; i++) {
    assert.equal(win2.slots[i].slot, i);
    if (win1.slots[i].index === win2.slots[i].index) {
      unchangedSlots++;
    }
  }
  assert.equal(unchangedSlots, win1.poolSize - 8);

  // Clamping at bottom preserves full poolSize and stays in bounds
  const bottom = computeRecycledTableWindow({
    itemCount: 1003,
    rowHeight: 32,
    viewportHeight: 640,
    scrollTop: 999999,
    overscan: 48,
    directRenderThreshold: 80,
  });
  assert.equal(bottom.poolSize, win1.poolSize);
  assert.equal(bottom.startIndex, 1003 - win1.poolSize);
  assert.equal(bottom.endIndex, 1003);
  assert.deepEqual(
    [...bottom.slots.map((s) => s.index)].sort((a, b) => a - b),
    Array.from({ length: bottom.poolSize }, (_, i) => bottom.startIndex + i)
  );
});
