import test from 'node:test';
import assert from 'node:assert/strict';
import { speakText, cancelSpeech, isSpeechSynthesisAvailable } from './speech.ts';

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
