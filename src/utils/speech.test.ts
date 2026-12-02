import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTtsAudioDataUrl,
  cancelSpeech,
  createTtsAudioPlayer,
  isSpeechSynthesisAvailable,
  speakText,
  speakWithBackend,
} from './speech.ts';

test('speakText returns false when text is empty', () => {
  const result = speakText('');
  assert.equal(result, false);
});

test('speakText returns false when speechSynthesis is not in window', () => {
  const origWindow = (globalThis as unknown as { window?: unknown }).window;
  try {
    delete (globalThis as { window?: unknown }).window;
    const result = speakText('Hello');
    assert.equal(result, false);
  } finally {
    if (origWindow !== undefined) {
      (globalThis as unknown as { window?: unknown }).window = origWindow;
    }
  }
});

test('speakText cancels previous and speaks utterance with language tag', () => {
  let canceled = false;
  let spokenUtterance: { text: string; lang: string } | null = null;

  class MockSpeechSynthesisUtterance {
    text: string;
    lang: string = '';
    constructor(text: string) {
      this.text = text;
    }
  }

  const mockSpeechSynthesis = {
    cancel: () => {
      canceled = true;
    },
    speak: (utterance: { text: string; lang: string }) => {
      spokenUtterance = utterance;
    },
  };

  const mockWindow = {
    speechSynthesis: mockSpeechSynthesis,
  };

  (globalThis as unknown as { window: typeof mockWindow }).window = mockWindow;
  (globalThis as unknown as { SpeechSynthesisUtterance: typeof MockSpeechSynthesisUtterance }).SpeechSynthesisUtterance = MockSpeechSynthesisUtterance;

  assert.equal(isSpeechSynthesisAvailable(), true);

  const res = speakText('Witaj świecie', 'pl');
  assert.equal(res, true);
  assert.equal(canceled, true);
  assert.ok(spokenUtterance);
  assert.equal((spokenUtterance as { text: string; lang: string }).text, 'Witaj świecie');
  assert.equal((spokenUtterance as { text: string; lang: string }).lang, 'pl-PL');

  cancelSpeech();
});

test('speakText accepts options object and configures rate, pitch, volume', () => {
  let spokenUtterance: { text: string; lang: string; rate?: number; pitch?: number; volume?: number } | null = null;

  class MockSpeechSynthesisUtterance {
    text: string;
    lang: string = '';
    rate: number = 1;
    pitch: number = 1;
    volume: number = 1;
    constructor(text: string) {
      this.text = text;
    }
  }

  const mockSpeechSynthesis = {
    cancel: () => {},
    speak: (utterance: { text: string; lang: string; rate?: number; pitch?: number; volume?: number }) => {
      spokenUtterance = utterance;
    },
    getVoices: () => [],
  };

  (globalThis as unknown as { window: { speechSynthesis: typeof mockSpeechSynthesis } }).window = {
    speechSynthesis: mockSpeechSynthesis,
  };
  (globalThis as unknown as { SpeechSynthesisUtterance: typeof MockSpeechSynthesisUtterance }).SpeechSynthesisUtterance = MockSpeechSynthesisUtterance;

  const res = speakText('Test lektora', {
    langCode: 'en',
    speed: 1.25,
    pitch: 0.9,
    volume: 0.8,
  });

  assert.equal(res, true);
  assert.ok(spokenUtterance);
  assert.equal((spokenUtterance as { text: string; lang: string; rate?: number; pitch?: number; volume?: number }).text, 'Test lektora');
  assert.equal((spokenUtterance as { text: string; lang: string; rate?: number; pitch?: number; volume?: number }).lang, 'en-US');
  assert.equal((spokenUtterance as { text: string; lang: string; rate?: number; pitch?: number; volume?: number }).rate, 1.25);
  assert.equal((spokenUtterance as { text: string; lang: string; rate?: number; pitch?: number; volume?: number }).pitch, 0.9);
  assert.equal((spokenUtterance as { text: string; lang: string; rate?: number; pitch?: number; volume?: number }).volume, 0.8);
});

