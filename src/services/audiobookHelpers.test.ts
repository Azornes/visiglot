import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCharacterRosterAcrossChapters,
  applyDetectedSpeakersAndVoices,
  applyPronunciationRules,
  AUDIOBOOK_ASR_MIN_SIMILARITY,
  AUDIOBOOK_MIN_ACOUSTIC_SCORE,
  buildAudiobookSrt,
  buildAudiobookVtt,
  computeAudiobookQaSummary,
  computeAudiobookStats,
  computeAudiobookTakeScore,
  computeNextRetrySeed,
  computeRetryDelayMs,
  countAudiobookSegmentsByFilter,
  createEmptySegment,
  detectDialogueSpeakers,
  filterAudiobookSegments,
  formatAudiobookChapterTitle,
  formatAudiobookDuration,
  formatAudiobookProgressDuration,
  formatFileSize,
  formatTtsModelLabel,
  getAudiobookValidationIssues,
  groupAudiobookTargetsByEngine,
  isRateLimitError,
  mergeAudiobookTakes,
  mergeSegmentWithNext,
  moveArrayItem,
  parseSegmentRangeSpec,
  replaceTextAcrossChapters,
  resolveAudiobookAsrBackend,
  resolveAudiobookVoice,
  shouldRetryAudiobookAcoustic,
  shouldRetryAudiobookAsr,
  splitChapterAtSegment,
  splitSegmentAtPosition,
  suggestAudiobookExportFilename,
  validateAudiobookGeneration,
} from './audiobookHelpers.ts';
import { createDefaultAppSettings } from '../utils/settings.ts';
import type { AudiobookProject } from '../types/index.ts';

function sampleProject(): AudiobookProject {
  const s1 = createEmptySegment(350, 'First sentence. Second sentence here.', 0);
  s1.id = 'seg-1';
  s1.status = 'completed';
  s1.audioFile = 'cache/seg1.mp3';
  s1.audioDuration = 4.5;
  s1.audioQuality = 'good';

  const s2 = createEmptySegment(350, 'Third sentence that is still pending.', 1);
  s2.id = 'seg-2';

  const s3 = createEmptySegment(350, 'Fourth sentence with warning.', 2);
  s3.id = 'seg-3';
  s3.status = 'completed';
  s3.audioFile = 'cache/seg3.mp3';
  s3.audioDuration = 2.5;
  s3.audioQuality = 'warning';

  return {
    schemaVersion: 1,
    id: 'book-1',
    sourceFile: null,
    sourceFormat: 'paste',
    createdAt: '2026-12-24T00:00:00Z',
    updatedAt: '2026-12-24T00:00:00Z',
    metadata: {
      title: 'My Test Book: Part 1?',
      author: 'Author',
      narrator: '',
      language: 'pl',
      year: '',
      genre: '',
      publisher: '',
      description: '',
      coverPath: null,
    },
    defaultPauseMs: 350,
    chapterPauseMs: 1200,
    maxSegmentChars: 500,
    normalizePolishText: true,
    cleanTextForSpeech: true,
    trimAudioSilence: false,
    defaultVoiceProfileId: 'vp-book',
    chapters: [
      {
        id: 'ch-1',
        title: 'Chapter 1',
        included: true,
        pauseAfterMs: 1200,
        voiceProfileId: 'vp-ch',
        segments: [s1, s2, s3],
      },
    ],
  };
}

test('computeAudiobookStats counts ready, missing, warnings, and duration', () => {
  const stats = computeAudiobookStats(sampleProject());
  assert.equal(stats.chapterCount, 1);
  assert.equal(stats.includedChapterCount, 1);
  assert.equal(stats.segmentCount, 3);
  assert.equal(stats.completedCount, 2);
  assert.equal(stats.missingCount, 1);
  assert.equal(stats.warningCount, 1);
  assert.equal(stats.completionPct, 67);
  // 4.5 + 0.35 + 2.5 + 0.35 + 1.2 = 8.9
  assert.ok(Math.abs(stats.completedDurationSec - 8.9) < 0.01);
});

