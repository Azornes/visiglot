import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Cpu,
  Edit3,
  HardDrive,
  Loader2,
  Mic,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { AppSettings, AudioCppVersionInfo, ModelStatus, VoiceProfile } from '../../../types';
import { api } from '../../../api/tauri';
import { buildLlamaSwapYaml } from '../../../utils/llamaSwapConfig';
import { logger } from '../../../services/logger';
import { useTranslation } from '../../../i18n';
import {
  SecretInput,
  SettingRow,
  SettingSection,
  Switch,
  useClipboard,
} from '../../../shared-ui';
import { SearchableSelect, type SearchableSelectGroup } from '../../common/SearchableSelect';
import {
  ACCENT_PRESETS,
  AUDIOCPP_VOICE_PRESETS,
  PACE_PRESETS,
  STYLE_PRESETS,
} from '../../../utils/dubbingSettings';
import type { UnifiedPluginItem } from '../settingsPluginMetadata';
import { CudaRuntimeSettingsRows } from '../CudaRuntimeSettingsRows';
import { DedicatedPluginsSection } from '../DedicatedPluginsSection';
import { SettingsSubTabBar } from '../SettingsSubTabBar';
import { useControlledSubTab } from '../hooks/useControlledSubTab';
import { useCudaGpus } from '../../../hooks/useCudaGpus';
import { useReferenceAudioSample } from '../../../hooks/useReferenceAudioSample';
import { ModelCenterCardActions, TestFeedbackBanner } from '../EngineTestSections';
import type { TestFeedbackState } from '../engineTestHelpers';
import { VoiceProfileEditorModal } from './VoiceProfileEditorModal';
import { VoiceTrainingModal } from './VoiceTrainingModal';
import { TtsAdvancedRuntimeSection } from './TtsAdvancedRuntimeSection';
import { ManagedPathInput } from '../../common/ManagedPathInput';
import { PronunciationRulesEditor } from '../../common/PronunciationRulesEditor';
import { REFERENCE_AUDIO_DIALOG_FILTERS } from '../../../hooks/useReferenceAudioSample';
import { soundEffects } from '../../../shared-ui';
import { useModelCenterEngineStatus } from '../useModelCenterEngineStatus';
import {
  buildModelCenterActiveCardArgs,
  resolveActiveEngineCardArgs,
  type RenderActiveEngineCardArgs,
} from '../settingsSharedHelpers';

const GEMINI_VOICE_SUGGESTIONS = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Aoede', 'Zephyr'] as const;
const GEMINI_TTS_MODEL_SUGGESTIONS = [
  'gemini-2.5-flash-preview-tts',
  'gemini-2.5-pro-preview-tts',
] as const;

export type TtsSettingsSubTab = 'engine' | 'voice' | 'runtime';

export interface TtsSettingsTabProps {
  formData: AppSettings;
  ttsSelectGroups: SearchableSelectGroup[];
  systemVoices: SpeechSynthesisVoice[];
  onRefreshSystemVoices: () => void;
  allPluginItems: UnifiedPluginItem[];
  modelStatuses: Record<string, ModelStatus | null>;
  ttsTestText: string;
  onTtsTestTextChange: (val: string) => void;
  isTestingTts: boolean;
  onToggleTtsTest: () => void;
  ttsFeedback: TestFeedbackState | null;
  updateSetting: <S extends 'tts', F extends keyof AppSettings[S]>(
    section: S,
    field: F,
    value: AppSettings[S][F]
  ) => void;
  renderActiveEngineCard: (args: RenderActiveEngineCardArgs) => React.ReactNode;
  onNavigateToPluginSettings: (pluginId: string) => void;
  onOpenModelCenter?: () => void;
  onUpdateTtsSection?: (patch: Partial<AppSettings['tts']>) => void;
  activeSubTab?: TtsSettingsSubTab;
  onSubTabChange?: (subTab: TtsSettingsSubTab) => void;
}

