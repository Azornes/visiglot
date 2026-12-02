import assert from 'node:assert/strict';
import test from 'node:test';
import type { AppSettings, SpeechSettings } from '../../types/index.ts';
import {
  appendRecognizedTranscript,
  finalizeVoiceTranscript,
  type VoiceTranscriptFinalizerDeps,
} from './voiceTranscriptFinalizer.ts';

function createSettings(speechOverrides: Partial<SpeechSettings> = {}): AppSettings {
  return {
    speech: {
      active_provider: 'GroqWhisper',
      auto_translate: false,
      auto_paste_active_window: false,
      ...speechOverrides,
    } as SpeechSettings,
  } as AppSettings;
}

function createHarness(
  options: {
    initialText?: string;
    speech?: Partial<SpeechSettings>;
    isHotkeyDictation?: boolean;
    pasteImpl?: (text: string) => Promise<void>;
  } = {}
) {
  let ocrText = options.initialText ?? '';
  const statuses: string[] = [];
  const translated: string[] = [];
  const pasted: string[] = [];
  const warnings: Array<{ msg: string; err: unknown }> = [];
  let dictationCueCount = 0;
  let successChimeCount = 0;
  let errorToneCount = 0;

  const deps: VoiceTranscriptFinalizerDeps = {
    settings: createSettings(options.speech),
    isHotkeyDictation: options.isHotkeyDictation ?? false,
    setOcrText: (updater) => {
      ocrText = updater(ocrText);
    },
    setStatusMessage: (msg) => {
      statuses.push(msg);
    },
    runTranslation: async (text) => {
      translated.push(text);
    },
    pasteText: async (text) => {
      if (options.pasteImpl) {
        await options.pasteImpl(text);
      }
      pasted.push(text);
    },
    playDictationSuccessCue: () => {
      dictationCueCount += 1;
    },
    playSuccessChime: () => {
      successChimeCount += 1;
    },
    playErrorTone: () => {
      errorToneCount += 1;
    },
    emptyStatusMessage: 'No text detected',
    warn: (msg, err) => {
      warnings.push({ msg, err });
    },
  };

  return {
    deps,
    getOcrText: () => ocrText,
    statuses,
    translated,
    pasted,
    warnings,
    getDictationCueCount: () => dictationCueCount,
    getSuccessChimeCount: () => successChimeCount,
    getErrorToneCount: () => errorToneCount,
  };
}

test('appendRecognizedTranscript preserves newline vs space join semantics', () => {
  assert.equal(appendRecognizedTranscript('   ', 'Hello', 'newline'), 'Hello');
  assert.equal(appendRecognizedTranscript('  First line  ', 'Second line', 'newline'), 'First line\nSecond line');
  assert.equal(appendRecognizedTranscript('', 'Word', 'space'), 'Word');
  assert.equal(appendRecognizedTranscript('First', 'second', 'space'), 'First second');
});

test('finalizeVoiceTranscript handles empty transcript according to emptyBehavior', async () => {
  const errHarness = createHarness();
  const errResult = await finalizeVoiceTranscript(errHarness.deps, {
    rawText: '   ',
    trim: true,
    emptyBehavior: 'error',
    joinMode: 'newline',
    cueMode: 'dictation-setting',
    autoPasteMode: 'hotkey-or-setting',
  });
  assert.equal(errResult, false);
  assert.equal(errHarness.getErrorToneCount(), 1);
  assert.deepEqual(errHarness.statuses, ['No text detected']);

  const ignoreHarness = createHarness();
  const ignoreResult = await finalizeVoiceTranscript(ignoreHarness.deps, {
    rawText: '   ',
    trim: true,
    emptyBehavior: 'ignore',
    joinMode: 'newline',
    cueMode: 'success-chime',
    autoPasteMode: 'setting-only',
  });
  assert.equal(ignoreResult, false);
  assert.equal(ignoreHarness.getErrorToneCount(), 0);
  assert.deepEqual(ignoreHarness.statuses, []);
});