test('filterAudiobookSegments handles status filters and search query', () => {
  const segs = sampleProject().chapters[0].segments;
  assert.equal(filterAudiobookSegments(segs, 'all', '').length, 3);
  assert.equal(filterAudiobookSegments(segs, 'missing', '').length, 1);
  assert.equal(filterAudiobookSegments(segs, 'completed', '').length, 2);
  assert.equal(filterAudiobookSegments(segs, 'warning', '').length, 1);
  assert.equal(filterAudiobookSegments(segs, 'all', 'still pending').length, 1);
});

test('splitSegmentAtPosition splits on sentence boundary and resets audio', () => {
  const segs = sampleProject().chapters[0].segments;
  const next = splitSegmentAtPosition(segs, 'seg-1');
  assert.equal(next.length, 4);
  assert.equal(next[0].text, 'First sentence.');
  assert.equal(next[1].text, 'Second sentence here.');
  assert.equal(next[0].status, 'pending');
  assert.equal(next[0].audioFile, null);
  assert.deepEqual(
    next.map((s) => s.index),
    [0, 1, 2, 3]
  );
});

test('mergeSegmentWithNext combines text and preserves trailing pause', () => {
  const segs = sampleProject().chapters[0].segments;
  segs[1].pauseAfterMs = 800;
  const next = mergeSegmentWithNext(segs, 'seg-1');
  assert.equal(next.length, 2);
  assert.equal(next[0].text, 'First sentence. Second sentence here. Third sentence that is still pending.');
  assert.equal(next[0].pauseAfterMs, 800);
  assert.equal(next[0].status, 'pending');
});

test('resolveAudiobookVoice obeys segment > chapter > project > global precedence', () => {
  const settings = createDefaultAppSettings();
  settings.tts.active_provider = 'audiocpp';
  settings.tts.voice = 'global-voice';
  settings.tts.voice_profiles = [
    {
      id: 'vp-book',
      name: 'Book Voice',
      provider: 'gemini-tts',
      voice_name: 'Kore',
      model: 'gemini-2.5-flash-preview-tts',
      reference_audio_path: '',
      reference_text: '',
      style_prompt: 'calm',
      accent: 'Polish',
      notes: '',
    },
    {
      id: 'vp-ch',
      name: 'Chapter Voice',
      provider: 'piper_tts',
      voice_name: 'pl_PL-gosia-medium',
      model: 'piper',
      reference_audio_path: '',
      reference_text: '',
      style_prompt: '',
      accent: '',
      notes: '',
    },
    {
      id: 'vp-seg',
      name: 'Segment Voice',
      provider: 'openai',
      voice_name: 'onyx',
      model: 'tts-1-hd',
      reference_audio_path: '',
      reference_text: '',
      style_prompt: 'dramatic',
      accent: '',
      notes: '',
    },
  ];

  const proj = sampleProject();
  const ch = proj.chapters[0];
  assert.equal(resolveAudiobookVoice(proj, ch, ch.segments[0], settings).voice, 'pl_PL-gosia-medium');
  ch.segments[0].voiceProfileId = 'vp-seg';
  assert.equal(resolveAudiobookVoice(proj, ch, ch.segments[0], settings).voice, 'onyx');
  ch.segments[0].voiceProfileId = null;
  ch.voiceProfileId = null;
  assert.equal(resolveAudiobookVoice(proj, ch, ch.segments[0], settings).voice, 'Kore');
});

