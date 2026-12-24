import type {
  NativeAudioDevice,
  NativeMicLevelEvent,
  NativeRecordingReadyEvent,
  NativeRecordingResult,
  NativeStreamTextEvent,
} from '../types';
import type { AudioInputDevice, WebSpeechStartOptions } from './audioRecorder';

export interface ChromeSpeechEventPayload {
  type: string;
  text?: string;
  error?: string;
}

export interface AudioRecorderStopResult {
  base64: string;
  durationSec: number;
  hasSpeech: boolean;
  rawDurationSec: number;
}

export interface AudioRecorderLike {
  isRecording?: () => boolean;
  start(onVolume?: (volume: number) => void, deviceId?: string): Promise<void>;
  stop(vadOptions?: { enabled?: boolean; threshold?: number }): Promise<AudioRecorderStopResult>;
  cancel(): void;
}

export interface AudioDeviceLoaderDeps {
  isBrowserPolyfillRuntime: () => boolean;
  listNativeAudioDevices: () => Promise<NativeAudioDevice[]>;
  getBrowserAudioInputDevices: () => Promise<AudioInputDevice[]>;
}

export interface MicLevelTesterDeps {
  isBrowserPolyfillRuntime: () => boolean;
  onNativeMicLevel: (cb: (ev: NativeMicLevelEvent) => void) => Promise<() => void>;
  startNativeMicTest: () => Promise<string>;
  stopNativeMicTest: () => Promise<void>;
  createAudioRecorder: () => AudioRecorderLike;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
}

export interface MicLevelTestStartOptions {
  deviceId?: string;
  preferNative?: boolean;
  timeoutMs?: number;
  onLevel: (level: number) => void;
  onNativeFallback?: (err: unknown) => void;
  onTimeout?: () => void;
}

export interface MicLevelTester {
  start: (options: MicLevelTestStartOptions) => Promise<'native' | 'browser'>;
  stop: () => Promise<void>;
  cancel: () => void;
  isActive: () => boolean;
}

export interface SttCaptureDeps {
  isBrowserPolyfillRuntime: () => boolean;
  startChromeSpeech: (lang: string) => Promise<void>;
  stopChromeSpeech: () => Promise<void>;
  onChromeSpeechEvent: (cb: (payload: ChromeSpeechEventPayload) => void) => Promise<() => void>;
  startWebSpeechRecognition: (
    lang: string,
    onInterim: (text: string) => void,
    onFinal: (text: string) => void,
    onError: (err: string) => void,
    options?: WebSpeechStartOptions
  ) => () => void;
  onNativeRecordingReady: (cb: (ev: NativeRecordingReadyEvent) => void) => Promise<() => void>;
  onNativeMicLevel: (cb: (ev: NativeMicLevelEvent) => void) => Promise<() => void>;
  onNativeStreamText: (cb: (ev: NativeStreamTextEvent) => void) => Promise<() => void>;
  startNativeRecording: (lang: string, provider?: string) => Promise<string>;
  stopNativeRecording: (
    lang?: string,
    forceLlmPostProcess?: boolean
  ) => Promise<NativeRecordingResult>;
  cancelNativeRecording: () => Promise<void>;
  transcribeAudio: (
    audioBase64: string,
    format: string,
    lang: string,
    provider?: string,
    forceLlmPostProcess?: boolean
  ) => Promise<string>;
  createAudioRecorder: () => AudioRecorderLike;
  nowMs?: () => number;
}

export type SttCaptureBackend = 'chrome_speech' | 'web_speech' | 'native' | 'browser_recorder';

export interface SttStartOptions {
  provider?: string;
  lang: string;
  chromeLang?: string;
  webSpeechLang?: string;
  deviceId?: string;
  edgeOptions?: WebSpeechStartOptions;
  preferNative?: boolean;
  allowBrowserWebSpeech?: boolean;
  listenNativeReady?: boolean;
  listenNativeMicLevel?: boolean;
  listenNativeStreamText?: boolean;
  stopOnWebSpeechFinal?: boolean;
  stopOnWebSpeechError?: boolean;
  onLevel?: (level: number) => void;
  onNativeReady?: (ev: NativeRecordingReadyEvent) => void;
  onStreamText?: (ev: NativeStreamTextEvent) => void;
  onChromeSpeechEvent?: (payload: ChromeSpeechEventPayload) => void;
  onWebSpeechInterim?: (interim: string) => void;
  onWebSpeechFinal?: (finalText: string) => void;
  onWebSpeechError?: (error: string) => void;
  onNativeFallback?: (err: unknown) => void;
}

