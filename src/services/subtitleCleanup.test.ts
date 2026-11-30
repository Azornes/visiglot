import test from 'node:test';
import assert from 'node:assert/strict';
import type { SubtitleEntry, SubtitleProject } from '../types/index.ts';
import {
  extractSubtitleProjectContext,
  learnCleanupRulesFromDeletion,
  analyzeSubtitleCleanup,
  ignoreCleanupCandidate,
  detectOutroTimeJumpIndices,
} from './subtitleCleanup.ts';

function makeEntry(
  index: number,
  original_text: string,
  start_ms: number,
  end_ms: number,
  style_name = 'Default'
): SubtitleEntry {
  return {
    index,
    start_time: '0:00:00.00',
    end_time: '0:00:02.00',
    start_ms,
    end_ms,
    original_text,
    translated_text: '',
    is_edited: false,
    is_translated: false,
    open_style: '',
    close_style: '',
    style_name,
  };
}

function makeProject(
  source_file: string,
  entries: SubtitleEntry[],
  headers: string[] = []
): SubtitleProject {
  return {
    source_file,
    target_language: 'Polish',
    chunk_size: 50,
    format: 'ass',
    headers,
    entries,
  };
}

test('extractSubtitleProjectContext normalizes series and fansub author across episodes', () => {
  const ep45 = extractSubtitleProjectContext({
    source_file: 'D:/Donghua/[Hall_of_C] Renegade Immortal - EP45 [1080p][HEVC].ass',
    headers: ['Title: Renegade Immortal 45', 'Original Translation: Hall_of_C'],
  });
  const ep46 = extractSubtitleProjectContext({
    source_file: 'D:/Donghua/[Hall_of_C] Renegade Immortal - EP46 [1080p][HEVC].ass',
    headers: ['Title: Renegade Immortal 46', 'Original Translation: Hall_of_C'],
  });

  assert.equal(ep45.seriesKey, 'renegade immortal');
  assert.equal(ep46.seriesKey, 'renegade immortal');
  assert.equal(ep45.authorKey, 'hall_of_c');
  assert.equal(ep46.authorKey, 'hall_of_c');
});

test('learns music lyrics, empty lines, and outro timestamp-jump signs from episode 1 and flags episode 2', () => {
  const ep1Entries: SubtitleEntry[] = [];
  for (let i = 1; i <= 25; i++) {
    ep1Entries.push(makeEntry(i, `Dialogue line ${i}`, i * 4000, i * 4000 + 3000));
  }
  // Ending song lines (like screenshot 212-232)
  ep1Entries.push(makeEntry(26, '♪ By tonight borrowed moonlight ♪', 1_260_000, 1_264_000));
  ep1Entries.push(makeEntry(27, '♪ Forgetting moons too wax and wane ♪', 1_265_000, 1_269_000));
  ep1Entries.push(makeEntry(28, '♪ Shadows stretch unruly and vast ♪', 1_270_000, 1_274_000));
  // Empty + timestamp jump back to 0:01:13 with single chars (like screenshot 233-240)
  ep1Entries.push(makeEntry(29, '', 73_140, 74_060));
  ep1Entries.push(makeEntry(30, '因', 72_940, 74_060));
  ep1Entries.push(makeEntry(31, '因', 74_060, 77_100));

  const ep1 = makeProject('C:/Subs/[FansubX] Xian Ni - 01 [1080p].ass', ep1Entries);
  const deletedFromEp1 = ep1Entries.slice(25); // 26..31

  const { updatedRules } = learnCleanupRulesFromDeletion(ep1, deletedFromEp1, []);
  assert.ok(updatedRules.some((r) => r.kind === 'music_lyrics'));
  assert.ok(updatedRules.some((r) => r.kind === 'empty_line'));
  assert.ok(updatedRules.some((r) => r.kind === 'outro_time_jump'));
  assert.ok(updatedRules.some((r) => r.kind === 'exact_text' && r.pattern === '因'));

  // Now load Episode 2 from the SAME author / series (even with only 2 music lines)
  const ep2Entries: SubtitleEntry[] = [];
  for (let i = 1; i <= 25; i++) {
    ep2Entries.push(makeEntry(i, `New episode dialogue ${i}`, i * 4000, i * 4000 + 3000));
  }
  ep2Entries.push(makeEntry(26, '♪ Different ending lyric A ♪', 1_260_000, 1_264_000));
  ep2Entries.push(makeEntry(27, '♪ Different ending lyric B ♪', 1_265_000, 1_269_000));
  ep2Entries.push(makeEntry(28, '   ', 73_000, 74_000));
  ep2Entries.push(makeEntry(29, '因', 74_000, 76_000));

  const ep2 = makeProject('C:/Subs/[FansubX] Xian Ni - 02 [1080p].ass', ep2Entries);
  const analysis = analyzeSubtitleCleanup(ep2, updatedRules, true);

  assert.equal(analysis.candidates.length, 4);
  assert.deepEqual(
    analysis.candidates.map((c) => c.entryIndex),
    [26, 27, 28, 29]
  );
  assert.equal(analysis.byRow.get(26)?.reason, 'learned_music');
  assert.equal(analysis.byRow.get(28)?.reason, 'empty_line');
});

