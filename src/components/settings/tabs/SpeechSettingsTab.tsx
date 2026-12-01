import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Cpu,
  Download,
  FolderOpen,
  HardDrive,
  Mic,
  Play,
  Puzzle,
  RefreshCw,
  Settings,
  Sliders,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import type { AppSettings, CudaGpuInfo, GgufInspectResult, SoundTheme, TranscribeDeviceInfo } from '../../../types';
import { api } from '../../../api/tauri';
import type { AudioInputDevice, EdgeModelStatus } from '../../../utils/audioRecorder';
import {
  invalidateCustomSoundCueCache,
  playDictationStartCue,
  playDictationStopCue,
} from '../../../utils/speechSoundCues';
import { useTranslation } from '../../../i18n';
import { CollapsibleCard, SettingRow, SettingSection, Switch } from '../../../shared-ui';
import { LanguageSelect } from '../../common/LanguageSelect';
import { SearchableSelect, type SearchableSelectGroup } from '../../common/SearchableSelect';
import { getPluginDescriptor, normalizePluginId } from '../../../utils/pluginSchemas';
import { FORCED_ALIGNER_LANGUAGES } from '../../../utils/dubbingSettings';
import { SettingsSubTabBar } from '../SettingsSubTabBar';
import type { RenderActiveEngineCardArgs } from './TranslationSettingsTab';
import { useModelCenterEngineStatus } from '../useModelCenterEngineStatus';

export type SpeechSettingsSubTab = 'engine' | 'behavior' | 'runtime';

export interface EngineTestFeedback {
  type: 'success' | 'error' | 'info';
  title: string;
  message: string;
  action?: {
    label: string;
    onClick: () => void;
  };
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
}

export interface SpeechSettingsTabProps {
  formData: AppSettings;
  speechSelectGroups: SearchableSelectGroup[];
  audioDevices: AudioInputDevice[];
  isLoadingDevices: boolean;
  onRefreshAudioDevices: () => void;
  edgeModelStatus: EdgeModelStatus | null;
  isCheckingEdgeModel: boolean;
  isInstallingEdgeModel: boolean;
  edgeModelFeedback: string | null;
  onCheckEdgeModel: () => void;
  onInstallEdgeModel: () => void;
  isTestingMic: boolean;
  micVolume: number;
  onToggleMicTest: () => void;
  isTestingStt: boolean;
  sttTestSeconds: number;
  onToggleSttTest: () => void;
  sttFeedback: EngineTestFeedback | null;
  updateSetting: <S extends 'speech', F extends keyof AppSettings[S]>(
    section: S,
    field: F,
    value: AppSettings[S][F]
  ) => void;
  renderActiveEngineCard: (args: RenderActiveEngineCardArgs) => React.ReactNode;
  onNavigateToPluginSettings: (pluginId: string) => void;
  onOpenModelCenter?: () => void;
  activeSubTab?: SpeechSettingsSubTab;
  onSubTabChange?: (subTab: SpeechSettingsSubTab) => void;
}