export interface SttStopOptions {
  lang?: string;
  provider?: string;
  vadOptions?: { enabled?: boolean; threshold?: number };
  forceLlmPostProcess?: boolean;
}

export interface SttStopResult {
  backend: SttCaptureBackend;
  transcript: string;
  usedStreamText: boolean;
  inputSilent: boolean;
  transcribeElapsedMs?: number;
  wavBase64?: string;
  durationMs?: number;
  durationSec?: number;
  rawDurationSec?: number;
  sampleCount?: number;
  vadBackend?: string;
  hasSpeech?: boolean;
  streamVocabularyPrompted?: boolean;
}

export interface SttCaptureController {
  start: (options: SttStartOptions) => Promise<SttCaptureBackend>;
  stop: (options?: SttStopOptions) => Promise<SttStopResult | null>;
  cancel: () => void;
  isActive: () => boolean;
  getActiveBackend: () => SttCaptureBackend | null;
}

export function scaleNativeMicRms(rms: number): number {
  return Math.min(100, Math.round(rms * 350));
}

export function isChromeSpeechProvider(provider?: string): boolean {
  const normalized = (provider ?? '').toLowerCase();
  return (
    normalized === 'chromewebspeech' ||
    normalized === 'chromespeech' ||
    normalized === 'chrome_speech'
  );
}

export function isBrowserWebSpeechProvider(provider?: string): boolean {
  const normalized = (provider ?? '').toLowerCase();
  return normalized === 'webspeech' || normalized === 'edgespeech' || normalized === 'edge';
}

export function mapNativeAudioDevices(devices: NativeAudioDevice[]): AudioInputDevice[] {
  return devices.map((d) => ({
    deviceId: d.name || d.id,
    label: d.is_default ? `${d.name} (Default)` : d.name,
    groupId: 'native',
  }));
}

/**
 * Loads available audio input devices, preferring native WASAPI devices in the Tauri runtime
 * and falling back to Web Audio browser device enumeration.
 */
export async function loadAvailableAudioInputDevices(
  deps: AudioDeviceLoaderDeps
): Promise<AudioInputDevice[]> {
  if (!deps.isBrowserPolyfillRuntime()) {
    try {
      const nativeDevices = await deps.listNativeAudioDevices();
      if (nativeDevices.length > 0) {
        return mapNativeAudioDevices(nativeDevices);
      }
    } catch {
      // Fall back to Web Audio device enumeration
    }
  }
  return await deps.getBrowserAudioInputDevices();
}

/**
 * Creates a mic level tester controller supporting native WASAPI level monitoring
 * with automatic fallback to Web Audio `AudioRecorder` and optional timeout auto-stop.
 */
