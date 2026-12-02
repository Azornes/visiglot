import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMicLevelTester,
  createSttCaptureController,
  isBrowserWebSpeechProvider,
  isChromeSpeechProvider,
  loadAvailableAudioInputDevices,
  scaleNativeMicRms,
  type AudioRecorderLike,
  type ChromeSpeechEventPayload,
  type MicLevelTesterDeps,
  type SttCaptureDeps,
} from './audioCaptureSession.ts';

function createFakeRecorder(overrides?: {
  onStart?: (onVol?: (v: number) => void, deviceId?: string) => Promise<void>;
  stopResult?: { base64: string; durationSec: number; hasSpeech: boolean; rawDurationSec: number };
}) {
  let cancelled = false;
  let recording = false;
  let stoppedVadOptions: { enabled?: boolean; threshold?: number } | undefined;
  let capturedDeviceId: string | undefined;

  const recorder: AudioRecorderLike & {
    wasCancelled: () => boolean;
    getStoppedVadOptions: () => { enabled?: boolean; threshold?: number } | undefined;
    getCapturedDeviceId: () => string | undefined;
  } = {
    isRecording: () => recording,
    async start(onVolume, deviceId) {
      capturedDeviceId = deviceId;
      recording = true;
      if (overrides?.onStart) {
        await overrides.onStart(onVolume, deviceId);
      } else {
        onVolume?.(42);
      }
    },
    async stop(vadOptions) {
      recording = false;
      stoppedVadOptions = vadOptions;
      return (
        overrides?.stopResult ?? {
          base64: 'ZmFrZV93YXY=',
          durationSec: 1.5,
          hasSpeech: true,
          rawDurationSec: 1.8,
        }
      );
    },
    cancel() {
      recording = false;
      cancelled = true;
    },
    wasCancelled: () => cancelled,
    getStoppedVadOptions: () => stoppedVadOptions,
    getCapturedDeviceId: () => capturedDeviceId,
  };

  return recorder;
}

test('scaleNativeMicRms clamps scaled RMS to 0..100', () => {
  assert.equal(scaleNativeMicRms(0), 0);
  assert.equal(scaleNativeMicRms(0.1), 35);
  assert.equal(scaleNativeMicRms(1.0), 100);
});

test('provider predicates classify ChromeSpeech and WebSpeech/EdgeSpeech accurately', () => {
  assert.equal(isChromeSpeechProvider('ChromeWebSpeech'), true);
  assert.equal(isChromeSpeechProvider('ChromeSpeech'), true);
  assert.equal(isChromeSpeechProvider('chrome_speech'), true);
  assert.equal(isChromeSpeechProvider('EdgeSpeech'), false);

  assert.equal(isBrowserWebSpeechProvider('WebSpeech'), true);
  assert.equal(isBrowserWebSpeechProvider('EdgeSpeech'), true);
  assert.equal(isBrowserWebSpeechProvider('edge'), true);
  assert.equal(isBrowserWebSpeechProvider('Whisper'), false);
});

test('loadAvailableAudioInputDevices maps native devices in Tauri runtime and falls back on error or browser runtime', async () => {
  const nativeLoaded = await loadAvailableAudioInputDevices({
    isBrowserPolyfillRuntime: () => false,
    listNativeAudioDevices: async () => [
      { id: 'dev-1', name: 'Studio Mic', is_default: true },
      { id: 'dev-2', name: 'Headset', is_default: false },
    ],
    getBrowserAudioInputDevices: async () => [
      { deviceId: 'web-1', label: 'Web Mic', groupId: 'g1' },
    ],
  });

  assert.deepEqual(nativeLoaded, [
    { deviceId: 'Studio Mic', label: 'Studio Mic (Default)', groupId: 'native' },
    { deviceId: 'Headset', label: 'Headset', groupId: 'native' },
  ]);

  const fallbackOnNativeError = await loadAvailableAudioInputDevices({
    isBrowserPolyfillRuntime: () => false,
    listNativeAudioDevices: async () => {
      throw new Error('WASAPI unavailable');
    },
    getBrowserAudioInputDevices: async () => [
      { deviceId: 'web-1', label: 'Web Mic', groupId: 'g1' },
    ],
  });

  assert.deepEqual(fallbackOnNativeError, [
    { deviceId: 'web-1', label: 'Web Mic', groupId: 'g1' },
  ]);

  const polyfillSkippedNative = await loadAvailableAudioInputDevices({
    isBrowserPolyfillRuntime: () => true,
    listNativeAudioDevices: async () => {
      throw new Error('should not call native in polyfill');
    },
    getBrowserAudioInputDevices: async () => [
      { deviceId: 'web-2', label: 'Polyfill Mic', groupId: 'g2' },
    ],
  });

  assert.deepEqual(polyfillSkippedNative, [
    { deviceId: 'web-2', label: 'Polyfill Mic', groupId: 'g2' },
  ]);
});

