import type { AppSettings, LlmProviderProfile, LlmSettings } from '../types';

export const DEFAULT_LLM_PROVIDER_PROFILES: Record<string, LlmProviderProfile> = {
  openai: {
    api_url: 'https://api.openai.com/v1',
    api_key: '',
    model: 'gpt-4o-mini',
    translation_model: 'gpt-4o-mini',
    vision_model: 'gpt-4o',
    audio_model: 'whisper-1',
    tts_model: 'tts-1',
    chat_model: 'gpt-4o-mini',
    temperature: 0.3,
    max_tokens: 2048,
    system_prompt: '',
  },
  ollama: {
    api_url: 'http://localhost:11434/v1',
    api_key: '',
    model: 'llama3.2',
    translation_model: 'llama3.2',
    vision_model: 'minicpm-v',
    audio_model: 'whisper',
    tts_model: '',
    chat_model: 'llama3.2',
    temperature: 0.3,
    max_tokens: 2048,
    system_prompt: '',
  },
  lm_studio: {
    api_url: 'http://localhost:1234/v1',
    api_key: '',
    model: 'local-model',
    translation_model: 'local-model',
    vision_model: 'local-model',
    audio_model: '',
    tts_model: '',
    chat_model: 'local-model',
    temperature: 0.3,
    max_tokens: 2048,
    system_prompt: '',
  },
  groq: {
    api_url: 'https://api.groq.com/openai/v1',
    api_key: '',
    model: 'llama-3.3-70b-versatile',
    translation_model: 'llama-3.3-70b-versatile',
    vision_model: 'llama-3.2-11b-vision-preview',
    audio_model: 'whisper-large-v3-turbo',
    tts_model: '',
    chat_model: 'llama-3.3-70b-versatile',
    temperature: 0.3,
    max_tokens: 2048,
    system_prompt: '',
  },
  openrouter: {
    api_url: 'https://openrouter.ai/api/v1',
    api_key: '',
    model: 'google/gemini-2.0-flash-001',
    translation_model: 'google/gemini-2.0-flash-001',
    vision_model: 'google/gemini-2.0-flash-001',
    audio_model: 'openai/whisper-large-v3',
    tts_model: '',
    chat_model: 'anthropic/claude-3.5-sonnet',
    temperature: 0.3,
    max_tokens: 2048,
    system_prompt: '',
  },
  deepseek: {
    api_url: 'https://api.deepseek.com/v1',
    api_key: '',
    model: 'deepseek-chat',
    translation_model: 'deepseek-chat',
    vision_model: 'deepseek-chat',
    audio_model: '',
    tts_model: '',
    chat_model: 'deepseek-chat',
    temperature: 0.3,
    max_tokens: 2048,
    system_prompt: '',
  },
  custom: {
    api_url: '',
    api_key: '',
    model: '',
    translation_model: '',
    vision_model: '',
    audio_model: '',
    tts_model: '',
    chat_model: '',
    temperature: 0.3,
    max_tokens: 2048,
    system_prompt: '',
  },
};

/**
 * Extracts pure LlmProviderProfile fields from active LlmSettings.
 */
export function extractLlmProfile(llm?: Partial<LlmSettings>): LlmProviderProfile {
  return {
    api_url: llm?.api_url ?? 'https://api.openai.com/v1',
    api_key: llm?.api_key ?? '',
    model: llm?.model ?? 'gpt-4o-mini',
    translation_model: llm?.translation_model ?? 'gpt-4o-mini',
    vision_model: llm?.vision_model ?? 'gpt-4o',
    audio_model: llm?.audio_model ?? 'whisper-1',
    tts_model: llm?.tts_model ?? 'tts-1',
    chat_model: llm?.chat_model ?? 'gpt-4o-mini',
    temperature: llm?.temperature ?? 0.3,
    max_tokens: llm?.max_tokens ?? 2048,
    system_prompt: llm?.system_prompt ?? '',
  };
}

/**
 * Switches the active LLM provider preset while preserving the customized profile
 * of the previous preset, and restoring the target preset's saved profile (or defaults).
 */
export function switchLlmProvider(llm: LlmSettings, nextPreset: string): LlmSettings {
  const currentPreset = llm.provider_preset || 'openai';
  const currentProfile = extractLlmProfile(llm);

  const updatedProviders: Record<string, LlmProviderProfile> = {
    ...(llm.providers || {}),
    [currentPreset]: currentProfile,
  };

  const targetProfile: LlmProviderProfile =
    updatedProviders[nextPreset] ||
    DEFAULT_LLM_PROVIDER_PROFILES[nextPreset] ||
    DEFAULT_LLM_PROVIDER_PROFILES.custom;

  updatedProviders[nextPreset] = targetProfile;

  return {
    ...llm,
    ...targetProfile,
    provider_preset: nextPreset as any,
    providers: updatedProviders,
  };
}

/**
 * Resets a given provider preset (or current preset) to factory default profile.
 */
export function resetLlmProviderToDefault(llm: LlmSettings, preset?: string): LlmSettings {
  const targetPreset = preset || llm.provider_preset || 'openai';
  const defaultProfile =
    DEFAULT_LLM_PROVIDER_PROFILES[targetPreset] || DEFAULT_LLM_PROVIDER_PROFILES.custom;

  const updatedProviders: Record<string, LlmProviderProfile> = {
    ...(llm.providers || {}),
    [targetPreset]: { ...defaultProfile },
  };

  if (targetPreset === (llm.provider_preset || 'openai')) {
    return {
      ...llm,
      ...defaultProfile,
      providers: updatedProviders,
    };
  }

  return {
    ...llm,
    providers: updatedProviders,
  };
}

export type SettingsSectionKey =
  | 'ocr'
  | 'translation'
  | 'llm'
  | 'subtitles'
  | 'speech'
  | 'tts'
  | 'ui';

/**
 * Immutably updates a field within a top-level section of AppSettings.
 * When updating fields in 'llm', automatically synchronizes the value
 * into the active provider profile within llm.providers.
 */
export function setSettingField<S extends SettingsSectionKey, K extends keyof AppSettings[S]>(
  prev: AppSettings,
  section: S,
  key: K,
  value: AppSettings[S][K]
): AppSettings {
  if (section === 'llm') {
    const currentLlm = (prev.llm || {}) as LlmSettings;

    if (key === 'provider_preset') {
      return {
        ...prev,
        llm: switchLlmProvider(currentLlm, value as string),
      };
    }

    if (key !== 'providers') {
      const activePreset = currentLlm.provider_preset || 'openai';
      const existingProfile =
        currentLlm.providers?.[activePreset] || extractLlmProfile(currentLlm);

      const updatedProfile: LlmProviderProfile = {
        ...existingProfile,
        [key]: value,
      };

      const updatedProviders: Record<string, LlmProviderProfile> = {
        ...(currentLlm.providers || {}),
        [activePreset]: updatedProfile,
      };

      return {
        ...prev,
        llm: {
          ...currentLlm,
          [key]: value,
          providers: updatedProviders,
        },
      };
    }
  }

  return {
    ...prev,
    [section]: {
      ...prev[section],
      [key]: value,
    },
  };
}
