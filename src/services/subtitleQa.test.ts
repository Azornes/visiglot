import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeSubtitleQa,
  applySubtitleQaAutoFix,
  computeSubtitleCps,
  getMaxVisualLineLength,
} from './subtitleQa.ts';
import type { SubtitleEntry } from '../types/index.ts';

function makeEntry(overrides: Partial<SubtitleEntry> & { index: number }): SubtitleEntry {
  return {
    index: overrides.index,
    start_time: overrides.start_time ?? '00:00:01,000',
    end_time: overrides.end_time ?? '00:00:03,000',
    start_ms: overrides.start_ms ?? 1000,
    end_ms: overrides.end_ms ?? 3000,
    original_text: overrides.original_text ?? 'Hello traveler.',
    translated_text: overrides.translated_text ?? 'Witaj wędrowcze.',
    is_translated: overrides.is_translated ?? true,
    is_edited: overrides.is_edited ?? false,
    open_style: '',
    close_style: '',
    style_name: 'Default',
  };
}

test('computeSubtitleCps ignores ASS and HTML tags when measuring reading speed', () => {
  const entry = makeEntry({
    index: 1,
    start_ms: 0,
    end_ms: 2000,
    translated_text: '{\\an8}<i>1234567890</i>',
  });
  assert.equal(computeSubtitleCps(entry), 5);
});

test('getMaxVisualLineLength measures longest line across explicit and ASS line breaks', () => {
  assert.equal(getMaxVisualLineLength('Short\\N{\\an8}This line is definitely longer'), 30);
});

test('analyzeSubtitleQa detects untranslated, high CPS, long line, missing ASS tag, and batch numbering', () => {
  const entries: SubtitleEntry[] = [
    makeEntry({
      index: 1,
      start_ms: 0,
      end_ms: 1000,
      original_text: '{\\an8}Look up at the gate!',
      translated_text: '1. Spójrz w górę na wielką starożytną bramę świątyni smoków!',
    }),
    makeEntry({
      index: 2,
      start_ms: 2000,
      end_ms: 5000,
      original_text: 'Hold the line.',
      translated_text: '',
      is_translated: false,
    }),
    makeEntry({
      index: 3,
      start_ms: 6000,
      end_ms: 9000,
      original_text: 'Clean line.',
      translated_text: 'Czysta linia.',
    }),
  ];

  const report = analyzeSubtitleQa(entries, { maxCps: 22, maxLineChars: 42 });
  assert.equal(report.countsByKind.batch_artifact, 1);
  assert.equal(report.countsByKind.tag_mismatch, 1);
  assert.equal(report.countsByKind.high_cps, 1);
  assert.equal(report.countsByKind.long_line, 1);
  assert.equal(report.countsByKind.untranslated, 1);
  assert.equal(report.fixableCount, 2);
  assert.deepEqual([...report.affectedIndices].sort((a, b) => a - b), [1, 2]);
});

test('applySubtitleQaAutoFix strips batch prefix and restores leading ASS override tags cleanly', () => {
  const entries: SubtitleEntry[] = [
    makeEntry({
      index: 1,
      original_text: '{\\an8}Watch out!',
      translated_text: '12. Uważaj!',
    }),
  ];
  const report = analyzeSubtitleQa(entries);
  const { updatedEntries, fixedCount } = applySubtitleQaAutoFix(entries, report.issues);
  assert.equal(fixedCount, 2);
  assert.equal(updatedEntries[0].translated_text, '{\\an8}Uważaj!');
  assert.equal(updatedEntries[0].is_edited, true);

  const afterReport = analyzeSubtitleQa(updatedEntries);
  assert.equal(afterReport.countsByKind.batch_artifact, 0);
  assert.equal(afterReport.countsByKind.tag_mismatch, 0);
});
