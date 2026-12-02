import test from 'node:test';
import assert from 'node:assert/strict';
import { stopAudioElementPlayback, type PlayableAudioLike } from './useTtsAudioPlayback.ts';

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
