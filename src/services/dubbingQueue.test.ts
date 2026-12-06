import assert from 'node:assert/strict';
import test from 'node:test';
import type { SubtitleEntry } from '../types/index.ts';
import {
  applyBulkSpeakerMapping,
  assessDubbingEntryDiagnostics,
  collectDubbingSpeakers,
  computeDubbingProgressStats,
  computeTimelineTrackLayout,
  createBoundedAsyncTaskQueue,
  estimateSubtitleTextWeight,
  formatCompactDuration,
  recordAudioTake,
  resolveEntrySpeakerName,
  restoreAudioTake,
  summarizeDubbingAudioQa,
} from './dubbingQueue.ts';

function makeEntry(overrides: Partial<SubtitleEntry> = {}): SubtitleEntry {
  return {
    id: 'subtitle-1',
    index: 1,
    start_time: '00:00:01,000',
    end_time: '00:00:03,000',
    start_ms: 1000,
    end_ms: 3000,
    original_text: 'Hello world',
    translated_text: 'Witaj świecie',
    is_edited: false,
    is_translated: true,
    open_style: '',
    close_style: '',
    style_name: 'Default',
    ...overrides,
  };
}

test('createBoundedAsyncTaskQueue bounds max concurrent workers', async () => {
  const queue = createBoundedAsyncTaskQueue(2);
  let active = 0;
  let maxObserved = 0;

  await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      queue.enqueue(async () => {
        active += 1;
        maxObserved = Math.max(maxObserved, active);
        await new Promise((r) => setTimeout(r, 10));
        active -= 1;
        return i;
      })
    )
  );

  assert.equal(maxObserved, 2);
});

test('computeTimelineTrackLayout detects overlaps and timing overruns', () => {
  const entries = [
    makeEntry({
      id: 's1',
      index: 1,
      start_ms: 1000,
      end_ms: 3000,
      audio_file: 'a.mp3',
      audio_duration: 2.5,
      timing_quality: 'needs-speedup',
    }),
    makeEntry({
      id: 's2',
      index: 2,
      start_ms: 2500,
      end_ms: 4500,
      audio_file: 'b.mp3',
      audio_duration: 1.4,
      timing_quality: 'fits',
    }),
  ];

  const summary = computeTimelineTrackLayout(entries);
  assert.equal(summary.totalDurationSec, 4.5);
  assert.equal(summary.dubbedCount, 2);
  assert.equal(summary.overrunCount, 1);
  assert.equal(summary.overlapCount, 1);
  assert.equal(summary.blocks[1].hasOverlap, true);
});

test('collectDubbingSpeakers and applyBulkSpeakerMapping assign voice and cloning sample', () => {
  const entries = [
    makeEntry({ id: 's1', index: 1, speaker: 'Hero' }),
    makeEntry({ id: 's2', index: 2, speaker: 'Narrator' }),
    makeEntry({ id: 's3', index: 3, speaker: 'Hero' }),
  ];

  const speakers = collectDubbingSpeakers(entries);
  assert.equal(speakers.length, 2);
  assert.equal(speakers.find((s) => s.speaker === 'Hero')?.count, 2);

  const mapped = applyBulkSpeakerMapping(entries, 'Hero', {
    voiceName: 'Charon',
    referenceAudioPath: 'hero.wav',
    stylePrompt: 'deep calm',
  });
  assert.equal(mapped[0].voice_name, 'Charon');
  assert.equal(mapped[0].reference_audio_path, 'hero.wav');
  assert.equal(mapped[2].style_prompt, 'deep calm');
  assert.equal(mapped[1].voice_name, undefined);
});

test('recordAudioTake and restoreAudioTake maintain deduplicated A/B history', () => {
  const entry = makeEntry({
    id: 's1',
    audio_file: 'take_a.mp3',
    audio_duration: 1.8,
    verification_score: 0.92,
  });
  let history = recordAudioTake({}, entry, 'Take A');
  history = recordAudioTake(history, { ...entry, audio_file: 'take_b.mp3', audio_duration: 1.6 }, 'Take B');
  assert.equal(history.s1.length, 2);

  const restored = restoreAudioTake(entry, history.s1[1]);
  assert.equal(restored.audio_file, 'take_a.mp3');
  assert.equal(restored.dub_status, 'completed');
});

