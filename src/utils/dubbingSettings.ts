import type {
  AppSettings,
  DubbingTtsOptions,
  ForcedAlignRequest,
  ModelProfile,
  SubtitleEntry,
  TtsSettings,
} from '../types/index.ts';

/**
 * Returns the active dubbing text for a subtitle entry (translated text when
 * present and non-empty, otherwise original text).
 */
export function getActiveDubbingText(
  entry: Pick<SubtitleEntry, 'is_translated' | 'translated_text' | 'original_text'>
): string {
  return entry.is_translated && entry.translated_text.trim()
    ? entry.translated_text
    : entry.original_text;
}

export type DubbingQualityPreset = 'fast' | 'balanced' | 'best' | 'custom';

/** Recommended upper speed-up ratio before dubbed speech sounds unnatural. */
export const DEFAULT_RECOMMENDED_MAX_SPEEDUP = 1.8;

/** Returns true when a dubbing time-stretch factor exceeds the naturalness threshold. */
export function isSpeedupAboveRecommended(
  factor: number,
  threshold = DEFAULT_RECOMMENDED_MAX_SPEEDUP
): boolean {
  return Number.isFinite(factor) && factor > threshold;
}

export const QUALITY_PRESET_SETTINGS: Record<
  Exclude<DubbingQualityPreset, 'custom'>,
  {
    dotsNumSteps: number;
    dotsGuidanceScale: number;
    voxcpmTimesteps: number;
    voxcpmCfg: number;
    fishLatency: 'normal' | 'balanced';
    fishChunkLength: number;
    fishMaxNewTokens: number;
    audiocppTemperature: number;
    audiocppTopK: number;
    audiocppTopP: number;
  }
> = {
  fast: {
    dotsNumSteps: 2,
    dotsGuidanceScale: 1.0,
    voxcpmTimesteps: 6,
    voxcpmCfg: 2.0,
    fishLatency: 'balanced',
    fishChunkLength: 400,
    fishMaxNewTokens: 768,
    audiocppTemperature: 0.7,
    audiocppTopK: 20,
    audiocppTopP: 0.85,
  },
  balanced: {
    dotsNumSteps: 4,
    dotsGuidanceScale: 1.2,
    voxcpmTimesteps: 10,
    voxcpmCfg: 2.0,
    fishLatency: 'normal',
    fishChunkLength: 300,
    fishMaxNewTokens: 1024,
    audiocppTemperature: 1.0,
    audiocppTopK: 30,
    audiocppTopP: 0.9,
  },
  best: {
    dotsNumSteps: 8,
    dotsGuidanceScale: 1.5,
    voxcpmTimesteps: 20,
    voxcpmCfg: 2.2,
    fishLatency: 'normal',
    fishChunkLength: 200,
    fishMaxNewTokens: 1536,
    audiocppTemperature: 0.85,
    audiocppTopK: 40,
    audiocppTopP: 0.95,
  },
};

export const DOTS_LANGUAGE_CHOICES = [
  { value: '', label: 'Auto (Target Language)' },
  { value: 'AR', label: 'Arabic (AR)' },
  { value: 'Cantonese', label: 'Cantonese' },
  { value: 'ZH', label: 'Chinese / Mandarin (ZH)' },
  { value: 'CS', label: 'Czech (CS)' },
  { value: 'NL', label: 'Dutch (NL)' },
  { value: 'EN', label: 'English (EN)' },
  { value: 'FI', label: 'Finnish (FI)' },
  { value: 'FR', label: 'French (FR)' },
  { value: 'DE', label: 'German (DE)' },
  { value: 'EL', label: 'Greek (EL)' },
  { value: 'HI', label: 'Hindi (HI)' },
  { value: 'ID', label: 'Indonesian (ID)' },
  { value: 'IT', label: 'Italian (IT)' },
  { value: 'JA', label: 'Japanese (JA)' },
  { value: 'KO', label: 'Korean (KO)' },
  { value: 'PL', label: 'Polish (PL)' },
  { value: 'PT', label: 'Portuguese (PT)' },
  { value: 'RO', label: 'Romanian (RO)' },
  { value: 'RU', label: 'Russian (RU)' },
  { value: 'ES', label: 'Spanish (ES)' },
  { value: 'TH', label: 'Thai (TH)' },
  { value: 'TR', label: 'Turkish (TR)' },
  { value: 'UK', label: 'Ukrainian (UK)' },
  { value: 'VI', label: 'Vietnamese (VI)' },
] as const;

