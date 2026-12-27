import { useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { TFunction } from 'i18next';
import type { AppSettings, GrokWebStatus, LlmSettings } from '../../../types';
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
  renderedSettingsTab,
  updateSetting,
  onClearError,
  t,
}: UseSettingsGrokAndLlmParams) {
  // Grok Web CDP state & handlers
  const [grokWebStatus, setGrokWebStatus] = useState<GrokWebStatus | null>(null);
  const [grokWebLoading, setGrokWebLoading] = useState(false);
  const [grokTestResult, setGrokTestResult] = useState<string | null>(null);
  const [grokTestLoading, setGrokTestLoading] = useState(false);
  const [autoDetectedGrokProfile, setAutoDetectedGrokProfile] = useState<string | null>(null);
  const [grokCopyLoading, setGrokCopyLoading] = useState(false);
  const loadedGrokProfileRef = useRef(false);

  useEffect(() => {
    if (
      (renderedSettingsTab !== 'translation' && renderedSettingsTab !== 'llm') ||
      loadedGrokProfileRef.current
    ) {
      return;
    }
    loadedGrokProfileRef.current = true;
    let cancelled = false;
    api
      .autoDetectGrokProfile()
      .then((detected) => {
        if (!cancelled && detected) setAutoDetectedGrokProfile(detected);
      })
      .catch(() => {
        loadedGrokProfileRef.current = false;
      });
    return () => {
      cancelled = true;
    };
  }, [renderedSettingsTab]);

  const handleCopyGrokProfile = async () => {
    if (!autoDetectedGrokProfile) return;
    setGrokCopyLoading(true);
    try {
      const targetPath = await api.copyGrokProfileFromSource(autoDetectedGrokProfile);
      updateSetting('translation', 'grok_profile_dir', targetPath);
      soundEffects.playSuccessChime();
      setGrokTestResult(t('tooltips.grokProfileCopiedSuccess', { path: targetPath }));
    } catch (err: unknown) {
      soundEffects.playErrorTone();
      setGrokTestResult(t('settings.grokProfileCopyError', { error: String(err) }));
    } finally {
      setGrokCopyLoading(false);
    }
  };

  const handleUseDetectedGrokProfile = () => {
    if (autoDetectedGrokProfile) {
      updateSetting('translation', 'grok_profile_dir', autoDetectedGrokProfile);
      soundEffects.playSuccessChime();
    }
  };

  const handleLaunchGrokWeb = async () => {
    setGrokWebLoading(true);
    onClearError();
    try {
      const status = await api.launchGrokWeb();
      setGrokWebStatus(status);
    } catch (err: unknown) {
      logger.error('Settings', 'Failed to launch Grok Web', err);
      soundEffects.playErrorTone();
      setGrokTestResult(t('settings.grokLaunchError', { error: String(err) }));
    } finally {
      setGrokWebLoading(false);
    }
  };

  const handleCheckGrokWebStatus = async () => {
    setGrokWebLoading(true);
    onClearError();
    try {
      const status = await api.getGrokWebStatus();
      setGrokWebStatus(status);
    } catch (err: unknown) {
      logger.error('Settings', 'Failed to check Grok Web status', err);
      soundEffects.playErrorTone();
      setGrokTestResult(t('settings.grokStatusError', { error: String(err) }));
    } finally {
      setGrokWebLoading(false);
    }
  };

  const handleTestGrokWeb = async () => {
    setGrokTestLoading(true);
    setGrokTestResult(null);
    try {
      const res = await api.testGrokWebTranslation(
        'The sword was forged in ancient flame. The martial path is long.',
        formData.translation.target_language || 'Polish'
      );
      setGrokTestResult(res);
    } catch (err: unknown) {
      setGrokTestResult(t('settings.grokTestError', { error: String(err) }));
    } finally {
      setGrokTestLoading(false);
    }
  };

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
    grokWebStatus,
    grokWebLoading,
    grokTestResult,
    grokTestLoading,
    autoDetectedGrokProfile,
    grokCopyLoading,
    handleCopyGrokProfile,
    handleUseDetectedGrokProfile,
    handleLaunchGrokWeb,
    handleCheckGrokWebStatus,
    handleTestGrokWeb,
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
