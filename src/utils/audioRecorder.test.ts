import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// audioRecorder.ts imports '../i18n' without '/index.ts', which Node ESM rejects unless resolved here.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier === '../i18n' &&
      context.parentURL &&
      context.parentURL.endsWith('/audioRecorder.ts')
    ) {
      return nextResolve('../i18n/index.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const recorderMod = await import('./audioRecorder.ts');
const {
  pcmToWav,
  downsampleBuffer,
  blobToBase64,
  getAudioInputDevices,
  trimSilence,
  AudioRecorder,
  isWebSpeechSupported,
  getEdgeSpeechCapabilities,
  EDGE_SUPPORTED_LANGUAGES,
  isEdgeLanguageSupported,
  checkEdgeModelStatus,
  installEdgeSpeechModel,
  startWebSpeechRecognition,
} = recorderMod;

const { changeLanguage, DEFAULT_LOCALE } = await import('../i18n/index.ts');

before(async () => {
  await changeLanguage('en');
});

after(async () => {
  await changeLanguage(DEFAULT_LOCALE);
});

function withPatchedGlobals(
  t: { after: (fn: () => void) => void },
  patches: Record<string, unknown>
): void {
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries(patches)) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value,
    });
  }
  t.after(() => {
    for (const [key, desc] of saved.entries()) {
      if (desc) {
        Object.defineProperty(globalThis, key, desc);
      } else {
        delete (globalThis as Record<string, unknown>)[key];
      }
    }
  });
}