export const FORCED_ALIGNER_LANGUAGES = [
  'Chinese',
  'English',
  'Cantonese',
  'French',
  'German',
  'Italian',
  'Japanese',
  'Korean',
  'Portuguese',
  'Russian',
  'Spanish',
] as const;

export const STYLE_PRESETS = [
  { value: 'calm', label: 'Calm' },
  { value: 'cinematic narrator', label: 'Cinematic narrator' },
  { value: 'dramatic narrator', label: 'Dramatic narrator' },
  { value: 'energetic', label: 'Energetic' },
  { value: 'warm and friendly', label: 'Warm and friendly' },
] as const;

export const ACCENT_PRESETS = [
  { value: 'Polish', label: 'Polish' },
  { value: 'neutral English', label: 'Neutral English' },
  { value: 'British English', label: 'British English' },
  { value: 'American English', label: 'American English' },
] as const;

export const PACE_PRESETS = [
  { value: 'slow', label: 'Slow' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'dynamic', label: 'Dynamic' },
  { value: 'fast', label: 'Fast' },
  { value: 'match the subtitle timing', label: 'Match subtitle timing' },
] as const;

export interface DubbingValidationContext {
  pythonRuntimeError?: string | null;
  pythonAdapterAvailable?: boolean;
  pythonAdapterCuda?: boolean;
  audiocppInstalled?: boolean;
}

export interface DubbingGenerationManifest {
  schemaVersion: number;
  generatedAt: string;
  backend: string;
  model: string;
  modelRevision: string;
  voice: string;
  sourceStart: string;
  sourceEnd: string;
  generationFingerprint: string;
  speakerSettings: {
    directorNote?: string;
    style?: string;
    pace?: string;
    accent?: string;
  };
  verification: {
    enabled: boolean;
    backend: string;
    similarity?: number | null;
  };
  audio: {
    durationSeconds?: number | null;
    lufs?: number | null;
    truePeakDb?: number | null;
  };
}

/**
 * Validates target rows and active TTS configuration before launching a dubbing queue.
 */
export function validateDubbingGeneration(
  entries: readonly SubtitleEntry[],
  targetIndices: readonly number[],
  settings: AppSettings,
  runtimeContext?: DubbingValidationContext
): string[] {
  const errors: string[] = [];
  if (entries.length === 0 || targetIndices.length === 0) {
    errors.push('Select at least one subtitle row to generate dubbing.');
    return errors;
  }

  const byIdx = new Map(entries.map((e) => [e.index, e]));
  for (const idx of targetIndices) {
    const entry = byIdx.get(idx);
    if (!entry) {
      errors.push(`Row #${idx} is missing.`);
      continue;
    }
    const text = getActiveDubbingText(entry).trim();
    if (!text) {
      errors.push(`Row #${idx} has empty text.`);
    }
    if (!Number.isFinite(entry.start_ms) || !Number.isFinite(entry.end_ms) || entry.end_ms <= entry.start_ms) {
      errors.push(`Row #${idx} has invalid timestamps (End must be greater than Start).`);
    }
  }

  const provider = (settings.tts.active_provider || '').trim().toLowerCase();
  if (provider === 'web_speech' || !provider) {
    errors.push('Web Speech API cannot save dubbing files. Switch TTS engine to Drama 3, Fish Speech, VoxCPM, dots.tts, or Gemini TTS.');
  }
  if (provider.includes('gemini')) {
    const rawUrl = (settings.tts.gemini_api_url || 'https://generativelanguage.googleapis.com').trim();
    const hasKey = Boolean((settings.tts.gemini_api_key || '').trim() || (settings.llm?.api_key || '').trim());
    let isGoogleApiHost = false;
    try {
      const { hostname } = new URL(rawUrl.includes('://') ? rawUrl : `https://${rawUrl}`);
      const host = hostname.toLowerCase();
      isGoogleApiHost = host === 'googleapis.com' || host.endsWith('.googleapis.com');
    } catch {
      isGoogleApiHost = false;
    }
    if (isGoogleApiHost && !hasKey) {
      errors.push('Gemini TTS API key is required in Speech Synthesis (TTS) settings.');
    }
  }
  if (provider === 'audiocpp' && runtimeContext?.audiocppInstalled === false) {
    errors.push('audio.cpp runtime is not installed. Set it up in Settings -> Model Center.');
  }
  if (['dots-tts', 'fish-speech', 'voxcpm'].includes(provider)) {
    if (runtimeContext?.pythonRuntimeError) {
      errors.push(`Runtime backend error: ${runtimeContext.pythonRuntimeError}`);
    } else if (runtimeContext?.pythonAdapterAvailable === false) {
      errors.push(`${provider} backend is not ready in Model Center.`);
    } else if (settings.tts.use_gpu && runtimeContext?.pythonAdapterCuda === false) {
      errors.push(`${provider} is set to use GPU, but CUDA is unavailable on this machine.`);
    }
  }

  return errors;
}

