import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeSubtitleQa,
  applySubtitleQaAutoFix,
  computeHighCpsExtensionEndMs,
  computeSubtitleCps,
  getMaxVisualLineLength,
  isIntentionalSubtitleOverlap,
  smartWrapSubtitleLine,
  shiftSubtitleTimings,
  discoverGlossaryCandidates,
  applyTranslationMemoryToSubtitles,
  stripSubtitleFormatting,
} from './subtitleQa.ts';
import { TranslationMemoryCache, computeGlossaryFingerprint } from '../utils/translationMemory.ts';
import type { GlossaryEntry, SubtitleEntry } from '../types/index.ts';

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
    open_style: overrides.open_style ?? '',
    close_style: overrides.close_style ?? '',
    style_name: overrides.style_name ?? 'Default',
    ...overrides,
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
  // batch_artifact + tag_mismatch + long_line + high_cps (forward gap available) are fixable
  assert.equal(report.fixableCount, 4);
  assert.deepEqual([...report.affectedIndices].sort((a, b) => a - b), [1, 2]);
});

test('applySubtitleQaAutoFix extends high_cps cue into forward gap safely and updates end_time', () => {
  const entries: SubtitleEntry[] = [
    makeEntry({
      index: 1,
      start_time: '00:00:01,000',
      end_time: '00:00:02,000',
      start_ms: 1000,
      end_ms: 2000,
      // 44 chars -> needs 2000ms at 22 CPS (end_ms = 3000), plenty of gap before #2 (5000ms)
      translated_text: 'Ten napis ma dokladnie czterdziesci cztery!!',
    }),
    makeEntry({
      index: 2,
      start_time: '00:00:05,000',
      end_time: '00:00:06,000',
      start_ms: 5000,
      end_ms: 6000,
      // 44 chars -> needs 2000ms, but #3 starts at 6050ms -> cannot extend >=50ms keeping 80ms gap
      translated_text: 'Drugi napis bez miejsca z przodu na zmiane!',
    }),
    makeEntry({
      index: 3,
      start_time: '00:00:06,050',
      end_time: '00:00:07,050',
      start_ms: 6050,
      end_ms: 7050,
      // Last cue (>154 chars -> would need >7s, must cap cleanly at start_ms + 7000ms = 13050ms)
      translated_text:
        'Ostatni napis ma bardzo dużo tekstu i mnóstwo miejsca po końcu, więc mimo braku kolejnego napisu nie może przekroczyć maksymalnego limitu siedmiu sekund wyświetlania.',
    }),
  ];

  const report = analyzeSubtitleQa(entries, { maxCps: 22, maxLineChars: 200 });
  const cpsIssues = report.issues.filter((i) => i.kind === 'high_cps');
  assert.equal(cpsIssues.length, 3);
  assert.equal(cpsIssues[0].fixable, true);
  assert.equal(cpsIssues[1].fixable, false);
  assert.equal(cpsIssues[2].fixable, true);

  assert.equal(
    computeHighCpsExtensionEndMs(entries[1], entries[1].translated_text, entries[2], { maxCps: 22 }),
    null
  );

  const { updatedEntries, fixedCount } = applySubtitleQaAutoFix(entries, report.issues, {
    maxCps: 22,
    maxLineChars: 200,
  });
  assert.equal(fixedCount, 2);
  assert.equal(updatedEntries[0].end_ms, 3000);
  assert.equal(updatedEntries[0].end_time, '00:00:03,000');
  assert.ok(computeSubtitleCps(updatedEntries[0]) <= 22);
  assert.equal(updatedEntries[1].end_ms, 6000);
  assert.equal(updatedEntries[2].end_ms, 13050); // capped at start_ms (6050) + maxDurationMs (7000)
  assert.equal(updatedEntries[2].end_time, '00:00:13,050');
});

test('applySubtitleQaAutoFix strips batch prefix, restores leading ASS tags, smart-wraps long lines, and fixes timing overlaps', () => {
  const entries: SubtitleEntry[] = [
    makeEntry({
      index: 1,
      start_ms: 1000,
      end_ms: 3500,
      original_text: '{\\an8}Watch out for the crimson dragon guarding the ancient gate!',
      translated_text: '12. Uważaj na szkarłatnego smoka strzegącego starożytnej bramy!',
    }),
    makeEntry({
      index: 2,
      start_ms: 3100, // overlaps cue #1 by 400ms (same {\an8} top alignment -> real overlap)
      end_ms: 5200,
      original_text: '{\\an8}Run now!',
      translated_text: '{\\an8}Uciekaj teraz!',
    }),
  ];

  const report = analyzeSubtitleQa(entries, { maxLineChars: 42, isAssFormat: true });
  assert.equal(report.countsByKind.timing_overlap, 1);
  assert.equal(report.countsByKind.long_line, 1);

  const { updatedEntries, fixedCount } = applySubtitleQaAutoFix(entries, report.issues, {
    maxLineChars: 42,
    isAssFormat: true,
  });
  assert.equal(fixedCount, 4);
  assert.ok(updatedEntries[0].translated_text.startsWith('{\\an8}'));
  assert.ok(!updatedEntries[0].translated_text.includes('12. '));
  assert.ok(updatedEntries[0].translated_text.includes('\\N'));
  assert.ok(getMaxVisualLineLength(updatedEntries[0].translated_text) <= 42);
  assert.equal(updatedEntries[1].start_ms, 3500);

  const afterReport = analyzeSubtitleQa(updatedEntries, { maxLineChars: 42, isAssFormat: true });
  assert.equal(afterReport.countsByKind.batch_artifact, 0);
  assert.equal(afterReport.countsByKind.tag_mismatch, 0);
  assert.equal(afterReport.countsByKind.long_line, 0);
  assert.equal(afterReport.countsByKind.timing_overlap, 0);
});