test('summarizeDubbingAudioQa computes LUFS and wordDiff ASR match stats', () => {
  const entries = [
    makeEntry({
      id: 's1',
      audio_file: 'a.mp3',
      audio_lufs: -15.5,
      audio_peak_db: -2.0,
      audio_silence_ratio: 0.05,
      timing_quality: 'fits',
      audio_quality: 'good',
      transcribed_text: 'Witaj świecie',
    }),
  ];
  const report = summarizeDubbingAudioQa(entries, -16);
  assert.equal(report.totalDubbed, 1);
  assert.equal(report.verifiedCount, 1);
  assert.equal(report.avgVerificationPct, 100);
  assert.equal(report.avgLufs, -15.5);
  assert.equal(report.rows[0].lufsDelta, 0.5);

  const issueReport = summarizeDubbingAudioQa([
    makeEntry({
      id: 's2',
      audio_file: 'b.mp3',
      timing_quality: 'needs-speedup',
      audio_quality: 'critical',
      audio_quality_issues: ['clipping'],
    }),
  ]);
  assert.equal(issueReport.overrunRows, 1);
  assert.equal(issueReport.clippingOrSilenceRows, 1);
});

test('resolveEntrySpeakerName and assessDubbingEntryDiagnostics unify speaker fallback and status rules', () => {
  assert.equal(
    resolveEntrySpeakerName({ speaker: '  ', style_name: 'Sign' }, 'Default'),
    'Sign'
  );
  assert.equal(
    resolveEntrySpeakerName({ speaker: '  ', style_name: 'Sign' }, 'Default', false),
    'Default'
  );
  assert.equal(
    resolveEntrySpeakerName({ speaker: undefined, style_name: '' }, 'Narrator'),
    'Narrator'
  );

  const missing = assessDubbingEntryDiagnostics(makeEntry({ audio_file: undefined }));
  assert.equal(missing.timelineStatus, 'missing');

  const ok = assessDubbingEntryDiagnostics(makeEntry({ audio_file: 'ok.mp3', verification_score: 0.9 }));
  assert.equal(ok.timelineStatus, 'ok');
  assert.equal(ok.isLowVerification, false);

  const overrunWarn = assessDubbingEntryDiagnostics(makeEntry({ audio_file: 'ok.mp3' }), {
    overrunRatio: 1.1,
  });
  assert.equal(overrunWarn.timelineStatus, 'warning');

  const critical = assessDubbingEntryDiagnostics(
    makeEntry({ audio_file: 'ok.mp3', audio_quality: 'critical' })
  );
  assert.equal(critical.timelineStatus, 'error');
});

test('formatCompactDuration and computeDubbingProgressStats estimate ETA accurately', () => {
  assert.equal(formatCompactDuration(0), '0s');
  assert.equal(formatCompactDuration(42_400), '42s');
  assert.equal(formatCompactDuration(125_000), '2m 05s');
  assert.equal(formatCompactDuration(5_040_000), '1h 24m');

  const initial = computeDubbingProgressStats({
    completed: 0,
    total: 100,
    activeElapsedMs: 2_000,
    emaMsPerItem: null,
    nowMs: 1_000_000,
  });
  assert.equal(initial.remainingMs, null);
  assert.equal(initial.estimatedFinishAtMs, null);
  assert.equal(initial.avgSecPerItem, null);

  const mid = computeDubbingProgressStats({
    completed: 10,
    total: 110,
    activeElapsedMs: 30_000,
    emaMsPerItem: 3_000,
    nowMs: 1_000_000,
  });
  assert.equal(mid.avgSecPerItem, 3.0);
  assert.equal(mid.remainingMs, 300_000);
  assert.equal(mid.estimatedFinishAtMs, 1_300_000);

  const done = computeDubbingProgressStats({
    completed: 110,
    total: 110,
    activeElapsedMs: 330_000,
    emaMsPerItem: 3_000,
    nowMs: 1_330_000,
  });
  assert.equal(done.remainingMs, 0);

  // Text-weight & regression awareness: short completed lines vs longer remaining lines
  const shortWeight = estimateSubtitleTextWeight('Tak.');
  const longWeight = estimateSubtitleTextWeight(
    'To jest znacznie dłuższe zdanie z wieloma słowami do wygenerowania.'
  );
  assert.ok(longWeight.units > shortWeight.units * 4);

  const weighted = computeDubbingProgressStats({
    completed: 6,
    total: 12,
    activeElapsedMs: 9_000,
    emaMsPerItem: 1_500,
    nowMs: 100_000,
    completedUnits: 60,
    remainingUnits: 600,
    completedWords: 18,
    remainingWords: 90,
    concurrency: 1,
    samples: [
      { units: 10, durationMs: 1300 },
      { units: 20, durationMs: 1600 },
      { units: 12, durationMs: 1360 },
      { units: 40, durationMs: 2200 },
      { units: 15, durationMs: 1450 },
      { units: 30, durationMs: 1900 },
    ],
  });
  // Longer remaining text must estimate much more than naive 6 * 1500ms = 9000ms
  assert.ok((weighted.remainingMs ?? 0) > 15_000);
  assert.equal(weighted.avgWordsPerSec, 2.0);
  assert.equal(weighted.remainingWords, 90);
});
