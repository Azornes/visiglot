import { toBcp47LanguageTag } from './languages.ts';
import type { TtsSettings } from '../types';
import { api } from '../api/tauri.ts';
import { logger } from '../services/logger.ts';

let activeAudio: HTMLAudioElement | null = null;

export interface SpeakOptions {
  langCode?: string;
  provider?: string;
  voice?: string;
  speed?: number;
  pitch?: number;
  volume?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (err: unknown) => void;
}

export function isSpeechSynthesisAvailable(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function getWebSpeechVoices(): SpeechSynthesisVoice[] {
  if (!isSpeechSynthesisAvailable()) return [];
  try {
    return window.speechSynthesis.getVoices();
  } catch {
    return [];
  }
}

export function cancelSpeech(): void {
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
    } catch {
      // Ignore
    }
    activeAudio = null;
  }

  if (isSpeechSynthesisAvailable()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }
}

export function speakText(
  text: string,
  langOrOptions?: string | SpeakOptions,
  settings?: Partial<TtsSettings>
): boolean {
  if (!text || !text.trim()) {
    return false;
  }

  const options: SpeakOptions =
    typeof langOrOptions === 'string'
      ? { langCode: langOrOptions }
      : langOrOptions || {};

  const speed = options.speed ?? settings?.speed ?? 1.0;
  const pitch = options.pitch ?? settings?.pitch ?? 1.0;
  const volume = options.volume ?? settings?.volume ?? 1.0;
  const voiceName = options.voice ?? settings?.voice ?? 'default';
  const provider = options.provider ?? settings?.active_provider ?? 'web_speech';

  // Jeśli wybrano backendowy silnik mowy (np. piper_tts, pocket_tts, openai), przekierowujemy asynchronicznie do backendu
  if (
    provider &&
    provider !== 'web_speech' &&
    provider !== 'WebSpeech' &&
    provider !== 'system'
  ) {
    speakWithBackend(text, {
      ...options,
      speed,
      pitch,
      volume,
      provider,
      voice: voiceName,
    }).catch((err) => {
      logger.error('TTS', 'Backend TTS error, falling back to Web Speech', err);
      // Fallback do Web Speech
      speakWithWebSpeech(text, options.langCode, speed, pitch, volume, voiceName, options);
    });
    return true;
  }

  return speakWithWebSpeech(text, options.langCode, speed, pitch, volume, voiceName, options);
}

function speakWithWebSpeech(
  text: string,
  langCode?: string,
  speed: number = 1.0,
  pitch: number = 1.0,
  volume: number = 1.0,
  voiceName?: string,
  options?: SpeakOptions
): boolean {
  if (!isSpeechSynthesisAvailable()) {
    return false;
  }

  try {
    cancelSpeech();

    const utterance = new SpeechSynthesisUtterance(text.trim());
    utterance.rate = Math.max(0.1, Math.min(10, speed));
    utterance.pitch = Math.max(0, Math.min(2, pitch));
    utterance.volume = Math.max(0, Math.min(1, volume));

    if (langCode) {
      const bcp = toBcp47LanguageTag(langCode, 'auto');
      if (bcp && bcp !== 'auto') {
        utterance.lang = bcp;
      }
    }

    if (voiceName && voiceName !== 'default') {
      const voices = getWebSpeechVoices();
      const match = voices.find(
        (v) => v.name === voiceName || v.voiceURI === voiceName
      );
      if (match) {
        utterance.voice = match;
      }
    }

    if (options?.onStart) utterance.onstart = options.onStart;
    if (options?.onEnd) utterance.onend = options.onEnd;
    if (options?.onError) utterance.onerror = options.onError;

    window.speechSynthesis.speak(utterance);
    return true;
  } catch (err) {
    logger.error('TTS', 'Web Speech synthesis error', err);
    return false;
  }
}

export interface TtsAudioPlayerOptions {
  volume?: number;
  speed?: number;
}

export interface TtsAudioPlayerHandlers {
  onEnded: () => void;
  onError: (event: string | Event) => void;
}

/**
 * Builds a base64 audio data URL from synthesized TTS output.
 */
export function buildTtsAudioDataUrl(audioBase64: string, format?: string): string {
  const mime = format === 'mp3' ? 'audio/mpeg' : 'audio/wav';
  return `data:${mime};base64,${audioBase64}`;
}

/**
 * Creates an `HTMLAudioElement` for a TTS data URL with clamped volume (`[0, 1]`)
 * and playbackRate (`[0.25, 4.0]`), wired to ended and error handlers.
 */
export function createTtsAudioPlayer(
  dataUrl: string,
  options: TtsAudioPlayerOptions | undefined,
  handlers: TtsAudioPlayerHandlers
): HTMLAudioElement {
  const audio = new Audio(dataUrl);
  audio.volume = Math.max(0, Math.min(1, options?.volume ?? 1.0));
  audio.playbackRate = Math.max(0.25, Math.min(4.0, options?.speed ?? 1.0));
  audio.onended = () => handlers.onEnded();
  audio.onerror = (event) => handlers.onError(event);
  return audio;
}

export async function speakWithBackend(
  text: string,
  options: SpeakOptions = {}
): Promise<boolean> {
  try {
    cancelSpeech();

    if (options.onStart) options.onStart();

    const result = await api.synthesizeSpeech(
      text,
      options.langCode || 'pl',
      options.provider,
      options.voice,
      options.speed
    );

    if (result.format === 'web_speech' || !result.audio_base64) {
      if (result.message && !result.audio_base64) {
        logger.warn('TTS', 'TTS message from backend', result.message);
      }
      return speakWithWebSpeech(
        text,
        options.langCode,
        options.speed,
        options.pitch,
        options.volume,
        options.voice,
        options
      );
    }

    const audioUrl = buildTtsAudioDataUrl(result.audio_base64, result.format);

    return new Promise((resolve) => {
      const audio = createTtsAudioPlayer(
        audioUrl,
        { volume: options.volume, speed: options.speed },
        {
          onEnded: () => {
            activeAudio = null;
            if (options.onEnd) options.onEnd();
            resolve(true);
          },
          onError: (e) => {
            activeAudio = null;
            if (options.onError) options.onError(e);
            logger.error('TTS', 'Audio playback error', e);
            resolve(false);
          },
        }
      );

      activeAudio = audio;

      audio.play().catch((err) => {
        activeAudio = null;
        if (options.onError) options.onError(err);
        logger.error('TTS', 'Failed to play synthesized audio', err);
        resolve(false);
      });
    });
  } catch (err) {
    if (options.onError) options.onError(err);
    throw err;
  }
}