export function buildDubbingSpeakerSettings(entry: SubtitleEntry, tts: TtsSettings) {
  return {
    directorNote: (entry.style_prompt || tts.style_prompt || '').trim() || undefined,
    style: (tts.style || '').trim() || undefined,
    pace: (tts.pace || '').trim() || undefined,
    accent: (tts.accent || '').trim() || undefined,
  };
}

export function buildDubbingGenerationManifest(
  entry: SubtitleEntry,
  settings: AppSettings,
  fingerprint: string,
  modelRevision = 'revision-unknown'
): DubbingGenerationManifest {
  const provider = settings.tts.active_provider || 'gemini-tts';
  const model =
    provider === 'gemini-tts'
      ? settings.tts.gemini_model || 'gemini-2.5-flash-preview-tts'
      : settings.tts.model || provider;
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    backend: provider,
    model,
    modelRevision,
    voice: entry.voice_name || settings.tts.voice || 'Kore',
    sourceStart: entry.start_time,
    sourceEnd: entry.end_time,
    generationFingerprint: fingerprint,
    speakerSettings: buildDubbingSpeakerSettings(entry, settings.tts),
    verification: {
      enabled: Boolean(settings.tts.verify_with_whisper),
      backend: settings.speech.active_provider || 'whisper',
      similarity: entry.verification_score ?? null,
    },
    audio: {
      durationSeconds: entry.audio_duration ?? null,
      lufs: entry.audio_lufs ?? null,
      truePeakDb: entry.audio_true_peak_db ?? null,
    },
  };
}

export function shouldAutoRepairDubbingEntry(
  entry: SubtitleEntry,
  speakerSimilarityThreshold = 0.55
): boolean {
  if (!entry.audio_file?.trim()) return true;
  if (entry.audio_quality === 'warning' || entry.audio_quality === 'critical') return true;
  if (typeof entry.verification_score === 'number' && entry.verification_score < 0.65) return true;
  if (
    typeof entry.speaker_similarity === 'number' &&
    Number.isFinite(entry.speaker_similarity) &&
    entry.speaker_similarity < speakerSimilarityThreshold
  ) {
    return true;
  }
  return false;
}

/**
 * Applies one of the quick quality presets (`fast`, `balanced`, `best`) onto `TtsSettings`.
 */
export function applyQualityPresetToTtsSettings(
  preset: DubbingQualityPreset,
  current: TtsSettings
): TtsSettings {
  if (preset === 'custom') {
    return { ...current, quality_preset: 'custom' };
  }
  const values = QUALITY_PRESET_SETTINGS[preset];
  return {
    ...current,
    quality_preset: preset,
    dots_num_steps: values.dotsNumSteps,
    dots_guidance_scale: values.dotsGuidanceScale,
    voxcpm_inference_timesteps: values.voxcpmTimesteps,
    voxcpm_cfg_value: values.voxcpmCfg,
    fish_latency: values.fishLatency,
    fish_chunk_length: values.fishChunkLength,
    fish_max_new_tokens: values.fishMaxNewTokens,
    temperature: values.audiocppTemperature,
    top_k: values.audiocppTopK,
    top_p: values.audiocppTopP,
  };
}

/**
 * Creates a portable `ModelProfile` snapshot from active `TtsSettings`.
 */
