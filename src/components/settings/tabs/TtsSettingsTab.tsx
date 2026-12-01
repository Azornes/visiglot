import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Cpu,
  Edit3,
  FolderOpen,
  HardDrive,
  Loader2,
  Mic,
  Play,
  Plus,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Settings,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import type { AppSettings, CudaGpuInfo, ModelStatus, VoiceProfile } from '../../../types';
import { api } from '../../../api/tauri';
import { logger } from '../../../services/logger';
import { useTranslation } from '../../../i18n';
import {
  CollapsibleCard,
  SecretInput,
  SettingRow,
  SettingSection,
  Switch,
} from '../../../shared-ui';
import { SearchableSelect, type SearchableSelectGroup } from '../../common/SearchableSelect';
import { getPluginDescriptor, normalizePluginId } from '../../../utils/pluginSchemas';
import {
  ACCENT_PRESETS,
  AUDIOCPP_VOICE_PRESETS,
  PACE_PRESETS,
  STYLE_PRESETS,
} from '../../../utils/dubbingSettings';
import { transcribeReferenceAudioSample } from '../../../utils/referenceSampleAsr';
import type { UnifiedPluginItem } from '../settingsPluginMetadata';
import { SettingsSubTabBar } from '../SettingsSubTabBar';
import type { RenderActiveEngineCardArgs } from './TranslationSettingsTab';
import type { EngineTestFeedback } from './SpeechSettingsTab';
import { VoiceProfileEditorModal } from './VoiceProfileEditorModal';
import { TtsAdvancedRuntimeSection } from './TtsAdvancedRuntimeSection';
import { useModelCenterEngineStatus } from '../useModelCenterEngineStatus';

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
  ttsFeedback: EngineTestFeedback | null;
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
  const [isTranscribingSample, setIsTranscribingSample] = useState(false);
  const [isPlayingRef, setIsPlayingRef] = useState(false);
  const [pluginsOpen, setPluginsOpen] = useState(false);
  const [localSubTab, setLocalSubTab] = useState<TtsSettingsSubTab>('engine');
  const subTab = activeSubTabProp ?? localSubTab;
  const setSubTab = (next: TtsSettingsSubTab) => {
    if (onSubTabChange) onSubTabChange(next);
    else setLocalSubTab(next);
  };
  const [customModelInputVisible, setCustomModelInputVisible] = useState(false);
  const [cudaGpus, setCudaGpus] = useState<CudaGpuInfo[]>([]);
  const [audiocppModels, setAudiocppModels] = useState<string[]>([]);
  const [geminiTtsModels, setGeminiTtsModels] = useState<string[]>([]);
  const [isFetchingGeminiModels, setIsFetchingGeminiModels] = useState(false);
  const refAudioPlayerRef = useRef<HTMLAudioElement | null>(null);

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
      .listCudaGpus()
      .then((gpus) => {
        if (active && Array.isArray(gpus)) setCudaGpus(gpus);
      })
      .catch(() => {});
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

  const stopRefPreview = () => {
    if (refAudioPlayerRef.current) {
      refAudioPlayerRef.current.pause();
      refAudioPlayerRef.current = null;
    }
    setIsPlayingRef(false);
  };

  useEffect(() => () => stopRefPreview(), []);

  const handleTogglePlayRef = async () => {
    if (isPlayingRef) {
      stopRefPreview();
      return;
    }
    const audioPath = (formData.tts.reference_audio_path || '').trim();
    if (!audioPath) return;
    try {
      const dataUrl = await api.readDubbingAudioDataUrl(audioPath);
      const audio = new Audio(dataUrl);
      refAudioPlayerRef.current = audio;
      setIsPlayingRef(true);
      audio.onended = () => setIsPlayingRef(false);
      audio.onerror = () => setIsPlayingRef(false);
      await audio.play();
    } catch (err) {
      logger.warn('TtsSettingsTab', 'Failed playing reference sample', err);
      setIsPlayingRef(false);
    }
  };

  const handleTranscribeGlobalSample = async () => {
    const audioPath = formData.tts.reference_audio_path || '';
    if (!audioPath.trim()) return;
    setIsTranscribingSample(true);
    try {
      const transcribed = await transcribeReferenceAudioSample(
        audioPath,
        formData.speech,
        formData.translation?.target_language
      );
      if (transcribed) updateSetting('tts', 'reference_text', transcribed);
    } finally {
      setIsTranscribingSample(false);
    }
  };

  const applyTtsPatch = (patch: Partial<AppSettings['tts']>) => {
    if (onUpdateTtsSection) {
      onUpdateTtsSection(patch);
      return;
    }
    for (const [k, v] of Object.entries(patch)) {
      updateSetting('tts', k as keyof AppSettings['tts'], v as never);
    }
  };

  const handleBrowseReferenceAudio = async () => {
    const selected = await open({
      multiple: false,
      filters: [{ name: 'Audio', extensions: ['wav', 'mp3', 'flac', 'ogg', 'm4a'] }],
    });
    if (typeof selected === 'string' && selected.trim()) {
      updateSetting('tts', 'reference_audio_path', selected.trim());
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
                <select
                  value={formData.tts.voice || 'default'}
                  onChange={(e) => updateSetting('tts', 'voice', e.target.value)}
                  className="form-input text-xs flex-1 min-w-0 cursor-pointer"
                >
                  <option value="default">{t('settings.ttsDefaultSystemVoice')}</option>
                  {systemVoices.map((v) => (
                    <option key={v.voiceURI || v.name} value={v.name}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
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
          const p = formData.tts.active_provider || 'web_speech';
          const mappedId =
            p === 'openai'
              ? 'openai_tts'
              : p === 'custom_http'
                ? 'custom_http_tts'
                : p.replace(/^plugin:/, '');
          const cleanTtsId = normalizePluginId(mappedId);
          const ttsDesc = getPluginDescriptor(cleanTtsId);
          const hasSchemaOrModel = ttsDesc.schema.length > 0 || Boolean(ttsDesc.capabilities?.modelRequirement);

          if (cleanTtsId === 'web_speech') {
            return renderActiveEngineCard({
              cleanId: 'web_speech',
              icon: <Volume2 size={14} className="text-[var(--accent)] shrink-0" />,
              statusSummary: {
                sectionTitle: t('settings.ttsWebSpeechTitle'),
                sectionDescription: t('settings.ttsWebSpeechDesc'),
                title: t('settings.engineReadyNoKeysOrModels'),
                tone: 'ready',
              },
            });
          }

          if (hasSchemaOrModel) {
            const needsKey =
              cleanTtsId === 'openai_tts' && !(formData.tts.openai_api_key || formData.llm?.api_key);
            const needsServer = cleanTtsId === 'custom_http_tts' && !formData.tts.custom_endpoint;

            return renderActiveEngineCard({
              cleanId: cleanTtsId,
              icon: <Volume2 size={14} className="text-[var(--accent)] shrink-0" />,
              statusActions:
                needsKey || needsServer ? (
                  <button
                    type="button"
                    onClick={() => updateSetting('tts', 'active_provider', 'web_speech')}
                    className="btn-secondary !py-1.5 !px-3 text-xs"
                  >
                    {t('settings.ttsSwitchToWebSpeechBtn')}
                  </button>
                ) : undefined,
            });
          }

          if (cleanTtsId === 'gemini-tts') {
            const hasGeminiKey = Boolean(
              formData.tts.gemini_api_key?.trim() ||
                (formData.llm?.provider_preset?.toLowerCase().includes('gemini') &&
                  formData.llm?.api_key?.trim())
            );
            return renderActiveEngineCard({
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
                actions: !hasGeminiKey ? (
                  <button
                    type="button"
                    onClick={() => updateSetting('tts', 'active_provider', 'web_speech')}
                    className="btn-secondary !py-1.5 !px-3 text-xs"
                  >
                    {t('settings.ttsSwitchToWebSpeechBtn')}
                  </button>
                ) : undefined,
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
            });
          }

          if (mcStatus.descriptor) {
            const isFishHttpMode =
              mcStatus.descriptor.backend === 'fish-speech' &&
              formData.tts.fish_use_local === false &&
              Boolean(formData.tts.fish_api_url?.trim());
            const isReady = isFishHttpMode || (mcStatus.runtimeInstalled && mcStatus.modelDownloaded);

            let statusTitle = t('settings.runtimeCheckingStatus');
            let statusDesc = t('settings.runtimeModelCenterMissingDesc', {
              runtime: mcStatus.descriptor.runtimeLabel,
              model: mcStatus.modelRef,
            });
            let tone: 'ready' | 'warning' | 'neutral' = 'neutral';

            if (!mcStatus.isLoading) {
              if (isReady) {
                tone = 'ready';
                statusTitle = isFishHttpMode
                  ? t('settings.ttsFishHttpReadyTitle')
                  : t('settings.runtimeModelCenterReadyTitle', {
                      runtime: mcStatus.descriptor.runtimeLabel,
                    });
                statusDesc = isFishHttpMode
                  ? formData.tts.fish_api_url || ''
                  : t('settings.runtimeModelCenterReadyDesc', {
                      runtime: mcStatus.descriptor.runtimeLabel,
                      model: mcStatus.modelRef,
                    });
              } else {
                tone = 'warning';
                statusTitle = !mcStatus.runtimeInstalled
                  ? t('settings.runtimeBinaryMissingTitle', {
                      runtime: mcStatus.descriptor.runtimeLabel,
                    })
                  : t('settings.runtimeWeightsMissingTitle', {
                      model: mcStatus.modelRef,
                    });
              }
            }

            const currentModel = formData.tts.model || '';
            const isDetectedGguf = isAudiocpp && audiocppModels.includes(currentModel);
            const showCustomModelInput =
              !isAudiocpp ||
              audiocppModels.length === 0 ||
              customModelInputVisible ||
              (Boolean(currentModel.trim()) && !isDetectedGguf);

            return renderActiveEngineCard({
              cleanId: mcStatus.descriptor.backend,
              titleName: mcStatus.descriptor.displayName,
              icon: <HardDrive size={14} className="text-[var(--accent)] shrink-0" />,
              openCardId: null,
              statusSummary: {
                sectionTitle: mcStatus.descriptor.displayName,
                sectionDescription: statusDesc,
                title: statusTitle,
                tone,
                actions: (
                  <div className="flex items-center gap-2 flex-wrap">
                    {onOpenModelCenter && (
                      <button
                        type="button"
                        onClick={onOpenModelCenter}
                        className="btn-accent !py-1.5 !px-3 text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <HardDrive size={12} />
                        <span>{t('settings.openModelCenterBtn')}</span>
                      </button>
                    )}
                    {!isReady && !mcStatus.isLoading && (
                      <button
                        type="button"
                        onClick={() => updateSetting('tts', 'active_provider', 'web_speech')}
                        className="btn-secondary !py-1.5 !px-3 text-xs"
                      >
                        {t('settings.ttsSwitchToWebSpeechBtn')}
                      </button>
                    )}
                  </div>
                ),
              },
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

          const targetPlugin = allPluginItems.find(
            (item) =>
              item.id.toLowerCase() === p.toLowerCase() ||
              item.uniqueKey.toLowerCase().includes(p.toLowerCase())
          );

          return renderActiveEngineCard({
            cleanId: cleanTtsId,
            titleName: targetPlugin?.name || cleanTtsId,
            icon: <Volume2 size={14} className="text-[var(--accent)] shrink-0" />,
            openCardId: p,
            statusSummary: {
              sectionTitle: targetPlugin?.name || p,
              sectionDescription: targetPlugin?.description || t('settings.ttsNoExtraConfigDesc'),
              title: t('settings.engineReadyNoExtraConfig'),
              tone: 'neutral',
              icon: <Volume2 size={15} />,
              actions: (
                <button
                  type="button"
                  onClick={() => updateSetting('tts', 'active_provider', 'web_speech')}
                  className="btn-secondary !py-1.5 !px-3 text-xs"
                >
                  {t('settings.ttsSwitchToWebSpeechBtn')}
                </button>
              ),
            },
          });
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
            <div
              className={`p-3 rounded-md border text-xs ${
                ttsFeedback.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-red-500/10 border-red-500/30 text-red-300'
              }`}
            >
              <div className="font-semibold mb-0.5">{ttsFeedback.title}</div>
              <div>{ttsFeedback.message}</div>
              {ttsFeedback.action ? (
                <button
                  type="button"
                  onClick={ttsFeedback.action.onClick}
                  className="btn-secondary !py-1 !px-2 mt-2 text-xs"
                >
                  {ttsFeedback.action.label}
                </button>
              ) : (
                ttsFeedback.type === 'error' &&
                onOpenModelCenter &&
                mcStatus.descriptor && (
                  <button
                    type="button"
                    onClick={onOpenModelCenter}
                    className="btn-secondary !py-1 !px-2 mt-2 text-xs inline-flex items-center gap-1.5"
                  >
                    <HardDrive size={12} />
                    <span>{t('settings.openModelCenterBtn')}</span>
                  </button>
                )
              )}
            </div>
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

      <CollapsibleCard
        title={t('settings.ttsDedicatedPluginsSection')}
        icon={<Puzzle size={15} className="text-[var(--accent)] shrink-0" />}
        isCollapsed={!pluginsOpen}
        onToggleCollapse={() => setPluginsOpen((prev) => !prev)}
        bodyClassName="!p-0"
      >
        <SettingRow
          label="Piper Neural TTS"
          description={t('settings.ttsPluginPiperDesc')}
          badge={
            modelStatuses[`piper_tts:${formData.tts.piper_voice || 'pl_PL-gosia-medium'}`]?.installed ? (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30">
                {t('settings.badgeInstalled')}
              </span>
            ) : (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30">
                {t('settings.badgeRequiresModel')}
              </span>
            )
          }
          control={
            <button
              type="button"
              onClick={() => onNavigateToPluginSettings('piper_tts')}
              className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
              title={t('settings.configurePluginTooltip', { name: 'Piper TTS' })}
            >
              <Settings size={12} />
              <span>{t('settings.configurePluginBtn')}</span>
              <ArrowRight size={11} />
            </button>
          }
        />

        <SettingRow
          label="Pocket TTS"
          description={t('settings.ttsPluginPocketDesc')}
          badge={
            modelStatuses[`pocket_tts:${formData.tts.pocket_tier || '18.2m'}`]?.installed ? (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30">
                {t('settings.badgeInstalled')}
              </span>
            ) : (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30">
                {t('settings.badgeRequiresWeights')}
              </span>
            )
          }
          control={
            <button
              type="button"
              onClick={() => onNavigateToPluginSettings('pocket_tts')}
              className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
              title={t('settings.configurePluginTooltip', { name: 'Pocket TTS' })}
            >
              <Settings size={12} />
              <span>{t('settings.configurePluginBtn')}</span>
              <ArrowRight size={11} />
            </button>
          }
        />

        <SettingRow
          label={t('settings.ttsPluginCustomHttpLabel')}
          description={t('settings.ttsPluginCustomHttpDesc')}
          badge={
            formData.tts.custom_endpoint ? (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30 font-mono max-w-[120px] truncate">
                {formData.tts.custom_endpoint}
              </span>
            ) : (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 font-medium border border-blue-500/30">
                Port 8880
              </span>
            )
          }
          control={
            <button
              type="button"
              onClick={() => onNavigateToPluginSettings('custom_http_tts')}
              className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
              title={t('settings.configurePluginTooltip', { name: 'Kokoro / HTTP TTS' })}
            >
              <Settings size={12} />
              <span>{t('settings.configurePluginBtn')}</span>
              <ArrowRight size={11} />
            </button>
          }
        />

        <SettingRow
          label="OpenAI Cloud TTS"
          description={t('settings.ttsPluginOpenaiDesc')}
          badge={
            formData.tts.openai_api_key || formData.llm?.api_key ? (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30">
                {t('settings.badgeConfigured')}
              </span>
            ) : (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30">
                {t('settings.badgeRequiresApiKey')}
              </span>
            )
          }
          control={
            <button
              type="button"
              onClick={() => onNavigateToPluginSettings('openai_tts')}
              className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
              title={t('settings.configurePluginTooltip', { name: 'OpenAI TTS' })}
            >
              <Settings size={12} />
              <span>{t('settings.configurePluginBtn')}</span>
              <ArrowRight size={11} />
            </button>
          }
        />
      </CollapsibleCard>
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
                <div className="w-full sm:w-80 flex items-stretch gap-1.5">
                  <input
                    type="text"
                    value={formData.tts.reference_audio_path || ''}
                    onChange={(e) => updateSetting('tts', 'reference_audio_path', e.target.value)}
                    placeholder="voices/sample.wav"
                    className="form-input text-xs flex-1 min-w-0 font-mono"
                  />
                  <button
                    type="button"
                    onClick={handleBrowseReferenceAudio}
                    className="btn-secondary !py-0 !px-2.5 text-xs shrink-0"
                    title={t('subtitles.browse')}
                  >
                    <FolderOpen size={13} />
                  </button>
                  <button
                    type="button"
                    disabled={!(formData.tts.reference_audio_path || '').trim()}
                    onClick={handleTogglePlayRef}
                    className={`btn-secondary !py-0 !px-2.5 text-xs shrink-0 disabled:opacity-45 ${
                      isPlayingRef ? 'text-[var(--accent)] border-[var(--accent)]' : ''
                    }`}
                    title={t('settings.ttsPlayReferenceSample')}
                  >
                    {isPlayingRef ? <Square size={12} /> : <Play size={12} />}
                  </button>
                </div>
              }
            />

            <SettingRow
              label={t('settings.ttsReferenceTextLabel')}
              description={t('settings.ttsReferenceTextDesc')}
              control={
                <div className="w-full sm:w-80 flex items-stretch gap-1.5">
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
        <SettingRow
          label={t('settings.runtimeUseGpuLabel')}
          description={t('settings.runtimeUseGpuDesc')}
          control={
            <Switch
              checked={formData.tts.use_gpu ?? true}
              onChange={(checked) => updateSetting('tts', 'use_gpu', checked)}
            />
          }
        />

        {(formData.tts.use_gpu ?? true) && (
          <SettingRow
            label={t('settings.runtimeGpuDeviceLabel')}
            description={t('settings.runtimeGpuDeviceDesc')}
            control={
              <select
                value={
                  formData.tts.gpu_device === null || formData.tts.gpu_device === undefined
                    ? ''
                    : String(formData.tts.gpu_device)
                }
                onChange={(e) =>
                  updateSetting(
                    'tts',
                    'gpu_device',
                    e.target.value === '' ? null : Number(e.target.value)
                  )
                }
                className="form-input text-xs w-full sm:w-72 cursor-pointer"
              >
                <option value="">{t('settings.runtimeGpuAutoOption')}</option>
                {cudaGpus
                  .filter((g) => g.selectable && g.cudaIndex != null)
                  .map((gpu) => (
                    <option key={String(gpu.cudaIndex)} value={String(gpu.cudaIndex)}>
                      GPU #{gpu.cudaIndex}: {gpu.name}
                    </option>
                  ))}
              </select>
            }
          />
        )}

        <SettingRow
          label={t('settings.runtimeAutoReleaseLabel')}
          description={t('settings.runtimeAutoReleaseDesc')}
          control={
            <Switch
              checked={formData.tts.auto_release_models ?? true}
              onChange={(checked) => updateSetting('tts', 'auto_release_models', checked)}
            />
          }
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
              <div className="w-full sm:w-72 grid grid-cols-2 gap-2 items-end">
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
              </div>
            }
          />
        ) : null}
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
          targetLanguage={formData.translation?.target_language}
          onSave={handleSaveEditedProfile}
          onClose={() => setEditingProfile(null)}
        />
      )}
    </div>
  );
};