export function createMicLevelTester(deps: MicLevelTesterDeps): MicLevelTester {
  const setTimerFn = deps.setTimer ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
  const clearTimerFn = deps.clearTimer ?? ((id) => globalThis.clearTimeout(id));

  let runId = 0;
  let activeRecorder: AudioRecorderLike | null = null;
  let nativeUnlisten: (() => void) | null = null;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;

  const clearTimeoutHandle = () => {
    if (timeoutId !== null) {
      clearTimerFn(timeoutId);
      timeoutId = null;
    }
  };

  const cleanupResources = (stopNative: boolean) => {
    clearTimeoutHandle();
    if (nativeUnlisten) {
      const unlisten = nativeUnlisten;
      nativeUnlisten = null;
      unlisten();
      if (stopNative) {
        deps.stopNativeMicTest().catch(() => {});
      }
    }
    if (activeRecorder) {
      const recorder = activeRecorder;
      activeRecorder = null;
      recorder.cancel();
    }
  };

  return {
    isActive(): boolean {
      return activeRecorder !== null || nativeUnlisten !== null;
    },

    async stop(): Promise<void> {
      runId += 1;
      clearTimeoutHandle();
      if (nativeUnlisten) {
        const unlisten = nativeUnlisten;
        nativeUnlisten = null;
        unlisten();
        await deps.stopNativeMicTest().catch(() => {});
      }
      if (activeRecorder) {
        const recorder = activeRecorder;
        activeRecorder = null;
        recorder.cancel();
      }
    },

    cancel(): void {
      runId += 1;
      cleanupResources(true);
    },

    async start(options: MicLevelTestStartOptions): Promise<'native' | 'browser'> {
      await this.stop();
      const myRun = ++runId;

      const armTimeout = () => {
        if (options.timeoutMs && options.timeoutMs > 0) {
          timeoutId = setTimerFn(() => {
            if (runId !== myRun) return;
            cleanupResources(true);
            options.onTimeout?.();
          }, options.timeoutMs);
        }
      };

      if ((options.preferNative ?? true) && !deps.isBrowserPolyfillRuntime()) {
        try {
          const unlisten = await deps.onNativeMicLevel((ev) => {
            if (runId !== myRun) return;
            options.onLevel(scaleNativeMicRms(ev.rms));
          });
          if (runId !== myRun) {
            unlisten();
            return 'native';
          }
          nativeUnlisten = unlisten;
          await deps.startNativeMicTest();
          if (runId !== myRun) {
            cleanupResources(true);
            return 'native';
          }
          armTimeout();
          return 'native';
        } catch (err) {
          if (nativeUnlisten) {
            const unlisten = nativeUnlisten;
            nativeUnlisten = null;
            unlisten();
          }
          if (runId !== myRun) {
            throw err;
          }
          options.onNativeFallback?.(err);
        }
      }

      const recorder = deps.createAudioRecorder();
      try {
        await recorder.start((level) => {
          if (runId !== myRun) return;
          options.onLevel(level);
        }, options.deviceId);
      } catch (err) {
        recorder.cancel();
        throw err;
      }

      if (runId !== myRun) {
        recorder.cancel();
        return 'browser';
      }

      activeRecorder = recorder;
      armTimeout();
      return 'browser';
    },
  };
}

/**
 * Creates a unified STT capture session controller handling ChromeWebSpeech,
 * WebSpeech/EdgeSpeech, Native WASAPI recording, and Web Audio fallback.
 */