export function createModelProfileFromTts(name: string, tts: TtsSettings): ModelProfile {
  return {
    id: `mp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim(),
    backend: tts.active_provider || 'audiocpp',
    model: tts.model || '',
    voice: tts.voice || 'default',
    quality_preset: tts.quality_preset || 'balanced',
    reference_audio_path: tts.reference_audio_path || '',
    reference_text: tts.reference_text || '',
    style_prompt: tts.style_prompt || '',
    temperature: tts.temperature ?? 0.8,
    top_p: tts.top_p ?? 0.8,
    top_k: tts.top_k ?? 30,
    seed: tts.seed ?? null,
    extra_settings: {
      audiocpp_backend: tts.audiocpp_backend ?? 'cuda',
      cpu_expert_layers: tts.cpu_expert_layers ?? 0,
      dots_num_steps: tts.dots_num_steps ?? 4,
      dots_guidance_scale: tts.dots_guidance_scale ?? 1.2,
      dots_speaker_scale: tts.dots_speaker_scale ?? 1.0,
      dots_ode_method: tts.dots_ode_method ?? 'euler',
      dots_template_name: tts.dots_template_name ?? 'tts',
      dots_language: tts.dots_language ?? '',
      dots_normalize_text: tts.dots_normalize_text ?? true,
      fish_use_local: tts.fish_use_local ?? true,
      fish_api_url: tts.fish_api_url ?? 'http://127.0.0.1:8080',
      fish_reference_id: tts.fish_reference_id ?? '',
      fish_latency: tts.fish_latency ?? 'normal',
      fish_chunk_length: tts.fish_chunk_length ?? 300,
      fish_max_new_tokens: tts.fish_max_new_tokens ?? 1024,
      fish_repetition_penalty: tts.fish_repetition_penalty ?? 1.1,
      fish_use_memory_cache: tts.fish_use_memory_cache ?? false,
      voxcpm_cfg_value: tts.voxcpm_cfg_value ?? 2.0,
      voxcpm_inference_timesteps: tts.voxcpm_inference_timesteps ?? 10,
      voxcpm_denoise: tts.voxcpm_denoise ?? false,
      voxcpm_retry_badcase: tts.voxcpm_retry_badcase ?? true,
      voxcpm_normalize_text: tts.voxcpm_normalize_text ?? true,
      voxcpm_cloning_mode: tts.voxcpm_cloning_mode ?? 'continuation',
      use_torch_compile: tts.use_torch_compile ?? false,
    },
  };
}

/**
 * Applies a saved `ModelProfile` back into `TtsSettings` without clobbering unrelated fields.
 */
export function applyModelProfileToTtsSettings(
  profile: ModelProfile,
  current: TtsSettings
): TtsSettings {
  const extra = (profile.extra_settings ?? {}) as Record<string, unknown>;
  return {
    ...current,
    active_provider: profile.backend || current.active_provider,
    model: profile.model ?? current.model,
    voice: profile.voice || current.voice,
    quality_preset: profile.quality_preset || 'custom',
    reference_audio_path: profile.reference_audio_path ?? '',
    reference_text: profile.reference_text ?? '',
    style_prompt: profile.style_prompt ?? '',
    temperature: profile.temperature ?? current.temperature,
    top_p: profile.top_p ?? current.top_p,
    top_k: profile.top_k ?? current.top_k,
    seed: profile.seed ?? null,
    audiocpp_backend: typeof extra.audiocpp_backend === 'string' ? extra.audiocpp_backend : current.audiocpp_backend,
    cpu_expert_layers: typeof extra.cpu_expert_layers === 'number' ? extra.cpu_expert_layers : current.cpu_expert_layers,
    dots_num_steps: typeof extra.dots_num_steps === 'number' ? extra.dots_num_steps : current.dots_num_steps,
    dots_guidance_scale: typeof extra.dots_guidance_scale === 'number' ? extra.dots_guidance_scale : current.dots_guidance_scale,
    dots_speaker_scale: typeof extra.dots_speaker_scale === 'number' ? extra.dots_speaker_scale : current.dots_speaker_scale,
    dots_ode_method: typeof extra.dots_ode_method === 'string' ? extra.dots_ode_method : current.dots_ode_method,
    dots_template_name: typeof extra.dots_template_name === 'string' ? extra.dots_template_name : current.dots_template_name,
    dots_language: typeof extra.dots_language === 'string' ? extra.dots_language : current.dots_language,
    dots_normalize_text: typeof extra.dots_normalize_text === 'boolean' ? extra.dots_normalize_text : current.dots_normalize_text,
    fish_use_local: typeof extra.fish_use_local === 'boolean' ? extra.fish_use_local : current.fish_use_local,
    fish_api_url: typeof extra.fish_api_url === 'string' ? extra.fish_api_url : current.fish_api_url,
    fish_reference_id: typeof extra.fish_reference_id === 'string' ? extra.fish_reference_id : current.fish_reference_id,
    fish_latency: typeof extra.fish_latency === 'string' ? extra.fish_latency : current.fish_latency,
    fish_chunk_length: typeof extra.fish_chunk_length === 'number' ? extra.fish_chunk_length : current.fish_chunk_length,
    fish_max_new_tokens: typeof extra.fish_max_new_tokens === 'number' ? extra.fish_max_new_tokens : current.fish_max_new_tokens,
    fish_repetition_penalty: typeof extra.fish_repetition_penalty === 'number' ? extra.fish_repetition_penalty : current.fish_repetition_penalty,
    fish_use_memory_cache: typeof extra.fish_use_memory_cache === 'boolean' ? extra.fish_use_memory_cache : current.fish_use_memory_cache,
    voxcpm_cfg_value: typeof extra.voxcpm_cfg_value === 'number' ? extra.voxcpm_cfg_value : current.voxcpm_cfg_value,
    voxcpm_inference_timesteps: typeof extra.voxcpm_inference_timesteps === 'number' ? extra.voxcpm_inference_timesteps : current.voxcpm_inference_timesteps,
    voxcpm_denoise: typeof extra.voxcpm_denoise === 'boolean' ? extra.voxcpm_denoise : current.voxcpm_denoise,
    voxcpm_retry_badcase: typeof extra.voxcpm_retry_badcase === 'boolean' ? extra.voxcpm_retry_badcase : current.voxcpm_retry_badcase,
    voxcpm_normalize_text: typeof extra.voxcpm_normalize_text === 'boolean' ? extra.voxcpm_normalize_text : current.voxcpm_normalize_text,
    voxcpm_cloning_mode: typeof extra.voxcpm_cloning_mode === 'string' ? extra.voxcpm_cloning_mode : current.voxcpm_cloning_mode,
    use_torch_compile: typeof extra.use_torch_compile === 'boolean' ? extra.use_torch_compile : current.use_torch_compile,
  };
}

/**
 * Builds complete per-row `DubbingTtsOptions` forwarding all configured engine knobs.
 */
export function buildDubbingTtsOptions(
  tts: TtsSettings,
  entry: SubtitleEntry,
  targetLanguage: string,
  forceRegenerate = false
): DubbingTtsOptions {
  const provider = (tts.active_provider || 'gemini-tts').trim().toLowerCase();
  const refAudio = entry.reference_audio_path || tts.reference_audio_path || null;
  const promptText = entry.reference_text || tts.reference_text || null;
  const stylePrompt = entry.style_prompt || tts.style_prompt || null;
  const extraRefs = (tts.fish_extra_references ?? [])
    .filter((r) => r.audio_path.trim().length > 0)
    .map((r) => ({ audioPath: r.audio_path.trim(), promptText: r.prompt_text.trim() }));

  return {
    backend: tts.active_provider,
    targetLanguage,
    useTranslatedText: true,
    forceRegenerate,
    seed: tts.seed ?? null,
    temperature: tts.temperature ?? null,
    topP: tts.top_p ?? null,
    topK: tts.top_k ?? null,
    numSteps: tts.dots_num_steps ?? null,
    guidanceScale: tts.dots_guidance_scale ?? null,
    speakerScale: tts.dots_speaker_scale ?? null,
    cfgValue: tts.voxcpm_cfg_value ?? null,
    inferenceTimesteps: tts.voxcpm_inference_timesteps ?? null,
    referenceAudioPath: refAudio,
    promptText,
    stylePrompt,
    useGpu: tts.use_gpu ?? true,
    gpuDevice: tts.gpu_device ?? null,
    cpuExpertLayers: tts.cpu_expert_layers ?? null,
    audiocppBackend: tts.audiocpp_backend || null,
    maxNewTokens: tts.fish_max_new_tokens ?? null,
    chunkLength: tts.fish_chunk_length ?? null,
    repetitionPenalty: tts.fish_repetition_penalty ?? null,
    denoise: tts.voxcpm_denoise ?? false,
    retryBadcase: tts.voxcpm_retry_badcase ?? true,
    normalizeText:
      provider.includes('dots')
        ? tts.dots_normalize_text ?? true
        : tts.voxcpm_normalize_text ?? true,
    odeMethod: tts.dots_ode_method || null,
    templateName: tts.dots_template_name || null,
    referenceId: tts.fish_reference_id || null,
    latency: tts.fish_latency || null,
    useMemoryCache: tts.fish_use_memory_cache ?? false,
    useLocal: tts.fish_use_local ?? true,
    preferAudiocpp: tts.prefer_audiocpp ?? true,
    torchCompile: tts.use_torch_compile ?? false,
    languageCode: tts.gemini_language_code || null,
    extraReferences: extraRefs.length > 0 ? extraRefs : null,
  };
}

/**
 * Deterministic 32-bit FNV-1a hex fingerprint for skipping unchanged dubbing rows.
 */
export function computeFnv1aFingerprint(payload: string): string {
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function buildDubbingRowFingerprint(
  entry: SubtitleEntry,
  settings: AppSettings,
  modelRevision = 'revision-unknown'
): string {
  const targetLang = settings.translation.target_language || 'Polish';
  const text = getActiveDubbingText(entry);
  const payload = JSON.stringify({
    text,
    start: entry.start_ms,
    end: entry.end_ms,
    speaker: entry.speaker ?? '',
    voice: entry.voice_name || settings.tts.voice || 'Kore',
    provider: settings.tts.active_provider,
    model: settings.tts.model || settings.tts.gemini_model || '',
    modelRevision,
    targetLang,
    ttsOptions: buildDubbingTtsOptions(settings.tts, entry, targetLang, false),
    trimSilence: Boolean(settings.tts.trim_audio_silence),
  });
  return computeFnv1aFingerprint(payload);
}

export function withDubbingManifest(
  entry: SubtitleEntry,
  settings: AppSettings,
  modelRevision?: string
): SubtitleEntry {
  const fingerprint = buildDubbingRowFingerprint(entry, settings, modelRevision);
  const manifest = entry.audio_file
    ? (buildDubbingGenerationManifest(entry, settings, fingerprint) as unknown as Record<string, unknown>)
    : null;
  return {
    ...entry,
    generation_fingerprint: fingerprint,
    generation_manifest: manifest,
  };
}

export function buildForcedAlignRequest(
  audioPath: string,
  text: string,
  settings: AppSettings
): ForcedAlignRequest {
  return {
    backend: settings.speech.aligner_backend || 'qwen3-forced-aligner',
    audioPath,
    text,
    modelPath: '',
    language:
      settings.speech.forced_aligner_language ||
      settings.translation.target_language ||
      null,
    useGpu: settings.speech.use_gpu ?? true,
    gpuDevice: settings.speech.gpu_device ?? null,
    autoReleaseModels: settings.speech.auto_release_models ?? true,
  };
}

export function hasUpToDateDubbedAudio(
  entry: SubtitleEntry,
  settings: AppSettings,
  modelRevision = 'revision-unknown'
): boolean {
  if (!entry.audio_file?.trim() || !entry.generation_fingerprint?.trim()) return false;
  return entry.generation_fingerprint === buildDubbingRowFingerprint(entry, settings, modelRevision);
}

export type TtsEnginePresetId =
  | 'gemini-api'
  | 'dots-cpu'
  | 'dots-cuda'
  | 'fish-local'
  | 'fish-server'
  | 'voxcpm-cpu'
  | 'voxcpm-cuda'
  | 'audiocpp-native';

export const TTS_ENGINE_PRESETS: ReadonlyArray<{
  value: TtsEnginePresetId;
  backend: string;
  label: string;
}> = [
  { value: 'audiocpp-native', backend: 'audiocpp', label: 'Drama 3 · audio.cpp (GGUF)' },
  { value: 'dots-cuda', backend: 'dots-tts', label: 'dots.tts · CUDA' },
  { value: 'dots-cpu', backend: 'dots-tts', label: 'dots.tts · CPU' },
  { value: 'fish-local', backend: 'fish-speech', label: 'Fish Speech S2 · Local' },
  { value: 'fish-server', backend: 'fish-speech', label: 'Fish Speech S2 · HTTP Server' },
  { value: 'voxcpm-cuda', backend: 'voxcpm', label: 'VoxCPM 2 · CUDA' },
  { value: 'voxcpm-cpu', backend: 'voxcpm', label: 'VoxCPM 2 · CPU' },
  { value: 'gemini-api', backend: 'gemini-tts', label: 'Gemini TTS API' },
];

export const AUDIOCPP_VOICE_PRESETS: ReadonlyArray<{
  labelKey: string;
  defaultLabel: string;
  prompt: string;
}> = [
  { labelKey: 'settings.audiocppPresetDeepMale', defaultLabel: 'Deep Male', prompt: 'male, deep voice, calm' },
  { labelKey: 'settings.audiocppPresetNarratorMale', defaultLabel: 'Male Narrator', prompt: 'male, warm narrator, natural pace' },
  { labelKey: 'settings.audiocppPresetSoftFemale', defaultLabel: 'Soft Female', prompt: 'female, soft gentle voice, high pitch' },
  { labelKey: 'settings.audiocppPresetCheerfulFemale', defaultLabel: 'Cheerful Female', prompt: 'female, energetic, cheerful' },
  { labelKey: 'settings.audiocppPresetWhisper', defaultLabel: 'Whisper', prompt: 'whispering' },
];

export function applyTtsEnginePresetToTtsSettings(
  preset: TtsEnginePresetId
): Partial<TtsSettings> {
  switch (preset) {
    case 'gemini-api':
      return { active_provider: 'gemini-tts' };
    case 'dots-cpu':
      return { active_provider: 'dots-tts', use_gpu: false };
    case 'dots-cuda':
      return { active_provider: 'dots-tts', use_gpu: true };
    case 'fish-local':
      return { active_provider: 'fish-speech', fish_use_local: true, use_gpu: true };
    case 'fish-server':
      return { active_provider: 'fish-speech', fish_use_local: false };
    case 'voxcpm-cpu':
      return { active_provider: 'voxcpm', use_gpu: false };
    case 'voxcpm-cuda':
      return { active_provider: 'voxcpm', use_gpu: true };
    case 'audiocpp-native':
      return { active_provider: 'audiocpp', prefer_audiocpp: true, use_gpu: true };
  }
}

export function resetActiveTtsBackendSettings(current: TtsSettings): Partial<TtsSettings> {
  const provider = (current.active_provider || '').toLowerCase();
  if (provider.includes('dots')) {
    return {
      quality_preset: 'balanced',
      dots_num_steps: 4,
      dots_guidance_scale: 1.2,
      dots_speaker_scale: 1.0,
      dots_ode_method: 'euler',
      dots_template_name: 'tts',
      dots_language: '',
      dots_normalize_text: true,
      seed: null,
    };
  }
  if (provider.includes('fish')) {
    return {
      quality_preset: 'balanced',
      fish_use_local: true,
      fish_api_url: 'http://127.0.0.1:8080',
      fish_reference_id: '',
      fish_latency: 'normal',
      fish_chunk_length: 300,
      fish_max_new_tokens: 1024,
      fish_repetition_penalty: 1.1,
      fish_use_memory_cache: false,
      temperature: 0.8,
      top_p: 0.8,
      seed: null,
    };
  }
  if (provider.includes('voxcpm')) {
    return {
      quality_preset: 'balanced',
      voxcpm_cfg_value: 2.0,
      voxcpm_inference_timesteps: 10,
      voxcpm_denoise: false,
      voxcpm_retry_badcase: true,
      voxcpm_normalize_text: true,
      voxcpm_cloning_mode: 'continuation',
      seed: null,
    };
  }
  if (provider.includes('audiocpp') || provider.includes('drama')) {
    return {
      quality_preset: 'balanced',
      audiocpp_backend: 'cuda',
      prefer_audiocpp: true,
      cpu_expert_layers: 0,
      temperature: 1.0,
      top_p: 0.9,
      top_k: 30,
      seed: null,
    };
  }
  return {
    gemini_language_code: '',
    temperature: 0.8,
    top_p: 0.8,
    seed: null,
  };
}
