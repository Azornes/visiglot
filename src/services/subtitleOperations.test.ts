import test from 'node:test';
import assert from 'node:assert/strict';
import type { SubtitleEntry } from '../types/index.ts';
import {
  shiftTranslationsByIndices,
  shiftTranslationsRange,
  parseSubtitleInputBlock,
  cleanSubtitleResponseText,
  isSubtitleFilePath,
  isVideoFilePath,
  isSupportedSubtitleOrVideoPath,
  extractFileNameFromPath,
  categorizeDroppedFiles,
  createQueueItemsFromPaths,
  isDragEventWithFiles,
  buildSubtitlePrompt,
  resolveSuggestedExportPath,
  alignSubtitleSequences,
  isGraphicSubtitleCodec,
  findSingleAutoExtractableTrack,
  tryAutoExtractSingleVideoTrack,
  normalizeSecondaryScalePercent,
  normalizeSecondaryAlphaPercent,
  mergeSubtitleChunkTranslations,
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

test('isSubtitleFilePath recognizes .srt, .ass, .ssa with case insensitivity', () => {
  assert.equal(isSubtitleFilePath('C:\\Movies\\film.srt'), true);
  assert.equal(isSubtitleFilePath('film.SRT'), true);
  assert.equal(isSubtitleFilePath('/home/user/anime.ass'), true);
  assert.equal(isSubtitleFilePath('subs.SSA'), true);
  assert.equal(isSubtitleFilePath('video.mp4'), false);
  assert.equal(isSubtitleFilePath('doc.pdf'), false);
  assert.equal(isSubtitleFilePath(''), false);
});

test('isVideoFilePath recognizes .mkv, .mp4, .webm, .avi with case insensitivity', () => {
  assert.equal(isVideoFilePath('C:\\Movies\\film.mkv'), true);
  assert.equal(isVideoFilePath('clip.MP4'), true);
  assert.equal(isVideoFilePath('/var/media.webm'), true);
  assert.equal(isVideoFilePath('test.AVI'), true);
  assert.equal(isVideoFilePath('clip.mov'), true);
  assert.equal(isVideoFilePath('recording.M4V'), true);
  assert.equal(isVideoFilePath('stream.ts'), true);
  assert.equal(isVideoFilePath('video.flv'), true);
  assert.equal(isVideoFilePath('subtitles.srt'), false);
  assert.equal(isVideoFilePath(''), false);
});

test('isSupportedSubtitleOrVideoPath handles both media categories', () => {
  assert.equal(isSupportedSubtitleOrVideoPath('episode.srt'), true);
  assert.equal(isSupportedSubtitleOrVideoPath('episode.mkv'), true);
  assert.equal(isSupportedSubtitleOrVideoPath('image.png'), false);
});

test('extractFileNameFromPath handles Windows and POSIX paths', () => {
  assert.equal(extractFileNameFromPath('C:\\Users\\User\\Videos\\Episode01.srt'), 'Episode01.srt');
  assert.equal(extractFileNameFromPath('/home/user/subs/sub_jp.ass'), 'sub_jp.ass');
  assert.equal(extractFileNameFromPath('plain_file.srt'), 'plain_file.srt');
  assert.equal(extractFileNameFromPath(''), '');
});

test('categorizeDroppedFiles splits mixed input cleanly', () => {
  const paths = [
    'C:\\subs\\ep1.srt',
    'C:\\subs\\ep2.ASS',
    'D:\\videos\\raw.mkv',
    'D:\\videos\\trailer.mp4',
    'notes.txt',
    'image.jpg',
  ];

  const result = categorizeDroppedFiles(paths);
  assert.deepEqual(result.subtitlePaths, ['C:\\subs\\ep1.srt', 'C:\\subs\\ep2.ASS']);
  assert.deepEqual(result.videoPaths, ['D:\\videos\\raw.mkv', 'D:\\videos\\trailer.mp4']);
  assert.deepEqual(result.allValidPaths, [
    'C:\\subs\\ep1.srt',
    'C:\\subs\\ep2.ASS',
    'D:\\videos\\raw.mkv',
    'D:\\videos\\trailer.mp4',
  ]);
  assert.deepEqual(result.invalidPaths, ['notes.txt', 'image.jpg']);
});

test('createQueueItemsFromPaths generates valid pending queue entries', () => {
  const items = createQueueItemsFromPaths(['C:\\ep1.srt', 'C:\\ep2.ass']);
  assert.equal(items.length, 2);
  assert.equal(items[0].fileName, 'ep1.srt');
  assert.equal(items[0].filePath, 'C:\\ep1.srt');
  assert.equal(items[0].status, 'pending');
  assert.equal(items[1].fileName, 'ep2.ass');
  assert.ok(items[0].id && items[1].id);
  assert.notEqual(items[0].id, items[1].id);
});

test('isDragEventWithFiles discriminates file drags from internal text selection drags', () => {
  // OS file drop (Explorer)
  assert.equal(isDragEventWithFiles(['Files']), true);
  assert.equal(isDragEventWithFiles(['text/plain', 'Files']), true);
  assert.equal(isDragEventWithFiles(null, [{ kind: 'file' }]), true);

  // Selected DOM text drag
  assert.equal(isDragEventWithFiles(['text/plain']), false);
  assert.equal(isDragEventWithFiles(['text/plain', 'text/html']), false);
  assert.equal(isDragEventWithFiles(['text/html'], [{ kind: 'string' }]), false);

  // Empty / undefined cases
  assert.equal(isDragEventWithFiles([]), false);
  assert.equal(isDragEventWithFiles(null), false);
  assert.equal(isDragEventWithFiles(undefined), false);
});

test('buildSubtitlePrompt generates well-formed prompts for different profiles and custom prompts', () => {
  const entries: SubtitleEntry[] = [
    {
      index: 1,
      start_time: '00:00:01,000',
      end_time: '00:00:02,000',
      start_ms: 1000,
      end_ms: 2000,
      original_text: 'Hello world,\nhow are you?',
      translated_text: '',
      is_translated: false,
      is_edited: false,
    },
    {
      index: 2,
      start_time: '00:00:02,500',
      end_time: '00:00:03,500',
      start_ms: 2500,
      end_ms: 3500,
      original_text: 'The sword spirit awakens.',
      translated_text: '',
      is_translated: false,
      is_edited: false,
    },
  ];

  // 1. General profile with Polish target
  const pGeneral = buildSubtitlePrompt(entries, { targetLang: 'pl', promptProfile: 'general' });
  assert.ok(pGeneral.includes('Translate the following numbered subtitle lines into Polish.'));
  assert.ok(pGeneral.includes('1. Hello world, how are you?'));
  assert.ok(pGeneral.includes('2. The sword spirit awakens.'));

  // 2. English-Polish profile
  const pEngPl = buildSubtitlePrompt(entries, { targetLang: 'pl', promptProfile: 'english_polish' });
  assert.ok(pEngPl.includes('Just translate the following sentences into Polish.'));
  assert.ok(pEngPl.includes('For example:\n1. Hello world\n2. How are you?'));
  assert.ok(pEngPl.includes('1. Hello world, how are you?'));
  assert.ok(pEngPl.includes('2. The sword spirit awakens.'));

  // 3. Chinese Cultivation profile
  const pCult = buildSubtitlePrompt(entries, { targetLang: 'pl', promptProfile: 'chinese_cultivation' });
  assert.ok(pCult.includes('Donghua / Xianxia'));
  assert.ok(pCult.includes('1. Hello world, how are you?'));

  // 4. Custom prompt takes precedence
  const pCustom = buildSubtitlePrompt(entries, {
    customPrompt: 'Translate like a pirate:',
  });
  assert.ok(pCustom.startsWith('Translate like a pirate:'));
  assert.ok(pCustom.includes('1. Hello world, how are you?'));
  assert.ok(pCustom.includes('2. The sword spirit awakens.'));
});

test('resolveSuggestedExportPath resolves to original video directory when extracted from video', () => {
  // Scenario 1: Extracted from video (mkv) -> exports to video folder with _PL.ass
  const path1 = resolveSuggestedExportPath({
    projectSourceFile: 'C:\\Users\\User\\AppData\\Local\\Temp\\extracted_sub_0_ce9cc5e7-4ab0-40.ass',
    originVideoFile: 'D:\\Anime\\[BonoboSubs][4k]Renegade Immortal - 仙逆 Xian Ni - 149.mkv',
    targetLanguage: 'Polish',
    format: 'ass',
    mergeDualSubs: false,
  });
  assert.equal(
    path1,
    'D:\\Anime\\[BonoboSubs][4k]Renegade Immortal - 仙逆 Xian Ni - 149_PL.ass'
  );

  // Scenario 2: Extracted from video with SRT format -> exports to video folder with _PL.srt
  const path2 = resolveSuggestedExportPath({
    projectSourceFile: 'C:\\Users\\User\\AppData\\Local\\Temp\\extracted_sub_0_abc.srt',
    originVideoFile: 'D:\\Movies\\Film.mp4',
    targetLanguage: 'pl',
    format: 'srt',
    mergeDualSubs: false,
  });
  assert.equal(path2, 'D:\\Movies\\Film_PL.srt');

  // Scenario 3: Extracted from video with Dual-Subs enabled -> forces .ass
  const path3 = resolveSuggestedExportPath({
    projectSourceFile: 'C:\\Users\\User\\AppData\\Local\\Temp\\extracted_sub_0_abc.srt',
    originVideoFile: 'D:\\Movies\\Film.mp4',
    targetLanguage: 'de',
    format: 'srt',
    mergeDualSubs: true,
  });
  assert.equal(path3, 'D:\\Movies\\Film_DE.ass');

  // Scenario 4: Regular standalone subtitle file (no originVideoFile)
  const path4 = resolveSuggestedExportPath({
    projectSourceFile: 'C:\\Subtitles\\Episode01.srt',
    targetLanguage: 'pl',
    format: 'srt',
    mergeDualSubs: false,
  });
  assert.equal(path4, 'C:\\Subtitles\\Episode01_PL.srt');

  // Scenario 5: POSIX paths
  const path5 = resolveSuggestedExportPath({
    projectSourceFile: '/tmp/extracted_sub.ass',
    originVideoFile: '/home/user/videos/movie.mkv',
    targetLanguage: 'en',
    format: 'ass',
  });
  assert.equal(path5, '/home/user/videos/movie_EN.ass');

  // Scenario 6: Case-insensitive .ASS extension and full language name normalization without originVideoFile
  const path6 = resolveSuggestedExportPath({
    projectSourceFile: 'D:\\Shows\\Episode02.ASS',
    targetLanguage: 'Polish',
    mergeDualSubs: false,
  });
  assert.equal(path6, 'D:\\Shows\\Episode02_PL.ass');

  const path7 = resolveSuggestedExportPath({
    projectSourceFile: 'D:\\Shows\\Episode02.SRT',
    targetLanguage: 'German',
    mergeDualSubs: true,
  });
  assert.equal(path7, 'D:\\Shows\\Episode02_DE.ass');
});

test('parseSubtitleInputBlock preserves gaps in numbered lines when preserveNumberedGaps is enabled', () => {
  const input = "1. First line\n2. Second line\n4. Fourth line\n5. Fifth line";
  const result = parseSubtitleInputBlock(input, { preserveNumberedGaps: true });
  assert.equal(result.length, 5);
  assert.equal(result[0], 'First line');
  assert.equal(result[1], 'Second line');
  assert.equal(result[2], ''); // gap for #3
  assert.equal(result[3], 'Fourth line');
  assert.equal(result[4], 'Fifth line');

  // Offset numbers (e.g. lines 101, 102, 104)
  const inputOffset = "101. Line A\n102. Line B\n104. Line D";
  const resultOffset = parseSubtitleInputBlock(inputOffset, { preserveNumberedGaps: true });
  assert.equal(resultOffset.length, 4);
  assert.equal(resultOffset[0], 'Line A');
  assert.equal(resultOffset[1], 'Line B');
  assert.equal(resultOffset[2], ''); // gap for #103
  assert.equal(resultOffset[3], 'Line D');

  // Expected count expands trailing slots
  const resultExpanded = parseSubtitleInputBlock(input, { preserveNumberedGaps: true, expectedCount: 7 });
  assert.equal(resultExpanded.length, 7);
  assert.equal(resultExpanded[5], '');
  assert.equal(resultExpanded[6], '');
});

test('alignSubtitleSequences inserts empty slot where AI skipped a line and prefers matching punctuation/digits', () => {
  const originals = [
    'Where are you going?',
    'To the mountain.',
    'Can I come along?',
    'No, stay here with 100 soldiers!',
  ];
  // AI skipped line #2 ("To the mountain."):
  const translations = [
    'Dokąd idziesz?',
    'Czy mogę pójść z tobą?',
    'Nie, zostań tutaj ze 100 żołnierzami!',
  ];

  const result = alignSubtitleSequences(originals, translations);
  assert.equal(result.hasGapsInserted, true);
  assert.equal(result.alignedTranslations.length, 4);
  assert.equal(result.alignedTranslations[0], 'Dokąd idziesz?');
  assert.equal(result.alignedTranslations[1], ''); // gap correctly placed!
  assert.equal(result.alignedTranslations[2], 'Czy mogę pójść z tobą?');
  assert.equal(result.alignedTranslations[3], 'Nie, zostań tutaj ze 100 żołnierzami!');
  assert.equal(result.driftPoints.length, 1);
  assert.equal(result.driftPoints[0].originalIndex, 1);
});

test('alignSubtitleSequences handles large 600-line batches quickly and finds skipped lines', () => {
  const N = 600;
  const originals: string[] = [];
  const translations: string[] = [];
  const skippedIndices = new Set([120, 350, 510]);

  for (let i = 0; i < N; i++) {
    const isQ = i % 7 === 0;
    const orig = isQ ? `Line ${i + 1}?` : `Line ${i + 1} content.`;
    originals.push(orig);
    if (!skippedIndices.has(i)) {
      translations.push(isQ ? `Linia ${i + 1}?` : `Linia ${i + 1} treść.`);
    }
  }

  const start = performance.now();
  const result = alignSubtitleSequences(originals, translations);
  const elapsedMs = performance.now() - start;

  assert.equal(result.alignedTranslations.length, N);
  assert.equal(result.hasGapsInserted, true);
  assert.equal(result.driftPoints.length, 3);
  for (const idx of skippedIndices) {
    assert.equal(result.alignedTranslations[idx], '');
  }
  assert.ok(elapsedMs < 250, `Expected 600-line alignment under 250ms, took ${elapsedMs.toFixed(1)}ms`);
});

test('alignSubtitleSequences aligns 1346-line batch quickly using banded DP', () => {
  const N = 1346;
  const originals: string[] = [];
  const translations: string[] = [];
  const skippedIndices = new Set([110, 405, 780, 1113, 1290]);

  for (let i = 0; i < N; i++) {
    const isQ = i % 5 === 0;
    const isExcl = i % 11 === 0;
    originals.push(isQ ? `Line ${i + 1}?` : isExcl ? '!' : `Dialog line number ${i + 1}.`);
    if (!skippedIndices.has(i)) {
      translations.push(isQ ? `Linia ${i + 1}?` : isExcl ? '!' : `Linia dialogowa numer ${i + 1}.`);
    }
  }

  const start = performance.now();
  const result = alignSubtitleSequences(originals, translations);
  const elapsedMs = performance.now() - start;

  assert.equal(result.alignedTranslations.length, N);
  assert.equal(result.hasGapsInserted, true);
  assert.equal(result.driftPoints.length, skippedIndices.size);
  assert.ok(elapsedMs < 250, `Expected 1346-line banded alignment under 250ms, took ${elapsedMs.toFixed(1)}ms`);
});

test('isGraphicSubtitleCodec identifies bitmap subtitle tracks accurately', () => {
  assert.equal(isGraphicSubtitleCodec('hdmv_pgs_subtitle'), true);
  assert.equal(isGraphicSubtitleCodec('DVD_SUBTITLE'), true);
  assert.equal(isGraphicSubtitleCodec('vobsub'), true);
  assert.equal(isGraphicSubtitleCodec('subrip'), false);
  assert.equal(isGraphicSubtitleCodec('ass'), false);
  assert.equal(isGraphicSubtitleCodec(undefined), false);
  assert.equal(isGraphicSubtitleCodec(null), false);
});

test('normalizeSecondaryScalePercent and normalizeSecondaryAlphaPercent normalize legacy fractions and clamp bounds', () => {
  assert.equal(normalizeSecondaryScalePercent(0.85), 85);
  assert.equal(normalizeSecondaryScalePercent(0.25), 40);
  assert.equal(normalizeSecondaryScalePercent(95), 95);
  assert.equal(normalizeSecondaryScalePercent(200), 120);
  assert.equal(normalizeSecondaryScalePercent(undefined), 80);

  assert.equal(normalizeSecondaryAlphaPercent(0.75), 75);
  assert.equal(normalizeSecondaryAlphaPercent(0), 0);
  assert.equal(normalizeSecondaryAlphaPercent(45), 45);
  assert.equal(normalizeSecondaryAlphaPercent(120), 90);
  assert.equal(normalizeSecondaryAlphaPercent(undefined), 50);
});

test('mergeSubtitleChunkTranslations merges chunk outputs and honors markEmptyAsTranslated', () => {
  const entries = createDummyEntries();
  const chunk = [entries[1], entries[3]];

  const interactive = mergeSubtitleChunkTranslations(entries, chunk, ['Updated 2', '   ']);
  assert.equal(interactive[0].translated_text, 'Line 1 trans');
  assert.equal(interactive[1].translated_text, 'Updated 2');
  assert.equal(interactive[1].is_translated, true);
  assert.equal(interactive[3].translated_text, '   ');
  assert.equal(interactive[3].is_translated, false);

  const queued = mergeSubtitleChunkTranslations(entries, chunk, ['Updated 2', ''], {
    markEmptyAsTranslated: true,
  });
  assert.equal(queued[3].is_translated, true);
});

test('findSingleAutoExtractableTrack and tryAutoExtractSingleVideoTrack handle single text vs graphic/multi tracks', async () => {
  const textTrack = {
    track_index: 2,
    codec_name: 'subrip',
    language: 'eng',
    display_name: 'English',
  };
  const pgsTrack = {
    track_index: 3,
    codec_name: 'hdmv_pgs_subtitle',
    language: 'jpn',
    display_name: 'PGS',
  };

  assert.equal(findSingleAutoExtractableTrack([]), null);
  assert.equal(findSingleAutoExtractableTrack([pgsTrack]), null);
  assert.equal(findSingleAutoExtractableTrack([textTrack, pgsTrack]), null);
  assert.equal(findSingleAutoExtractableTrack([textTrack]), textTrack);

  let calledWith: unknown[] | null = null;
  const extracted = await tryAutoExtractSingleVideoTrack(
    'video.mkv',
    [textTrack],
    async (...args) => {
      calledWith = args;
      return 'out.srt';
    }
  );
  assert.deepEqual(calledWith, ['video.mkv', 2, undefined, 'subrip']);
  assert.deepEqual(extracted, { track: textTrack, extractedPath: 'out.srt' });

  const skipped = await tryAutoExtractSingleVideoTrack(
    'video.mkv',
    [pgsTrack],
    async () => {
      throw new Error('should not extract graphic track automatically');
    }
  );
  assert.equal(skipped, null);
});


