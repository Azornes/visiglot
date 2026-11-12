import test from 'node:test';
import assert from 'node:assert/strict';
import type { SubtitleEntry } from '../types/index.ts';
import {
  shiftTranslationsByIndices,
  shiftTranslationsRange,
  parseSubtitleInputBlock,
  cleanSubtitleResponseText,
} from './subtitleOperations.ts';

function createDummyEntries(): SubtitleEntry[] {
  return [
    {
      index: 1,
      start_time: '00:00:01,000',
      end_time: '00:00:02,000',
      start_ms: 1000,
      end_ms: 2000,
      original_text: 'Line 1 orig',
      translated_text: 'Line 1 trans',
      is_translated: true,
      is_edited: false,
    },
    {
      index: 2,
      start_time: '00:00:02,500',
      end_time: '00:00:03,500',
      start_ms: 2500,
      end_ms: 3500,
      original_text: 'Line 2 orig',
      translated_text: 'Line 2 trans',
      is_translated: true,
      is_edited: false,
    },
    {
      index: 3,
      start_time: '00:00:04,000',
      end_time: '00:00:05,000',
      start_ms: 4000,
      end_ms: 5000,
      original_text: 'Line 3 orig',
      translated_text: 'Line 3 trans',
      is_translated: true,
      is_edited: false,
    },
    {
      index: 4,
      start_time: '00:00:05,500',
      end_time: '00:00:06,500',
      start_ms: 5500,
      end_ms: 6500,
      original_text: 'Line 4 orig',
      translated_text: '',
      is_translated: false,
      is_edited: false,
    },
  ];
}

test('shiftTranslationsByIndices moves line up correctly', () => {
  const entries = createDummyEntries();
  const res = shiftTranslationsByIndices(entries, [2], 'up');
  assert.equal(res.changed, true);
  assert.deepEqual(res.newIndices, [1]);
  assert.equal(res.updatedEntries[0].translated_text, 'Line 2 trans');
  assert.equal(res.updatedEntries[0].is_translated, true);
  assert.equal(res.updatedEntries[1].translated_text, '');
  assert.equal(res.updatedEntries[1].is_translated, false);
});

test('shiftTranslationsByIndices blocks shifting up when index is 1', () => {
  const entries = createDummyEntries();
  const res = shiftTranslationsByIndices(entries, [1], 'up');
  assert.equal(res.changed, false);
  assert.equal(res.updatedEntries[0].translated_text, 'Line 1 trans');
});

test('shiftTranslationsByIndices moves lines down correctly', () => {
  const entries = createDummyEntries();
  const res = shiftTranslationsByIndices(entries, [2], 'down');
  assert.equal(res.changed, true);
  assert.deepEqual(res.newIndices, [3]);
  assert.equal(res.updatedEntries[2].translated_text, 'Line 2 trans');
  assert.equal(res.updatedEntries[1].translated_text, '');
});

test('shiftTranslationsByIndices blocks shifting down when index is at max', () => {
  const entries = createDummyEntries();
  const res = shiftTranslationsByIndices(entries, [4], 'down');
  assert.equal(res.changed, false);
});

test('shiftTranslationsRange shifts down from startIndex', () => {
  const entries = createDummyEntries();
  // shift down starting from index 0 (Line 1)
  const res = shiftTranslationsRange(entries, 0, 'down');
  assert.equal(res.changed, true);
  assert.equal(res.updatedEntries[0].translated_text, '');
  assert.equal(res.updatedEntries[1].translated_text, 'Line 1 trans');
  assert.equal(res.updatedEntries[2].translated_text, 'Line 2 trans');
  assert.equal(res.updatedEntries[3].translated_text, 'Line 3 trans');
});

test('shiftTranslationsRange shifts up from startIndex', () => {
  const entries = createDummyEntries();
  // shift up starting from index 1 (Line 2)
  const res = shiftTranslationsRange(entries, 1, 'up');
  assert.equal(res.changed, true);
  assert.equal(res.updatedEntries[0].translated_text, 'Line 1 trans'); // untouched
  assert.equal(res.updatedEntries[1].translated_text, 'Line 3 trans'); // Line 3 moved up to Line 2
  assert.equal(res.updatedEntries[2].translated_text, ''); // Line 4 was empty
  assert.equal(res.updatedEntries[3].translated_text, '');
});

test('parseSubtitleInputBlock parses simple lines and normalizes CRLF', () => {
  const input = "Line one\r\nLine two\nLine three\r\n";
  const lines = parseSubtitleInputBlock(input);
  assert.deepEqual(lines, ['Line one', 'Line two', 'Line three']);
});

test('parseSubtitleInputBlock strips numeric prefixes by default', () => {
  const input = "1. First line\n2.  Second line\n03) Third line\n4) Fourth line";
  const lines = parseSubtitleInputBlock(input);
  assert.deepEqual(lines, ['First line', 'Second line', 'Third line', 'Fourth line']);
});

test('parseSubtitleInputBlock preserves numbering when stripLineNumbers is false', () => {
  const input = "1. First\n2. Second";
  const lines = parseSubtitleInputBlock(input, { stripLineNumbers: false });
  assert.deepEqual(lines, ['1. First', '2. Second']);
});

test('parseSubtitleInputBlock respects filterEmpty options', () => {
  const input = "Line 1\n\n   \nLine 2";
  assert.deepEqual(parseSubtitleInputBlock(input, { filterEmpty: true }), ['Line 1', 'Line 2']);
  assert.deepEqual(parseSubtitleInputBlock(input, { filterEmpty: false }), ['Line 1', '', '', 'Line 2']);
});

test('parseSubtitleInputBlock handles empty input cleanly', () => {
  assert.deepEqual(parseSubtitleInputBlock(''), []);
  assert.deepEqual(parseSubtitleInputBlock('   \n  \n'), []);
});

test('cleanSubtitleResponseText returns cleaned text block with stripped numbers', () => {
  const input = "1. Hello\r\n2. World";
  assert.equal(cleanSubtitleResponseText(input), "Hello\nWorld");
  assert.equal(cleanSubtitleResponseText(''), '');
});