test('isIntentionalSubtitleOverlap preserves ASS signs, different alignments, and dual-speaker overlaps', () => {
  const dialog = makeEntry({
    index: 1,
    start_ms: 1000,
    end_ms: 4000,
    style_name: 'Default',
    speaker: 'Hero',
    original_text: 'Let us move forward.',
    translated_text: 'Ruszajmy naprzód.',
  });
  const signByStyle = makeEntry({
    index: 2,
    start_ms: 1500,
    end_ms: 3500,
    style_name: 'Sign',
    original_text: 'Ancient Temple',
    translated_text: 'Starożytna Świątynia',
  });
  const signByPos = makeEntry({
    index: 3,
    start_ms: 2000,
    end_ms: 3800,
    style_name: 'Default',
    open_style: '{\\pos(640,120)}',
    original_text: 'Gate Entrance',
    translated_text: 'Wejście do bramy',
  });
  const topAlign = makeEntry({
    index: 4,
    start_ms: 2200,
    end_ms: 3900,
    style_name: 'Default',
    translated_text: '{\\an8}Napis na górze ekranu',
  });
  const otherSpeaker = makeEntry({
    index: 5,
    start_ms: 2400,
    end_ms: 3900,
    style_name: 'Default',
    speaker: 'Mentor',
    translated_text: 'Uważaj na pułapkę!',
  });

  assert.equal(isIntentionalSubtitleOverlap(dialog, signByStyle), true);
  assert.equal(isIntentionalSubtitleOverlap(dialog, signByPos), true);
  assert.equal(isIntentionalSubtitleOverlap(dialog, topAlign), true);
  assert.equal(isIntentionalSubtitleOverlap(dialog, otherSpeaker), true);
  assert.equal(isIntentionalSubtitleOverlap(dialog, dialog), false);

  const report = analyzeSubtitleQa([dialog, signByStyle, signByPos, topAlign, otherSpeaker], {
    isAssFormat: true,
  });
  assert.equal(report.countsByKind.timing_overlap, 0);

  const { updatedEntries, fixedCount } = applySubtitleQaAutoFix(
    [dialog, signByStyle, signByPos, topAlign, otherSpeaker],
    report.issues,
    { isAssFormat: true }
  );
  assert.equal(fixedCount, 0);
  assert.equal(updatedEntries[1].start_ms, 1500);
  assert.equal(updatedEntries[2].start_ms, 2000);
  assert.equal(updatedEntries[3].start_ms, 2200);
  assert.equal(updatedEntries[4].start_ms, 2400);
});

test('smartWrapSubtitleLine balances SRT and ASS lines cleanly without breaking words', () => {
  const srtWrapped = smartWrapSubtitleLine(
    'This is a deliberately long subtitle sentence that must be split cleanly.',
    42,
    false
  );
  assert.ok(srtWrapped.includes('\n'));
  assert.ok(getMaxVisualLineLength(srtWrapped) <= 42);

  const assWrapped = smartWrapSubtitleLine(
    '{\\an8}This is a deliberately long ASS subtitle sentence for testing.',
    42,
    true
  );
  assert.ok(assWrapped.startsWith('{\\an8}'));
  assert.ok(assWrapped.includes('\\N'));
  assert.ok(getMaxVisualLineLength(assWrapped) <= 42);
});

test('analyzeSubtitleQa flags timing_duration and glossary_mismatch issues', () => {
  const glossary: GlossaryEntry[] = [
    { id: 'g1', source: 'Soul Core', target: 'Rdzeń Duszy', source_lang: 'en', target_lang: 'pl', enabled: true },
  ];
  const entries: SubtitleEntry[] = [
    makeEntry({
      index: 1,
      start_ms: 0,
      end_ms: 400, // too short (< 700ms)
      original_text: 'Protect the Soul Core.',
      translated_text: 'Chroń jądro duszy.', // missing "Rdzeń Duszy"
    }),
    makeEntry({
      index: 2,
      start_ms: 1000,
      end_ms: 9500, // too long (> 7000ms)
      original_text: 'The Soul Core shines.',
      translated_text: 'Rdzeń Duszy lśni.',
    }),
  ];

  const report = analyzeSubtitleQa(entries, {
    glossaryEntries: glossary,
    sourceLang: 'en',
    targetLang: 'pl',
  });
  assert.equal(report.countsByKind.timing_duration, 2);
  assert.equal(report.countsByKind.glossary_mismatch, 1);
});

