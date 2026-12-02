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

export interface AudioDataUrlPreviewCallbacks {
  onPlaying?: () => void;
  onEnded?: () => void;
  onError?: (err: unknown) => void;
}

export async function runAudioDataUrlPreview(params: {
  audioPath: string;
  readDataUrl: (path: string) => Promise<string>;
  createAudio?: (dataUrl: string) => PlayableAudioLike;
  onCreated: (audio: PlayableAudioLike) => void;
  isCurrent: (audio: PlayableAudioLike) => boolean;
  isStaleRequest?: () => boolean;
  onClearCurrent: (audio: PlayableAudioLike) => void;
  callbacks?: AudioDataUrlPreviewCallbacks;
}): Promise<boolean> {
  const trimmed = params.audioPath.trim();
  if (!trimmed) return false;

  try {
    const dataUrl = await params.readDataUrl(trimmed);
    if (params.isStaleRequest?.()) {
      return false;
    }

    const createAudio =
      params.createAudio ??
      ((url: string) => new Audio(url) as unknown as PlayableAudioLike);
    const audio = createAudio(dataUrl);
    params.onCreated(audio);

    audio.onended = () => {
      if (params.isCurrent(audio)) {
        params.onClearCurrent(audio);
        params.callbacks?.onEnded?.();
      }
    };
    audio.onerror = (event: unknown) => {
      if (params.isCurrent(audio)) {
        params.onClearCurrent(audio);
        params.callbacks?.onError?.(event);
      }
    };

    params.callbacks?.onPlaying?.();
    await audio.play?.();
    return true;
  } catch (err) {
    params.callbacks?.onError?.(err);
    return false;
  }
}

/**
 * Shared React hook for playing local audio previews (reference samples, dubbing rows)
 * via a Data URL loader, with active-key tracking, request cancellation, and unmount cleanup.
 */
export function useAudioDataUrlPreview<K extends string | number = string>(
  readDataUrl: (path: string) => Promise<string>
) {
  const [playingKey, setPlayingKey] = useState<K | null>(null);
  const audioRef = useRef<PlayableAudioLike | null>(null);
  const requestIdRef = useRef(0);
  const readDataUrlRef = useRef(readDataUrl);

  useEffect(() => {
    readDataUrlRef.current = readDataUrl;
  }, [readDataUrl]);

  const stopPreview = useCallback(() => {
    requestIdRef.current += 1;
    audioRef.current = stopAudioElementPlayback(audioRef.current, () => {});
    setPlayingKey(null);
  }, []);

  useEffect(() => {
    return () => {
      stopPreview();
    };
  }, [stopPreview]);

  const playFromPath = useCallback(
    async (
      audioPath: string,
      key: K,
      onError?: (err: unknown) => void
    ): Promise<boolean> => {
      stopPreview();
      const requestId = requestIdRef.current;

      return runAudioDataUrlPreview({
        audioPath,
        readDataUrl: (path) => readDataUrlRef.current(path),
        onCreated: (audio) => {
          audioRef.current = audio;
        },
        isCurrent: (audio) => audioRef.current === audio,
        isStaleRequest: () => requestIdRef.current !== requestId,
        onClearCurrent: (audio) => {
          if (audioRef.current === audio) {
            audioRef.current = null;
          }
        },
        callbacks: {
          onPlaying: () => setPlayingKey(key),
          onEnded: () => setPlayingKey(null),
          onError: (err) => {
            audioRef.current = stopAudioElementPlayback(audioRef.current, () => {});
            setPlayingKey(null);
            onError?.(err);
          },
        },
      });
    },
    [stopPreview]
  );

  return {
    playingKey,
    isPlaying: playingKey !== null,
    playFromPath,
    stopPreview,
  };
}