export const SpeechSettingsTab: React.FC<SpeechSettingsTabProps> = ({
  formData,
  speechSelectGroups,
  audioDevices,
  isLoadingDevices,
  onRefreshAudioDevices,
  edgeModelStatus,
  isCheckingEdgeModel,
  isInstallingEdgeModel,
  edgeModelFeedback,
  onCheckEdgeModel,
  onInstallEdgeModel,
  isTestingMic,
  micVolume,
  onToggleMicTest,
  isTestingStt,
  sttTestSeconds,
  onToggleSttTest,
  sttFeedback,
  updateSetting,
  renderActiveEngineCard,
  onNavigateToPluginSettings,
  onOpenModelCenter,
  activeSubTab: activeSubTabProp,
  onSubTabChange,
}) => {
  const { t } = useTranslation();
  const [cudaGpus, setCudaGpus] = useState<CudaGpuInfo[]>([]);
  const [localAsrDevices, setLocalAsrDevices] = useState<TranscribeDeviceInfo[]>([]);
  const [ggufMeta, setGgufMeta] = useState<GgufInspectResult | null>(null);
  const [preferredLangsDraft, setPreferredLangsDraft] = useState<string | null>(null);
  const [audioVadOpen, setAudioVadOpen] = useState(false);
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [pluginsOpen, setPluginsOpen] = useState(false);
  const [localSubTab, setLocalSubTab] = useState<SpeechSettingsSubTab>('engine');
  const subTab = activeSubTabProp ?? localSubTab;
  const setSubTab = (next: SpeechSettingsSubTab) => {
    if (onSubTabChange) onSubTabChange(next);
    else setLocalSubTab(next);
  };

  const mcStatus = useModelCenterEngineStatus(
    formData.speech.active_provider || '',
    formData.speech.runtime_model
  );

  const preferredLangsValue =
    preferredLangsDraft ?? (formData.speech.preferred_languages || []).join(', ');

  useEffect(() => {
    let active = true;
    void api
      .listCudaGpus()
      .then((gpus) => {
        if (active && Array.isArray(gpus)) setCudaGpus(gpus);
      })
      .catch(() => {});
    void api
      .listLocalAsrDevices()
      .then((devs) => {
        if (active && Array.isArray(devs)) setLocalAsrDevices(devs);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const isTranscribeProvider = mcStatus.descriptor?.runtimeLabel === 'transcribe.cpp';

  const ggufInspectRef =
    (formData.speech.runtime_model || '').trim() ||
    mcStatus.descriptor?.defaultModelRef ||
    undefined;

  useEffect(() => {
    if (!isTranscribeProvider) {
      return;
    }
    let active = true;
    void api
      .inspectLocalGgufModel(ggufInspectRef)
      .then((meta) => {
        if (active) setGgufMeta(meta);
      })
      .catch(() => {
        if (active) setGgufMeta(null);
      });
    return () => {
      active = false;
    };
  }, [isTranscribeProvider, ggufInspectRef]);

  const effectiveGgufMeta = isTranscribeProvider ? ggufMeta : null;

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div>
          <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
            {t('settings.speechTabTitle')}
          </h2>
          <p className="text-xs text-[var(--fg-dim)] mt-1">
            {t('settings.speechTabDesc')}
          </p>
        </div>

        <SettingsSubTabBar<SpeechSettingsSubTab>
          activeId={subTab}
          onChange={setSubTab}
          items={[
            {
              id: 'engine',
              label: t('settings.speechSubTabEngineAndMic'),
              icon: <Mic size={13} />,
            },
            {
              id: 'behavior',
              label: t('settings.speechSubTabDictationAndText'),
              icon: <Sliders size={13} />,
            },
            {
              id: 'runtime',
              label: t('settings.speechSubTabRuntimeAndGpu'),
              icon: <Cpu size={13} />,
            },
          ]}
        />
      </div>

      {subTab === 'engine' && (
        <>
          <SettingSection title={t('settings.speechPrimarySection')}>
        <SettingRow
          label={t('settings.speechActiveEngineLabel')}
          description={t('settings.speechActiveEngineDesc')}
          tooltipText={t('tooltips.speechTranscriptionConfig')}
          control={
            <SearchableSelect
              id="active-speech-provider"
              value={formData.speech.active_provider}
              onChange={(val) => updateSetting('speech', 'active_provider', val)}
              groups={speechSelectGroups}
              placeholder={t('settings.speechSelectPlaceholder')}
              searchPlaceholder={t('settings.speechSearchPlaceholder')}
              className="w-72 sm:w-96"
            />
          }
        />

        <SettingRow
          label={t('settings.speechMicrophoneLabel')}
          description={t('settings.speechMicrophoneDesc')}
          control={
            <div className="flex items-stretch gap-2 w-72 sm:w-96">
              <select
                value={formData.speech.microphone_device_id || 'default'}
                onChange={(e) => updateSetting('speech', 'microphone_device_id', e.target.value)}
                className="form-input text-xs flex-1 min-w-0 cursor-pointer"
              >
                <option value="default">{t('settings.speechDefaultDevice')}</option>
                {audioDevices.map((dev) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={onRefreshAudioDevices}
                className="btn-secondary !py-0 !px-2.5 h-[36px] shrink-0"
                title={t('settings.speechRefreshMicsTooltip')}
              >
                <RefreshCw size={13} className={isLoadingDevices ? 'animate-spin' : ''} />
              </button>
            </div>
          }
        />

        <SettingRow
          label={t('settings.speechMicChannelLabel')}
          description={t('settings.speechMicChannelDesc')}
          control={
            <select
              value={
                formData.speech.microphone_channel === null ||
                formData.speech.microphone_channel === undefined
                  ? ''
                  : String(formData.speech.microphone_channel)
              }
              onChange={(e) =>
                updateSetting(
                  'speech',
                  'microphone_channel',
                  e.target.value === '' ? null : Number(e.target.value)
                )
              }
              className="form-input text-xs w-72 sm:w-96 cursor-pointer"
            >
              <option value="">{t('settings.speechMicChannelAuto')}</option>
              {[0, 1, 2, 3].map((ch) => (
                <option key={ch} value={String(ch)}>
                  {t('settings.speechMicChannelN', { num: ch + 1 })}
                </option>
              ))}
            </select>
          }
        />

        <SettingRow
          label={t('settings.speechLanguageLabel')}
          description={t('settings.speechLanguageDesc')}
          control={
            <LanguageSelect
              value={formData.speech.language || 'auto'}
              onChange={(lang) => updateSetting('speech', 'language', lang)}
              includeAuto={true}
              className="w-72 sm:w-96"
            />
          }
        />

        {(formData.speech.language || 'auto') === 'auto' && (
          <SettingRow
            label={t('settings.speechPreferredLanguagesLabel')}
            description={t('settings.speechPreferredLanguagesDesc')}
            control={
              <input
                type="text"
                value={preferredLangsValue}
                onChange={(e) => {
                  const raw = e.target.value;
                  setPreferredLangsDraft(raw);
                  const parsed = raw
                    .split(/[,\s;]+/)
                    .map((s) => s.trim().toLowerCase())
                    .filter(Boolean);
                  updateSetting('speech', 'preferred_languages', parsed);
                }}
                onBlur={() => setPreferredLangsDraft(null)}
                placeholder={t('settings.speechPreferredLanguagesPlaceholder')}
                className="form-input text-xs w-72 sm:w-96"
              />
            }
          />
        )}

        {/* Contextual Speech-to-Text Status & Configuration Panel */}
        {(() => {
          const p = formData.speech.active_provider;
          const cleanSpeechId = normalizePluginId((p || 'chrome_speech').replace(/^plugin:/, ''), 'speech');
          const isBuiltin =
            cleanSpeechId === 'ChromeSpeech' ||
            cleanSpeechId === 'WebSpeech' ||
            cleanSpeechId === 'chrome_speech' ||
            !p;
          const isEdge = p === 'Edge' || p === 'EdgeSpeech';

          if (isBuiltin) {
            return renderActiveEngineCard({
              cleanId: 'chrome_speech',
              icon: <Mic size={14} className="text-[var(--accent)] shrink-0" />,
              statusSummary: {
                sectionTitle: t('settings.speechChromeTitle'),
                sectionDescription: t('settings.speechChromeDesc'),
                title: t('settings.engineReadyNoKeysOrModels'),
                tone: 'ready',
              },
            });
          }

          if (isEdge) {
            return renderActiveEngineCard({
              cleanId: 'Edge',
              icon: <Cpu size={14} className="text-[var(--accent)] shrink-0" />,
              openCardId: null,
              statusSummary: {
                sectionTitle: t('settings.speechEdgeTitle', { lang: formData.speech.language || 'en-US' }),
                sectionDescription: t('settings.speechEdgeDesc'),
                title:
                  edgeModelStatus === 'available'
                    ? t('settings.speechEdgeInstalled')
                    : edgeModelStatus === 'downloadable'
                      ? t('settings.speechEdgeDownloadable')
                      : t('settings.speechEdgeCheckPrompt'),
                tone:
                  edgeModelStatus === 'available'
                    ? 'ready'
                    : edgeModelStatus === 'downloadable'
                      ? 'warning'
                      : 'neutral',
                icon:
                  edgeModelStatus === 'available' || edgeModelStatus === 'downloadable' ? undefined : (
                    <Cpu size={15} />
                  ),
                actions: (
                  <>
                    <button
                      type="button"
                      onClick={onCheckEdgeModel}
                      disabled={isCheckingEdgeModel}
                      className="btn-secondary !py-2 !px-3.5 text-xs"
                    >
                      {isCheckingEdgeModel ? t('settings.speechEdgeChecking') : t('settings.speechEdgeCheckBtn')}
                    </button>
                    {edgeModelStatus === 'downloadable' && (
                      <button
                        type="button"
                        onClick={onInstallEdgeModel}
                        disabled={isInstallingEdgeModel}
                        className="px-4 py-2 rounded-md text-xs font-medium bg-[var(--accent)] hover:brightness-110 text-white shadow-2xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Download size={14} />
                        <span>
                          {isInstallingEdgeModel
                            ? t('settings.speechEdgeInstalling')
                            : t('settings.speechEdgeDownloadBtn')}
                        </span>
                      </button>
                    )}
                  </>
                ),
              },
            });
          }

          const speechDesc = getPluginDescriptor(cleanSpeechId);
          const hasConfig = speechDesc.schema.length > 0 || Boolean(speechDesc.capabilities?.modelRequirement);

          if (hasConfig) {
            const needsKeyOrUrl =
              (cleanSpeechId === 'openai_whisper' && !(formData.speech.openai_api_key || formData.llm?.api_key)) ||
              (cleanSpeechId === 'groq_whisper' && !formData.speech.groq_api_key) ||
              (cleanSpeechId === 'custom_whisper' && !formData.speech.custom_endpoint);

            return renderActiveEngineCard({
              cleanId: cleanSpeechId,
              icon: <Mic size={14} className="text-[var(--accent)] shrink-0" />,
              statusActions: needsKeyOrUrl ? (
                <button
                  type="button"
                  onClick={() => updateSetting('speech', 'active_provider', 'ChromeSpeech')}
                  className="btn-secondary !py-1.5 !px-3 text-xs"
                >
                  {t('settings.speechSwitchToChromeBtn')}
                </button>
              ) : undefined,
            });
          }

          if (mcStatus.descriptor) {
            const isReady = mcStatus.runtimeInstalled && mcStatus.modelDownloaded;
            let statusTitle = t('settings.runtimeCheckingStatus');
            let statusDesc = t('settings.runtimeModelCenterMissingDesc', {
              runtime: mcStatus.descriptor.runtimeLabel,
              model: mcStatus.modelRef,
            });
            let tone: 'ready' | 'warning' | 'neutral' = 'neutral';

            if (!mcStatus.isLoading) {
              if (isReady) {
                tone = 'ready';
                statusTitle = t('settings.runtimeModelCenterReadyTitle', {
                  runtime: mcStatus.descriptor.runtimeLabel,
                });
                statusDesc = t('settings.runtimeModelCenterReadyDesc', {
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
                        onClick={() => updateSetting('speech', 'active_provider', 'ChromeSpeech')}
                        className="btn-secondary !py-1.5 !px-3 text-xs"
                      >
                        {t('settings.speechSwitchToChromeBtn')}
                      </button>
                    )}
                  </div>
                ),
              },
            });
          }

          return renderActiveEngineCard({
            cleanId: cleanSpeechId,
            titleName: p,
            icon: <Mic size={14} className="text-[var(--accent)] shrink-0" />,
            openCardId: p,
            statusSummary: {
              sectionTitle: p,
              sectionDescription: t('settings.speechNoExtraConfigDesc'),
              title: t('settings.engineReadyNoExtraConfig'),
              tone: 'neutral',
              icon: <Mic size={15} />,
            },
          });
        })()}
      </SettingSection>

      <SettingSection title={t('settings.speechDiagnosticsSection')}>
        <SettingRow
          label={t('settings.speechMicLevelLabel')}
          description={t('settings.speechMicLevelDesc')}
          control={
            <div className="flex items-center gap-3">
              {isTestingMic && (
                <div className="w-28 bg-[var(--bg)] h-3 rounded-full overflow-hidden border border-[var(--border)]">
                  <div
                    className="bg-emerald-500 h-full transition-all duration-75"
                    style={{ width: `${Math.min(100, micVolume)}%` }}
                  />
                </div>
              )}
              <button
                type="button"
                onClick={onToggleMicTest}
                className={`btn-secondary text-xs !py-1.5 !px-3 flex items-center gap-1.5 ${
                  isTestingMic ? 'border-amber-400 text-amber-400' : ''
                }`}
              >
                <Volume2 size={13} />
                <span>{isTestingMic ? t('settings.speechStopMicTest') : t('settings.speechStartMicTest')}</span>
              </button>
            </div>
          }
        />

        <SettingRow
          label={t('settings.speechSampleTestLabel')}
          description={t('settings.speechSampleTestDesc')}
          control={
            <button
              type="button"
              onClick={onToggleSttTest}
              className={`btn-secondary text-xs !py-1.5 !px-3 flex items-center gap-1.5 ${
                isTestingStt ? 'border-red-400 text-red-400 animate-pulse' : ''
              }`}
            >
              {isTestingStt ? <Square size={13} /> : <Play size={13} />}
              <span>
                {isTestingStt
                  ? t('settings.speechRecordingStop', { seconds: sttTestSeconds })
                  : t('settings.speechRecordAndTest')}
              </span>
            </button>
          }
        />

        {sttFeedback && (
          <div
            className={`p-3 rounded-md border text-xs mt-2 ${
              sttFeedback.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <div className="font-semibold mb-0.5">{sttFeedback.title}</div>
            <div>{sttFeedback.message}</div>
            {sttFeedback.action && (
              <button
                type="button"
                onClick={sttFeedback.action.onClick}
                className="btn-secondary !py-1 !px-2 mt-2 text-xs"
              >
                {sttFeedback.action.label}
              </button>
            )}
          </div>
        )}
      </SettingSection>

      <CollapsibleCard
        title={t('settings.speechDedicatedPluginsSection')}
        icon={<Puzzle size={15} className="text-[var(--accent)] shrink-0" />}
        isCollapsed={!pluginsOpen}
        onToggleCollapse={() => setPluginsOpen((prev) => !prev)}
        bodyClassName="!p-0"
      >
        <SettingRow
          label="OpenAI Whisper Cloud"
          description={t('settings.speechPluginOpenaiDesc')}
          badge={
            formData.speech.openai_api_key || formData.llm?.api_key ? (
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
              onClick={() => onNavigateToPluginSettings('openai_whisper')}
              className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
              title={t('settings.configurePluginTooltip', { name: 'OpenAI Whisper' })}
            >
              <Settings size={12} />
              <span>{t('settings.configurePluginBtn')}</span>
              <ArrowRight size={11} />
            </button>
          }
        />

        <SettingRow
          label="Groq Whisper Cloud"
          description={t('settings.speechPluginGroqDesc')}
          badge={
            formData.speech.groq_api_key ? (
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
              onClick={() => onNavigateToPluginSettings('groq_whisper')}
              className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
              title={t('settings.configurePluginTooltip', { name: 'Groq Whisper' })}
            >
              <Settings size={12} />
              <span>{t('settings.configurePluginBtn')}</span>
              <ArrowRight size={11} />
            </button>
          }
        />

        <SettingRow
          label={t('settings.speechPluginCustomLabel')}
          description={t('settings.speechPluginCustomDesc')}
          badge={
            formData.speech.custom_endpoint ? (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30 font-mono max-w-[120px] truncate">
                {t('settings.badgeConfigured')}
              </span>
            ) : (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30">
                {t('settings.badgeRequiresServer')}
              </span>
            )
          }
          control={
            <button
              type="button"
              onClick={() => onNavigateToPluginSettings('custom_whisper')}
              className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
              title={t('settings.configurePluginTooltip', { name: 'Custom Whisper' })}
            >
              <Settings size={12} />
              <span>{t('settings.configurePluginBtn')}</span>
              <ArrowRight size={11} />
            </button>
          }
        />

        <div className="px-4 py-3 border-t border-[var(--border)]/35 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <label className="text-xs font-medium text-[var(--fg-dim)]">
              {t('settings.speechEdgeTitle', { lang: formData.speech.language || 'en-US' })}
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onCheckEdgeModel}
                disabled={isCheckingEdgeModel}
                className="btn-secondary !py-1 !px-2.5 text-xs"
              >
                {isCheckingEdgeModel ? t('settings.speechEdgeChecking') : t('settings.speechEdgeCheckBtn')}
              </button>
              {edgeModelStatus === 'downloadable' && (
                <button
                  type="button"
                  onClick={onInstallEdgeModel}
                  disabled={isInstallingEdgeModel}
                  className="btn-primary !py-1 !px-2.5 text-xs"
                >
                  {isInstallingEdgeModel ? t('settings.speechEdgeInstalling') : t('settings.speechEdgeDownloadBtn')}
                </button>
              )}
            </div>
          </div>
          {edgeModelFeedback && (
            <div className="text-[11px] text-[var(--fg-dim)] p-2 rounded bg-[var(--bg)] border border-[var(--border)] mt-1">
              {edgeModelFeedback}
            </div>
          )}
        </div>
      </CollapsibleCard>
      </>
      )}

      {subTab === 'behavior' && (
        <>
          <SettingSection title={t('settings.speechDictationBehaviorSection')}>
        <SettingRow
          label={t('settings.speechTriggerModeLabel')}
          description={t('settings.speechTriggerModeDesc')}
          control={
            <select
              value={formData.speech.speech_trigger_mode || 'push_to_talk'}
              onChange={(e) => updateSetting('speech', 'speech_trigger_mode', e.target.value)}
              className="form-input text-xs w-full sm:w-72 cursor-pointer"
            >
              <option value="push_to_talk">{t('settings.speechModePushToTalk')}</option>
              <option value="hold_or_toggle">{t('settings.speechModeHoldOrToggle')}</option>
              <option value="toggle">{t('settings.speechModeToggle')}</option>
              <option value="vad">{t('settings.speechModeVad')}</option>
            </select>
          }
        />

        {(formData.speech.speech_trigger_mode || 'push_to_talk') === 'hold_or_toggle' && (
          <SettingRow
            label={t('settings.speechHoldThresholdLabel')}
            description={t('settings.speechHoldThresholdDesc')}
            control={
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={150}
                  max={1000}
                  step={50}
                  value={formData.speech.hold_threshold_ms ?? 350}
                  onChange={(e) =>
                    updateSetting('speech', 'hold_threshold_ms', Number(e.target.value))
                  }
                  className="w-28 accent-[var(--accent)]"
                />
                <span className="font-mono text-xs text-[var(--fg)] w-12 text-right">
                  {formData.speech.hold_threshold_ms ?? 350} ms
                </span>
              </div>
            }
          />
        )}

        <SettingRow
          label={t('settings.speechPasteMethodLabel')}
          description={t('settings.speechPasteMethodDesc')}
          control={
            <select
              value={formData.speech.paste_method || 'ctrl_v'}
              onChange={(e) => updateSetting('speech', 'paste_method', e.target.value)}
              className="form-input text-xs w-full sm:w-72 cursor-pointer"
            >
              <option value="ctrl_v">Ctrl+V ({t('settings.speechPasteClipboard')})</option>
              <option value="ctrl_shift_v">Ctrl+Shift+V ({t('settings.speechPasteTerminal')})</option>
              <option value="shift_insert">Shift+Insert</option>
              <option value="direct">{t('settings.speechPasteDirect')}</option>
              <option value="clipboard_only">{t('settings.speechPasteClipboardOnly')}</option>
            </select>
          }
        />

        {formData.speech.paste_method !== 'clipboard_only' && (
          <SettingRow
            label={t('settings.speechAutoSubmitLabel')}
            description={t('settings.speechAutoSubmitDesc')}
            control={
              <Switch
                checked={Boolean(formData.speech.auto_submit_after_paste)}
                onChange={(val) => updateSetting('speech', 'auto_submit_after_paste', val)}
              />
            }
          />
        )}

        {formData.speech.paste_method !== 'direct' &&
          formData.speech.paste_method !== 'clipboard_only' && (
            <SettingRow
              label={t('settings.speechRestoreClipboardLabel')}
              description={t('settings.speechRestoreClipboardDesc')}
              control={
                <Switch
                  checked={formData.speech.restore_clipboard_after_paste ?? true}
                  onChange={(val) => updateSetting('speech', 'restore_clipboard_after_paste', val)}
                />
              }
            />
          )}

        <SettingRow
          label={t('settings.speechDictationOverlayLabel')}
          description={t('settings.speechDictationOverlayDesc')}
          control={
            <div className="flex items-center gap-2.5">
              {(formData.speech.dictation_overlay_enabled ?? true) && (
                <select
                  value={formData.speech.dictation_overlay_position || 'bottom'}
                  onChange={(e) =>
                    updateSetting('speech', 'dictation_overlay_position', e.target.value)
                  }
                  className="form-input text-xs w-36 cursor-pointer"
                >
                  <option value="bottom">{t('settings.speechOverlayBottom')}</option>
                  <option value="top">{t('settings.speechOverlayTop')}</option>
                </select>
              )}
              <Switch
                checked={formData.speech.dictation_overlay_enabled ?? true}
                onChange={(val) => updateSetting('speech', 'dictation_overlay_enabled', val)}
              />
            </div>
          }
        />

        <SettingRow
          label={t('settings.speechCancelEscapeLabel')}
          description={t('settings.speechCancelEscapeDesc')}
          control={
            <Switch
              checked={formData.speech.cancel_dictation_on_escape ?? true}
              onChange={(val) => updateSetting('speech', 'cancel_dictation_on_escape', val)}
            />
          }
        />
      </SettingSection>

      {/* Audio Capture, VAD & Sound Cues (Collapsible) */}
      <CollapsibleCard
        title={t('settings.speechAudioVadSoundsSection')}
        icon={<Sliders size={15} className="text-[var(--accent)] shrink-0" />}
        badge={
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--control-bg)] text-[var(--fg-dim)] border border-[var(--border)] font-mono">
            {(formData.speech.native_capture_enabled ?? true) ? 'WASAPI' : 'Web'} · VAD{' '}
            {(formData.speech.vad_backend || 'auto').toUpperCase()}
          </span>
        }
        isCollapsed={!audioVadOpen}
        onToggleCollapse={() => setAudioVadOpen((prev) => !prev)}
        bodyClassName="!p-0"
      >
        <SettingRow
          label={t('settings.speechNativeCaptureLabel')}
          description={t('settings.speechNativeCaptureDesc')}
          control={
            <Switch
              checked={formData.speech.native_capture_enabled ?? true}
              onChange={(val) => updateSetting('speech', 'native_capture_enabled', val)}
            />
          }
        />

        {(formData.speech.native_capture_enabled ?? true) && (
          <>
            <SettingRow
              label={t('settings.speechAlwaysOnMicLabel')}
              description={t('settings.speechAlwaysOnMicDesc')}
              control={
                <Switch
                  checked={Boolean(formData.speech.always_on_microphone)}
                  onChange={(val) => updateSetting('speech', 'always_on_microphone', val)}
                />
              }
            />

            {!formData.speech.always_on_microphone && (
              <SettingRow
                label={t('settings.speechLazyStreamCloseLabel')}
                description={t('settings.speechLazyStreamCloseDesc')}
                control={
                  <Switch
                    checked={formData.speech.lazy_stream_close ?? true}
                    onChange={(val) => updateSetting('speech', 'lazy_stream_close', val)}
                  />
                }
              />
            )}
          </>
        )}

        <SettingRow
          label={t('settings.speechVadBackendLabel')}
          description={t('settings.speechVadBackendDesc')}
          control={
            <select
              value={formData.speech.vad_backend || 'auto'}
              onChange={(e) => updateSetting('speech', 'vad_backend', e.target.value)}
              className="form-input text-xs w-full sm:w-72 cursor-pointer"
            >
              <option value="auto">{t('settings.speechVadAuto')}</option>
              <option value="silero">Silero VAD v6.2 (GGUF)</option>
              <option value="earshot">Earshot VAD (Pure Rust)</option>
            </select>
          }
        />

        <SettingRow
          label={t('settings.speechMuteWhileRecordingLabel')}
          description={t('settings.speechMuteWhileRecordingDesc')}
          control={
            <Switch
              checked={Boolean(formData.speech.mute_while_recording)}
              onChange={(val) => updateSetting('speech', 'mute_while_recording', val)}
            />
          }
        />

        <SettingRow
          label={t('settings.speechSoundThemeLabel')}
          description={t('settings.speechSoundThemeDesc')}
          control={
            <div className="flex items-stretch gap-1.5">
              <select
                value={formData.speech.sound_theme || 'builtin'}
                onChange={(e) =>
                  updateSetting('speech', 'sound_theme', e.target.value as SoundTheme)
                }
                className="form-input text-xs w-36 cursor-pointer"
              >
                <option value="builtin">{t('settings.speechSoundThemeBuiltin')}</option>
                <option value="soft">{t('settings.speechSoundThemeSoft')}</option>
                <option value="mechanical">{t('settings.speechSoundThemeMechanical')}</option>
                <option value="custom">{t('settings.speechSoundThemeCustom')}</option>
              </select>
              <button
                type="button"
                onClick={() => void playDictationStartCue(formData)}
                className="btn-secondary text-xs !py-0 !px-2.5 flex items-center gap-1"
                title={t('settings.audioCueDictationStart')}
              >
                <Play size={11} />
                <span>{t('settings.speechTestSoundStart')}</span>
              </button>
              <button
                type="button"
                onClick={() => void playDictationStopCue(formData)}
                className="btn-secondary text-xs !py-0 !px-2.5 flex items-center gap-1"
                title={t('settings.audioCueDictationStop')}
              >
                <Square size={11} />
                <span>{t('settings.speechTestSoundStop')}</span>
              </button>
            </div>
          }
        />

        {(formData.speech.sound_theme || 'builtin') === 'custom' && (
          <>
            <SettingRow
              label={t('settings.speechSoundCustomStartLabel')}
              description={t('settings.speechSoundCustomStartDesc')}
              control={
                <div className="flex items-stretch gap-1.5 w-full sm:w-72">
                  <input
                    type="text"
                    value={formData.speech.sound_custom_start_path || ''}
                    onChange={(e) => {
                      invalidateCustomSoundCueCache(formData.speech.sound_custom_start_path);
                      updateSetting('speech', 'sound_custom_start_path', e.target.value);
                    }}
                    placeholder="C:\\sounds\\start.wav"
                    className="form-input flex-1 min-w-0 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const { open } = await import('@tauri-apps/plugin-dialog');
                        const selected = await open({
                          multiple: false,
                          filters: [{ name: 'Audio', extensions: ['wav', 'mp3', 'ogg', 'flac', 'm4a'] }],
                        });
                        if (typeof selected === 'string' && selected.trim()) {
                          invalidateCustomSoundCueCache(formData.speech.sound_custom_start_path);
                          updateSetting('speech', 'sound_custom_start_path', selected);
                        }
                      } catch {
                        // Ignore in browser preview
                      }
                    }}
                    className="btn-secondary text-xs !py-0 !px-2.5 flex items-center gap-1 shrink-0"
                    title={t('settings.speechSoundCustomBrowse')}
                  >
                    <FolderOpen size={12} />
                  </button>
                </div>
              }
            />

            <SettingRow
              label={t('settings.speechSoundCustomStopLabel')}
              description={t('settings.speechSoundCustomStopDesc')}
              control={
                <div className="flex items-stretch gap-1.5 w-full sm:w-72">
                  <input
                    type="text"
                    value={formData.speech.sound_custom_stop_path || ''}
                    onChange={(e) => {
                      invalidateCustomSoundCueCache(formData.speech.sound_custom_stop_path);
                      updateSetting('speech', 'sound_custom_stop_path', e.target.value);
                    }}
                    placeholder="C:\\sounds\\stop.wav"
                    className="form-input flex-1 min-w-0 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const { open } = await import('@tauri-apps/plugin-dialog');
                        const selected = await open({
                          multiple: false,
                          filters: [{ name: 'Audio', extensions: ['wav', 'mp3', 'ogg', 'flac', 'm4a'] }],
                        });
                        if (typeof selected === 'string' && selected.trim()) {
                          invalidateCustomSoundCueCache(formData.speech.sound_custom_stop_path);
                          updateSetting('speech', 'sound_custom_stop_path', selected);
                        }
                      } catch {
                        // Ignore in browser preview
                      }
                    }}
                    className="btn-secondary text-xs !py-0 !px-2.5 flex items-center gap-1 shrink-0"
                    title={t('settings.speechSoundCustomBrowse')}
                  >
                    <FolderOpen size={12} />
                  </button>
                </div>
              }
            />
          </>
        )}
      </CollapsibleCard>

      {/* Text Cleanup & Post-Processing (Collapsible) */}
      <CollapsibleCard
        title={t('settings.speechTextCleanupSection')}
        icon={<Sparkles size={15} className="text-[var(--accent)] shrink-0" />}
        badge={
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--control-bg)] text-[var(--fg-dim)] border border-[var(--border)] font-medium">
            {formData.speech.llm_post_process_enabled
              ? 'LLM'
              : (formData.speech.custom_words || []).length > 0
                ? `${(formData.speech.custom_words || []).length}`
                : 'Auto'}
          </span>
        }
        isCollapsed={!cleanupOpen}
        onToggleCollapse={() => setCleanupOpen((prev) => !prev)}
        bodyClassName="!p-0"
      >
        <SettingRow
          label={t('settings.speechRemoveFillersLabel')}
          description={t('settings.speechRemoveFillersDesc')}
          control={
            <Switch
              checked={formData.speech.filler_word_removal_enabled ?? true}
              onChange={(val) => updateSetting('speech', 'filler_word_removal_enabled', val)}
            />
          }
        />

        <SettingRow
          label={t('settings.speechCollapseStuttersLabel')}
          description={t('settings.speechCollapseStuttersDesc')}
          control={
            <Switch
              checked={formData.speech.collapse_stutters_enabled ?? true}
              onChange={(val) => updateSetting('speech', 'collapse_stutters_enabled', val)}
            />
          }
        />

        <SettingRow
          label={t('settings.speechCustomWordsLabel')}
          description={t('settings.speechCustomWordsDesc')}
          control={
            <div className="flex flex-col gap-1.5 w-full sm:w-72">
              <input
                type="text"
                value={(formData.speech.custom_words || []).join(', ')}
                onChange={(e) => {
                  const list = e.target.value
                    .split(/[,\n]/)
                    .map((s) => s.trim())
                    .filter(Boolean);
                  updateSetting('speech', 'custom_words', list);
                }}
                placeholder="Visiglot, Tauri, GGUF, Kurogane..."
                className="form-input text-xs w-full"
              />
              <div className="flex items-center justify-between text-[11px] text-[var(--fg-dim)]">
                <span>{t('settings.speechWordThresholdLabel')}</span>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={0.05}
                    max={0.45}
                    step={0.01}
                    value={formData.speech.word_correction_threshold ?? 0.18}
                    onChange={(e) =>
                      updateSetting(
                        'speech',
                        'word_correction_threshold',
                        Number(e.target.value)
                      )
                    }
                    className="w-24 accent-[var(--accent)]"
                  />
                  <span className="font-mono w-10 text-right">
                    {(formData.speech.word_correction_threshold ?? 0.18).toFixed(2)}
                  </span>
                </div>
              </div>
            </div>
          }
        />

        <SettingRow
          label={t('settings.speechLlmPostProcessLabel')}
          description={t('settings.speechLlmPostProcessDesc')}
          control={
            <Switch
              checked={Boolean(formData.speech.llm_post_process_enabled)}
              onChange={(val) => updateSetting('speech', 'llm_post_process_enabled', val)}
            />
          }
        />

        {formData.speech.llm_post_process_enabled && (
          <SettingRow
            label={t('settings.speechLlmPostProcessPromptLabel')}
            description={t('settings.speechLlmPostProcessPromptDesc')}
            control={
              <textarea
                rows={2}
                value={formData.speech.llm_post_process_prompt || ''}
                onChange={(e) => updateSetting('speech', 'llm_post_process_prompt', e.target.value)}
                placeholder={t('settings.speechLlmPostProcessPromptPlaceholder')}
                className="form-input text-xs w-full sm:w-72 resize-y"
              />
            }
          />
        )}

        <SettingRow
          label={t('settings.speechChineseScriptModeLabel')}
          description={t('settings.speechChineseScriptModeDesc')}
          control={
            <select
              value={formData.speech.chinese_script_mode || 'auto'}
              onChange={(e) =>
                updateSetting(
                  'speech',
                  'chinese_script_mode',
                  e.target.value as AppSettings['speech']['chinese_script_mode']
                )
              }
              className="form-input text-xs w-full sm:w-72 cursor-pointer"
            >
              <option value="auto">{t('settings.speechChineseScriptAuto')}</option>
              <option value="simplified">{t('settings.speechChineseScriptSimplified')}</option>
              <option value="traditional">{t('settings.speechChineseScriptTraditional')}</option>
            </select>
          }
        />
      </CollapsibleCard>

      <SettingSection title={t('settings.speechRecordingHistorySection')}>
        <SettingRow
          label={t('settings.speechSaveRecordingsHistoryLabel')}
          description={t('settings.speechSaveRecordingsHistoryDesc')}
          control={
            <Switch
              checked={formData.speech.save_recordings_history ?? true}
              onChange={(val) => updateSetting('speech', 'save_recordings_history', val)}
            />
          }
        />

        {(formData.speech.save_recordings_history ?? true) && (
          <SettingRow
            label={t('settings.speechRecordingRetentionLabel')}
            description={t('settings.speechRecordingRetentionDesc')}
            control={
              <select
                value={formData.speech.recording_retention || '30d'}
                onChange={(e) =>
                  updateSetting(
                    'speech',
                    'recording_retention',
                    e.target.value as AppSettings['speech']['recording_retention']
                  )
                }
                className="form-input text-xs w-full sm:w-72 cursor-pointer"
              >
                <option value="3d">{t('settings.speechRetention3d')}</option>
                <option value="14d">{t('settings.speechRetention14d')}</option>
                <option value="30d">{t('settings.speechRetention30d')}</option>
                <option value="max_20">{t('settings.speechRetentionMax20')}</option>
                <option value="never">{t('settings.speechRetentionNever')}</option>
              </select>
            }
          />
        )}
      </SettingSection>
        </>
      )}

      {subTab === 'runtime' && (
        <SettingSection
          title={t('settings.speechRuntimeTitleShort')}
          description={t('settings.speechRuntimeSectionDesc')}
        >
        <SettingRow
          label={t('settings.speechRuntimeModelLabel')}
          description={t('settings.speechRuntimeModelDesc')}
          control={
            <div className="flex items-stretch gap-1.5 w-full sm:w-72">
              <input
                type="text"
                value={formData.speech.runtime_model || ''}
                onChange={(e) => updateSetting('speech', 'runtime_model', e.target.value)}
                placeholder="base / Qwen/Qwen3-ASR-0.6B"
                className="form-input text-xs flex-1 min-w-0"
              />
              {onOpenModelCenter && (
                <button
                  type="button"
                  onClick={onOpenModelCenter}
                  className="btn-secondary inline-flex items-center gap-1.5 text-xs !px-2.5 !py-0 shrink-0"
                >
                  <HardDrive size={12} />
                  {t('nav.settingsTabs.models')}
                </button>
              )}
            </div>
          }
        />

        <SettingRow
          label={t('settings.runtimeUseGpuLabel')}
          description={t('settings.runtimeUseGpuDesc')}
          control={
            <Switch
              checked={formData.speech.use_gpu ?? true}
              onChange={(checked) => updateSetting('speech', 'use_gpu', checked)}
            />
          }
        />

        {(formData.speech.use_gpu ?? true) && (
          <SettingRow
            label={t('settings.runtimeGpuDeviceLabel')}
            description={t('settings.runtimeGpuDeviceDesc')}
            control={
              <select
                value={formData.speech.gpu_device === null || formData.speech.gpu_device === undefined ? '' : String(formData.speech.gpu_device)}
                onChange={(e) =>
                  updateSetting(
                    'speech',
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

        {(localAsrDevices.length > 0 || effectiveGgufMeta) && (
          <SettingRow
            label={t('settings.speechLocalAsrDeviceIndexLabel')}
            description={t('settings.speechLocalAsrDeviceIndexDesc')}
            badge={
              effectiveGgufMeta?.architecture ? (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] border border-[var(--border)] font-mono">
                  {t('settings.speechGgufMetaLabel', { arch: effectiveGgufMeta.architecture })}
                  {effectiveGgufMeta.supports_streaming ? ' • stream' : ''}
                  {effectiveGgufMeta.supports_vocabulary ? ' • vocab' : ''}
                </span>
              ) : undefined
            }
            control={
              <select
                value={
                  formData.speech.local_asr_device_index === null ||
                  formData.speech.local_asr_device_index === undefined
                    ? ''
                    : String(formData.speech.local_asr_device_index)
                }
                onChange={(e) =>
                  updateSetting(
                    'speech',
                    'local_asr_device_index',
                    e.target.value === '' ? null : Number(e.target.value)
                  )
                }
                className="form-input text-xs w-full sm:w-72 cursor-pointer"
              >
                <option value="">{t('settings.speechLocalAsrDeviceIndexAuto')}</option>
                {localAsrDevices.map((dev) => (
                  <option key={dev.index} value={String(dev.index)}>
                    #{dev.index}: {dev.name}
                    {dev.memory_total_mb > 0 ? ` (${Math.round(dev.memory_total_mb / 1024)} GB)` : ''}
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
              checked={formData.speech.auto_release_models ?? true}
              onChange={(checked) => updateSetting('speech', 'auto_release_models', checked)}
            />
          }
        />

        <SettingRow
          label={t('settings.speechModelUnloadTimeoutLabel')}
          description={t('settings.speechModelUnloadTimeoutDesc')}
          control={
            <select
              value={String(formData.speech.model_unload_timeout_secs ?? 300)}
              onChange={(e) =>
                updateSetting('speech', 'model_unload_timeout_secs', Number(e.target.value))
              }
              className="form-input text-xs w-full sm:w-72 cursor-pointer"
            >
              <option value="15">{t('settings.speechUnloadImmediately')}</option>
              <option value="120">2 min</option>
              <option value="300">5 min</option>
              <option value="600">10 min</option>
              <option value="0">{t('settings.speechUnloadNever')}</option>
            </select>
          }
        />

        <SettingRow
          label={t('settings.speechAlignerBackendLabel')}
          description={t('settings.speechAlignerBackendDesc')}
          control={
            <select
              value={formData.speech.aligner_backend || 'qwen3-forced-aligner'}
              onChange={(e) => updateSetting('speech', 'aligner_backend', e.target.value)}
              className="form-input text-xs w-full sm:w-72 cursor-pointer"
            >
              <option value="qwen3-forced-aligner">Qwen3-ForcedAligner 0.6B</option>
              <option value="crisperwhisper">CrisperWhisper Align</option>
            </select>
          }
        />

        <SettingRow
          label={t('settings.speechAlignerLanguageLabel')}
          description={t('settings.speechAlignerLanguageDesc')}
          control={
            <>
              <input
                type="text"
                list="forced-aligner-languages"
                value={formData.speech.forced_aligner_language || ''}
                onChange={(e) => updateSetting('speech', 'forced_aligner_language', e.target.value)}
                placeholder="auto / English / Polish / Chinese"
                className="form-input text-xs w-full sm:w-72"
              />
              <datalist id="forced-aligner-languages">
                {FORCED_ALIGNER_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang} />
                ))}
              </datalist>
            </>
          }
        />

        <SettingRow
          label={t('settings.speechCrisperModeLabel')}
          description={t('settings.speechCrisperModeDesc')}
          control={
            <select
              value={formData.speech.crisper_whisper_mode || 'verbatim'}
              onChange={(e) => updateSetting('speech', 'crisper_whisper_mode', e.target.value)}
              className="form-input text-xs w-full sm:w-72 cursor-pointer"
            >
              <option value="verbatim">Verbatim (CrisperWhisper)</option>
              <option value="clean">Clean (punctuation/no disfluencies)</option>
            </select>
          }
        />

        <SettingRow
          label={t('settings.speechWhisperComputeTypeLabel')}
          description={t('settings.speechWhisperComputeTypeDesc')}
          control={
            <select
              value={formData.speech.whisper_compute_type || 'auto'}
              onChange={(e) => updateSetting('speech', 'whisper_compute_type', e.target.value)}
              className="form-input text-xs w-full sm:w-72 cursor-pointer"
            >
              <option value="auto">auto</option>
              <option value="float16">float16</option>
              <option value="int8_float16">int8_float16</option>
              <option value="int8">int8</option>
              <option value="float32">float32</option>
            </select>
          }
        />

        <SettingRow
          label={t('settings.speechWhisperVadLabel')}
          description={t('settings.speechWhisperVadDesc')}
          control={
            <Switch
              checked={formData.speech.whisper_vad_filter ?? true}
              onChange={(checked) => updateSetting('speech', 'whisper_vad_filter', checked)}
            />
          }
        />

        <SettingRow
          label={t('settings.speechNeighborMatchingLabel')}
          description={t('settings.speechNeighborMatchingDesc')}
          control={
            <Switch
              checked={formData.speech.whisper_neighbor_matching ?? true}
              onChange={(checked) => updateSetting('speech', 'whisper_neighbor_matching', checked)}
            />
          }
        />

        <SettingRow
          label={t('settings.speechInitialPromptLabel')}
          description={t('settings.speechInitialPromptDesc')}
          control={
            <input
              type="text"
              value={formData.speech.whisper_initial_prompt || ''}
              onChange={(e) => updateSetting('speech', 'whisper_initial_prompt', e.target.value)}
              placeholder={t('settings.speechInitialPromptPlaceholder')}
              className="form-input text-xs w-full sm:w-72"
            />
          }
        />
      </SettingSection>
      )}
    </div>
  );
};
