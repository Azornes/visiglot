import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { TFunction } from 'i18next';
import type { AppSettings, LlmSettings } from '../../../types';
import { api } from '../../../api/tauri';
import { logger } from '../../../services/logger';
import { soundEffects } from '../../../shared-ui';
import {
  resetLlmProviderToDefault,
  switchLlmProvider,
  type SettingsSectionKey,
} from '../../../utils/settings';
import type { SettingsTabId } from '../../../utils/tabHistory';

interface UseSettingsGrokAndLlmParams {
  formData: AppSettings;
  setFormData: Dispatch<SetStateAction<AppSettings>>;
  renderedSettingsTab: SettingsTabId;
  updateSetting: <S extends SettingsSectionKey, K extends keyof AppSettings[S]>(
    section: S,
    key: K,
    value: AppSettings[S][K]
  ) => void;
  onClearError: () => void;
  t: TFunction;
}

export function useSettingsGrokAndLlm({
  formData,
  setFormData,
  onClearError,
  t,
}: UseSettingsGrokAndLlmParams) {
  // LLM states & handlers
  const [llmTesting, setLlmTesting] = useState(false);
  const [llmTestResult, setLlmTestResult] = useState<{
    success: boolean;
    latency_ms: number;
    reply: string;
    error?: string | null;
  } | null>(null);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [availableModels, setAvailableModels] = useState<string[]>([]);

  const handleTestLlmConnection = async () => {
    setLlmTesting(true);
    setLlmTestResult(null);
    try {
      const res = await api.testLlmConnection(
        formData.llm?.api_url || 'https://api.openai.com/v1',
        formData.llm?.api_key || '',
        formData.llm?.model || 'gpt-4o-mini'
      );
      setLlmTestResult(res);
    } catch (err: unknown) {
      setLlmTestResult({
        success: false,
        latency_ms: 0,
        reply: '',
        error: String(err),
      });
    } finally {
      setLlmTesting(false);
    }
  };

  const handleFetchLlmModels = async () => {
    setFetchingModels(true);
    onClearError();
    try {
      const res = await api.fetchLlmModels(
        formData.llm?.api_url || 'https://api.openai.com/v1',
        formData.llm?.api_key || ''
      );
      if (res.success && res.models && res.models.length > 0) {
        setAvailableModels(res.models);
      } else if (res.error) {
        soundEffects.playErrorTone();
        setLlmTestResult({
          success: false,
          latency_ms: 0,
          reply: '',
          error: t('settings.llmFetchModelsError', { error: res.error }),
        });
      }
    } catch (err: unknown) {
      logger.error('Settings', 'Failed to fetch LLM models', err);
      soundEffects.playErrorTone();
      setLlmTestResult({
        success: false,
        latency_ms: 0,
        reply: '',
        error: t('settings.llmFetchModelsError', { error: String(err) }),
      });
    } finally {
      setFetchingModels(false);
    }
  };

  const handleSwitchLlmProvider = (newPreset: string) => {
    setFormData((prev) => ({
      ...prev,
      llm: switchLlmProvider(prev.llm || ({} as LlmSettings), newPreset),
    }));
  };

  const handleResetLlmProvider = (preset?: string) => {
    setFormData((prev) => ({
      ...prev,
      llm: resetLlmProviderToDefault(prev.llm || ({} as LlmSettings), preset),
    }));
  };

  return {
    llmTesting,
    llmTestResult,
    fetchingModels,
    availableModels,
    handleTestLlmConnection,
    handleFetchLlmModels,
    handleSwitchLlmProvider,
    handleResetLlmProvider,
  };
}