function makeMockFileReaderClass(mode: 'ok' | 'error' = 'ok') {
  return class MockFileReader {
    public result: string | ArrayBuffer | null = null;
    public onloadend: (() => void) | null = null;
    public onerror: ((err: unknown) => void) | null = null;
    public readAsDataURL(blob: Blob): void {
      queueMicrotask(() => {
        if (mode === 'error') {
          this.onerror?.(new Error('read failed'));
          return;
        }
        blob.arrayBuffer().then((buf) => {
          const b64 = Buffer.from(buf).toString('base64');
          this.result = `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
          this.onloadend?.();
        });
      });
    }
  };
}

test('pcmToWav produces valid RIFF/WAVE mono 16-bit Blob with clamped samples', async () => {
  const samples = new Float32Array([-2, -0.5, 0, 0.5, 2]);
  const blob = pcmToWav(samples, 16000);
  assert.equal(blob.type, 'audio/wav');
  const buf = await blob.arrayBuffer();
  assert.equal(buf.byteLength, 44 + samples.length * 2);
  const view = new DataView(buf);
  const magic = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3)
  );
  assert.equal(magic, 'RIFF');
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(view.getInt16(44, true), -32768);
  assert.equal(view.getInt16(44 + 8, true), 32767);
});

test('downsampleBuffer passes through same rate and averages blocks accurately', () => {
  const src = new Float32Array([0.1, 0.2, 0.3]);
  assert.equal(downsampleBuffer(src, 16000, 16000), src);

  const empty = downsampleBuffer(new Float32Array(0), 48000, 16000);
  assert.equal(empty.length, 0);

  // 48kHz -> 16kHz (ratio = 3)
  const hiRate = new Float32Array([0.3, 0.6, 0.9, 0.0, 0.3, 0.6]);
  const lo = downsampleBuffer(hiRate, 48000, 16000);
  assert.equal(lo.length, 2);
  assert.ok(Math.abs(lo[0] - 0.6) < 1e-6);
  assert.ok(Math.abs(lo[1] - 0.3) < 1e-6);

  // Non-integer ratio (44.1kHz -> 16kHz) preserves constant DC signal
  const dc = new Float32Array(441).fill(0.25);
  const dcOut = downsampleBuffer(dc, 44100, 16000);
  assert.equal(dcOut.length, 160);
  for (let i = 0; i < dcOut.length; i++) {
    assert.ok(Math.abs(dcOut[i] - 0.25) < 1e-5);
  }
});

test('trimSilence detects empty, silent, short, and padded speech segments', () => {
  const emptyRes = trimSilence(new Float32Array(0), 16000);
  assert.equal(emptyRes.hasSpeech, false);
  assert.equal(emptyRes.rawDurationSec, 0);
  assert.equal(emptyRes.trimmedDurationSec, 0);

  // Buffer shorter than one 20ms frame (320 samples) has 0 frames -> hasSpeech: false
  const tooShort = new Float32Array(100).fill(0.8);
  assert.equal(trimSilence(tooShort, 16000).hasSpeech, false);

  // 1 second of low noise below threshold
  const silence = new Float32Array(16000).fill(0.005);
  const silentRes = trimSilence(silence, 16000, 0.015, 200);
  assert.equal(silentRes.hasSpeech, false);
  assert.equal(silentRes.trimmedSamples.length, 16000);
  assert.equal(silentRes.rawDurationSec, 1);

  // 2 seconds total (100 frames of 320 samples); speech only on frames 40..49
  const speech = new Float32Array(32000);
  for (let i = 40 * 320; i < 50 * 320; i++) {
    speech[i] = 0.25;
  }
  const vad = trimSilence(speech, 16000, 0.015, 200);
  assert.equal(vad.hasSpeech, true);
  // margin = ceil(16000 * 0.2 / 320) = 10 frames -> frames 30..59 = 30 frames = 9600 samples
  assert.equal(vad.trimmedSamples.length, 30 * 320);
  assert.equal(vad.rawDurationSec, 2);
  assert.ok(Math.abs(vad.trimmedDurationSec - 0.6) < 1e-6);

  // Clamping at boundaries when speech starts at frame 0 and ends at last frame
  const edge = new Float32Array(6400).fill(0.2);
  const edgeRes = trimSilence(edge, 16000, 0.015, 500);
  assert.equal(edgeRes.hasSpeech, true);
  assert.equal(edgeRes.trimmedSamples.length, 6400);
});

test('blobToBase64 strips data URL prefix and rejects on FileReader error', async (t) => {
  withPatchedGlobals(t, { FileReader: makeMockFileReaderClass('ok') });
  const blob = new Blob([new Uint8Array([72, 105])], { type: 'audio/wav' });
  assert.equal(await blobToBase64(blob), Buffer.from('Hi').toString('base64'));

  withPatchedGlobals(t, { FileReader: makeMockFileReaderClass('error') });
  await assert.rejects(() => blobToBase64(blob), /read failed/);
});

test('getAudioInputDevices handles missing API, permission prompt, denied fallback, and errors', async (t) => {
  withPatchedGlobals(t, { navigator: undefined });
  assert.deepEqual(await getAudioInputDevices(), []);

  let trackStopped = false;
  let calls = 0;
  withPatchedGlobals(t, {
    navigator: {
      mediaDevices: {
        enumerateDevices: async () => {
          calls++;
          if (calls === 1) {
            return [
              { kind: 'videoinput', deviceId: 'cam1', label: 'Cam', groupId: 'g0' },
              { kind: 'audioinput', deviceId: 'mic1', label: '', groupId: 'g1' },
            ];
          }
          return [
            { kind: 'audioinput', deviceId: 'mic1', label: 'Studio Mic', groupId: 'g1' },
            { kind: 'audioinput', deviceId: 'mic2', label: '', groupId: 'g2' },
          ];
        },
        getUserMedia: async () => ({
          getTracks: () => [{ stop: () => { trackStopped = true; } }],
        }),
      },
    },
  });
  const granted = await getAudioInputDevices();
  assert.equal(trackStopped, true);
  assert.equal(granted.length, 2);
  assert.equal(granted[0].label, 'Studio Mic');
  assert.match(granted[1].label, /2/);

  // Permission denied still returns unlabeled devices with fallback name
  withPatchedGlobals(t, {
    navigator: {
      mediaDevices: {
        enumerateDevices: async () => [
          { kind: 'audioinput', deviceId: 'mic-fallback', label: '', groupId: 'g1' },
        ],
        getUserMedia: async () => {
          throw new Error('denied');
        },
      },
    },
  });
  const denied = await getAudioInputDevices();
  assert.equal(denied.length, 1);
  assert.equal(denied[0].deviceId, 'mic-fallback');
  assert.ok(denied[0].label.length > 0);
});

test('isEdgeLanguageSupported checks EDGE_SUPPORTED_LANGUAGES via BCP-47 normalization', () => {
  assert.equal(EDGE_SUPPORTED_LANGUAGES.length, 6);
  assert.equal(isEdgeLanguageSupported(''), false);
  assert.equal(isEdgeLanguageSupported('auto'), false);
  assert.equal(isEdgeLanguageSupported('en'), true);
  assert.equal(isEdgeLanguageSupported('en-US'), true);
  assert.equal(isEdgeLanguageSupported('de'), true);
  assert.equal(isEdgeLanguageSupported('ko-kr'), true);
  assert.equal(isEdgeLanguageSupported('pl'), false);
  assert.equal(isEdgeLanguageSupported('ja'), false);
});

test('isWebSpeechSupported and getEdgeSpeechCapabilities probe window constructors', (t) => {
  withPatchedGlobals(t, { window: undefined });
  assert.equal(isWebSpeechSupported(), false);
  assert.deepEqual(getEdgeSpeechCapabilities(), {
    supported: false,
    hasOnDeviceSupport: false,
    hasInstallMethod: false,
    hasAvailableMethod: false,
    supportsProcessLocally: false,
  });

  class BasicRec {}
  withPatchedGlobals(t, { window: { webkitSpeechRecognition: BasicRec } });
  assert.equal(isWebSpeechSupported(), true);
  assert.deepEqual(getEdgeSpeechCapabilities(), {
    supported: true,
    hasOnDeviceSupport: false,
    hasInstallMethod: false,
    hasAvailableMethod: false,
    supportsProcessLocally: false,
  });

  class EdgeRec {
    public processLocally = false;
    public static available = async () => 'available' as const;
    public static install = async () => true;
  }
  EdgeRec.prototype.processLocally = false;
  withPatchedGlobals(t, { window: { SpeechRecognition: EdgeRec } });
  assert.deepEqual(getEdgeSpeechCapabilities(), {
    supported: true,
    hasOnDeviceSupport: true,
    hasInstallMethod: true,
    hasAvailableMethod: true,
    supportsProcessLocally: true,
  });
});

test('checkEdgeModelStatus and installEdgeSpeechModel handle object/string fallbacks and errors', async (t) => {
  withPatchedGlobals(t, { window: undefined });
  assert.equal(await checkEdgeModelStatus('en-US'), 'unsupported');
  assert.equal((await installEdgeSpeechModel('en-US')).success, false);

  class LegacyRec {
    public processLocally = false;
    public static available = async (arg: unknown) => {
      if (typeof arg === 'object') throw new Error('legacy signature');
      return 'downloadable' as const;
    };
    public static install = async (arg: unknown) => {
      if (typeof arg === 'object') throw new Error('legacy signature');
      return true;
    };
  }
  LegacyRec.prototype.processLocally = false;
  withPatchedGlobals(t, { window: { SpeechRecognition: LegacyRec } });
  assert.equal(await checkEdgeModelStatus('pl'), 'unavailable');
  assert.equal(await checkEdgeModelStatus('en-US', 'command'), 'downloadable');
  assert.equal((await installEdgeSpeechModel('pl')).success, false);
  assert.equal((await installEdgeSpeechModel('en-US', 'command')).success, true);

  class PrototypeOnlyRec {
    public processLocally = false;
  }
  PrototypeOnlyRec.prototype.processLocally = false;
  withPatchedGlobals(t, { window: { SpeechRecognition: PrototypeOnlyRec } });
  assert.equal(await checkEdgeModelStatus('de-DE'), 'available');
  assert.equal((await installEdgeSpeechModel('de-DE')).success, false);

  class FailingRec {
    public static available = async () => false;
    public static install = async () => {
      throw new Error('disk full');
    };
  }
  withPatchedGlobals(t, { window: { SpeechRecognition: FailingRec } });
  assert.equal(await checkEdgeModelStatus('en-US'), 'unavailable');
  const failRes = await installEdgeSpeechModel('en-US');
  assert.equal(failRes.success, false);
  assert.match(failRes.message, /disk full/);
});

test('startWebSpeechRecognition validates language, emits interim/final/error, and stops cleanly', (t) => {
  const errors: string[] = [];
  withPatchedGlobals(t, { window: {} });
  const noop = startWebSpeechRecognition('en', () => {}, () => {}, (e) => errors.push(e));
  assert.equal(errors.length, 1);
  noop();

  let started = false;
  let stopped = false;
  const captured: {
    continuous: boolean;
    interimResults: boolean;
    lang: string;
    processLocally: boolean | undefined;
    quality: string | undefined;
    emitResult: ((ev: unknown) => void) | null;
    emitError: ((ev: unknown) => void) | null;
  } = {
    continuous: false,
    interimResults: false,
    lang: '',
    processLocally: undefined,
    quality: undefined,
    emitResult: null,
    emitError: null,
  };
  class MockRecognition {
    public continuous = false;
    public interimResults = false;
    public lang = '';
    public processLocally: boolean | undefined;
    public quality: string | undefined;
    public onresult: ((ev: unknown) => void) | null = null;
    public onerror: ((ev: unknown) => void) | null = null;
    public onend: (() => void) | null = null;
    public start(): void {
      started = true;
      captured.continuous = this.continuous;
      captured.interimResults = this.interimResults;
      captured.lang = this.lang;
      captured.processLocally = this.processLocally;
      captured.quality = this.quality;
      captured.emitResult = (ev) => this.onresult?.(ev);
      captured.emitError = (ev) => this.onerror?.(ev);
    }
    public stop(): void {
      stopped = true;
    }
    public abort(): void {}
  }

  withPatchedGlobals(t, { window: { SpeechRecognition: MockRecognition } });

  // Unsupported local language short-circuits before start()
  const localErrors: string[] = [];
  startWebSpeechRecognition('pl', () => {}, () => {}, (e) => localErrors.push(e), {
    processLocally: true,
  });
  assert.equal(localErrors.length, 1);
  assert.equal(started, false);

  const interims: string[] = [];
  const finals: string[] = [];
  const runtimeErrors: string[] = [];
  const stopFn = startWebSpeechRecognition(
    'en',
    (s) => interims.push(s),
    (s) => finals.push(s),
    (e) => runtimeErrors.push(e),
    { processLocally: true, quality: 'command' }
  );

  assert.equal(started, true);
  assert.equal(captured.lang, 'en-US');
  assert.equal(captured.processLocally, true);
  assert.equal(captured.quality, 'command');
  assert.equal(captured.continuous, true);
  assert.equal(captured.interimResults, true);

  captured.emitResult?.({
    results: [
      { isFinal: true, 0: { transcript: 'Hello' } },
      { isFinal: false, 0: { transcript: 'world' } },
    ],
  });
  assert.deepEqual(finals, ['Hello']);
  assert.deepEqual(interims, ['world']);

  captured.emitError?.({ error: 'no-speech' });
  assert.deepEqual(runtimeErrors, ['no-speech']);

  stopFn();
  assert.equal(stopped, true);
});

test('AudioRecorder captures chunks, falls back on device error, stops with WAV/VAD, and cancels', async (t) => {
  let trackStops = 0;
  let contextClosed = 0;
  let getUserMediaCalls = 0;
  let processorRef: {
    onaudioprocess: ((ev: { inputBuffer: { getChannelData: (ch: number) => Float32Array } }) => void) | null;
    connect: () => void;
    disconnect: () => void;
  } | null = null;

  class MockAudioContext {
    public state: 'suspended' | 'running' | 'closed' = 'suspended';
    public sampleRate = 16000;
    public destination = {};
    public async resume(): Promise<void> {
      this.state = 'running';
    }
    public createMediaStreamSource() {
      return { connect: () => {}, disconnect: () => {} };
    }
    public createScriptProcessor() {
      processorRef = {
        onaudioprocess: null,
        connect: () => {},
        disconnect: () => {},
      };
      return processorRef;
    }
    public async close(): Promise<void> {
      contextClosed++;
      this.state = 'closed';
    }
  }

  withPatchedGlobals(t, {
    FileReader: makeMockFileReaderClass('ok'),
    window: { AudioContext: MockAudioContext },
    navigator: {
      mediaDevices: {
        getUserMedia: async (constraints: { audio?: { deviceId?: unknown } }) => {
          getUserMediaCalls++;
          if (constraints.audio?.deviceId) {
            throw new Error('device missing');
          }
          return {
            getTracks: () => [{ stop: () => { trackStops++; } }],
          };
        },
      },
    },
  });

  const recorder = new AudioRecorder();
  assert.equal(recorder.isRecording(), false);
  await assert.rejects(() => recorder.stop());

  const volumes: number[] = [];
  await recorder.start((v) => volumes.push(v), 'bad-mic-id');
  // Failed deviceId triggers fallback call to default mic
  assert.equal(getUserMediaCalls, 2);
  assert.equal(recorder.isRecording(), true);

  // Calling start while already recording is a no-op
  await recorder.start();
  assert.equal(getUserMediaCalls, 2);

  // Feed 1 second of steady speech amplitude 0.25
  assert.ok(processorRef);
  processorRef.onaudioprocess?.({
    inputBuffer: {
      getChannelData: () => new Float32Array(16000).fill(0.25),
    },
  });
  assert.deepEqual(volumes, [100]);

  const output = await recorder.stop({ enabled: true, threshold: 0.015 });
  assert.equal(recorder.isRecording(), false);
  assert.equal(output.hasSpeech, true);
  assert.equal(output.blob.type, 'audio/wav');
  assert.ok(output.base64.length > 0);
  assert.equal(output.durationSec, 1);
  assert.equal(trackStops, 1);
  assert.equal(contextClosed, 1);

  // Cancel stops tracks and closes AudioContext cleanly
  await recorder.start();
  assert.equal(recorder.isRecording(), true);
  recorder.cancel();
  assert.equal(recorder.isRecording(), false);
  assert.equal(trackStops, 2);
  assert.equal(contextClosed, 2);
});
