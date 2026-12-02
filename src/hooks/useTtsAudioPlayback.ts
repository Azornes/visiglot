import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppSettings } from '../types';
import { cancelSpeech } from '../utils/speech.ts';
import { createTtsAudioPlayer } from '../components/settings/engineTestHelpers.ts';

export interface PlayableAudioLike {
  onended: unknown;
  onerror: unknown;
  pause: () => void;
  currentTime: number;
  play?: () => Promise<void> | void;
}

/**
 * Safely stops and detaches an active HTMLAudioElement instance and clears WebSpeech playback.
 */
export function stopAudioElementPlayback(
  audio: PlayableAudioLike | null,
  cancelWebSpeech: () => void = cancelSpeech
): null {
  cancelWebSpeech();
  if (audio) {
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
    audio.currentTime = 0;
  }
  return null;
}

export interface PlayTtsDataUrlCallbacks {
  onEnded?: () => void;
  onPlaybackError?: (event: string | Event) => void;
  onPlayRejected?: (err: unknown) => void;
}

/**
 * Shared React hook managing `<audio>` playback + WebSpeech cancellation + unmount cleanup
 * for Settings TTS preview and Plugin Interactive Test TTS preview.
 */
export function useTtsAudioPlayback() {
  const [isPlaying, setIsPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stopPlayback = useCallback(() => {
    audioRef.current = stopAudioElementPlayback(audioRef.current);
    setIsPlaying(false);
  }, []);

  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, [stopPlayback]);

  const playDataUrl = useCallback(
    async (
      dataUrl: string,
      tts: Partial<AppSettings['tts']> | undefined,
      callbacks?: PlayTtsDataUrlCallbacks
    ) => {
      const audio = createTtsAudioPlayer(dataUrl, tts, {
        onEnded: () => {
          if (audioRef.current === audio) {
            audioRef.current = null;
          }
          setIsPlaying(false);
          callbacks?.onEnded?.();
        },
        onError: (event) => {
          if (audioRef.current === audio) {
            audioRef.current = null;
          }
          setIsPlaying(false);
          callbacks?.onPlaybackError?.(event);
        },
      });
      audioRef.current = audio;

      try {
        await audio.play();
      } catch (err) {
        if (audioRef.current === audio) {
          audioRef.current = null;
        }
        setIsPlaying(false);
        callbacks?.onPlayRejected?.(err);
      }
    },
    []
  );

  return {
    isPlaying,
    setIsPlaying,
    stopPlayback,
    playDataUrl,
  };
}
