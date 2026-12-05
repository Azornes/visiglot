import test from 'node:test';
import assert from 'node:assert/strict';
import type { SpeechSettings } from '../types/index.ts';
import { transcribeReferenceAudioSample } from './referenceSampleAsr.ts';

function createBaseSpeechSettings(overrides?: Partial<SpeechSettings>): SpeechSettings {
  return {
    active_provider: 'whisper',
    language: 'en',
    use_gpu: true,
    whisper_vad_filter: true,
    auto_release_models: true,
    ...overrides,
  } as SpeechSettings;
}

test('transcribeReferenceAudioSample throws when audioPath is empty or whitespace', async () => {
  await assert.rejects(
    () => transcribeReferenceAudioSample('   ', createBaseSpeechSettings()),
    /Select a reference audio file first\./
  );
});

test('transcribeReferenceAudioSample maps qwen3-asr and trims path and result', async () => {
  let capturedArgs: Record<string, unknown> | null = null;
  (globalThis as unknown as { window: unknown }).window = {
    __TAURI_INTERNALS__: {
      invoke: async (cmd: string, args: Record<string, unknown>) => {
        if (cmd === 'verify_audio_with_whisper') {
          capturedArgs = args;
          return { transcribedText: '  Hello world!  ' };
        }
        throw new Error(`Unexpected IPC command: ${cmd}`);
      },
    },
  };

  try {
    const text = await transcribeReferenceAudioSample(
      '  voices/sample.wav  ',
      createBaseSpeechSettings({
        active_provider: 'qwen3-asr',
        runtime_model: '',
        language: 'ja',
      }),
      'pl'
    );

    assert.equal(text, 'Hello world!');
    const req = (capturedArgs as { request: Record<string, unknown> } | null)?.request;
    assert.ok(req);
    assert.equal(req.audioPath, 'voices/sample.wav');
    assert.equal(req.asrBackend, 'qwen3-asr');
    assert.equal(req.modelPath, 'Qwen/Qwen3-ASR-0.6B');
    assert.equal(req.language, 'pl');
    assert.equal(req.transcriptionMode, 'verbatim');
  } finally {
    delete (globalThis as unknown as { window?: unknown }).window;
  }
});

test('transcribeReferenceAudioSample falls back unsupported providers to whisper and uses speech language', async () => {
  let capturedReq: Record<string, unknown> | null = null;
  (globalThis as unknown as { window: unknown }).window = {
    __TAURI_INTERNALS__: {
      invoke: async (_cmd: string, args: { request: Record<string, unknown> }) => {
        capturedReq = args.request;
        return { transcribedText: 'Czesc' };
      },
    },
  };

  try {
    const text = await transcribeReferenceAudioSample(
      'sample.wav',
      createBaseSpeechSettings({
        active_provider: 'deepgram',
        runtime_model: 'medium',
        language: 'pl',
        crisper_whisper_mode: 'clean',
        use_gpu: false,
      })
    );

    assert.equal(text, 'Czesc');
    assert.equal(capturedReq?.asrBackend, 'whisper');
    assert.equal(capturedReq?.modelPath, 'medium');
    assert.equal(capturedReq?.language, 'pl');
    assert.equal(capturedReq?.transcriptionMode, 'clean');
    assert.equal(capturedReq?.useGpu, false);
  } finally {
    delete (globalThis as unknown as { window?: unknown }).window;
  }
});

test('transcribeReferenceAudioSample normalizes language names and preserves local transcribe.cpp providers', async () => {
  let capturedReq: Record<string, unknown> | null = null;
  (globalThis as unknown as { window: unknown }).window = {
    __TAURI_INTERNALS__: {
      invoke: async (_cmd: string, args: { request: Record<string, unknown> }) => {
        capturedReq = args.request;
        return { transcribedText: 'Dzien dobry' };
      },
    },
  };

  try {
    const text = await transcribeReferenceAudioSample(
      'sample.wav',
      createBaseSpeechSettings({
        active_provider: 'parakeet',
        runtime_model: '',
        language: 'auto',
      }),
      'Polish'
    );

    assert.equal(text, 'Dzien dobry');
    assert.equal(capturedReq?.asrBackend, 'parakeet');
    assert.equal(capturedReq?.modelPath, 'parakeet-ultra');
    assert.equal(capturedReq?.language, 'pl');
    assert.equal(capturedReq?.preferredSttProvider, 'parakeet');
  } finally {
    delete (globalThis as unknown as { window?: unknown }).window;
  }
});