export function createSttCaptureController(deps: SttCaptureDeps): SttCaptureController {
  const nowMs = deps.nowMs ?? (() => performance.now());

  let runId = 0;
  let activeBackend: SttCaptureBackend | null = null;
  let activeStartOptions: SttStartOptions | null = null;

  let chromeSpeechUnlisten: (() => void) | null = null;
  let webSpeechStop: (() => void) | null = null;
  let nativeReadyUnlisten: (() => void) | null = null;
  let nativeLevelUnlisten: (() => void) | null = null;
  let nativeStreamUnlisten: (() => void) | null = null;
  let browserRecorder: AudioRecorderLike | null = null;
  let latestChromeText = '';
  let latestWebSpeechText = '';

  const unlistenNativeListeners = () => {
    if (nativeReadyUnlisten) {
      nativeReadyUnlisten();
      nativeReadyUnlisten = null;
    }
    if (nativeLevelUnlisten) {
      nativeLevelUnlisten();
      nativeLevelUnlisten = null;
    }
    if (nativeStreamUnlisten) {
      nativeStreamUnlisten();
      nativeStreamUnlisten = null;
    }
  };

  const detachActiveHandles = (cancelBackends: boolean) => {
    const backend = activeBackend;
    activeBackend = null;
    activeStartOptions = null;

    if (chromeSpeechUnlisten) {
      chromeSpeechUnlisten();
      chromeSpeechUnlisten = null;
      if (cancelBackends && backend === 'chrome_speech') {
        deps.stopChromeSpeech().catch(() => {});
      }
    }

    if (webSpeechStop) {
      const stopFn = webSpeechStop;
      webSpeechStop = null;
      stopFn();
    }

    unlistenNativeListeners();
    if (cancelBackends && backend === 'native') {
      deps.cancelNativeRecording().catch(() => {});
    }

    if (browserRecorder) {
      const recorder = browserRecorder;
      browserRecorder = null;
      recorder.cancel();
    }
  };

  return {
    isActive(): boolean {
      return activeBackend !== null;
    },

    getActiveBackend(): SttCaptureBackend | null {
      return activeBackend;
    },

    cancel(): void {
      runId += 1;
      detachActiveHandles(true);
      latestChromeText = '';
      latestWebSpeechText = '';
    },

    async start(options: SttStartOptions): Promise<SttCaptureBackend> {
      this.cancel();
      const myRun = ++runId;
      activeStartOptions = options;
      latestChromeText = '';
      latestWebSpeechText = '';

      if (isChromeSpeechProvider(options.provider)) {
        const chromeLang = options.chromeLang ?? (options.lang === 'auto' ? 'pl-PL' : options.lang);
        let unlisten: (() => void) | null = null;
        try {
          unlisten = await deps.onChromeSpeechEvent((payload) => {
            if (runId !== myRun) return;
            if (payload.type === 'final' && payload.text) {
              latestChromeText = payload.text.trim();
            }
            options.onChromeSpeechEvent?.(payload);
          });
          if (runId !== myRun) {
            unlisten();
            return 'chrome_speech';
          }
          chromeSpeechUnlisten = unlisten;
          activeBackend = 'chrome_speech';
          await deps.startChromeSpeech(chromeLang);
          if (runId !== myRun) {
            if (chromeSpeechUnlisten) {
              chromeSpeechUnlisten();
              chromeSpeechUnlisten = null;
            }
            activeBackend = null;
            activeStartOptions = null;
            deps.stopChromeSpeech().catch(() => {});
            return 'chrome_speech';
          }
          return 'chrome_speech';
        } catch (err) {
          if (chromeSpeechUnlisten) {
            chromeSpeechUnlisten();
            chromeSpeechUnlisten = null;
          } else if (unlisten) {
            unlisten();
          }
          if (runId === myRun) {
            activeBackend = null;
            activeStartOptions = null;
          }
          throw err;
        }
      }

      if ((options.allowBrowserWebSpeech ?? true) && isBrowserWebSpeechProvider(options.provider)) {
        const wsLang = options.webSpeechLang ?? options.lang;
        const stopOnFinal = options.stopOnWebSpeechFinal ?? false;
        const stopOnError = options.stopOnWebSpeechError ?? true;

        try {
          const stopFn = deps.startWebSpeechRecognition(
            wsLang,
            (interim) => {
              if (runId !== myRun) return;
              options.onWebSpeechInterim?.(interim);
            },
            (finalText) => {
              if (runId !== myRun) return;
              const trimmed = finalText.trim();
              if (trimmed) {
                latestWebSpeechText = trimmed;
              }
              if (stopOnFinal) {
                runId += 1;
                const fn = webSpeechStop;
                webSpeechStop = null;
                activeBackend = null;
                activeStartOptions = null;
                fn?.();
              }
              options.onWebSpeechFinal?.(finalText);
            },
            (errMsg) => {
              if (runId !== myRun) return;
              if (stopOnError) {
                runId += 1;
                const fn = webSpeechStop;
                webSpeechStop = null;
                activeBackend = null;
                activeStartOptions = null;
                fn?.();
              }
              options.onWebSpeechError?.(errMsg);
            },
            options.edgeOptions
          );

          if (runId !== myRun) {
            stopFn();
            return 'web_speech';
          }
          webSpeechStop = stopFn;
          activeBackend = 'web_speech';
          return 'web_speech';
        } catch (err) {
          if (runId === myRun) {
            activeBackend = null;
            activeStartOptions = null;
          }
          throw err;
        }
      }

      const useNative = (options.preferNative ?? true) && !deps.isBrowserPolyfillRuntime();
      if (useNative) {
        try {
          if (options.listenNativeReady) {
            nativeReadyUnlisten = await deps.onNativeRecordingReady((ev) => {
              if (runId !== myRun) return;
              options.onNativeReady?.(ev);
            });
          }
          if (options.listenNativeMicLevel && options.onLevel) {
            nativeLevelUnlisten = await deps.onNativeMicLevel((ev) => {
              if (runId !== myRun) return;
              options.onLevel?.(scaleNativeMicRms(ev.rms));
            });
          }
          if (options.listenNativeStreamText) {
            nativeStreamUnlisten = await deps.onNativeStreamText((ev) => {
              if (runId !== myRun) return;
              options.onStreamText?.(ev);
            });
          }
          if (runId !== myRun) {
            unlistenNativeListeners();
            return 'native';
          }
          await deps.startNativeRecording(options.lang || 'auto', options.provider);
          if (runId !== myRun) {
            unlistenNativeListeners();
            deps.cancelNativeRecording().catch(() => {});
            return 'native';
          }
          activeBackend = 'native';
          return 'native';
        } catch (err) {
          unlistenNativeListeners();
          if (runId !== myRun) {
            throw err;
          }
          options.onNativeFallback?.(err);
        }
      }

      const recorder = deps.createAudioRecorder();
      try {
        await recorder.start((level) => {
          if (runId !== myRun) return;
          options.onLevel?.(level);
        }, options.deviceId);
      } catch (err) {
        recorder.cancel();
        if (runId === myRun) {
          activeBackend = null;
          activeStartOptions = null;
        }
        throw err;
      }

      if (runId !== myRun) {
        recorder.cancel();
        return 'browser_recorder';
      }

      browserRecorder = recorder;
      activeBackend = 'browser_recorder';
      return 'browser_recorder';
    },

    async stop(stopOptions?: SttStopOptions): Promise<SttStopResult | null> {
      const backend = activeBackend;
      if (!backend) return null;

      const startOpts = activeStartOptions;
      const lang = stopOptions?.lang ?? startOpts?.lang ?? 'auto';
      const provider = stopOptions?.provider ?? startOpts?.provider;

      runId += 1;
      activeBackend = null;
      activeStartOptions = null;

      if (backend === 'chrome_speech') {
        if (chromeSpeechUnlisten) {
          chromeSpeechUnlisten();
          chromeSpeechUnlisten = null;
        }
        deps.stopChromeSpeech().catch(() => {});
        const transcript = latestChromeText;
        latestChromeText = '';
        return {
          backend: 'chrome_speech',
          transcript,
          usedStreamText: transcript.length > 0,
          inputSilent: false,
        };
      }

      if (backend === 'web_speech') {
        if (webSpeechStop) {
          const stopFn = webSpeechStop;
          webSpeechStop = null;
          stopFn();
        }
        const transcript = latestWebSpeechText;
        latestWebSpeechText = '';
        return {
          backend: 'web_speech',
          transcript,
          usedStreamText: false,
          inputSilent: false,
        };
      }

      if (backend === 'native') {
        unlistenNativeListeners();
        const res = await deps.stopNativeRecording(lang, stopOptions?.forceLlmPostProcess);
        const streamed = res.stream_text?.trim() ?? '';
        if (res.sample_count === 0) {
          return {
            backend: 'native',
            transcript: streamed,
            usedStreamText: streamed.length > 0,
            inputSilent: Boolean(res.input_silent),
            wavBase64: res.wav_base64,
            durationMs: res.duration_ms,
            sampleCount: res.sample_count,
            vadBackend: res.vad_backend,
            streamVocabularyPrompted: Boolean(res.stream_vocabulary_prompted),
          };
        }

        const t0 = nowMs();
        const transcript =
          streamed.length > 0
            ? streamed
            : (
                await deps.transcribeAudio(
                  res.wav_base64,
                  'wav',
                  lang,
                  provider,
                  stopOptions?.forceLlmPostProcess
                )
              ).trim();
        const transcribeElapsedMs = Math.max(1, Math.round(nowMs() - t0));

        return {
          backend: 'native',
          transcript,
          usedStreamText: streamed.length > 0,
          inputSilent: Boolean(res.input_silent),
          transcribeElapsedMs,
          wavBase64: res.wav_base64,
          durationMs: res.duration_ms,
          sampleCount: res.sample_count,
          vadBackend: res.vad_backend,
          streamVocabularyPrompted: Boolean(res.stream_vocabulary_prompted),
        };
      }

      const recorder = browserRecorder;
      browserRecorder = null;
      if (!recorder) return null;

      if (recorder.isRecording && !recorder.isRecording()) {
        recorder.cancel();
        return null;
      }

      const res = await recorder.stop(stopOptions?.vadOptions);
      if (stopOptions?.vadOptions?.enabled && !res.hasSpeech) {
        return {
          backend: 'browser_recorder',
          transcript: '',
          usedStreamText: false,
          inputSilent: true,
          wavBase64: res.base64,
          durationSec: res.durationSec,
          rawDurationSec: res.rawDurationSec,
          hasSpeech: false,
        };
      }

      const t0 = nowMs();
      const transcript = (
        await deps.transcribeAudio(
          res.base64,
          'wav',
          lang,
          provider,
          stopOptions?.forceLlmPostProcess
        )
      ).trim();
      const transcribeElapsedMs = Math.max(1, Math.round(nowMs() - t0));

      return {
        backend: 'browser_recorder',
        transcript,
        usedStreamText: false,
        inputSilent: false,
        transcribeElapsedMs,
        wavBase64: res.base64,
        durationSec: res.durationSec,
        rawDurationSec: res.rawDurationSec,
        hasSpeech: res.hasSpeech,
      };
    },
  };
}