export const TtsSettingsTab: React.FC<TtsSettingsTabProps> = ({
  formData,
  ttsSelectGroups,
  systemVoices,
  onRefreshSystemVoices,
  allPluginItems,
  modelStatuses,
  ttsTestText,
  onTtsTestTextChange,
  isTestingTts,
  onToggleTtsTest,
  ttsFeedback,
  updateSetting,
  renderActiveEngineCard,
  onNavigateToPluginSettings,
  onOpenModelCenter,
  onUpdateTtsSection,
  activeSubTab: activeSubTabProp,
  onSubTabChange,
}) => {
  const { t } = useTranslation();
  const [newProfileName, setNewProfileName] = useState('');
  const [editingProfile, setEditingProfile] = useState<VoiceProfile | null>(null);
  const [showTrainingModal, setShowTrainingModal] = useState(false);
  const {
    isPlaying: isPlayingRef,
    isTranscribing: isTranscribingSample,
    asrError,
    handleTogglePlay: handleTogglePlayRef,
    handleTranscribe: handleTranscribeGlobalSample,
  } = useReferenceAudioSample({
    audioPath: formData.tts.reference_audio_path || '',
    speechSettings: formData.speech,
    targetLanguage:
      formData.speech.language && formData.speech.language !== 'auto'
        ? formData.speech.language
        : undefined,
    onSelectPath: (path) => updateSetting('tts', 'reference_audio_path', path),
    onTranscribed: (text) => {
      updateSetting('tts', 'reference_text', text);
      soundEffects.playSuccessChime();
    },
    onPlayError: (err) => logger.warn('TtsSettingsTab', 'Failed playing reference sample', err),
    onAsrError: (err) => {
      logger.warn('TtsSettingsTab', 'Failed transcribing reference sample', err);
      soundEffects.playErrorTone();
    },
    emptyAsrMessage: t('settings.ttsAsrEmptyResult'),
  });
  const [pluginsOpen, setPluginsOpen] = useState(false);
  const [subTab, setSubTab] = useControlledSubTab<TtsSettingsSubTab>(
    activeSubTabProp,
    onSubTabChange,
    'engine'
  );
  const [customModelInputVisible, setCustomModelInputVisible] = useState(false);
  const cudaGpus = useCudaGpus();
  const [audiocppModels, setAudiocppModels] = useState<string[]>([]);
  const [geminiTtsModels, setGeminiTtsModels] = useState<string[]>([]);
  const [isFetchingGeminiModels, setIsFetchingGeminiModels] = useState(false);

  const handleFetchGeminiTtsModels = async () => {
    const effectiveKey =
      formData.tts.gemini_api_key?.trim() ||
      (formData.llm?.provider_preset?.toLowerCase().includes('gemini')
        ? formData.llm?.api_key?.trim()
        : undefined);
    setIsFetchingGeminiModels(true);
    try {
      const models = await api.listGeminiTtsModels(
        formData.tts.gemini_api_url?.trim() || undefined,
        effectiveKey || undefined
      );
      if (Array.isArray(models) && models.length > 0) {
        setGeminiTtsModels(models);
        if (!formData.tts.gemini_model?.trim()) {
          updateSetting('tts', 'gemini_model', models[0]);
        }
      }
    } catch (err) {
      logger.warn('TtsSettingsTab', 'Failed to fetch Gemini TTS models', err);
    } finally {
      setIsFetchingGeminiModels(false);
    }
  };

  const mcStatus = useModelCenterEngineStatus(
    formData.tts.active_provider || '',
    formData.tts.model
  );

  const voiceProfiles = formData.tts.voice_profiles ?? [];
  const activeProviderLower = (formData.tts.active_provider || 'web_speech').toLowerCase();
  const isAudiocpp = activeProviderLower === 'audiocpp';
  const isFishSpeech = activeProviderLower === 'fish-speech';
  const isLocalAiRuntime =
    isAudiocpp ||
    isFishSpeech ||
    activeProviderLower === 'dots-tts' ||
    activeProviderLower === 'voxcpm';
  const supportsVoiceCloning = isLocalAiRuntime;

  useEffect(() => {
    let active = true;
    void api
      .listAudioCppModels()
      .then((models) => {
        if (active && Array.isArray(models)) setAudiocppModels(models);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);


  const applyTtsPatch = (patch: Partial<AppSettings['tts']>) => {
    if (onUpdateTtsSection) {
      onUpdateTtsSection(patch);
      return;
    }
    for (const [k, v] of Object.entries(patch)) {
      updateSetting('tts', k as keyof AppSettings['tts'], v as never);
    }
  };


  const handleSaveEditedProfile = (saved: VoiceProfile) => {
    const exists = voiceProfiles.some((p) => p.id === saved.id);
    const nextList = exists
      ? voiceProfiles.map((p) => (p.id === saved.id ? saved : p))
      : [...voiceProfiles, saved];
    updateSetting('tts', 'voice_profiles', nextList);
    setEditingProfile(null);
  };

  const handleApplyVoiceProfile = (profile: VoiceProfile) => {
    applyTtsPatch({
      active_provider: profile.provider || formData.tts.active_provider,
      voice: profile.voice_name || formData.tts.voice,
      model: profile.model || formData.tts.model,
      reference_audio_path: profile.reference_audio_path || '',
      reference_text: profile.reference_text || '',
      style_prompt: profile.style_prompt || '',
      speed: profile.speed ?? formData.tts.speed,
      temperature: profile.temperature ?? formData.tts.temperature,
      seed: profile.seed ?? null,
      lora_path: profile.lora_path || '',
      lora_scale: profile.lora_scale ?? null,
    });
  };

  const handleAddVoiceProfile = () => {
    const trimmed = newProfileName.trim();
    if (!trimmed) return;
    const nextProfile: VoiceProfile = {
      id: `vp_${Date.now()}`,
      name: trimmed,
      provider: formData.tts.active_provider || 'audiocpp',
      voice_name: formData.tts.voice || 'default',
      model: formData.tts.model || '',
      reference_audio_path: formData.tts.reference_audio_path || '',
      reference_text: formData.tts.reference_text || '',
      style_prompt: formData.tts.style_prompt || '',
      speed: formData.tts.speed ?? 1.0,
      temperature: formData.tts.temperature ?? 0.8,
      seed: formData.tts.seed ?? null,
      lora_path: formData.tts.lora_path || '',
      lora_scale: formData.tts.lora_scale ?? null,
    };
    updateSetting('tts', 'voice_profiles', [...voiceProfiles, nextProfile]);
    setNewProfileName('');
  };

  const handleRemoveVoiceProfile = (id: string) => {
    updateSetting(
      'tts',
      'voice_profiles',
      voiceProfiles.filter((p) => p.id !== id)
    );
  };

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div>
          <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
            {t('settings.ttsTabTitle')}
          </h2>
          <p className="text-xs text-[var(--fg-dim)] mt-1">
            {t('settings.ttsTabDesc')}
          </p>
        </div>

        <SettingsSubTabBar<TtsSettingsSubTab>
          activeId={subTab}
          onChange={setSubTab}
          ariaLabel={t('settings.ttsTabTitle')}
          items={[
            {
              id: 'engine',
              label: t('settings.ttsSubTabEngineAndPreview'),
              icon: <Volume2 size={13} />,
            },
            {
              id: 'voice',
              label: t('settings.ttsSubTabVoiceAndStyle'),
              icon: <Sparkles size={13} />,
              badge: voiceProfiles.length > 0 ? voiceProfiles.length : null,
            },
            {
              id: 'runtime',
              label: t('settings.ttsSubTabDubbingAndGpu'),
              icon: <Cpu size={13} />,
            },
          ]}
        />
      </div>

      {subTab === 'engine' && (
        <>
          <SettingSection title={t('settings.ttsPrimarySection')}>
        <SettingRow
          label={t('settings.ttsActiveEngineLabel')}
          description={t('settings.ttsActiveEngineDesc')}
          control={
            <SearchableSelect
              id="active-tts-provider"
              value={formData.tts.active_provider || 'web_speech'}
              onChange={(val) => updateSetting('tts', 'active_provider', val)}
              groups={ttsSelectGroups}
              placeholder={t('settings.ttsSelectPlaceholder')}
              searchPlaceholder={t('settings.ttsSearchPlaceholder')}
              className="w-72 sm:w-96"
            />
          }
        />

        {/* System voices row only for built-in Web Speech */}
        {(formData.tts.active_provider === 'web_speech' || !formData.tts.active_provider) && (
          <SettingRow
            label={t('settings.ttsSystemVoiceLabel')}
            description={t('settings.ttsSystemVoiceDesc')}
            control={
              <div className="flex items-stretch gap-2 w-72 sm:w-96">
                <div className="relative flex-1 min-w-0">
                  <select
                    value={formData.tts.voice || 'default'}
                    onChange={(e) => updateSetting('tts', 'voice', e.target.value)}
                    className="form-input text-xs w-full h-[36px] appearance-none !pe-8 cursor-pointer"
                  >
                    <option value="default">{t('settings.ttsDefaultSystemVoice')}</option>
                    {systemVoices.map((v) => (
                      <option key={v.voiceURI || v.name} value={v.name}>
                        {v.name} ({v.lang})
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={14}
                    className="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]"
                  />
                </div>
                <button
                  type="button"
                  onClick={onRefreshSystemVoices}
                  className="btn-secondary !py-0 !px-2.5 h-[36px] shrink-0"
                  title={t('settings.ttsRefreshVoicesTooltip')}
                >
                  <RefreshCw size={13} />
                </button>
              </div>
            }
          />
        )}

        {/* Speed Slider */}
        <SettingRow
          label={t('settings.ttsSpeedLabel')}
          description={t('settings.ttsSpeedDesc')}
          control={
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0.5}
                max={2.0}
                step={0.05}
                value={formData.tts.speed ?? 1.0}
                onChange={(e) => updateSetting('tts', 'speed', parseFloat(e.target.value))}
                className="w-36 sm:w-44 accent-[var(--accent)] cursor-pointer"
              />
              <span className="font-mono text-xs w-12 text-right">
                {(formData.tts.speed ?? 1.0).toFixed(2)}x
              </span>
              {formData.tts.speed !== 1.0 && (
                <button
                  type="button"
                  onClick={() => updateSetting('tts', 'speed', 1.0)}
                  className="btn-secondary !py-0.5 !px-1.5 text-[10px] flex items-center gap-1"
                  title={t('settings.ttsResetSpeedTooltip')}
                >
                  <RotateCcw size={10} /> 1.0x
                </button>
              )}
            </div>
          }
        />

        {/* Pitch Slider */}
        <SettingRow
          label={t('settings.ttsPitchLabel')}
          description={t('settings.ttsPitchDesc')}
          control={
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0.5}
                max={1.5}
                step={0.05}
                value={formData.tts.pitch ?? 1.0}
                onChange={(e) => updateSetting('tts', 'pitch', parseFloat(e.target.value))}
                className="w-36 sm:w-44 accent-[var(--accent)] cursor-pointer"
              />
              <span className="font-mono text-xs w-12 text-right">
                {(formData.tts.pitch ?? 1.0).toFixed(2)}
              </span>
              {formData.tts.pitch !== 1.0 && (
                <button
                  type="button"
                  onClick={() => updateSetting('tts', 'pitch', 1.0)}
                  className="btn-secondary !py-0.5 !px-1.5 text-[10px] flex items-center gap-1"
                  title={t('settings.ttsResetPitchTooltip')}
                >
                  <RotateCcw size={10} /> 1.0
                </button>
              )}
            </div>
          }
        />

        {/* Volume Slider */}
        <SettingRow
          label={t('settings.ttsVolumeLabel')}
          description={t('settings.ttsVolumeDesc')}
          control={
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0.0}
                max={1.0}
                step={0.05}
                value={formData.tts.volume ?? 1.0}
                onChange={(e) => updateSetting('tts', 'volume', parseFloat(e.target.value))}
                className="w-36 sm:w-44 accent-[var(--accent)] cursor-pointer"
              />
              <span className="font-mono text-xs w-12 text-right">
                {Math.round((formData.tts.volume ?? 1.0) * 100)}%
              </span>
            </div>
          }
        />

        {/* Contextual Text-to-Speech Status & Configuration Panel */}
        {(() => {
          const switchToWebSpeechButton = (
            <button
              type="button"
              onClick={() => updateSetting('tts', 'active_provider', 'web_speech')}
              className="btn-secondary !py-1.5 !px-3 text-xs"
            >
              {t('settings.ttsSwitchToWebSpeechBtn')}
            </button>
          );

          return renderActiveEngineCard(
            resolveActiveEngineCardArgs({
              rawEngineId: formData.tts.active_provider,
              defaultEngineId: 'web_speech',
              category: 'tts',
              configIcon: <Volume2 size={14} className="text-[var(--accent)] shrink-0" />,
              specialCards: {
                web_speech: {
                  cleanId: 'web_speech',
                  icon: <Volume2 size={14} className="text-[var(--accent)] shrink-0" />,
                  statusSummary: {
                    sectionTitle: t('settings.ttsWebSpeechTitle'),
                    sectionDescription: t('settings.ttsWebSpeechDesc'),
                    title: t('settings.engineReadyNoKeysOrModels'),
                    tone: 'ready',
                  },
                },
              },
              getConfiguredExtras: (cleanTtsId) => {
                const needsKey =
                  cleanTtsId === 'openai_tts' && !(formData.tts.openai_api_key || formData.llm?.api_key);
                const needsServer = cleanTtsId === 'custom_http_tts' && !formData.tts.custom_endpoint;
                return {
                  statusActions: needsKey || needsServer ? switchToWebSpeechButton : undefined,
                };
              },
              customMatch: ({ normalizedId: cleanTtsId }): RenderActiveEngineCardArgs | null => {
                if (cleanTtsId === 'gemini-tts') {
                  const hasGeminiKey = Boolean(
                    formData.tts.gemini_api_key?.trim() ||
                      (formData.llm?.provider_preset?.toLowerCase().includes('gemini') &&
                        formData.llm?.api_key?.trim())
                  );
                  return {
                    cleanId: 'gemini-tts',
                    titleName: 'Gemini TTS API',
                    icon: <Volume2 size={14} className="text-[var(--accent)] shrink-0" />,
                    openCardId: null,
                    statusSummary: {
                      sectionTitle: 'Gemini TTS API',
                      sectionDescription: t('settings.ttsGeminiCardDesc'),
                      title: hasGeminiKey
                        ? t('settings.ttsGeminiReadyTitle')
                        : t('settings.ttsGeminiMissingKeyTitle'),
                      tone: hasGeminiKey ? 'ready' : 'warning',
                      actions: !hasGeminiKey ? switchToWebSpeechButton : undefined,
                    },
                    children: (
                      <div>
                        <SettingRow
                          label={t('settings.ttsGeminiApiKeyLabel')}
                          description={t('settings.ttsGeminiConfigDesc')}
                          tooltipText={t('settings.ttsGeminiApiKeyHelp')}
                          control={
                            <SecretInput
                              value={formData.tts.gemini_api_key || ''}
                              onChange={(val) => updateSetting('tts', 'gemini_api_key', val)}
                              placeholder="Gemini API key"
                              className="w-full sm:w-72"
                            />
                          }
                        />
                        <SettingRow
                          label={t('settings.ttsGeminiModelLabel')}
                          description={t('settings.ttsGeminiModelDesc')}
                          control={
                            <div className="w-full sm:w-72 flex items-center gap-1.5">
                              <input
                                type="text"
                                list="tts-gemini-model-suggestions"
                                value={formData.tts.gemini_model || 'gemini-2.5-flash-preview-tts'}
                                onChange={(e) => updateSetting('tts', 'gemini_model', e.target.value)}
                                placeholder="gemini-2.5-flash-preview-tts"
                                className="form-input text-xs flex-1 min-w-0 font-mono"
                              />
                              <datalist id="tts-gemini-model-suggestions">
                                {Array.from(
                                  new Set([...GEMINI_TTS_MODEL_SUGGESTIONS, ...geminiTtsModels])
                                ).map((modelName) => (
                                  <option key={modelName} value={modelName} />
                                ))}
                              </datalist>
                              <button
                                type="button"
                                onClick={() => {
                                  void handleFetchGeminiTtsModels();
                                }}
                                disabled={!hasGeminiKey || isFetchingGeminiModels}
                                className="btn-secondary !px-2.5 !py-1.5 shrink-0"
                                title={t('settings.ttsGeminiFetchModelsTitle')}
                              >
                                <RefreshCw
                                  size={13}
                                  className={isFetchingGeminiModels ? 'animate-spin' : ''}
                                />
                              </button>
                            </div>
                          }
                        />
                        <SettingRow
                          label={t('settings.ttsGeminiVoiceLabel')}
                          description={t('settings.ttsGeminiLanguageCodeLabel')}
                          control={
                            <div className="w-full sm:w-72 grid grid-cols-2 gap-2">
                              <label className="flex flex-col gap-0.5">
                                <span className="text-[10px] text-[var(--fg-dim)]">
                                  {t('settings.ttsGeminiVoiceLabel')}
                                </span>
                                <input
                                  type="text"
                                  list="tts-gemini-voice-suggestions"
                                  value={formData.tts.gemini_voice || 'Kore'}
                                  onChange={(e) => updateSetting('tts', 'gemini_voice', e.target.value)}
                                  placeholder="Kore"
                                  className="form-input text-xs w-full"
                                />
                                <datalist id="tts-gemini-voice-suggestions">
                                  {GEMINI_VOICE_SUGGESTIONS.map((voiceName) => (
                                    <option key={voiceName} value={voiceName} />
                                  ))}
                                </datalist>
                              </label>
                              <label className="flex flex-col gap-0.5">
                                <span className="text-[10px] text-[var(--fg-dim)]">BCP-47</span>
                                <input
                                  type="text"
                                  value={formData.tts.gemini_language_code ?? ''}
                                  onChange={(e) =>
                                    updateSetting('tts', 'gemini_language_code', e.target.value)
                                  }
                                  placeholder="pl-PL / en-US"
                                  className="form-input text-xs w-full font-mono"
                                />
                              </label>
                            </div>
                          }
                        />
                      </div>
                    ),
                  };
                }

                if (mcStatus.descriptor) {
                  const isFishHttpMode =
                    mcStatus.descriptor.backend === 'fish-speech' &&
                    formData.tts.fish_use_local === false &&
                    Boolean(formData.tts.fish_api_url?.trim());

                  const currentModel = formData.tts.model || '';
                  const isDetectedGguf = isAudiocpp && audiocppModels.includes(currentModel);
                  const showCustomModelInput =
                    !isAudiocpp ||
                    audiocppModels.length === 0 ||
                    customModelInputVisible ||
                    (Boolean(currentModel.trim()) && !isDetectedGguf);

                  return buildModelCenterActiveCardArgs({
                    descriptor: mcStatus.descriptor,
                    modelRef: mcStatus.modelRef,
                    runtimeInstalled: mcStatus.runtimeInstalled,
                    modelDownloaded: mcStatus.modelDownloaded,
                    isLoading: mcStatus.isLoading,
                    readyOverride: isFishHttpMode
                      ? {
                          title: t('settings.ttsFishHttpReadyTitle'),
                          description: formData.tts.fish_api_url || '',
                        }
                      : null,
                    icon: <HardDrive size={14} className="text-[var(--accent)] shrink-0" />,
                    renderActions: ({ isReady, isLoading }) => (
                      <ModelCenterCardActions
                        onOpenModelCenter={onOpenModelCenter}
                        openLabel={t('settings.openModelCenterBtn')}
                        showFallback={!isReady && !isLoading}
                        fallbackAction={switchToWebSpeechButton}
                      />
                    ),
                    t,
                    children: (
                      <div>
                        <SettingRow
                          label={t('settings.ttsModelOverrideLabel')}
                          description={t('settings.ttsModelOverrideDesc')}
                          control={
                            <div className="flex flex-col items-end gap-1.5">
                              {isAudiocpp && audiocppModels.length > 0 && (
                                <select
                                  value={
                                    customModelInputVisible ||
                                    (Boolean(currentModel.trim()) && !isDetectedGguf)
                                      ? '__custom__'
                                      : currentModel
                                  }
                                  onChange={(e) => {
                                    if (e.target.value === '__custom__') {
                                      setCustomModelInputVisible(true);
                                    } else {
                                      setCustomModelInputVisible(false);
                                      updateSetting('tts', 'model', e.target.value);
                                    }
                                  }}
                                  className="form-input text-xs w-full sm:w-72 cursor-pointer"
                                >
                                  <option value="">{t('settings.ttsAudiocppAutoModelOption')}</option>
                                  {audiocppModels.map((modelPath) => (
                                    <option key={modelPath} value={modelPath}>
                                      {modelPath.split(/[/\\]/).pop() || modelPath}
                                    </option>
                                  ))}
                                  <option value="__custom__">{t('settings.ttsCustomModelOption')}</option>
                                </select>
                              )}
                              {showCustomModelInput && (
                                <input
                                  type="text"
                                  value={currentModel}
                                  onChange={(e) => updateSetting('tts', 'model', e.target.value)}
                                  placeholder={mcStatus.descriptor.defaultModelRef}
                                  className="form-input text-xs w-full sm:w-72 font-mono"
                                />
                              )}
                            </div>
                          }
                        />
                        {isFishSpeech && (
                          <>
                            <SettingRow
                              label={t('settings.ttsFishUseLocalLabel')}
                              control={
                                <Switch
                                  checked={formData.tts.fish_use_local ?? true}
                                  onChange={(val) => updateSetting('tts', 'fish_use_local', val)}
                                />
                              }
                            />
                            {!(formData.tts.fish_use_local ?? true) && (
                              <SettingRow
                                label="Fish Server API URL"
                                control={
                                  <input
                                    type="text"
                                    value={formData.tts.fish_api_url ?? 'http://127.0.0.1:8080'}
                                    onChange={(e) => updateSetting('tts', 'fish_api_url', e.target.value)}
                                    className="form-input text-xs w-full sm:w-72 font-mono"
                                  />
                                }
                              />
                            )}
                          </>
                        )}
                      </div>
                    ),
                  });
                }

                return null;
              },
              fallback: {
                icon: <Volume2 size={14} className="text-[var(--accent)] shrink-0" />,
                statusIcon: <Volume2 size={15} />,
                defaultDescription: t('settings.ttsNoExtraConfigDesc'),
                readyTitle: t('settings.engineReadyNoExtraConfig'),
                actions: switchToWebSpeechButton,
                resolveTitleAndDesc: ({ rawId, normalizedId: cleanTtsId }) => {
                  const targetPlugin = allPluginItems.find(
                    (item) =>
                      item.id.toLowerCase() === rawId.toLowerCase() ||
                      item.uniqueKey.toLowerCase().includes(rawId.toLowerCase())
                  );
                  return {
                    cardTitle: targetPlugin?.name || cleanTtsId,
                    sectionTitle: targetPlugin?.name || rawId,
                    sectionDescription: targetPlugin?.description || t('settings.ttsNoExtraConfigDesc'),
                  };
                },
              },
            })
          );
        })()}
      </SettingSection>

      <SettingSection title={t('settings.ttsTestSection')}>
        <div className="p-4 space-y-2.5">
          <div className="flex flex-col sm:flex-row items-stretch gap-2">
            <input
              type="text"
              value={ttsTestText}
              onChange={(e) => onTtsTestTextChange(e.target.value)}
              placeholder={t('settings.ttsSampleTextPlaceholder')}
              aria-label={t('settings.ttsSampleTextLabel')}
              className="form-input text-xs flex-1 min-w-0"
            />
            <button
              type="button"
              onClick={onToggleTtsTest}
              className={`btn-secondary text-xs !px-4 !py-2 sm:!py-0 min-h-[34px] shrink-0 flex items-center justify-center gap-1.5 ${
                isTestingTts ? 'border-teal-400 text-teal-400 animate-pulse' : ''
              }`}
            >
              {isTestingTts ? <Square size={13} /> : <Play size={13} />}
              <span>{isTestingTts ? t('settings.ttsStopPreviewBtn') : t('settings.ttsStartPreviewBtn')}</span>
            </button>
          </div>
          <p className="text-[11px] text-[var(--fg-dim)]">
            {t('settings.ttsLivePreviewDesc')}
          </p>

          {ttsFeedback && (
            <TestFeedbackBanner
              feedback={ttsFeedback}
              containerClassName=""
              fallbackAction={
                ttsFeedback.type === 'error' && onOpenModelCenter && mcStatus.descriptor
                  ? {
                      label: t('settings.openModelCenterBtn'),
                      onClick: onOpenModelCenter,
                      icon: 'hard-drive',
                    }
                  : undefined
              }
            />
          )}
        </div>
      </SettingSection>

      <SettingSection title={t('settings.ttsAutomationSection')}>
        <SettingRow
          label={t('settings.ttsAutoReadTranslationLabel')}
          description={t('settings.ttsAutoReadTranslationDesc')}
          control={
            <Switch
              checked={Boolean(formData.tts.auto_read_translation)}
              onChange={(checked) => updateSetting('tts', 'auto_read_translation', checked)}
            />
          }
        />

        <SettingRow
          label={t('settings.ttsAutoReadOcrLabel')}
          description={t('settings.ttsAutoReadOcrDesc')}
          control={
            <Switch
              checked={Boolean(formData.tts.auto_read_ocr)}
              onChange={(checked) => updateSetting('tts', 'auto_read_ocr', checked)}
            />
          }
        />

        <SettingRow
          label={t('settings.ttsAutoReadClipboardLabel')}
          description={t('settings.ttsAutoReadClipboardDesc')}
          control={
            <Switch
              checked={Boolean(formData.tts.auto_read_clipboard)}
              onChange={(checked) => updateSetting('tts', 'auto_read_clipboard', checked)}
            />
          }
        />
      </SettingSection>

      {(() => {
        const piperInstalled = Boolean(
          modelStatuses[`piper_tts:${formData.tts.piper_voice || 'pl_PL-gosia-medium'}`]?.installed
        );
        const pocketInstalled = Boolean(
          modelStatuses[`pocket_tts:${formData.tts.pocket_tier || '18.2m'}`]?.installed
        );
        const openaiConfigured = Boolean(formData.tts.openai_api_key || formData.llm?.api_key);
        return (
          <DedicatedPluginsSection
            title={t('settings.ttsDedicatedPluginsSection')}
            isOpen={pluginsOpen}
            onToggle={() => setPluginsOpen((prev) => !prev)}
            items={[
              {
                key: 'piper_tts',
                label: 'Piper Neural TTS',
                description: t('settings.ttsPluginPiperDesc'),
                badgeLabel: piperInstalled
                  ? t('settings.badgeInstalled')
                  : t('settings.badgeRequiresModel'),
                badgeTone: piperInstalled ? 'success' : 'warning',
                buttonTooltip: t('settings.configurePluginTooltip', { name: 'Piper TTS' }),
                onClick: () => onNavigateToPluginSettings('piper_tts'),
              },
              {
                key: 'pocket_tts',
                label: 'Pocket TTS',
                description: t('settings.ttsPluginPocketDesc'),
                badgeLabel: pocketInstalled
                  ? t('settings.badgeInstalled')
                  : t('settings.badgeRequiresWeights'),
                badgeTone: pocketInstalled ? 'success' : 'warning',
                buttonTooltip: t('settings.configurePluginTooltip', { name: 'Pocket TTS' }),
                onClick: () => onNavigateToPluginSettings('pocket_tts'),
              },
              {
                key: 'custom_http_tts',
                label: t('settings.ttsPluginCustomHttpLabel'),
                description: t('settings.ttsPluginCustomHttpDesc'),
                badgeLabel: formData.tts.custom_endpoint || 'Port 8880',
                badgeTone: formData.tts.custom_endpoint ? 'success' : 'blue',
                badgeClassName: formData.tts.custom_endpoint
                  ? 'font-mono max-w-[120px] truncate'
                  : undefined,
                buttonTooltip: t('settings.configurePluginTooltip', { name: 'Kokoro / HTTP TTS' }),
                onClick: () => onNavigateToPluginSettings('custom_http_tts'),
              },
              {
                key: 'openai_tts',
                label: 'OpenAI Cloud TTS',
                description: t('settings.ttsPluginOpenaiDesc'),
                badgeLabel: openaiConfigured
                  ? t('settings.badgeConfigured')
                  : t('settings.badgeRequiresApiKey'),
                badgeTone: openaiConfigured ? 'success' : 'warning',
                buttonTooltip: t('settings.configurePluginTooltip', { name: 'OpenAI TTS' }),
                onClick: () => onNavigateToPluginSettings('openai_tts'),
              },
            ]}
          />
        );
      })()}
      </>
      )}

      {subTab === 'voice' && (
        <>
          <SettingSection
            title={
              supportsVoiceCloning || Boolean(formData.tts.reference_audio_path?.trim())
                ? t('settings.ttsCloningSectionTitle')
                : t('settings.ttsStyleSectionTitle')
            }
            description={
              supportsVoiceCloning || Boolean(formData.tts.reference_audio_path?.trim())
                ? t('settings.ttsCloningHintDesc')
                : undefined
            }
          >
        {(supportsVoiceCloning || Boolean(formData.tts.reference_audio_path?.trim())) && (
          <>
            <SettingRow
              label={t('settings.ttsReferenceAudioLabel')}
              description={t('settings.ttsReferenceAudioDesc')}
              control={
                <ManagedPathInput
                  category="voices"
                  value={formData.tts.reference_audio_path || ''}
                  onChange={(path) => updateSetting('tts', 'reference_audio_path', path)}
                  filters={REFERENCE_AUDIO_DIALOG_FILTERS}
                  dialogTitle={t('settings.ttsReferenceAudioLabel')}
                  placeholder="voices/sample.wav"
                  className="w-full sm:w-80"
                  extraActions={
                    <button
                      type="button"
                      disabled={!(formData.tts.reference_audio_path || '').trim()}
                      onClick={handleTogglePlayRef}
                      className={`btn-secondary !py-0 !px-2.5 h-[30px] text-xs shrink-0 disabled:opacity-45 ${
                        isPlayingRef ? 'text-[var(--accent)] border-[var(--accent)]' : ''
                      }`}
                      title={t('settings.ttsPlayReferenceSample')}
                    >
                      {isPlayingRef ? <Square size={12} /> : <Play size={12} />}
                    </button>
                  }
                />
              }
            />

            <SettingRow
              label={t('settings.ttsReferenceTextLabel')}
              description={t('settings.ttsReferenceTextDesc')}
              control={
                <div className="w-full sm:w-80 space-y-1">
                  <div className="flex items-stretch gap-1.5">
                    <input
                      type="text"
                      value={formData.tts.reference_text || ''}
                      onChange={(e) => updateSetting('tts', 'reference_text', e.target.value)}
                      placeholder={t('settings.ttsReferenceTextPlaceholder')}
                      className="form-input text-xs flex-1 min-w-0"
                    />
                    <button
                      type="button"
                      disabled={!(formData.tts.reference_audio_path || '').trim() || isTranscribingSample}
                      onClick={handleTranscribeGlobalSample}
                      className="btn-secondary !py-0 !px-2.5 text-xs disabled:opacity-45 shrink-0 inline-flex items-center gap-1"
                      title={t('settings.ttsTranscribeReferenceBtn')}
                    >
                      {isTranscribingSample ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Mic size={13} className="text-[var(--accent)]" />
                      )}
                      <span className="hidden sm:inline text-[11px]">ASR</span>
                    </button>
                  </div>
                  {asrError && (
                    <div role="alert" className="text-[11px] text-[var(--c-errored)] leading-snug">
                      {asrError}
                    </div>
                  )}
                </div>
              }
            />
          </>
        )}

        <SettingRow
          label={t('settings.ttsStylePromptLabel')}
          description={t('settings.ttsStylePromptDesc')}
          control={
            <div className="w-full sm:w-80 space-y-2">
              <input
                type="text"
                value={formData.tts.style_prompt || ''}
                onChange={(e) => updateSetting('tts', 'style_prompt', e.target.value)}
                placeholder={t('settings.ttsStylePromptPlaceholder')}
                className="form-input text-xs w-full"
              />
              <div className="flex flex-wrap gap-1">
                {AUDIOCPP_VOICE_PRESETS.map((preset) => (
                  <button
                    key={preset.prompt}
                    type="button"
                    onClick={() => updateSetting('tts', 'style_prompt', preset.prompt)}
                    className={`px-2 py-0.5 rounded-full text-[10.5px] border cursor-pointer transition-colors ${
                      (formData.tts.style_prompt || '').trim() === preset.prompt
                        ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)] font-medium'
                        : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                    }`}
                  >
                    {t(preset.labelKey, { defaultValue: preset.defaultLabel })}
                  </button>
                ))}
              </div>
            </div>
          }
        />

        <SettingRow
          label={t('settings.ttsStylePaceAccentLabel')}
          description={t('settings.ttsStylePaceAccentDesc')}
          control={
            <div className="w-full sm:w-80 grid grid-cols-3 gap-2">
              <label className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[10px] text-[var(--fg-dim)]">
                  {t('settings.ttsProsodyStyleLabel')}
                </span>
                <input
                  type="text"
                  list="tts-global-style-presets"
                  value={formData.tts.style || ''}
                  onChange={(e) => updateSetting('tts', 'style', e.target.value)}
                  placeholder={t('settings.ttsProsodyStyleLabel')}
                  className="form-input text-xs w-full min-w-0"
                />
                <datalist id="tts-global-style-presets">
                  {STYLE_PRESETS.map((s) => (
                    <option key={s.value} value={s.value} />
                  ))}
                </datalist>
              </label>
              <label className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[10px] text-[var(--fg-dim)]">
                  {t('settings.ttsProsodyPaceLabel')}
                </span>
                <input
                  type="text"
                  list="tts-global-pace-presets"
                  value={formData.tts.pace || ''}
                  onChange={(e) => updateSetting('tts', 'pace', e.target.value)}
                  placeholder={t('settings.ttsProsodyPaceLabel')}
                  className="form-input text-xs w-full min-w-0"
                />
                <datalist id="tts-global-pace-presets">
                  {PACE_PRESETS.map((p) => (
                    <option key={p.value} value={p.value} />
                  ))}
                </datalist>
              </label>
              <label className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[10px] text-[var(--fg-dim)]">
                  {t('settings.ttsProsodyAccentLabel')}
                </span>
                <input
                  type="text"
                  list="tts-global-accent-presets"
                  value={formData.tts.accent || ''}
                  onChange={(e) => updateSetting('tts', 'accent', e.target.value)}
                  placeholder={t('settings.ttsProsodyAccentLabel')}
                  className="form-input text-xs w-full min-w-0"
                />
                <datalist id="tts-global-accent-presets">
                  {ACCENT_PRESETS.map((a) => (
                    <option key={a.value} value={a.value} />
                  ))}
                </datalist>
              </label>
            </div>
          }
        />
      </SettingSection>

      {/* Saved Speaker Voice Profiles */}
      <SettingSection title={t('settings.ttsVoiceProfilesTitle')}>
        <SettingRow
          label={t('settings.ttsVoiceProfilesTitle')}
          description={t('settings.ttsVoiceProfilesDesc')}
          control={
            <div className="w-full sm:w-80 flex items-stretch gap-1.5">
              <input
                type="text"
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                placeholder={t('settings.ttsVoiceProfileNamePlaceholder')}
                className="form-input text-xs flex-1 min-w-0"
              />
              <button
                type="button"
                onClick={handleAddVoiceProfile}
                disabled={!newProfileName.trim()}
                className="btn-secondary inline-flex items-center gap-1 text-xs !px-3 !py-0 shrink-0 disabled:opacity-50"
              >
                <Plus size={12} />
                <span>{t('settings.ttsAddVoiceProfile')}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowTrainingModal(true)}
                className="btn-secondary inline-flex items-center gap-1 text-xs !px-3 !py-0 shrink-0"
              >
                <Sparkles size={12} />
                <span>{t('voiceTraining.openWizardBtn')}</span>
              </button>
            </div>
          }
        />
        {voiceProfiles.length > 0 && (
          <div className="px-4 pb-3 pt-1 space-y-1.5 border-t border-[var(--border)]/35">
            {voiceProfiles.map((profile) => (
              <div
                key={profile.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--panel)] text-xs"
              >
                <div className="min-w-0 truncate">
                  <span className="font-semibold text-[var(--fg-heading)]">{profile.name}</span>
                  <span className="text-[var(--fg-dim)] ms-2 font-mono">
                    [{profile.provider}]
                  </span>
                  {profile.lora_path && (
                    <span className="ms-2 px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)] text-[10px] font-mono">
                      LoRA {(profile.lora_scale ?? 1.0).toFixed(2)}
                    </span>
                  )}
                  {profile.reference_audio_path && (
                    <span className="text-[var(--fg-dim)] ms-2 truncate">
                      {profile.reference_audio_path}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleApplyVoiceProfile(profile)}
                    className="btn-secondary !py-0.5 !px-2 text-[11px] inline-flex items-center gap-1"
                  >
                    <Check size={11} className="text-[var(--c-working)]" />
                    <span>{t('common.apply')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingProfile(profile)}
                    aria-label={t('common.edit')}
                    className="p-1 rounded text-[var(--accent)] hover:bg-[var(--panel-hover)] cursor-pointer"
                  >
                    <Edit3 size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveVoiceProfile(profile.id)}
                    aria-label={t('settings.ttsRemoveVoiceProfile')}
                    className="p-1 rounded text-[var(--c-errored)] hover:bg-[var(--panel-hover)] cursor-pointer"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </SettingSection>
      </>
      )}

      {subTab === 'runtime' && (
        <>
          {/* Local Hardware, GPU & VRAM Management */}
          <SettingSection
            title={t('settings.ttsHardwareSectionTitle')}
            action={
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--control-bg)] text-[var(--fg-dim)] border border-[var(--border)] font-mono">
                {(formData.tts.use_gpu ?? true)
                  ? `GPU · ${(formData.tts.audiocpp_backend || 'cuda').toUpperCase()}`
                  : 'CPU'}
              </span>
            }
          >
        <CudaRuntimeSettingsRows
          cudaGpus={cudaGpus}
          useGpu={formData.tts.use_gpu ?? true}
          gpuDevice={formData.tts.gpu_device}
          autoReleaseModels={formData.tts.auto_release_models ?? true}
          onUseGpuChange={(checked) => updateSetting('tts', 'use_gpu', checked)}
          onGpuDeviceChange={(device) => updateSetting('tts', 'gpu_device', device)}
          onAutoReleaseChange={(checked) => updateSetting('tts', 'auto_release_models', checked)}
        />

        <SettingRow
          label={t('settings.ttsPreferAudiocppLabel')}
          description={t('settings.ttsPreferAudiocppDesc')}
          control={
            <Switch
              checked={formData.tts.prefer_audiocpp ?? true}
              onChange={(checked) => updateSetting('tts', 'prefer_audiocpp', checked)}
            />
          }
        />

        {(formData.tts.prefer_audiocpp ?? true) || isAudiocpp ? (
          <SettingRow
            label={t('settings.ttsAudiocppBackendLabel')}
            description={t('settings.ttsAudiocppBackendDesc')}
            tooltipText={t('settings.ttsCpuExpertLayersHelp')}
            control={
              <div className="w-full sm:w-[400px] grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
                <label className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-[10px] text-[var(--fg-dim)] whitespace-nowrap truncate">
                    {t('settings.ttsAudiocppBackendShortLabel')}
                  </span>
                  <select
                    value={formData.tts.audiocpp_backend || 'cuda'}
                    onChange={(e) => updateSetting('tts', 'audiocpp_backend', e.target.value)}
                    className="form-input text-xs w-full h-[34px] !py-0 cursor-pointer"
                  >
                    <option value="cuda">CUDA</option>
                    <option value="vulkan">Vulkan</option>
                    <option value="cpu">CPU</option>
                  </select>
                </label>
                <label className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-[10px] text-[var(--fg-dim)] whitespace-nowrap truncate">
                    {t('settings.ttsCpuExpertLayersShortLabel')}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={40}
                    value={formData.tts.cpu_expert_layers ?? 0}
                    onChange={(e) =>
                      updateSetting('tts', 'cpu_expert_layers', Number(e.target.value) || 0)
                    }
                    title={t('settings.ttsCpuExpertLayersTitle')}
                    className="form-input text-xs w-full h-[34px] font-mono"
                  />
                </label>
                <label className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-[10px] text-[var(--fg-dim)] whitespace-nowrap truncate">
                    {t('settings.ttsAudiocppMaxModelsShort', { defaultValue: 'Max models' })}
                  </span>
                  <input
                    type="number"
                    data-testid="tts-audiocpp-max-models-input"
                    min={1}
                    max={4}
                    value={formData.tts.audiocpp_max_loaded_models ?? 2}
                    onChange={(e) =>
                      updateSetting(
                        'tts',
                        'audiocpp_max_loaded_models',
                        Math.max(1, Math.min(4, Number(e.target.value) || 2))
                      )
                    }
                    title={t('settings.ttsAudiocppMaxModelsHint', {
                      defaultValue: 'Maximum models kept simultaneously in audio.cpp VRAM (1–4)',
                    })}
                    className="form-input text-xs w-full h-[34px] font-mono"
                  />
                </label>
                <label className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-[10px] text-[var(--fg-dim)] whitespace-nowrap truncate">
                    {t('settings.ttsAudiocppIdleUnloadShort', { defaultValue: 'Unload (s)' })}
                  </span>
                  <input
                    type="number"
                    data-testid="tts-audiocpp-idle-unload-input"
                    min={0}
                    max={1800}
                    step={30}
                    value={formData.tts.audiocpp_idle_unload_sec ?? 300}
                    onChange={(e) => {
                      const raw = Number(e.target.value);
                      const next = Number.isFinite(raw) ? Math.max(0, Math.min(1800, Math.round(raw))) : 300;
                      updateSetting('tts', 'audiocpp_idle_unload_sec', next);
                    }}
                    title={t('settings.ttsAudiocppIdleUnloadHint', {
                      defaultValue: 'Idle seconds before unloading audio.cpp models (0 = never)',
                    })}
                    className="form-input text-xs w-full h-[34px] font-mono"
                  />
                </label>
                <label className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-[10px] text-[var(--fg-dim)] whitespace-nowrap truncate">
                    {t('settings.ttsAudiocppRestartEveryShort', { defaultValue: 'Restart / N' })}
                  </span>
                  <input
                    type="number"
                    data-testid="tts-audiocpp-restart-every-input"
                    min={0}
                    max={500}
                    step={10}
                    value={formData.tts.audiocpp_restart_every_n ?? 75}
                    onChange={(e) => {
                      const raw = Number(e.target.value);
                      const next = Number.isFinite(raw) ? Math.max(0, Math.min(500, Math.round(raw))) : 75;
                      updateSetting('tts', 'audiocpp_restart_every_n', next);
                    }}
                    title={t('settings.ttsAudiocppRestartEveryHint', {
                      defaultValue: 'Restart audio.cpp worker every N synthesized segments to prevent VRAM leaks (0 = off, 50–100 recommended)',
                    })}
                    className="form-input text-xs w-full h-[34px] font-mono"
                  />
                </label>
              </div>
            }
          />
        ) : null}
        <AudioCppDiagnosticsRow settings={formData} />
      </SettingSection>

      <SettingSection
        title={t('settings.ttsIsolatedVcTitle', {
          defaultValue: 'Optional Isolated Voice Conversion (TTS → VC)',
        })}
        description={t('settings.ttsIsolatedVcDesc', {
          defaultValue:
            'Opt-in post-processing via an external CLI (e.g. Applio/RVC or Seed-VC) running in a separate OS process. Placeholders: {input}, {output}, {reference}. Disabled by default.',
        })}
      >
        <div className="p-3 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[var(--fg)]">
              {t('settings.ttsIsolatedVcEnableLabel', {
                defaultValue: 'Enable external VC post-conversion (dubbing & audiobooks)',
              })}
            </span>
            <Switch
              checked={Boolean(formData.tts.vc_post_enabled)}
              onChange={(checked) => updateSetting('tts', 'vc_post_enabled', checked)}
            />
          </div>
          {formData.tts.vc_post_enabled && (
            <>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-[var(--fg-dim)]">
                  {t('settings.ttsIsolatedVcCmdLabel', {
                    defaultValue: 'External CLI command template',
                  })}
                </span>
                <input
                  type="text"
                  data-testid="tts-vc-post-command-input"
                  value={formData.tts.vc_post_command ?? ''}
                  onChange={(e) => updateSetting('tts', 'vc_post_command', e.target.value)}
                  placeholder='rvc-cli --in "{input}" --out "{output}" --ref "{reference}"'
                  className="form-input text-xs w-full font-mono"
                />
              </label>
              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-[11px] text-[var(--fg-dim)]">
                  {t('settings.ttsIsolatedVcLicenseAckLabel', {
                    defaultValue:
                      'I verified the license of my external VC tool (required in Commercial-Safe Mode)',
                  })}
                </span>
                <Switch
                  checked={Boolean(formData.tts.vc_post_license_ack)}
                  onChange={(checked) => updateSetting('tts', 'vc_post_license_ack', checked)}
                />
              </div>
            </>
          )}
        </div>
      </SettingSection>

      <SettingSection
        title={t('settings.ttsGlobalPronunciationTitle', {
          defaultValue: 'Global Pronunciation Dictionary',
        })}
        description={t('settings.ttsGlobalPronunciationDesc', {
          defaultValue:
            'Applied to dubbing and all audiobooks after project-specific lexicon rules. Supports Visiglot JSON and W3C PLS 1.0 XML import/export.',
        })}
      >
        <div className="p-3">
          <PronunciationRulesEditor
            rules={formData.tts.pronunciation_rules ?? []}
            onChange={(next) => updateSetting('tts', 'pronunciation_rules', next)}
            title={t('settings.ttsGlobalPronunciationTitle', {
              defaultValue: 'Global Pronunciation Dictionary',
            })}
            language={
              formData.translation.target_language && formData.translation.target_language !== 'auto'
                ? formData.translation.target_language
                : 'pl-PL'
            }
            testIdPrefix="global-pronunciation"
            maxHeightClass="max-h-[220px]"
          />
        </div>
      </SettingSection>

      <TtsAdvancedRuntimeSection
        tts={formData.tts}
        updateField={(field, value) => updateSetting('tts', field, value)}
        applyPatch={applyTtsPatch}
      />
      </>
      )}

      {editingProfile && (
        <VoiceProfileEditorModal
          profile={editingProfile}
          speechSettings={formData.speech}
          targetLanguage={
            formData.speech.language && formData.speech.language !== 'auto'
              ? formData.speech.language
              : undefined
          }
          onSave={handleSaveEditedProfile}
          onClose={() => setEditingProfile(null)}
        />
      )}

      {showTrainingModal && (
        <VoiceTrainingModal
          defaultLanguage={
            formData.speech.language && formData.speech.language !== 'auto'
              ? formData.speech.language
              : 'pl'
          }
          commercialSafeMode={Boolean(formData.ui?.commercial_safe_mode)}
          onClose={() => setShowTrainingModal(false)}
          onProfileActivated={(profile) => {
            const exists = voiceProfiles.some((p) => p.id === profile.id);
            const nextProfiles = exists
              ? voiceProfiles.map((p) => (p.id === profile.id ? profile : p))
              : [...voiceProfiles, profile];
            applyTtsPatch({ voice_profiles: nextProfiles });
            setShowTrainingModal(false);
          }}
        />
      )}
    </div>
  );
};

const AudioCppDiagnosticsRow: React.FC<{ settings: AppSettings }> = ({ settings }) => {
  const { t } = useTranslation();
  const { copy, isCopied } = useClipboard();
  const [info, setInfo] = useState<AudioCppVersionInfo | null>(null);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    void api
      .getAudiocppVersion()
      .then((res) => {
        if (res && typeof res.installed === 'boolean') {
          setInfo(res);
        }
      })
      .catch(() => {});
  }, []);

  const handleUpdateAudiocpp = async () => {
    setUpdating(true);
    try {
      const backend =
        settings.tts.audiocpp_backend === 'cuda' ||
        settings.tts.audiocpp_backend === 'vulkan' ||
        settings.tts.audiocpp_backend === 'cpu'
          ? settings.tts.audiocpp_backend
          : 'auto';
      await api.startAudioCppSetup(backend, Boolean(info?.installed));
    } catch (err) {
      logger.warn('TtsSettings', 'Failed starting audio.cpp update', err);
    } finally {
      setUpdating(false);
    }
  };

  const desc = !info || !info.installed
    ? t('settings.ttsAudiocppNotInstalled', { defaultValue: 'Not installed locally' })
    : info.outdated
      ? t('settings.ttsAudiocppOutdated', {
          current: info.version || '?',
          recommended: info.recommendedVersion,
          defaultValue: 'v{{current}} (latest recommended: v{{recommended}})',
        })
      : t('settings.ttsAudiocppCurrent', {
          current: info.version || info.recommendedVersion,
          defaultValue: 'v{{current}} (up to date)',
        });

  return (
    <SettingRow
      label={t('settings.ttsAudiocppDiagLabel', { defaultValue: 'audio.cpp version & llama-swap' })}
      description={desc}
      control={
        <div className="flex flex-wrap items-center gap-1.5">
          {info && (!info.installed || info.outdated) && (
            <button
              type="button"
              data-testid="tts-audiocpp-update-btn"
              disabled={updating}
              onClick={() => void handleUpdateAudiocpp()}
              className="btn-primary !py-1 !px-2.5 text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              {updating ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
              <span>
                {info.installed
                  ? t('settings.ttsAudiocppUpdateBtn', {
                      version: info.recommendedVersion,
                      defaultValue: 'Update v{{version}}',
                    })
                  : t('settings.ttsAudiocppInstallBtn', {
                      version: info.recommendedVersion,
                      defaultValue: 'Install v{{version}}',
                    })}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              void copy(
                buildLlamaSwapYaml({
                  idleUnloadSec: settings.tts.audiocpp_idle_unload_sec ?? 300,
                  llmModelName: settings.llm?.chat_model || settings.llm?.model || 'qwen3-14b',
                }),
                'llama-swap-yaml'
              )
            }
            className="btn-secondary !py-1 !px-2.5 text-[11px] flex items-center gap-1.5 cursor-pointer"
          >
            {isCopied('llama-swap-yaml') ? <Check size={12} /> : <Copy size={12} />}
            <span>{t('settings.ttsCopyLlamaSwapBtn', { defaultValue: 'Copy llama-swap.yaml' })}</span>
          </button>
        </div>
      }
    />
  );
};