test('createMicLevelTester runs native mic test, fires timeout cleanup, and falls back to browser recorder', async () => {
  let nativeStarted = false;
  let nativeStopped = 0;
  let nativeUnlistened = 0;
  let scheduledCallback: (() => void) | null = null;
  let scheduledDelay = 0;
  let nativeListener: ((ev: { rms: number; peak: number; bands: number[]; speech: boolean }) => void) | null = null;

  const baseDeps: MicLevelTesterDeps = {
    isBrowserPolyfillRuntime: () => false,
    onNativeMicLevel: async (cb) => {
      nativeListener = cb;
      return () => {
        nativeUnlistened += 1;
      };
    },
    startNativeMicTest: async () => {
      nativeStarted = true;
      return 'ok';
    },
    stopNativeMicTest: async () => {
      nativeStopped += 1;
    },
    createAudioRecorder: () => createFakeRecorder(),
    setTimer: (fn, ms) => {
      scheduledCallback = fn;
      scheduledDelay = ms;
      return 123 as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer: () => {
      scheduledCallback = null;
    },
  };

  const tester = createMicLevelTester(baseDeps);
  const levels: number[] = [];
  let timedOut = false;

  const mode = await tester.start({
    timeoutMs: 4000,
    onLevel: (v) => levels.push(v),
    onTimeout: () => {
      timedOut = true;
    },
  });

  assert.equal(mode, 'native');
  assert.equal(nativeStarted, true);
  assert.equal(scheduledDelay, 4000);
  assert.equal(tester.isActive(), true);

  nativeListener?.({ rms: 0.2, peak: 0.3, bands: [], speech: true });
  assert.deepEqual(levels, [70]);

  scheduledCallback?.();
  assert.equal(timedOut, true);
  assert.equal(nativeUnlistened, 1);
  assert.equal(nativeStopped, 1);
  assert.equal(tester.isActive(), false);

  // Fallback path when native start throws
  const fallbackRecorder = createFakeRecorder();
  let fallbackReported = false;
  let partialUnlistened = 0;

  const fallbackTester = createMicLevelTester({
    ...baseDeps,
    onNativeMicLevel: async () => () => {
      partialUnlistened += 1;
    },
    startNativeMicTest: async () => {
      throw new Error('no WASAPI device');
    },
    createAudioRecorder: () => fallbackRecorder,
  });

  const browserLevels: number[] = [];
  const fallbackMode = await fallbackTester.start({
    deviceId: 'mic-usb',
    onLevel: (v) => browserLevels.push(v),
    onNativeFallback: () => {
      fallbackReported = true;
    },
  });

  assert.equal(fallbackMode, 'browser');
  assert.equal(fallbackReported, true);
  assert.equal(partialUnlistened, 1);
  assert.equal(fallbackRecorder.getCapturedDeviceId(), 'mic-usb');
  assert.deepEqual(browserLevels, [42]);

  await fallbackTester.stop();
  assert.equal(fallbackRecorder.wasCancelled(), true);
  assert.equal(fallbackTester.isActive(), false);

  // preferNative: false skips native API completely
  let nativeCalled = false;
  const webOnlyRecorder = createFakeRecorder();
  const webOnlyTester = createMicLevelTester({
    ...baseDeps,
    startNativeMicTest: async () => {
      nativeCalled = true;
      return 'should not start';
    },
    createAudioRecorder: () => webOnlyRecorder,
  });
  const webOnlyMode = await webOnlyTester.start({
    preferNative: false,
    onLevel: () => {},
  });
  assert.equal(webOnlyMode, 'browser');
  assert.equal(nativeCalled, false);
  await webOnlyTester.stop();
});

function createBaseSttDeps(recorder: ReturnType<typeof createFakeRecorder>): SttCaptureDeps {
  return {
    isBrowserPolyfillRuntime: () => false,
    startChromeSpeech: async () => {},
    stopChromeSpeech: async () => {},
    onChromeSpeechEvent: async () => () => {},
    startWebSpeechRecognition: () => () => {},
    onNativeRecordingReady: async () => () => {},
    onNativeMicLevel: async () => () => {},
    onNativeStreamText: async () => () => {},
    startNativeRecording: async () => 'ok',
    stopNativeRecording: async () => ({
      wav_base64: 'bmF0aXZlX3dhdg==',
      duration_ms: 900,
      sample_count: 14400,
      vad_backend: 'silero',
      input_silent: false,
      stream_text: null,
    }),
    cancelNativeRecording: async () => {},
    transcribeAudio: async (_b64, _fmt, _lang, provider) => `transcribed:${provider ?? 'default'}`,
    createAudioRecorder: () => recorder,
  };
}

test('createSttCaptureController handles Native WASAPI with stream text and fallback to browser recorder', async () => {
  const recorder = createFakeRecorder();
  let streamUnlistened = 0;
  let readyUnlistened = 0;
  let levelUnlistened = 0;
  const levels: number[] = [];
  let readySeen = false;

  const nativeController = createSttCaptureController({
    ...createBaseSttDeps(recorder),
    onNativeRecordingReady: async (cb) => {
      cb({ session_id: 1, vad_backend: 'silero' });
      return () => {
        readyUnlistened += 1;
      };
    },
    onNativeMicLevel: async (cb) => {
      cb({ rms: 0.25, peak: 0.3, bands: [], speech: true });
      return () => {
        levelUnlistened += 1;
      };
    },
    onNativeStreamText: async () => () => {
      streamUnlistened += 1;
    },
    stopNativeRecording: async () => ({
      wav_base64: 'bmF0aXZlX3dhdg==',
      duration_ms: 1200,
      sample_count: 19200,
      vad_backend: 'silero',
      input_silent: false,
      stream_text: '  Hello world  ',
    }),
    transcribeAudio: async () => {
      throw new Error('should not call transcribeAudio when stream_text present');
    },
  });

  const backend = await nativeController.start({
    provider: 'Whisper',
    lang: 'en',
    listenNativeReady: true,
    listenNativeMicLevel: true,
    listenNativeStreamText: true,
    onNativeReady: () => {
      readySeen = true;
    },
    onLevel: (v) => levels.push(v),
  });

  assert.equal(backend, 'native');
  assert.equal(readySeen, true);
  assert.deepEqual(levels, [88]);

  const stopRes = await nativeController.stop();
  assert.equal(readyUnlistened, 1);
  assert.equal(levelUnlistened, 1);
  assert.equal(streamUnlistened, 1);
  assert.equal(stopRes?.transcript, 'Hello world');
  assert.equal(stopRes?.usedStreamText, true);
  assert.equal(stopRes?.inputSilent, false);

  // Silent native capture skips transcribeAudio
  const silentNative = createSttCaptureController({
    ...createBaseSttDeps(recorder),
    stopNativeRecording: async () => ({
      wav_base64: '',
      duration_ms: 0,
      sample_count: 0,
      vad_backend: 'silero',
      input_silent: true,
    }),
    transcribeAudio: async () => {
      throw new Error('must not transcribe silent native capture');
    },
  });
  await silentNative.start({ provider: 'Whisper', lang: 'en' });
  const silentRes = await silentNative.stop();
  assert.equal(silentRes?.inputSilent, true);
  assert.equal(silentRes?.sampleCount, 0);

  // Fallback to browser recorder when native throws, passing VAD options on stop
  let transcribeCalled = false;
  const fallbackRecorder = createFakeRecorder();
  const fallbackController = createSttCaptureController({
    ...createBaseSttDeps(fallbackRecorder),
    startNativeRecording: async () => {
      throw new Error('no mic');
    },
    transcribeAudio: async () => {
      transcribeCalled = true;
      return 'browser ok';
    },
  });

  let fallbackTriggered = false;
  const fallbackBackend = await fallbackController.start({
    provider: 'GroqWhisper',
    lang: 'pl',
    deviceId: 'web-mic',
    onNativeFallback: () => {
      fallbackTriggered = true;
    },
  });

  assert.equal(fallbackBackend, 'browser_recorder');
  assert.equal(fallbackTriggered, true);
  const browserRes = await fallbackController.stop({ vadOptions: { enabled: true, threshold: 0.02 } });
  assert.equal(transcribeCalled, true);
  assert.deepEqual(fallbackRecorder.getStoppedVadOptions(), { enabled: true, threshold: 0.02 });
  assert.equal(browserRes?.transcript, 'browser ok');
});

test('createSttCaptureController handles ChromeWebSpeech and WebSpeech/EdgeSpeech auto-stop & cancellation', async () => {
  const recorder = createFakeRecorder();
  let chromeStopped = 0;
  let chromeUnlistened = 0;
  let chromeCb: ((payload: ChromeSpeechEventPayload) => void) | null = null;

  const chromeController = createSttCaptureController({
    ...createBaseSttDeps(recorder),
    startChromeSpeech: async () => {},
    stopChromeSpeech: async () => {
      chromeStopped += 1;
    },
    onChromeSpeechEvent: async (cb) => {
      chromeCb = cb;
      return () => {
        chromeUnlistened += 1;
      };
    },
  });

  const chromeBackend = await chromeController.start({ provider: 'ChromeWebSpeech', lang: 'auto' });
  assert.equal(chromeBackend, 'chrome_speech');
  chromeCb?.({ type: 'final', text: 'Czesc' });
  const chromeRes = await chromeController.stop();
  assert.equal(chromeStopped, 1);
  assert.equal(chromeUnlistened, 1);
  assert.equal(chromeRes?.transcript, 'Czesc');

  // WebSpeech with autoStopOnFinal stops automatically once final arrives
  let wsStopCalls = 0;
  let emitInterim: ((text: string) => void) | null = null;
  let emitFinal: ((text: string) => void) | null = null;
  let receivedInterim = '';
  let receivedFinal = '';

  const wsController = createSttCaptureController({
    ...createBaseSttDeps(recorder),
    startWebSpeechRecognition: (_lang, onInterim, onFinal) => {
      emitInterim = onInterim;
      emitFinal = onFinal;
      return () => {
        wsStopCalls += 1;
      };
    },
  });

  const wsBackend = await wsController.start({
    provider: 'EdgeSpeech',
    lang: 'auto',
    webSpeechLang: 'en-US',
    stopOnWebSpeechFinal: true,
    onWebSpeechInterim: (text) => {
      receivedInterim = text;
    },
    onWebSpeechFinal: (text) => {
      receivedFinal = text;
    },
  });

  assert.equal(wsBackend, 'web_speech');
  assert.equal(wsController.isActive(), true);
  emitInterim?.('hello');
  assert.equal(receivedInterim, 'hello');
  assert.equal(wsController.isActive(), true);
  emitFinal?.('hello world');
  assert.equal(receivedFinal, 'hello world');
  assert.equal(wsController.isActive(), false);
  assert.equal(wsStopCalls, 1);

  // Subsequent stop() returns null cleanly
  assert.equal(await wsController.stop(), null);
});
