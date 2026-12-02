import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectDubbingQualityReviewItems,
  filterAndSortQualityReviewItems,
  formatSubtitleTimestampMs,
  parseSubtitleTimestampMs,
} from './dubbingQualityReview.ts';
import type { SubtitleEntry } from '../types/index.ts';

function makeEntry(index: number, overrides: Partial<SubtitleEntry> = {}): SubtitleEntry {
  return {
    id: `s-${index}`,
    index,
    start_time: '00:00:01,000',
    end_time: '00:00:03,000',
    start_ms: 1000,
    end_ms: 3000,
    original_text: 'Original',
    translated_text: 'Tłumaczenie',
    is_edited: false,
    is_translated: true,
    open_style: '',
    close_style: '',
    style_name: 'Default',
    ...overrides,
  };
}

test('parseSubtitleTimestampMs and formatSubtitleTimestampMs support SRT, VTT, and ASS formats', () => {
  assert.equal(parseSubtitleTimestampMs('00:01:02,350'), 62350);
  assert.equal(parseSubtitleTimestampMs('00:01:02.350'), 62350);
  assert.equal(parseSubtitleTimestampMs('0:01:02.35'), 62350);

  assert.equal(formatSubtitleTimestampMs(62350, '00:00:00,000'), '00:01:02,350');
  assert.equal(formatSubtitleTimestampMs(62350, '00:00:00.000'), '00:01:02.350');
  assert.equal(formatSubtitleTimestampMs(62350, '0:00:00.00'), '0:01:02.35');
});

test('collectDubbingQualityReviewItems and filterAndSortQualityReviewItems prioritize errors', () => {
  const entries = [
    makeEntry(1, { speaker: 'Alice' }),
    makeEntry(2, {
      speaker: 'Bob',
      audio_file: 'b.mp3',
      audio_duration: 4.5,
      timing_quality: 'too-long',
      verification_score: 0.45,
    }),
  ];
  const items = collectDubbingQualityReviewItems(entries);
  assert.ok(items.some((i) => i.index === 1 && i.category === 'not-generated'));
  assert.ok(items.some((i) => i.index === 2 && i.severity === 'error'));

  const errorsOnly = filterAndSortQualityReviewItems(items, 'errors', 'bob', 'severity');
  assert.equal(errorsOnly.length, 2);
  assert.equal(errorsOnly[0].speaker, 'Bob');

  const edgeEntries = [
    makeEntry(3, { dub_status: 'failed', dub_error: 'timeout' }),
    makeEntry(4, {
      audio_file: 'c.mp3',
      timing_quality: 'needs-speedup',
      audio_duration: 2.3,
      audio_quality: 'warning',
      audio_quality_issues: ['low volume'],
    }),
  ];
  const qaMap = new Map([[4, [{ rowIndex: 4, kind: 'cps_high' as const, severity: 'warning' as const, detail: '28 cps' }]]]);
  const edgeItems = collectDubbingQualityReviewItems(edgeEntries, qaMap);
  assert.equal(edgeItems[0].category, 'generation');
  assert.equal(edgeItems[0].severity, 'error');
  assert.ok(edgeItems.some((i) => i.index === 4 && i.category === 'timing' && i.severity === 'warning'));
  assert.ok(edgeItems.some((i) => i.index === 4 && i.category === 'audio' && i.severity === 'warning'));
  assert.ok(edgeItems.some((i) => i.index === 4 && i.category === 'subtitle-quality'));
});
