import assert from 'node:assert/strict';
import test from 'node:test';
import { collectBatchAudioGroups, mapBatchAlignmentToEntries } from './batchAlignment.ts';
import type { SubtitleEntry } from '../types/index.ts';

function makeEntry(index: number, text: string, batchAudioFile?: string): SubtitleEntry {
  return {
    id: `s-${index}`,
    index,
    start_time: '00:00:01,000',
    end_time: '00:00:02,000',
    start_ms: 1000,
    end_ms: 2000,
    original_text: text,
    translated_text: text,
    is_edited: false,
    is_translated: true,
    open_style: '',
    close_style: '',
    style_name: 'Default',
    batch_audio_file: batchAudioFile ?? null,
  };
}

test('collectBatchAudioGroups groups entries sharing a batch source file', () => {
  const entries = [
    makeEntry(1, 'First line', 'batch_a.wav'),
    makeEntry(2, 'Second line', 'batch_a.wav'),
    makeEntry(3, 'Standalone line'),
    makeEntry(4, 'Third line', 'batch_b.wav'),
  ];
  const groups = collectBatchAudioGroups(entries);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].indices, [1, 2]);
  assert.deepEqual(groups[1].indices, [4]);
});

test('mapBatchAlignmentToEntries maps word spans sequentially to rows', () => {
  const entries = [
    makeEntry(1, 'Hello world', 'batch.wav'),
    makeEntry(2, 'Good morning', 'batch.wav'),
  ];
  const [group] = collectBatchAudioGroups(entries);
  const alignment = [
    { text: 'Hello', startTime: 0.1, endTime: 0.5 },
    { text: 'world!', startTime: 0.55, endTime: 1.0 },
    { text: 'Good', startTime: 2.0, endTime: 2.4 },
    { text: 'morning.', startTime: 2.45, endTime: 3.1 },
  ];

  const mapped = mapBatchAlignmentToEntries(group, alignment, entries);
  assert.equal(mapped.length, 2);
  assert.equal(mapped[0].entryIndex, 1);
  assert.equal(mapped[0].startTime, 0.1);
  assert.equal(mapped[0].endTime, 1.0);
  assert.equal(mapped[1].entryIndex, 2);
  assert.equal(mapped[1].startTime, 2.0);
  assert.equal(mapped[1].endTime, 3.1);
});
