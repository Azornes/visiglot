import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeEarlyRepairCandidates,
  applyRecastSnapshot,
  applySubtitlePassiveResult,
  buildSpeechBlocks,
  buildSubtitlePassivePacket,
  createRecastSnapshot,
} from './dubbingUpgrades.ts';
import type { SubtitleEntry } from '../types/index.ts';

function cue(
  index: number,
  startMs: number,
  endMs: number,
  text: string,
  speaker: string | null = 'Narrator',
  audioDuration = 0
): SubtitleEntry {
  return {
    id: `sub-${index}`,
    index,
    start_time: '00:00:00,000',
    end_time: '00:00:01,000',
    start_ms: startMs,
    end_ms: endMs,
    original_text: text,
    translated_text: text,
    is_edited: false,
    is_translated: true,
    open_style: '',
    close_style: '',
    style_name: 'Default',
    speaker,
    audio_file: audioDuration > 0 ? `clip_${index}.mp3` : null,
    audio_duration: audioDuration > 0 ? audioDuration : null,
    audio_quality_issues: [],
  };
}

test('buildSpeechBlocks groups consecutive same-speaker cues within gap and splits speaker changes', () => {
  const entries = [
    cue(0, 0, 1800, 'First part.', 'Alice', 1.0),
    cue(1, 2100, 4200, 'Second part.', 'Alice', 1.0),
    cue(2, 4300, 6000, 'Reply here.', 'Bob', 1.0),
  ];
  const blocks = buildSpeechBlocks(entries, { maxGapMs: 500 });
  assert.equal(blocks.length, 2);
  assert.deepEqual(blocks[0].entryIndices, [0, 1]);
  assert.equal(blocks[0].speaker, 'Alice');
  assert.deepEqual(blocks[1].entryIndices, [2]);
});

test('analyzeEarlyRepairCandidates detects multi-cue blocks finishing early', () => {
  const entries = [
    cue(0, 0, 2000, 'Sentence one.', 'Alice', 1.0),
    cue(1, 2400, 5000, 'Sentence two.', 'Alice', 1.0),
  ];
  const candidates = analyzeEarlyRepairCandidates(entries, {
    minShortfallMs: 1000,
    minShortfallPct: 20,
    minChildSpanMs: 800,
  });
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].proposedSplitAfterEntryIndex, 0);
  assert.equal(candidates[0].shortfallMs, 3000);
});

test('recast snapshot supports non-destructive before/after undo', () => {
  const before = [cue(0, 0, 1000, 'Hi', 'Alice', 0.9)];
  const after = [{ ...before[0], audio_file: 'clip_0_v2.mp3', audio_duration: 1.1 }];
  const snap = createRecastSnapshot('Alice', before, after);
  assert.equal(applyRecastSnapshot(after, snap, 'before')[0].audio_file, 'clip_0.mp3');
  assert.equal(applyRecastSnapshot(before, snap, 'after')[0].audio_file, 'clip_0_v2.mp3');
});

test('passive subtitle dispatch builds packet and applies returned JSON', () => {
  const entries = [cue(0, 0, 1000, 'Hello', 'Alice')];
  const pkt = buildSubtitlePassivePacket(entries, 'translate', 'pl');
  assert.equal(pkt.schema, 'visiglot.subtitles.dispatch.v1');
  const applied = applySubtitlePassiveResult(entries, '[{"index":0,"translatedText":"Cześć"}]');
  assert.equal(applied.appliedCount, 1);
  assert.equal(applied.updated[0].translated_text, 'Cześć');
});