test('finalizeVoiceTranscript handles stopVoiceRecording pipeline with translate and hotkey paste', async () => {
  const h = createHarness({
    initialText: 'Line one',
    speech: { auto_translate: true, auto_paste_active_window: false },
    isHotkeyDictation: true,
  });

  const ok = await finalizeVoiceTranscript(h.deps, {
    rawText: '  Line two  ',
    trim: true,
    emptyBehavior: 'error',
    joinMode: 'newline',
    cueMode: 'dictation-setting',
    statusMessage: (text) => `recognized:${text}`,
    autoPasteMode: 'hotkey-or-setting',
    pastedStatusMessage: (text) => `pasted:${text}`,
  });

  assert.equal(ok, true);
  assert.equal(h.getDictationCueCount(), 1);
  assert.equal(h.getSuccessChimeCount(), 0);
  assert.equal(h.getOcrText(), 'Line one\nLine two');
  assert.deepEqual(h.translated, ['Line two']);
  assert.deepEqual(h.pasted, ['Line two']);
  assert.deepEqual(h.statuses, ['recognized:Line two', 'pasted:Line two']);
});

test('finalizeVoiceTranscript handles Chrome/WebSpeech space-joined events without trimming', async () => {
  const h = createHarness({
    initialText: 'Hello',
    speech: { auto_translate: false, auto_paste_active_window: true },
  });

  const ok = await finalizeVoiceTranscript(h.deps, {
    rawText: 'world',
    trim: false,
    emptyBehavior: 'ignore',
    joinMode: 'space',
    cueMode: 'success-chime',
    autoPasteMode: 'hotkey-or-setting',
  });

  assert.equal(ok, true);
  assert.equal(h.getSuccessChimeCount(), 1);
  assert.equal(h.getOcrText(), 'Hello world');
  assert.deepEqual(h.translated, []);
  assert.deepEqual(h.pasted, ['world']);
  assert.deepEqual(h.statuses, []);
});

test('finalizeVoiceTranscript enforces autoPasteMode boundaries for VAD vs file transcription', async () => {
  const vadHotkeyOnly = createHarness({
    speech: { auto_paste_active_window: false },
    isHotkeyDictation: true,
  });
  await finalizeVoiceTranscript(vadHotkeyOnly.deps, {
    rawText: 'VAD line',
    trim: true,
    emptyBehavior: 'ignore',
    joinMode: 'newline',
    cueMode: 'success-chime',
    autoPasteMode: 'setting-only',
  });
  assert.deepEqual(vadHotkeyOnly.pasted, []);

  const fileHarness = createHarness({
    speech: { auto_translate: true, auto_paste_active_window: true },
    isHotkeyDictation: true,
  });
  await finalizeVoiceTranscript(fileHarness.deps, {
    rawText: 'File line',
    trim: true,
    emptyBehavior: 'error',
    joinMode: 'newline',
    cueMode: 'dictation-setting',
    statusMessage: (text) => `file:${text}`,
    autoPasteMode: 'none',
  });
  assert.deepEqual(fileHarness.translated, ['File line']);
  assert.deepEqual(fileHarness.pasted, []);
  assert.deepEqual(fileHarness.statuses, ['file:File line']);
});

test('finalizeVoiceTranscript warns and continues gracefully when auto-paste rejects', async () => {
  const h = createHarness({
    speech: { auto_paste_active_window: true },
    pasteImpl: async () => {
      throw new Error('clipboard locked');
    },
  });

  const ok = await finalizeVoiceTranscript(h.deps, {
    rawText: 'Text',
    trim: true,
    emptyBehavior: 'error',
    joinMode: 'newline',
    cueMode: 'dictation-setting',
    statusMessage: () => 'recognized',
    autoPasteMode: 'hotkey-or-setting',
    pastedStatusMessage: () => 'should-not-emit',
  });

  assert.equal(ok, true);
  assert.equal(h.warnings.length, 1);
  assert.deepEqual(h.statuses, ['recognized']);
});