test('validation, retry delay, formatting, moveArrayItem, and filename helpers', () => {
  const settings = createDefaultAppSettings();
  settings.tts.active_provider = 'web_speech';
  const errs = validateAudiobookGeneration([{ chapterId: 'c', segmentId: 's' }], settings);
  assert.equal(errs.length, 1);

  assert.equal(isRateLimitError('HTTP 429 Too Many Requests'), true);
  assert.equal(computeRetryDelayMs(1, 'Retry-After: 5'), 5000);
  assert.ok(computeRetryDelayMs(2, '429 rate limit') >= 6000);

  assert.equal(formatAudiobookDuration(65), '1:05');
  assert.equal(formatAudiobookDuration(3661), '1:01:01');
  assert.equal(formatFileSize(1536), '1.5 KB');
  assert.equal(suggestAudiobookExportFilename('My Book: Vol/1?', 'm4b'), 'My_Book_Vol1.m4b');
  assert.deepEqual(moveArrayItem(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
});

test('per-target voice validation allows global web_speech when voice profile overrides backend', () => {
  const settings = createDefaultAppSettings();
  settings.tts.active_provider = 'web_speech';
  const overridden = [
    { backend: 'piper_tts', model: 'piper', voice: 'pl_PL-gosia-medium' },
  ];
  assert.equal(
    getAudiobookValidationIssues([{ chapterId: 'c', segmentId: 's' }], settings, overridden).length,
    0
  );

  const missingKey = getAudiobookValidationIssues(
    [{ chapterId: 'c', segmentId: 's' }],
    settings,
    [{ backend: 'gemini-tts', model: 'gemini-2.5-flash-preview-tts', voice: 'Kore' }]
  );
  assert.equal(missingKey.length, 1);
  assert.equal(missingKey[0].code, 'missing_gemini_key');
});

test('splitChapterAtSegment splits a chapter cleanly and reindexes segments', () => {
  const proj = sampleProject();
  const { chapters, newChapterId } = splitChapterAtSegment(
    proj.chapters,
    'ch-1',
    'seg-2',
    'Chapter 2'
  );
  assert.ok(newChapterId);
  assert.equal(chapters.length, 2);
  assert.equal(chapters[0].segments.length, 1);
  assert.equal(chapters[1].title, 'Chapter 2');
  assert.equal(chapters[1].segments.length, 2);
  assert.deepEqual(
    chapters[1].segments.map((s) => s.index),
    [0, 1]
  );
});

test('detectDialogueSpeakers and applyDetectedSpeakersAndVoices tag dialogue and assign profiles', () => {
  const proj = sampleProject();
  proj.chapters[0].segments[0].text = 'JAN: Hello there!';
  proj.chapters[0].segments[1].text = '[ANNA]: General Kenobi!';
  const detected = detectDialogueSpeakers(proj.chapters);
  assert.deepEqual(
    detected.map((d) => d.speaker).sort(),
    ['ANNA', 'JAN']
  );
  const res = applyDetectedSpeakersAndVoices(proj.chapters, {
    JAN: 'vp-jan',
    ANNA: 'vp-anna',
  });
  assert.equal(res.updatedCount, 2);
  assert.equal(res.chapters[0].segments[0].speaker, 'JAN');
  assert.equal(res.chapters[0].segments[0].voiceProfileId, 'vp-jan');
  assert.equal(res.chapters[0].segments[1].speaker, 'ANNA');
  assert.equal(res.chapters[0].segments[1].voiceProfileId, 'vp-anna');
});

test('buildAudiobookSrt and buildAudiobookVtt emit timed cues with pauses', () => {
  const proj = sampleProject();
  const srt = buildAudiobookSrt(proj);
  const vtt = buildAudiobookVtt(proj);
  assert.ok(srt.includes('1\n00:00:00,000 --> 00:00:04,500'));
  assert.ok(vtt.startsWith('WEBVTT\n\n00:00:00.000 --> 00:00:04.500'));
});

test('ASR QA retry helpers compute deterministic seeds and retry thresholds', () => {
  assert.equal(resolveAudiobookAsrBackend('qwen3-asr'), 'qwen3-asr');
  assert.equal(resolveAudiobookAsrBackend('GroqWhisper'), 'whisper');
  assert.equal(computeNextRetrySeed(42, 0), 42);
  assert.equal(computeNextRetrySeed(42, 1), 179);
  assert.equal(computeNextRetrySeed(null, 1), 1138);
  assert.equal(shouldRetryAudiobookAsr(AUDIOBOOK_ASR_MIN_SIMILARITY - 0.1, 0, true), true);
  assert.equal(shouldRetryAudiobookAsr(AUDIOBOOK_ASR_MIN_SIMILARITY + 0.05, 0, true), false);
  assert.equal(shouldRetryAudiobookAsr(0.5, 2, true, 3), false);
  assert.equal(shouldRetryAudiobookAsr(0.5, 0, false), false);
  assert.equal(suggestAudiobookExportFilename('My Book', 'epub'), 'My_Book.epub');
  assert.equal(suggestAudiobookExportFilename('My Book', 'audacity'), 'My_Book.zip');
});

test('DSP acoustic QA retry, scoring, and multi-seed take merging work consistently', () => {
  assert.equal(
    shouldRetryAudiobookAcoustic({ audioQuality: 'good', audioAcousticScore: 4.5, audioClippingRatio: 0 }, 0, true),
    false
  );
  assert.equal(
    shouldRetryAudiobookAcoustic({ audioQuality: 'critical', audioAcousticScore: 4.0, audioClippingRatio: 0 }, 0, true),
    true
  );
  assert.equal(
    shouldRetryAudiobookAcoustic({ audioQuality: 'warning', audioAcousticScore: AUDIOBOOK_MIN_ACOUSTIC_SCORE - 0.5, audioClippingRatio: 0 }, 0, true),
    true
  );
  assert.equal(
    shouldRetryAudiobookAcoustic({ audioQuality: 'warning', audioAcousticScore: 4.2, audioClippingRatio: 0.01 }, 0, true),
    true
  );
  assert.equal(
    shouldRetryAudiobookAcoustic({ audioQuality: 'critical', audioAcousticScore: 1.5, audioClippingRatio: 0.02 }, 2, true, 3),
    false
  );
  assert.equal(
    shouldRetryAudiobookAcoustic({ audioQuality: 'critical', audioAcousticScore: 1.5, audioClippingRatio: 0.02 }, 0, false),
    false
  );

  const cleanScore = computeAudiobookTakeScore({
    asrVerificationScore: 0.92,
    speakerSimilarity: 0.85,
    audioAcousticScore: 4.6,
    audioQuality: 'good',
    audioClippingRatio: 0,
  });
  const clippedScore = computeAudiobookTakeScore({
    asrVerificationScore: 0.92,
    speakerSimilarity: 0.85,
    audioAcousticScore: 2.0,
    audioQuality: 'critical',
    audioClippingRatio: 0.02,
  });
  assert.ok(cleanScore !== null && clippedScore !== null && cleanScore > clippedScore + 0.35);
  assert.equal(
    computeAudiobookTakeScore({
      asrVerificationScore: null,
      speakerSimilarity: null,
      audioAcousticScore: null,
    }),
    null
  );

  const winner = createEmptySegment(350, 'Hi', 0);
  winner.audioFile = 'take-2.mp3';
  winner.takes = [
    { id: 't2', audioFile: 'take-2.mp3', createdAt: '2026-12-31T00:00:02Z' },
  ];
  const merged = mergeAudiobookTakes(winner, [
    { id: 't1', audioFile: 'take-1.mp3', createdAt: '2026-12-31T00:00:01Z' },
    { id: 't2-dup', audioFile: 'take-2.mp3', createdAt: '2026-12-31T00:00:02Z' },
    { id: 't3', audioFile: 'take-3.mp3', createdAt: '2026-12-31T00:00:03Z' },
  ]);
  assert.deepEqual(
    merged.map((t) => t.audioFile),
    ['take-2.mp3', 'take-1.mp3', 'take-3.mp3']
  );

  const proj = sampleProject();
  proj.chapters[0].segments[0].audioAcousticScore = 2.4;
  assert.equal(filterAudiobookSegments(proj.chapters[0].segments, 'flagged', '').length, 2);
});

test('applyPronunciationRules and parseSegmentRangeSpec handle literal, regex, and ranges', () => {
  const rules = [
    { id: '1', term: 'C++', spoken: 'C plus plus', is_regex: false, case_sensitive: false, enabled: true },
    { id: '2', term: '\\bAI\\b', spoken: 'ej aj', is_regex: true, case_sensitive: true, enabled: true },
    { id: '3', term: '[bad', spoken: 'x', is_regex: true, case_sensitive: false, enabled: true },
    { id: '4', term: 'skip', spoken: 'NO', is_regex: false, case_sensitive: false, enabled: false },
  ];
  assert.equal(applyPronunciationRules('c++ oraz AI, skip ai', rules), 'C plus plus oraz ej aj, skip ai');
  assert.deepEqual(parseSegmentRangeSpec('3-5, 9, 12-15', 20), [2, 3, 4, 8, 11, 12, 13, 14]);
  assert.deepEqual(parseSegmentRangeSpec('5-3, 1, 99, abc', 6), [0, 2, 3, 4]);
  assert.deepEqual(parseSegmentRangeSpec('', 10), []);
});

test('computeAudiobookQaSummary aggregates average ASR, low scores, and flagged targets', () => {
  const proj = sampleProject();
  proj.chapters[0].segments[0].asrVerificationScore = 0.92;
  proj.chapters[0].segments[1].status = 'failed';
  proj.chapters[0].segments[1].error = 'boom';
  proj.chapters[0].segments[2].asrVerificationScore = 0.64;

  const qa = computeAudiobookQaSummary(proj);
  assert.equal(qa.scoredCount, 2);
  assert.equal(qa.avgAsrPct, 78);
  assert.equal(qa.lowAsrCount, 1);
  assert.equal(qa.qualityWarningCount, 1);
  assert.equal(qa.failedCount, 1);
  assert.deepEqual(
    qa.flaggedTargets.map((t) => t.segmentId),
    ['seg-2', 'seg-3']
  );
  assert.equal(filterAudiobookSegments(proj.chapters[0].segments, 'flagged', '').length, 2);

  proj.chapters[0].segments[0].speakerSimilarity = 0.41;
  assert.equal(filterAudiobookSegments(proj.chapters[0].segments, 'flagged', '').length, 3);
  proj.chapters[0].segments[0].speakerSimilarity = 0.78;
  assert.equal(filterAudiobookSegments(proj.chapters[0].segments, 'flagged', '').length, 2);
});

test('replaceTextAcrossChapters and applyCharacterRosterAcrossChapters update whole book', () => {
  const proj = sampleProject();
  proj.chapters[0].segments[0].text = 'Jan: Hello Jan and Janet.';
  proj.chapters[0].segments[1].text = 'Kapitan: Aye!';

  const rep = replaceTextAcrossChapters(proj.chapters, {
    find: 'Jan',
    replace: 'Piotr',
    caseSensitive: true,
    wholeWord: true,
  });
  assert.equal(rep.replacedSegments, 1);
  assert.equal(rep.totalMatches, 2);
  assert.equal(rep.chapters[0].segments[0].text, 'Piotr: Hello Piotr and Janet.');
  assert.equal(rep.chapters[0].segments[0].status, 'pending');

  const cast = applyCharacterRosterAcrossChapters(proj.chapters, [
    {
      id: 'c1',
      name: 'Jan Kowalski',
      aliases: ['Jan', 'Kapitan'],
      voiceProfileId: 'vp-jan',
      description: 'Hero',
      defaultStylePrompt: 'deep calm',
    },
  ]);
  assert.equal(cast.updatedCount, 2);
  assert.equal(cast.chapters[0].segments[0].speaker, 'Jan Kowalski');
  assert.equal(cast.chapters[0].segments[0].voiceProfileId, 'vp-jan');
  assert.equal(cast.chapters[0].segments[1].speaker, 'Jan Kowalski');
  assert.equal(cast.chapters[0].segments[1].stylePrompt, 'deep calm');
});

test('countAudiobookSegmentsByFilter, formatAudiobookProgressDuration, and formatTtsModelLabel work accurately', () => {
  const proj = sampleProject();
  proj.chapters[0].segments[0].status = 'completed';
  proj.chapters[0].segments[0].audioFile = 'a.mp3';
  proj.chapters[0].segments[0].audioQuality = 'warning';
  proj.chapters[0].segments[1].status = 'failed';
  proj.chapters[0].segments[1].error = 'boom';

  const counts = countAudiobookSegmentsByFilter(proj.chapters[0].segments);
  assert.equal(counts.all, 3);
  assert.equal(counts.completed, 2);
  assert.equal(counts.missing, 1);
  assert.equal(counts.warning, 2);
  assert.equal(counts.failed, 1);
  assert.equal(counts.flagged, 3);

  assert.equal(
    formatAudiobookProgressDuration({
      completedCount: 0,
      missingCount: 1901,
      completedDurationSec: 0,
      estimatedTotalDurationSec: 48965,
    }),
    '~13:36:05'
  );
  assert.equal(
    formatAudiobookProgressDuration({
      completedCount: 1,
      missingCount: 1900,
      completedDurationSec: 5,
      estimatedTotalDurationSec: 48965,
    }),
    '0:05 / ~13:36:05'
  );
  assert.equal(
    formatAudiobookProgressDuration({
      completedCount: 10,
      missingCount: 0,
      completedDurationSec: 125,
      estimatedTotalDurationSec: 130,
    }),
    '2:05'
  );

  assert.equal(formatTtsModelLabel('audiocpp', ''), 'drama-3');
  assert.equal(formatTtsModelLabel('audiocpp', 'C:\\models\\voxcpm-q8.gguf'), 'voxcpm-q8');
  assert.equal(formatTtsModelLabel('gemini-tts', 'gemini-2.5-flash-preview-tts'), 'gemini-2.5-flash-tts');
  assert.equal(formatTtsModelLabel('piper_tts', ''), 'piper_tts');
  assert.equal(formatAudiobookChapterTitle('1', 'Rozdział'), 'Rozdział 1');
  assert.equal(formatAudiobookChapterTitle('Prolog', 'Rozdział'), 'Prolog');
});

test('groupAudiobookTargetsByEngine clusters segments by backend and model to cut VRAM swaps', () => {
  const proj = sampleProject();
  const s = createDefaultAppSettings();
  s.tts.voice_profiles = [
    {
      id: 'vp-a',
      name: 'A',
      provider: 'audiocpp',
      model: 'openbmb/VoxCPM2',
      voice_name: '',
      reference_audio_path: '',
      reference_text: '',
      style_prompt: '',
      accent: '',
      notes: '',
      consent_holder: '',
      consent_granted_at: '',
      consent_notes: '',
      is_ai_generated: true,
      lora_path: '',
    },
    {
      id: 'vp-b',
      name: 'B',
      provider: 'audiocpp',
      model: 'zonos3-mini',
      voice_name: '',
      reference_audio_path: '',
      reference_text: '',
      style_prompt: '',
      accent: '',
      notes: '',
      consent_holder: '',
      consent_granted_at: '',
      consent_notes: '',
      is_ai_generated: true,
      lora_path: '',
    },
  ];
  proj.chapters[0].segments[0].voiceProfileId = 'vp-a';
  proj.chapters[0].segments[1].voiceProfileId = 'vp-b';
  proj.chapters[0].segments[2].voiceProfileId = 'vp-a';
  const ordered = groupAudiobookTargetsByEngine(
    [
      { chapterId: proj.chapters[0].id, segmentId: 'seg-1' },
      { chapterId: proj.chapters[0].id, segmentId: 'seg-2' },
      { chapterId: proj.chapters[0].id, segmentId: 'seg-3' },
    ],
    proj,
    s
  );
  assert.deepEqual(
    ordered.map((t) => t.segmentId),
    ['seg-1', 'seg-3', 'seg-2']
  );
});