test('learns custom ASS style_name deletion and applies to another series by the same author', () => {
  const epA = makeProject('C:/Subs/[StudioZ] Series A - 01.ass', [
    makeEntry(1, 'Hello!', 1000, 3000, 'Default'),
    makeEntry(2, 'How are you?', 4000, 6000, 'Default'),
    makeEntry(3, 'Credit 1', 10_000, 12_000, 'EndCard'),
    makeEntry(4, 'Credit 2', 12_000, 14_000, 'EndCard'),
  ]);
  const { updatedRules } = learnCleanupRulesFromDeletion(
    epA,
    epA.entries.slice(2),
    []
  );

  // Another series from the same author [StudioZ]
  const epB = makeProject('C:/Subs/[StudioZ] Series B - 05.ass', [
    makeEntry(1, 'Dialogue line', 1000, 3000, 'Default'),
    makeEntry(2, 'Sponsor / End card', 10_000, 12_000, 'EndCard'),
  ]);

  const analysis = analyzeSubtitleCleanup(epB, updatedRules, true);
  assert.equal(analysis.candidates.length, 1);
  assert.equal(analysis.candidates[0].entryIndex, 2);
  assert.equal(analysis.candidates[0].reason, 'learned_style');
  assert.equal(analysis.candidates[0].scope, 'author');
});

test('ignoreCleanupCandidate suppresses future highlights for that pattern in the series', () => {
  const entries: SubtitleEntry[] = [];
  for (let i = 1; i <= 22; i++) {
    entries.push(makeEntry(i, `Dialogue ${i}`, i * 4000, i * 4000 + 3000));
  }
  entries.push(makeEntry(23, '♪ Song A ♪', 90_000, 93_000));
  entries.push(makeEntry(24, '♪ Song B ♪', 94_000, 97_000));
  entries.push(makeEntry(25, '♪ Song C ♪', 98_000, 101_000));

  const project = makeProject('C:/Subs/Show X - 03.ass', entries);
  const initial = analyzeSubtitleCleanup(project, [], true);
  assert.equal(initial.candidates.length, 3);

  const nextRules = ignoreCleanupCandidate(initial.candidates[0], initial.context, []);
  const afterIgnore = analyzeSubtitleCleanup(project, nextRules, true);
  assert.equal(afterIgnore.candidates.length, 0);
});

test('detectOutroTimeJumpIndices ignores normal chronological lines and catches trailing backward jumps', () => {
  const entries: SubtitleEntry[] = [];
  for (let i = 1; i <= 20; i++) {
    entries.push(makeEntry(i, `Line ${i}`, i * 10_000, i * 10_000 + 4000));
  }
  // Max end is 204_000 (> 120s). Tail entries jump back to 10_000 (> 60s jump)
  entries.push(makeEntry(21, '因', 10_000, 12_000));
  entries.push(makeEntry(22, '果', 12_000, 14_000));

  const jumps = detectOutroTimeJumpIndices(entries);
  assert.deepEqual([...jumps], [21, 22]);
});

test('does NOT flag mid-episode character title/sign overlays or isolated single music lines', () => {
  const entries: SubtitleEntry[] = [];
  for (let i = 1; i <= 20; i++) {
    entries.push(makeEntry(i, `Dialogue ${i}`, i * 10_000, i * 10_000 + 3000, 'Default'));
  }
  // Mid-episode character intro overlay (like screenshot line 136) under Title/Sign/Note/FX style
  entries[8] = makeEntry(9, 'Huang Tian {\\fs40} Five-star Fight Saint', 90_000, 92_000, 'Title');
  entries[9] = makeEntry(10, 'Nine Serene Underworld Spring', 100_000, 102_000, 'Sign');
  entries[10] = makeEntry(11, '♪ Humming one line ♪', 110_000, 112_000, 'Default');

  const project = makeProject('D:/Donghua/[Author] BTTH - 135.ass', entries);
  const analysis = analyzeSubtitleCleanup(project, [], true);
  assert.equal(analysis.candidates.length, 0);
});
