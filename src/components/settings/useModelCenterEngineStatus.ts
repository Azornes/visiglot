import { useEffect, useState } from 'react';
import { api } from '../../api/tauri';

export interface ModelCenterRuntimeDescriptor {
  backend: string;
  displayName: string;
  defaultModelRef: string;
  runtimeLabel: string;
}

const MODEL_CENTER_BACKENDS: Record<string, ModelCenterRuntimeDescriptor> = {
  voxcpm: {
    backend: 'voxcpm',
    displayName: 'VoxCPM 2',
    defaultModelRef: 'openbmb/VoxCPM2',
    runtimeLabel: 'audio.cpp',
  },
  'dots-tts': {
    backend: 'dots-tts',
    displayName: 'dots.tts',
    defaultModelRef: 'dots-studio/dots.tts-mf',
    runtimeLabel: 'audio.cpp',
  },
  'fish-speech': {
    backend: 'fish-speech',
    displayName: 'Fish Speech S2 Pro',
    defaultModelRef: 'fishaudio/s2-pro',
    runtimeLabel: 'audio.cpp',
  },
  audiocpp: {
    backend: 'audiocpp',
    displayName: 'Drama 3 (audio.cpp)',
    defaultModelRef: 'drama-3',
    runtimeLabel: 'audio.cpp',
  },
  'qwen3-asr': {
    backend: 'qwen3-asr',
    displayName: 'Qwen3-ASR',
    defaultModelRef: 'Qwen/Qwen3-ASR-0.6B',
    runtimeLabel: 'audio.cpp',
  },
  crisperwhisper: {
    backend: 'crisperwhisper',
    displayName: 'CrisperWhisper',
    defaultModelRef: 'nyrahealth/CrisperWhisper',
    runtimeLabel: 'audio.cpp',
  },
  whisper: {
    backend: 'whisper',
    displayName: 'Whisper Local',
    defaultModelRef: 'base',
    runtimeLabel: 'transcribe.cpp',
  },
  parakeet: {
    backend: 'parakeet',
    displayName: 'NVIDIA Parakeet',
    defaultModelRef: 'parakeet-ultra',
    runtimeLabel: 'transcribe.cpp',
  },
  'cohere-transcribe': {
    backend: 'cohere-transcribe',
    displayName: 'Cohere Transcribe',
    defaultModelRef: 'cohere-transcribe-03-2026',
    runtimeLabel: 'transcribe.cpp',
  },
  canary: {
    backend: 'canary',
    displayName: 'NVIDIA Canary',
    defaultModelRef: 'canary-1b-v2',
    runtimeLabel: 'transcribe.cpp',
  },
  'nemotron-asr': {
    backend: 'nemotron-asr',
    displayName: 'NVIDIA Nemotron ASR',
    defaultModelRef: 'nemotron-3.5-asr-streaming-0.6b',
    runtimeLabel: 'transcribe.cpp',
  },
  voxtral: {
    backend: 'voxtral',
    displayName: 'Voxtral Mini',
    defaultModelRef: 'Voxtral-Mini-4B-Realtime-2602',
    runtimeLabel: 'transcribe.cpp',
  },
  moonshine: {
    backend: 'moonshine',
    displayName: 'Moonshine',
    defaultModelRef: 'moonshine-base',
    runtimeLabel: 'transcribe.cpp',
  },
  'funasr-nano': {
    backend: 'funasr-nano',
    displayName: 'Fun-ASR Nano',
    defaultModelRef: 'Fun-ASR-MLT-Nano-2512',
    runtimeLabel: 'transcribe.cpp',
  },
  medasr: {
    backend: 'medasr',
    displayName: 'MedASR',
    defaultModelRef: 'medasr',
    runtimeLabel: 'transcribe.cpp',
  },
};

export function getModelCenterBackendDescriptor(
  providerId: string
): ModelCenterRuntimeDescriptor | null {
  const norm = providerId.trim().toLowerCase();
  return MODEL_CENTER_BACKENDS[norm] ?? null;
}

export interface ModelCenterEngineReadiness {
  descriptor: ModelCenterRuntimeDescriptor | null;
  isLoading: boolean;
  runtimeInstalled: boolean;
  modelDownloaded: boolean;
  modelRef: string;
}

/**
 * Queries live runtime & local checkpoint availability for audio.cpp / Model Center backends.
 */
export function useModelCenterEngineStatus(
  providerId: string,
  configuredModelOverride?: string
): ModelCenterEngineReadiness {
  const descriptor = getModelCenterBackendDescriptor(providerId);
  const modelRef = (configuredModelOverride || '').trim() || descriptor?.defaultModelRef || '';

  const [state, setState] = useState<{
    key: string;
    runtimeInstalled: boolean;
    modelDownloaded: boolean;
  } | null>(null);

  const requestKey = descriptor ? `${descriptor.backend}::${modelRef}` : '';

  useEffect(() => {
    if (!descriptor) return;
    const controller = new AbortController();

    const check = async () => {
      try {
        const [acStatus, inv] = await Promise.all([
          api.getAudioCppStatus().catch(() => null),
          api
            .getRuntimeModelInventory([
              {
                backend: descriptor.backend,
                displayName: descriptor.displayName,
                modelPath: modelRef,
              },
            ])
            .catch(() => []),
        ]);

        if (controller.signal.aborted) return;

        const invItem = inv[0];
        const runtimeInstalled =
          descriptor.runtimeLabel === 'transcribe.cpp'
            ? Boolean(invItem?.runtimeAvailable)
            : Boolean(acStatus?.installed);
        const modelDownloaded =
          descriptor.backend === 'audiocpp'
            ? Boolean(invItem?.downloaded || (acStatus?.drama3Models?.length ?? 0) > 0)
            : Boolean(invItem?.downloaded);

        setState({
          key: requestKey,
          runtimeInstalled,
          modelDownloaded,
        });
      } catch {
        if (controller.signal.aborted) return;
        setState({
          key: requestKey,
          runtimeInstalled: false,
          modelDownloaded: false,
        });
      }
    };

    void check();
    return () => {
      controller.abort();
    };
  }, [descriptor, modelRef, requestKey]);

  const isCurrent = Boolean(state && state.key === requestKey);
  return {
    descriptor,
    isLoading: Boolean(descriptor) && !isCurrent,
    runtimeInstalled: isCurrent ? state!.runtimeInstalled : false,
    modelDownloaded: isCurrent ? state!.modelDownloaded : false,
    modelRef,
  };
}
