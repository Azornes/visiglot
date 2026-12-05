import { useCallback, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { api } from '../api/tauri.ts';
import { useAudioDataUrlPreview } from './useTtsAudioPlayback.ts';
import { transcribeReferenceAudioSample } from '../utils/referenceSampleAsr.ts';
import type { SpeechSettings } from '../types';

export const REFERENCE_AUDIO_DIALOG_FILTERS = [
  { name: 'Audio', extensions: ['wav', 'mp3', 'flac', 'ogg', 'm4a'] },
];

export interface AudioDialogFilter {
  name: string;
  extensions: string[];
}

export interface RunBrowseReferenceAudioParams {
  openDialog: (options: {
    multiple: boolean;
    filters: AudioDialogFilter[];
  }) => Promise<string | string[] | null>;
  onSelectPath: (path: string) => void;
  onError?: (err: unknown) => void;
}

/**
 * Opens an audio file picker and invokes `onSelectPath` with the trimmed path.
 */
export async function runBrowseReferenceAudio({
  openDialog,
  onSelectPath,
  onError,
}: RunBrowseReferenceAudioParams): Promise<void> {
  try {
    const selected = await openDialog({
      multiple: false,
      filters: REFERENCE_AUDIO_DIALOG_FILTERS.map((filter) => ({
        name: filter.name,
        extensions: [...filter.extensions],
      })),
    });
    if (typeof selected === 'string' && selected.trim()) {
      onSelectPath(selected.trim());
    }
  } catch (err) {
    if (onError) {
      onError(err);
      return;
    }
    throw err;
  }
}

export interface RunToggleReferenceAudioPreviewParams {
  audioPath: string;
  isPlaying: boolean;
  playFromPath: (
    audioPath: string,
    key: 'ref',
    onError?: (err: unknown) => void
  ) => Promise<boolean>;
  stopPreview: () => void;
  onError?: (err: unknown) => void;
}

/**
 * Toggles preview playback for a reference audio sample path.
 */
export async function runToggleReferenceAudioPreview({
  audioPath,
  isPlaying,
  playFromPath,
  stopPreview,
  onError,
}: RunToggleReferenceAudioPreviewParams): Promise<void> {
  if (isPlaying) {
    stopPreview();
    return;
  }
  const trimmed = audioPath.trim();
  if (!trimmed) return;
  await playFromPath(trimmed, 'ref', onError);
}

export interface RunTranscribeReferenceAudioParams {
  audioPath: string;
  speechSettings?: SpeechSettings;
  targetLanguage?: string;
  transcribeSample: (
    audioPath: string,
    speech: SpeechSettings,
    targetLanguage?: string
  ) => Promise<string>;
  setIsTranscribing: (active: boolean) => void;
  setAsrError?: (message: string) => void;
  onTranscribed: (text: string) => void;
  onError?: (err: unknown) => void;
  emptyResultMessage?: string;
}

/**
 * Runs ASR on a local reference voice sample and updates state consistently.
 */
export async function runTranscribeReferenceAudio({
  audioPath,
  speechSettings,
  targetLanguage,
  transcribeSample,
  setIsTranscribing,
  setAsrError,
  onTranscribed,
  onError,
  emptyResultMessage,
}: RunTranscribeReferenceAudioParams): Promise<void> {
  if (!audioPath.trim() || !speechSettings) return;
  setIsTranscribing(true);
  setAsrError?.('');
  try {
    const text = await transcribeSample(audioPath, speechSettings, targetLanguage);
    const trimmed = text.trim();
    if (trimmed) {
      onTranscribed(trimmed);
    } else if (emptyResultMessage) {
      setAsrError?.(emptyResultMessage);
      onError?.(new Error(emptyResultMessage));
    }
  } catch (err) {
    if (setAsrError) {
      setAsrError(err instanceof Error ? err.message : String(err));
      onError?.(err);
    } else if (onError) {
      onError(err);
    } else {
      throw err;
    }
  } finally {
    setIsTranscribing(false);
  }
}

export interface UseReferenceAudioSampleOptions {
  audioPath: string;
  speechSettings?: SpeechSettings;
  targetLanguage?: string;
  onSelectPath: (path: string) => void;
  onTranscribed: (text: string) => void;
  onPlayError?: (err: unknown) => void;
  onBrowseError?: (err: unknown) => void;
  onAsrError?: (err: unknown) => void;
  emptyAsrMessage?: string;
  captureAsrError?: boolean;
}

export interface ReferenceAudioSampleController {
  isPlaying: boolean;
  isTranscribing: boolean;
  asrError: string;
  stopPreview: () => void;
  handleBrowse: () => Promise<void>;
  handleTogglePlay: () => Promise<void>;
  handleTranscribe: () => Promise<void>;
}

/**
 * Shared controller hook for browsing, previewing, and ASR-transcribing a TTS reference sample.
 */
export function useReferenceAudioSample(
  options: UseReferenceAudioSampleOptions
): ReferenceAudioSampleController {
  const {
    isPlaying,
    playFromPath,
    stopPreview,
  } = useAudioDataUrlPreview<'ref'>(api.readDubbingAudioDataUrl);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [asrError, setAsrError] = useState('');

  const {
    audioPath,
    speechSettings,
    targetLanguage,
    onSelectPath,
    onTranscribed,
    onPlayError,
    onBrowseError,
    onAsrError,
    emptyAsrMessage,
    captureAsrError = true,
  } = options;

  const handleBrowse = useCallback(async () => {
    await runBrowseReferenceAudio({
      openDialog: open,
      onSelectPath,
      onError: onBrowseError,
    });
  }, [onBrowseError, onSelectPath]);

  const handleTogglePlay = useCallback(async () => {
    await runToggleReferenceAudioPreview({
      audioPath,
      isPlaying,
      playFromPath,
      stopPreview,
      onError: onPlayError,
    });
  }, [audioPath, isPlaying, onPlayError, playFromPath, stopPreview]);

  const handleTranscribe = useCallback(async () => {
    await runTranscribeReferenceAudio({
      audioPath,
      speechSettings,
      targetLanguage,
      transcribeSample: transcribeReferenceAudioSample,
      setIsTranscribing,
      setAsrError: captureAsrError ? setAsrError : undefined,
      onTranscribed,
      onError: onAsrError,
      emptyResultMessage: emptyAsrMessage,
    });
  }, [
    audioPath,
    captureAsrError,
    emptyAsrMessage,
    onAsrError,
    onTranscribed,
    speechSettings,
    targetLanguage,
  ]);

  return {
    isPlaying,
    isTranscribing,
    asrError,
    stopPreview,
    handleBrowse,
    handleTogglePlay,
    handleTranscribe,
  };
}
