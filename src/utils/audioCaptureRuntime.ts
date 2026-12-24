import { listen } from '@tauri-apps/api/event';
import { api } from '../api/tauri';
import { isBrowserPolyfillRuntime } from '../api/tauriBrowserPolyfill';
import {
  AudioRecorder,
  getAudioInputDevices,
  startWebSpeechRecognition,
  type AudioInputDevice,
} from './audioRecorder';
import {
  createMicLevelTester,
  createSttCaptureController,
  loadAvailableAudioInputDevices,
  type AudioDeviceLoaderDeps,
  type ChromeSpeechEventPayload,
  type MicLevelTester,
  type MicLevelTesterDeps,
  type SttCaptureController,
  type SttCaptureDeps,
} from './audioCaptureSession';

const deviceLoaderDeps: AudioDeviceLoaderDeps = {
  isBrowserPolyfillRuntime,
  listNativeAudioDevices: () => api.listNativeAudioDevices(),
  getBrowserAudioInputDevices: () => getAudioInputDevices(),
};

const micLevelTesterDeps: MicLevelTesterDeps = {
  isBrowserPolyfillRuntime,
  onNativeMicLevel: (cb) => api.onNativeMicLevel(cb),
  startNativeMicTest: () => api.startNativeMicTest(),
  stopNativeMicTest: () => api.stopNativeMicTest(),
  createAudioRecorder: () => new AudioRecorder(),
};

const sttCaptureDeps: SttCaptureDeps = {
  isBrowserPolyfillRuntime,
  startChromeSpeech: (lang) => api.startChromeSpeech(lang),
  stopChromeSpeech: () => api.stopChromeSpeech(),
  onChromeSpeechEvent: (cb) =>
    listen<ChromeSpeechEventPayload>('chrome-speech-event', (event) => cb(event.payload)),
  startWebSpeechRecognition,
  onNativeRecordingReady: (cb) => api.onNativeRecordingReady(cb),
  onNativeMicLevel: (cb) => api.onNativeMicLevel(cb),
  onNativeStreamText: (cb) => api.onNativeStreamText(cb),
  startNativeRecording: (lang, provider) => api.startNativeRecording(lang, provider),
  stopNativeRecording: (lang, forceLlmPostProcess) =>
    api.stopNativeRecording(lang, forceLlmPostProcess),
  cancelNativeRecording: () => api.cancelNativeRecording(),
  transcribeAudio: (audioBase64, format, lang, provider, forceLlmPostProcess) =>
    api.transcribeAudio(audioBase64, format, lang, provider, forceLlmPostProcess),
  createAudioRecorder: () => new AudioRecorder(),
};

export function loadAppAudioInputDevices(): Promise<AudioInputDevice[]> {
  return loadAvailableAudioInputDevices(deviceLoaderDeps);
}

export function createAppMicLevelTester(): MicLevelTester {
  return createMicLevelTester(micLevelTesterDeps);
}

export function createAppSttCaptureController(): SttCaptureController {
  return createSttCaptureController(sttCaptureDeps);
}
