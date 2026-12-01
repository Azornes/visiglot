import test from 'node:test';
import assert from 'node:assert/strict';
import {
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