test('speakWithBackend builds audio data URLs, clamps volume/speed, and resolves playback events', async () => {
  const prevAudio = (globalThis as unknown as { Audio?: unknown }).Audio;
  const prevWindow = (globalThis as unknown as { window?: unknown }).window;

  const createdInstances: Array<{
    src: string;
    volume: number;
    playbackRate: number;
    onended: (() => void) | null;
    onerror: ((e: unknown) => void) | null;
  }> = [];
  let nextFormat = 'mp3';
  let nextPlayRejects = false;
  let triggerMode: 'end' | 'error' | 'reject' = 'end';

  class MockAudio {
    src: string;
    volume = 1;
    playbackRate = 1;
    onended: (() => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    constructor(src: string) {
      this.src = src;
      createdInstances.push(this);
    }
    pause() {}
    play() {
      if (nextPlayRejects) {
        return Promise.reject(new Error('play blocked'));
      }
      queueMicrotask(() => {
        if (triggerMode === 'end') this.onended?.();
        else if (triggerMode === 'error') this.onerror?.('decode-err');
      });
      return Promise.resolve();
    }
  }

  (globalThis as unknown as { Audio: typeof MockAudio }).Audio = MockAudio;
  (globalThis as unknown as { window: unknown }).window = {
    __TAURI_INTERNALS__: {
      invoke: async () => ({
        audio_base64: 'QUJD',
        format: nextFormat,
        sample_rate: 24000,
      }),
    },
  };

  try {
    let endedCount = 0;
    const mp3Ok = await speakWithBackend('hello', {
      volume: 1.5,
      speed: 6.0,
      onEnd: () => {
        endedCount += 1;
      },
    });
    assert.equal(mp3Ok, true);
    assert.equal(endedCount, 1);
    assert.equal(createdInstances[0].src, 'data:audio/mpeg;base64,QUJD');
    assert.equal(createdInstances[0].volume, 1);
    assert.equal(createdInstances[0].playbackRate, 4.0);

    nextFormat = 'wav';
    triggerMode = 'error';
    let lastError: unknown = null;
    const errOk = await speakWithBackend('hello', {
      volume: -0.2,
      speed: 0.1,
      onError: (e) => {
        lastError = e;
      },
    });
    assert.equal(errOk, false);
    assert.equal(lastError, 'decode-err');
    assert.equal(createdInstances[1].src, 'data:audio/wav;base64,QUJD');
    assert.equal(createdInstances[1].volume, 0);
    assert.equal(createdInstances[1].playbackRate, 0.25);

    nextPlayRejects = true;
    const rejOk = await speakWithBackend('hello', {
      onError: (e) => {
        lastError = e;
      },
    });
    assert.equal(rejOk, false);
    assert.match(String(lastError), /play blocked/);
  } finally {
    if (prevAudio === undefined) delete (globalThis as unknown as { Audio?: unknown }).Audio;
    else (globalThis as unknown as { Audio: unknown }).Audio = prevAudio;
    if (prevWindow === undefined) delete (globalThis as unknown as { window?: unknown }).window;
    else (globalThis as unknown as { window: unknown }).window = prevWindow;
  }
});

test('buildTtsAudioDataUrl and createTtsAudioPlayer build data URLs, clamp volume/rate, and wire handlers', () => {
  assert.equal(buildTtsAudioDataUrl('AAAA', 'mp3'), 'data:audio/mpeg;base64,AAAA');
  assert.equal(buildTtsAudioDataUrl('BBBB', 'wav'), 'data:audio/wav;base64,BBBB');
  assert.equal(buildTtsAudioDataUrl('CCCC'), 'data:audio/wav;base64,CCCC');

  const prevAudio = (globalThis as unknown as { Audio?: unknown }).Audio;

  class MockAudio {
    src: string;
    volume = 1;
    playbackRate = 1;
    onended: (() => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    constructor(src: string) {
      this.src = src;
    }
  }
  (globalThis as unknown as { Audio: typeof MockAudio }).Audio = MockAudio;

  try {
    let ended = 0;
    let errored: unknown = null;
    const clampedHigh = createTtsAudioPlayer(
      'data:audio/wav;base64,AA==',
      { volume: 2, speed: 5 },
      {
        onEnded: () => {
          ended += 1;
        },
        onError: (ev) => {
          errored = ev;
        },
      }
    ) as unknown as MockAudio;
    assert.equal(clampedHigh.src, 'data:audio/wav;base64,AA==');
    assert.equal(clampedHigh.volume, 1);
    assert.equal(clampedHigh.playbackRate, 4.0);
    clampedHigh.onended?.();
    clampedHigh.onerror?.('boom');
    assert.equal(ended, 1);
    assert.equal(errored, 'boom');

    const clampedLow = createTtsAudioPlayer(
      'data:audio/mpeg;base64,AA==',
      { volume: -1, speed: 0.05 },
      { onEnded: () => {}, onError: () => {} }
    ) as unknown as MockAudio;
    assert.equal(clampedLow.volume, 0);
    assert.equal(clampedLow.playbackRate, 0.25);

    const defaulted = createTtsAudioPlayer(
      'data:audio/wav;base64,AA==',
      undefined,
      { onEnded: () => {}, onError: () => {} }
    ) as unknown as MockAudio;
    assert.equal(defaulted.volume, 1.0);
    assert.equal(defaulted.playbackRate, 1.0);
  } finally {
    if (prevAudio === undefined) delete (globalThis as unknown as { Audio?: unknown }).Audio;
    else (globalThis as unknown as { Audio: unknown }).Audio = prevAudio;
  }
});
