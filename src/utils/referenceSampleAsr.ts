import { api } from '../api/tauri.ts';
import type { SpeechSettings } from '../types';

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
  const asrProvider =
    speech.active_provider === 'qwen3-asr' || speech.active_provider === 'crisperwhisper'
      ? speech.active_provider
      : 'whisper';
  const result = await api.verifyAudioWithWhisper({
    audioPath: trimmed,
    expectedText: '',
    neighborTexts: [],
    asrBackend: asrProvider,
    modelPath: speech.runtime_model || (asrProvider === 'qwen3-asr' ? 'Qwen/Qwen3-ASR-0.6B' : 'small'),
    language: targetLanguage || speech.language || null,
    useGpu: speech.use_gpu ?? true,
    gpuDevice: speech.gpu_device ?? null,
    transcriptionMode: speech.crisper_whisper_mode || speech.transcription_mode || 'verbatim',
    whisperComputeType: speech.whisper_compute_type ?? 'auto',
    whisperVadFilter: speech.whisper_vad_filter ?? true,
    whisperInitialPrompt: speech.whisper_initial_prompt || null,
    autoReleaseModels: speech.auto_release_models ?? true,
  });
  return result.transcribedText.trim();
}
