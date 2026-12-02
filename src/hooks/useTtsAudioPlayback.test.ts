import test from 'node:test';
import assert from 'node:assert/strict';
import {
  runAudioDataUrlPreview,
  stopAudioElementPlayback,
  type PlayableAudioLike,
} from './useTtsAudioPlayback.ts';

test('stopAudioElementPlayback detaches handlers, pauses, resets currentTime, and cancels WebSpeech', () => {
  let speechCancelled = 0;
  let paused = 0;
  const audio: PlayableAudioLike = {
    onended: () => {},
    onerror: () => {},
    pause: () => {
      paused += 1;
    },
    currentTime: 4.2,
  };

  const result = stopAudioElementPlayback(audio, () => {
    speechCancelled += 1;
  });

  assert.equal(result, null);
  assert.equal(speechCancelled, 1);
  assert.equal(paused, 1);
  assert.equal(audio.onended, null);
  assert.equal(audio.onerror, null);
  assert.equal(audio.currentTime, 0);
});

test('stopAudioElementPlayback handles null audio cleanly while still cancelling WebSpeech', () => {
  let speechCancelled = 0;
  const result = stopAudioElementPlayback(null, () => {
    speechCancelled += 1;
  });

  assert.equal(result, null);
  assert.equal(speechCancelled, 1);
});

test('runAudioDataUrlPreview loads data URL, plays audio, and resets on ended', async () => {
  let activeAudio: PlayableAudioLike | null = null;
  let playingCount = 0;
  let endedCount = 0;
  let playCalls = 0;

  const ok = await runAudioDataUrlPreview({
    audioPath: '  /tmp/sample.wav  ',
    readDataUrl: async (path) => {
      assert.equal(path, '/tmp/sample.wav');
      return 'data:audio/wav;base64,AAAA';
    },
    createAudio: () => ({
      onended: null,
      onerror: null,
      pause: () => {},
      currentTime: 0,
      play: async () => {
        playCalls += 1;
      },
    }),
    onCreated: (audio) => {
      activeAudio = audio;
    },
    isCurrent: (audio) => activeAudio === audio,
    onClearCurrent: () => {
      activeAudio = null;
    },
    callbacks: {
      onPlaying: () => {
        playingCount += 1;
      },
      onEnded: () => {
        endedCount += 1;
      },
    },
  });

  assert.equal(ok, true);
  assert.equal(playingCount, 1);
  assert.equal(playCalls, 1);
  assert.ok(activeAudio);

  (activeAudio as { onended: (() => void) | null }).onended?.();
  assert.equal(endedCount, 1);
  assert.equal(activeAudio, null);
});

test('runAudioDataUrlPreview handles stale requests, read errors, and blank paths cleanly', async () => {
  const blank = await runAudioDataUrlPreview({
    audioPath: '   ',
    readDataUrl: async () => 'unused',
    onCreated: () => {},
    isCurrent: () => false,
    onClearCurrent: () => {},
  });
  assert.equal(blank, false);

  let created = 0;
  const stale = await runAudioDataUrlPreview({
    audioPath: '/tmp/a.mp3',
    readDataUrl: async () => 'data:audio/mpeg;base64,AA==',
    createAudio: () => {
      created += 1;
      return { onended: null, onerror: null, pause: () => {}, currentTime: 0 };
    },
    onCreated: () => {},
    isCurrent: () => false,
    isStaleRequest: () => true,
    onClearCurrent: () => {},
  });
  assert.equal(stale, false);
  assert.equal(created, 0);

  let caught: unknown = null;
  const errored = await runAudioDataUrlPreview({
    audioPath: '/tmp/missing.mp3',
    readDataUrl: async () => {
      throw new Error('file missing');
    },
    onCreated: () => {},
    isCurrent: () => false,
    onClearCurrent: () => {},
    callbacks: {
      onError: (err) => {
        caught = err;
      },
    },
  });
  assert.equal(errored, false);
  assert.match(String(caught), /file missing/);
});
