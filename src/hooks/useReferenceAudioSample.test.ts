import test from 'node:test';
import assert from 'node:assert/strict';
import type { SpeechSettings } from '../types/index.ts';
import {
  REFERENCE_AUDIO_DIALOG_FILTERS,
  runBrowseReferenceAudio,
  runToggleReferenceAudioPreview,
  runTranscribeReferenceAudio,
} from './useReferenceAudioSample.ts';

function createSpeechSettings(): SpeechSettings {
  return { active_provider: 'whisper' } as SpeechSettings;
}

test('runBrowseReferenceAudio picks trimmed audio path and forwards filters', async () => {
  let receivedOptions: { multiple: boolean; filters: Array<{ name: string; extensions: string[] }> } | null = null;
  let selectedPath = '';

  await runBrowseReferenceAudio({
    openDialog: async (opts) => {
      receivedOptions = opts;
      return '  D:/voices/sample.wav  ';
    },
    onSelectPath: (path) => {
      selectedPath = path;
    },
  });

  assert.equal(selectedPath, 'D:/voices/sample.wav');
  assert.equal(receivedOptions?.multiple, false);
  assert.deepEqual(receivedOptions?.filters, REFERENCE_AUDIO_DIALOG_FILTERS);
});

test('runBrowseReferenceAudio ignores empty or null selection and forwards errors to onError', async () => {
  let selectedCalls = 0;
  await runBrowseReferenceAudio({
    openDialog: async () => '   ',
    onSelectPath: () => {
      selectedCalls += 1;
    },
  });
  await runBrowseReferenceAudio({
    openDialog: async () => null,
    onSelectPath: () => {
      selectedCalls += 1;
    },
  });
  assert.equal(selectedCalls, 0);

  let capturedError: unknown = null;
  await runBrowseReferenceAudio({
    openDialog: async () => {
      throw new Error('picker failed');
    },
    onSelectPath: () => {},
    onError: (err) => {
      capturedError = err;
    },
  });
  assert.match(String(capturedError), /picker failed/);
});

test('runToggleReferenceAudioPreview stops when playing and plays trimmed non-empty path', async () => {
  let stopped = 0;
  let playedArgs: Array<{ path: string; key: string }> = [];

  await runToggleReferenceAudioPreview({
    audioPath: 'voices/a.wav',
    isPlaying: true,
    playFromPath: async () => true,
    stopPreview: () => {
      stopped += 1;
    },
  });
  assert.equal(stopped, 1);

  await runToggleReferenceAudioPreview({
    audioPath: '   ',
    isPlaying: false,
    playFromPath: async (path, key) => {
      playedArgs.push({ path, key });
      return true;
    },
    stopPreview: () => {},
  });
  assert.equal(playedArgs.length, 0);

  await runToggleReferenceAudioPreview({
    audioPath: '  voices/a.wav  ',
    isPlaying: false,
    playFromPath: async (path, key) => {
      playedArgs.push({ path, key });
      return true;
    },
    stopPreview: () => {},
  });
  assert.deepEqual(playedArgs, [{ path: 'voices/a.wav', key: 'ref' }]);
});

test('runTranscribeReferenceAudio guards missing path/speech, manages loading, and captures errors', async () => {
  let transcribingStates: boolean[] = [];
  let transcribed = '';
  let asrErrors: string[] = [];

  await runTranscribeReferenceAudio({
    audioPath: '  ',
    speechSettings: createSpeechSettings(),
    transcribeSample: async () => 'ignored',
    setIsTranscribing: (v) => transcribingStates.push(v),
    setAsrError: (e) => asrErrors.push(e),
    onTranscribed: (text) => {
      transcribed = text;
    },
  });
  await runTranscribeReferenceAudio({
    audioPath: 'voices/a.wav',
    speechSettings: undefined,
    transcribeSample: async () => 'ignored',
    setIsTranscribing: (v) => transcribingStates.push(v),
    setAsrError: (e) => asrErrors.push(e),
    onTranscribed: (text) => {
      transcribed = text;
    },
  });
  assert.equal(transcribingStates.length, 0);
  assert.equal(transcribed, '');

  await runTranscribeReferenceAudio({
    audioPath: 'voices/a.wav',
    speechSettings: createSpeechSettings(),
    targetLanguage: 'pl',
    transcribeSample: async (_path, _speech, lang) => `Recognized (${lang})`,
    setIsTranscribing: (v) => transcribingStates.push(v),
    setAsrError: (e) => asrErrors.push(e),
    onTranscribed: (text) => {
      transcribed = text;
    },
  });
  assert.deepEqual(transcribingStates, [true, false]);
  assert.deepEqual(asrErrors, ['']);
  assert.equal(transcribed, 'Recognized (pl)');

  transcribingStates = [];
  asrErrors = [];
  await runTranscribeReferenceAudio({
    audioPath: 'voices/a.wav',
    speechSettings: createSpeechSettings(),
    transcribeSample: async () => {
      throw new Error('ASR offline');
    },
    setIsTranscribing: (v) => transcribingStates.push(v),
    setAsrError: (e) => asrErrors.push(e),
    onTranscribed: () => {},
  });
  assert.deepEqual(transcribingStates, [true, false]);
  assert.equal(asrErrors[0], '');
  assert.match(asrErrors[1], /ASR offline/);

  asrErrors = [];
  await runTranscribeReferenceAudio({
    audioPath: 'voices/a.wav',
    speechSettings: createSpeechSettings(),
    transcribeSample: async () => '   ',
    setIsTranscribing: () => {},
    setAsrError: (e) => asrErrors.push(e),
    onTranscribed: () => {
      throw new Error('should not call onTranscribed for empty result');
    },
    emptyResultMessage: 'No speech detected',
  });
  assert.deepEqual(asrErrors, ['', 'No speech detected']);
});