test('shiftSubtitleTimings shifts all or selected rows and clamps negative starts at 0', () => {
  const entries = [
    makeEntry({
      index: 1,
      start_ms: 300,
      end_ms: 1300,
      start_time: '00:00:00,300',
      end_time: '00:00:01,300',
    }),
    makeEntry({
      index: 2,
      start_ms: 2000,
      end_ms: 4000,
      start_time: '0:00:02.00',
      end_time: '0:00:04.00',
    }),
  ];

  const allShifted = shiftSubtitleTimings(entries, -500);
  assert.equal(allShifted.shiftedCount, 2);
  assert.equal(allShifted.updatedEntries[0].start_ms, 0);
  assert.equal(allShifted.updatedEntries[0].end_ms, 1000); // duration preserved
  assert.equal(allShifted.updatedEntries[0].start_time, '00:00:00,000');
  assert.equal(allShifted.updatedEntries[0].end_time, '00:00:01,000');
  assert.equal(allShifted.updatedEntries[1].start_ms, 1500);
  assert.equal(allShifted.updatedEntries[1].end_ms, 3500);
  assert.equal(allShifted.updatedEntries[1].start_time, '0:00:01.50');
  assert.equal(allShifted.updatedEntries[1].end_time, '0:00:03.50');

  const selectedOnly = shiftSubtitleTimings(entries, 250, [2]);
  assert.equal(selectedOnly.shiftedCount, 1);
  assert.equal(selectedOnly.updatedEntries[0].start_ms, 300);
  assert.equal(selectedOnly.updatedEntries[0].start_time, '00:00:00,300');
  assert.equal(selectedOnly.updatedEntries[1].start_ms, 2250);
  assert.equal(selectedOnly.updatedEntries[1].start_time, '0:00:02.25');

  const noOp = shiftSubtitleTimings(entries, 0);
  assert.equal(noOp.shiftedCount, 0);
  assert.equal(noOp.updatedEntries[0].start_ms, 300);
});

test('discoverGlossaryCandidates extracts recurring proper nouns and excludes existing glossary terms', () => {
  const entries = [
    makeEntry({ index: 1, original_text: 'Elder Wang entered the Crimson Sect hall.' }),
    makeEntry({ index: 2, original_text: 'The Crimson Sect respects Elder Wang deeply.' }),
    makeEntry({ index: 3, original_text: 'Wait for Elder Wang near the gate.' }),
  ];
  const existing: GlossaryEntry[] = [
    { id: '1', source: 'Crimson Sect', target: 'Szkarłatna Sekta', enabled: true },
  ];

  const candidates = discoverGlossaryCandidates(entries, existing, 2);
  assert.ok(candidates.some((c) => c.term === 'Elder Wang' && c.count === 3));
  assert.ok(!candidates.some((c) => c.term === 'Crimson Sect'));
});

test('applyTranslationMemoryToSubtitles pre-fills only untranslated rows from shared TM', () => {
  const tm = new TranslationMemoryCache({ persistToStorage: false });
  const fp = computeGlossaryFingerprint(false, []);
  tm.record({
    text: 'Opening theme song',
    translatedText: 'Piosenka otwierająca',
    sourceLang: 'en',
    targetLang: 'pl',
    provider: 'DeepL',
    glossaryFingerprint: fp,
  });

  const entries = [
    makeEntry({ index: 1, original_text: 'Opening theme song', translated_text: '', is_translated: false }),
    makeEntry({ index: 2, original_text: 'Opening theme song', translated_text: 'Już przetłumaczone', is_translated: true }),
    makeEntry({ index: 3, original_text: 'Unseen line', translated_text: '', is_translated: false }),
  ];

  const { updatedEntries, filledCount } = applyTranslationMemoryToSubtitles(entries, tm, {
    sourceLang: 'en',
    targetLang: 'pl',
    provider: 'DeepL',
    glossaryFingerprint: fp,
  });

  assert.equal(filledCount, 1);
  assert.equal(updatedEntries[0].translated_text, 'Piosenka otwierająca');
  assert.equal(updatedEntries[0].is_translated, true);
  assert.equal(updatedEntries[1].translated_text, 'Już przetłumaczone');
  assert.equal(updatedEntries[2].translated_text, '');
});

test('stripSubtitleFormatting strips ASS/HTML tags and converts \\N/\\n to newlines', () => {
  assert.equal(
    stripSubtitleFormatting('  {\\an8}<b>Line 1</b>\\NLine 2\\nLine 3  '),
    'Line 1\nLine 2\nLine 3'
  );
});
