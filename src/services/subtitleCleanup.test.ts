import test from 'node:test';
import assert from 'node:assert/strict';
import type { SubtitleEntry, SubtitleProject } from '../types/index.ts';
import {
  extractSubtitleProjectContext,
  learnCleanupRulesFromDeletion,
  analyzeSubtitleCleanup,
  ignoreCleanupCandidate,
  detectOutroTimeJumpIndices,
  normalizeCleanupText,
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

test('never flags dominant ASS styles (>30%) or any non-empty style/music lines in the middle of an episode', () => {
  const entries: SubtitleEntry[] = [];
  for (let i = 1; i <= 100; i++) {
    entries.push(makeEntry(i, `Dialogue ${i}`, i * 5000, i * 5000 + 3000, 'Default'));
  }
  // Even if a stale learned rule or built-in OP/ED style appears in the middle (pos 30..45) or dominates (>30%)
  for (let i = 30; i <= 75; i++) {
    entries[i] = makeEntry(i + 1, `Story or insert line ${i}`, (i + 1) * 5000, (i + 1) * 5000 + 3000, 'OP');
  }
  const project = makeProject('D:/Donghua/FSP - Battle Through The Heavens NF - 200 subs 5 eng.ass', entries);
  const staleRules = [
    {
      id: 'style_name::fsp - battle through the heavens nf::op',
      kind: 'style_name' as const,
      pattern: 'op',
      series_key: 'fsp - battle through the heavens nf',
      author_key: null,
      hits: 3,
      ignored: false,
      updated_at: Date.now(),
    },
  ];
  const analysis = analyzeSubtitleCleanup(project, staleRules, true);
  // OP covers 46/100 (>30%) AND middle lines (18..65) are mid-episode -> must NOT flag mid-episode or dominant style
  assert.equal(
    analysis.candidates.filter((c) => c.entryIndex >= 19 && c.entryIndex <= 64).length,
    0
  );
  assert.equal(analysis.summaryCounts.style, 0);
});

test('learns custom ASS style_name deletion and applies to another series by the same author', () => {
  const epAEntries: SubtitleEntry[] = [];
  for (let i = 1; i <= 18; i++) {
    epAEntries.push(makeEntry(i, `Dialogue ${i}`, i * 3000, i * 3000 + 2000, 'Default'));
  }
  epAEntries.push(makeEntry(19, 'Credit 1', 60_000, 62_000, 'EndCard'));
  epAEntries.push(makeEntry(20, 'Credit 2', 62_000, 64_000, 'EndCard'));

  const epA = makeProject('C:/Subs/[StudioZ] Series A - 01.ass', epAEntries);
  const { updatedRules } = learnCleanupRulesFromDeletion(
    epA,
    epA.entries.slice(18),
    []
  );

  // Another series from the same author [StudioZ], with EndCard at the end (outro zone)
  const epBEntries: SubtitleEntry[] = [];
  for (let i = 1; i <= 18; i++) {
    epBEntries.push(makeEntry(i, `Dialogue ${i}`, i * 3000, i * 3000 + 2000, 'Default'));
  }
  epBEntries.push(makeEntry(19, 'Sponsor / End card', 60_000, 62_000, 'EndCard'));

  const epB = makeProject('C:/Subs/[StudioZ] Series B - 05.ass', epBEntries);

  const analysis = analyzeSubtitleCleanup(epB, updatedRules, true);
  assert.equal(analysis.candidates.length, 1);
  assert.equal(analysis.candidates[0].entryIndex, 19);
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

test('catches part-1 ending song (♪) + 0:01:13 short sign block inside a 2-part 492-line file without flagging part-2 dialogue', () => {
  const entries: SubtitleEntry[] = [];
  // Part 1 dialogue (1..207, 0:00:05 .. 0:19:07)
  for (let i = 1; i <= 207; i++) {
    entries.push(makeEntry(i, `Part 1 dialogue ${i}`, i * 5500, i * 5500 + 3000));
  }
  // Part 1 ending song (208..228, 0:20:11 .. 0:21:36)
  for (let i = 208; i <= 228; i++) {
    entries.push(makeEntry(i, `♪ Ending lyric ${i} ♪`, 1_200_000 + (i - 208) * 4000, 1_203_500 + (i - 208) * 4000));
  }
  // Appended empty + 0:01:13 signs (229..239)
  entries.push(makeEntry(229, '', 73_220, 74_140));
  entries.push(makeEntry(230, '', 74_140, 77_020));
  for (let i = 231; i <= 238; i++) {
    entries.push(makeEntry(i, i % 2 === 0 ? '因' : '果', 73_000 + (i - 231) * 500, 74_500 + (i - 231) * 500));
  }
  entries.push(makeEntry(239, '', 78_020, 78_940));
  // Part 2 dialogue (240..492)
  for (let i = 240; i <= 492; i++) {
    entries.push(makeEntry(i, `Part 2 normal dialogue line ${i}`, (i - 239) * 4500, (i - 239) * 4500 + 3000));
  }

  const project = makeProject('D:/Donghua/[FSP] Battle Through The Heavens NF - 200 [4K].ass', entries);
  const analysis = analyzeSubtitleCleanup(project, [], true);

  const flaggedIndices = analysis.candidates.map((c) => c.entryIndex);
  // All 208..239 must be flagged
  for (let i = 208; i <= 239; i++) {
    assert.ok(flaggedIndices.includes(i), `Expected line ${i} to be flagged`);
  }
  // None of Part 1 (1..207) or Part 2 (240..492) dialogue may be flagged
  assert.equal(flaggedIndices.filter((idx) => idx <= 207 || idx >= 240).length, 0);
});

test('normalizeCleanupText strips ASS/HTML tags, line breaks, and normalizes case/NFKC', () => {
  assert.equal(
    normalizeCleanupText('{\\an8}<i>Hello\\NWorld</i>   ＦＩＮ'),
    'hello world fin'
  );
  assert.equal(normalizeCleanupText(''), '');
});
