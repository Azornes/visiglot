import { api } from '../api/tauri.ts';
import { normalizeOptionalLanguageCode } from './languages.ts';
import type { SpeechSettings } from '../types';

const SUPPORTED_ASR_BACKENDS = new Set([
  'whisper',
  'qwen3-asr',
  'crisperwhisper',
  'parakeet',
  'canary',
  'cohere-transcribe',
  'nemotron-asr',
  'voxtral',
]);

function defaultAsrModelForBackend(backend: string): string {
  switch (backend) {
    case 'qwen3-asr':
      return 'Qwen/Qwen3-ASR-0.6B';
    case 'crisperwhisper':
      return 'nyrahealth/CrisperWhisper';
    case 'cohere-transcribe':
      return 'cohere-transcribe-03-2026';
    case 'parakeet':
      return 'parakeet-ultra';
    case 'canary':
      return 'canary-1b-v2';
    case 'nemotron-asr':
      return 'nemotron-3.5-asr-streaming-0.6b';
    case 'voxtral':
      return 'Voxtral-Mini-4B-Realtime-2602';
    default:
      return 'small';
  }
}

/**
 * Transcribes a local reference voice sample WAV using the configured ASR runtime.
 */
export async function transcribeReferenceAudioSample(
  audioPath: string,
  speech: SpeechSettings,
  targetLanguage?: string
): Promise<string> {
  const trimmed = audioPath.trim();
  if (!trimmed) {
    throw new Error('Select a reference audio file first.');
  }
  const rawProvider = (speech.active_provider || '').trim().toLowerCase();
  const cleanProvider = rawProvider.startsWith('plugin:') ? rawProvider.slice(7) : rawProvider;
  const asrProvider = SUPPORTED_ASR_BACKENDS.has(cleanProvider) ? cleanProvider : 'whisper';
  const rawLang = targetLanguage || speech.language || '';
  const normalizedLang = normalizeOptionalLanguageCode(rawLang) || null;
  const result = await api.verifyAudioWithWhisper({
    audioPath: trimmed,
    expectedText: '',
    neighborTexts: [],
    asrBackend: asrProvider as import('../types').WhisperVerifyRequest['asrBackend'],
    modelPath: speech.runtime_model || defaultAsrModelForBackend(asrProvider),
    language: normalizedLang,
    useGpu: speech.use_gpu ?? true,
    gpuDevice: speech.gpu_device ?? null,
    transcriptionMode: speech.crisper_whisper_mode || speech.transcription_mode || 'verbatim',
    whisperComputeType: speech.whisper_compute_type ?? 'auto',
    whisperVadFilter: speech.whisper_vad_filter ?? true,
    whisperInitialPrompt: speech.whisper_initial_prompt || null,
    autoReleaseModels: speech.auto_release_models ?? true,
    preferredSttProvider: cleanProvider || null,
  });
  return result.transcribedText.trim();
}
