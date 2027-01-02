import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  Cpu,
  Download,
  HardDrive,
  Mic,
  Play,
  RefreshCw,
  Sliders,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import type {
  AppSettings,
  GgufInspectResult,
  KeyboardDiagnosticReport,
  SoundTheme,
  TranscribeDeviceInfo,
} from '../../../types';
import { api } from '../../../api/tauri';
import type { AudioInputDevice, EdgeModelStatus } from '../../../utils/audioRecorder';
import {
  invalidateCustomSoundCueCache,
  playDictationStartCue,
  playDictationStopCue,
} from '../../../utils/speechSoundCues';
import { useTranslation } from '../../../i18n';
import { CollapsibleCard, SettingRow, SettingSection, Switch } from '../../../shared-ui';
import { ManagedPathInput } from '../../common/ManagedPathInput';
import { AUDIO_SAMPLE_EXTENSIONS } from '../../../utils/managedFileDrop';
import { LanguageSelect } from '../../common/LanguageSelect';
import { SearchableSelect, type SearchableSelectGroup } from '../../common/SearchableSelect';
import { FORCED_ALIGNER_LANGUAGES } from '../../../utils/dubbingSettings';
import { CudaRuntimeSettingsRows } from '../CudaRuntimeSettingsRows';
import { DedicatedPluginsSection } from '../DedicatedPluginsSection';
import { SettingsSubTabBar } from '../SettingsSubTabBar';
import { useControlledSubTab } from '../hooks/useControlledSubTab';
import { useCudaGpus } from '../../../hooks/useCudaGpus';
import { useModelCenterEngineStatus } from '../useModelCenterEngineStatus';
import { ModelCenterCardActions, TestFeedbackBanner } from '../EngineTestSections';
import {
  buildModelCenterActiveCardArgs,
  resolveActiveEngineCardArgs,
  type RenderActiveEngineCardArgs,
} from '../settingsSharedHelpers';
import type { TestFeedbackState } from '../engineTestHelpers';

export type SpeechSettingsSubTab = 'engine' | 'behavior' | 'runtime';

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
  sttFeedback: TestFeedbackState | null;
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
  const cudaGpus = useCudaGpus();
  const [localAsrDevices, setLocalAsrDevices] = useState<TranscribeDeviceInfo[]>([]);
  const [ggufMeta, setGgufMeta] = useState<GgufInspectResult | null>(null);
  const [kbdDiagRunning, setKbdDiagRunning] = useState(false);
  const [kbdDiagReport, setKbdDiagReport] = useState<KeyboardDiagnosticReport | null>(null);
  const [kbdDiagError, setKbdDiagError] = useState<string | null>(null);
  const [preferredLangsDraft, setPreferredLangsDraft] = useState<string | null>(null);
  const [audioVadOpen, setAudioVadOpen] = useState(false);
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [pluginsOpen, setPluginsOpen] = useState(false);
  const [subTab, setSubTab] = useControlledSubTab<SpeechSettingsSubTab>(
    activeSubTabProp,
    onSubTabChange,
    'engine'
  );

  const mcStatus = useModelCenterEngineStatus(
    formData.speech.active_provider || '',
    formData.speech.runtime_model
  );

  const preferredLangsValue =
    preferredLangsDraft ?? (formData.speech.preferred_languages || []).join(', ');

  useEffect(() => {
    let active = true;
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
          ariaLabel={t('settings.speechTabTitle')}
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
              <div className="relative flex-1 min-w-0">
                <select
                  value={formData.speech.microphone_device_id || 'default'}
                  onChange={(e) => updateSetting('speech', 'microphone_device_id', e.target.value)}
                  className="form-input text-xs w-full h-[36px] appearance-none !pe-8 cursor-pointer"
                >
                  <option value="default">{t('settings.speechDefaultDevice')}</option>
                  {audioDevices.map((dev) => (
                    <option key={dev.deviceId} value={dev.deviceId}>
                      {dev.label}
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
            <div className="relative w-72 sm:w-96">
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
                className="form-input text-xs w-full h-[36px] appearance-none !pe-8 cursor-pointer"
              >
                <option value="">{t('settings.speechMicChannelAuto')}</option>
                {[0, 1, 2, 3].map((ch) => (
                  <option key={ch} value={String(ch)}>
                    {t('settings.speechMicChannelN', { num: ch + 1 })}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={14}
                className="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]"
              />
            </div>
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
          const switchToChromeButton = (
            <button
              type="button"
              onClick={() => updateSetting('speech', 'active_provider', 'ChromeSpeech')}
              className="btn-secondary !py-1.5 !px-3 text-xs"
            >
              {t('settings.speechSwitchToChromeBtn')}
            </button>
          );

          const edgeCard: RenderActiveEngineCardArgs = {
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
                      className="btn-primary px-4 py-2 rounded-md text-xs font-medium shadow-2xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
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
          };

          return renderActiveEngineCard(
            resolveActiveEngineCardArgs({
              rawEngineId: formData.speech.active_provider,
              defaultEngineId: 'chrome_speech',
              category: 'speech',
              configIcon: <Mic size={14} className="text-[var(--accent)] shrink-0" />,
              specialCards: {
                chrome_speech: {
                  cleanId: 'chrome_speech',
                  icon: <Mic size={14} className="text-[var(--accent)] shrink-0" />,
                  statusSummary: {
                    sectionTitle: t('settings.speechChromeTitle'),
                    sectionDescription: t('settings.speechChromeDesc'),
                    title: t('settings.engineReadyNoKeysOrModels'),
                    tone: 'ready',
                  },
                },
                Edge: edgeCard,
                EdgeSpeech: edgeCard,
              },
              getConfiguredExtras: (cleanSpeechId) => {
                const needsKeyOrUrl =
                  (cleanSpeechId === 'openai_whisper' && !(formData.speech.openai_api_key || formData.llm?.api_key)) ||
                  (cleanSpeechId === 'groq_whisper' && !formData.speech.groq_api_key) ||
                  (cleanSpeechId === 'custom_whisper' && !formData.speech.custom_endpoint);
                return {
                  statusActions: needsKeyOrUrl ? switchToChromeButton : undefined,
                };
              },
              customMatch: () =>
                buildModelCenterActiveCardArgs({
                  descriptor: mcStatus.descriptor,
                  modelRef: mcStatus.modelRef,
                  runtimeInstalled: mcStatus.runtimeInstalled,
                  modelDownloaded: mcStatus.modelDownloaded,
                  isLoading: mcStatus.isLoading,
                  icon: <HardDrive size={14} className="text-[var(--accent)] shrink-0" />,
                  renderActions: ({ isReady, isLoading }) => (
                    <ModelCenterCardActions
                      onOpenModelCenter={onOpenModelCenter}
                      openLabel={t('settings.openModelCenterBtn')}
                      showFallback={!isReady && !isLoading}
                      fallbackAction={switchToChromeButton}
                    />
                  ),
                  t,
                }),
              fallback: {
                icon: <Mic size={14} className="text-[var(--accent)] shrink-0" />,
                statusIcon: <Mic size={15} />,
                defaultDescription: t('settings.speechNoExtraConfigDesc'),
                readyTitle: t('settings.engineReadyNoExtraConfig'),
                resolveTitleAndDesc: ({ rawId }) => ({
                  cardTitle: rawId,
                  sectionTitle: rawId,
                  sectionDescription: t('settings.speechNoExtraConfigDesc'),
                }),
              },
            })
          );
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
            (() => {
              const cleanSpeech = (formData.speech.active_provider || '')
                .replace(/^(plugin|native):/i, '')
                .toLowerCase();
              const isActiveSpeechUnconfigured =
                (cleanSpeech === 'openai_whisper' &&
                  !(formData.speech.openai_api_key || formData.llm?.api_key)) ||
                (cleanSpeech === 'groq_whisper' && !formData.speech.groq_api_key) ||
                (cleanSpeech === 'custom_whisper' && !formData.speech.custom_endpoint);
              return (
                <button
                  type="button"
                  disabled={!isTestingStt && isActiveSpeechUnconfigured}
                  onClick={onToggleSttTest}
                  className={`btn-secondary text-xs !py-1.5 !px-3 flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed ${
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
              );
            })()
          }
        />

        {sttFeedback && (
          <TestFeedbackBanner feedback={sttFeedback} containerClassName="mt-2" />
        )}
      </SettingSection>

      {(() => {
        const openaiConfigured = Boolean(formData.speech.openai_api_key || formData.llm?.api_key);
        return (
          <DedicatedPluginsSection
            title={t('settings.speechDedicatedPluginsSection')}
            isOpen={pluginsOpen}
            onToggle={() => setPluginsOpen((prev) => !prev)}
            items={[
              {
                key: 'openai_whisper',
                label: 'OpenAI Whisper Cloud',
                description: t('settings.speechPluginOpenaiDesc'),
                badgeLabel: openaiConfigured
                  ? t('settings.badgeConfigured')
                  : t('settings.badgeRequiresApiKey'),
                badgeTone: openaiConfigured ? 'success' : 'warning',
                buttonTooltip: t('settings.configurePluginTooltip', { name: 'OpenAI Whisper' }),
                onClick: () => onNavigateToPluginSettings('openai_whisper'),
              },
              {
                key: 'groq_whisper',
                label: 'Groq Whisper Cloud',
                description: t('settings.speechPluginGroqDesc'),
                badgeLabel: formData.speech.groq_api_key
                  ? t('settings.badgeConfigured')
                  : t('settings.badgeRequiresApiKey'),
                badgeTone: formData.speech.groq_api_key ? 'success' : 'warning',
                buttonTooltip: t('settings.configurePluginTooltip', { name: 'Groq Whisper' }),
                onClick: () => onNavigateToPluginSettings('groq_whisper'),
              },
              {
                key: 'custom_whisper',
                label: t('settings.speechPluginCustomLabel'),
                description: t('settings.speechPluginCustomDesc'),
                badgeLabel: formData.speech.custom_endpoint
                  ? t('settings.badgeConfigured')
                  : t('settings.badgeRequiresServer'),
                badgeTone: formData.speech.custom_endpoint ? 'success' : 'warning',
                badgeClassName: formData.speech.custom_endpoint
                  ? 'font-mono max-w-[120px] truncate'
                  : undefined,
                buttonTooltip: t('settings.configurePluginTooltip', { name: 'Custom Whisper' }),
                onClick: () => onNavigateToPluginSettings('custom_whisper'),
              },
            ]}
          >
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
                    {isCheckingEdgeModel
                      ? t('settings.speechEdgeChecking')
                      : t('settings.speechEdgeCheckBtn')}
                  </button>
                  {edgeModelStatus === 'downloadable' && (
                    <button
                      type="button"
                      onClick={onInstallEdgeModel}
                      disabled={isInstallingEdgeModel}
                      className="btn-primary !py-1 !px-2.5 text-xs"
                    >
                      {isInstallingEdgeModel
                        ? t('settings.speechEdgeInstalling')
                        : t('settings.speechEdgeDownloadBtn')}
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
          </DedicatedPluginsSection>
        );
      })()}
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
                <span className="font-mono text-xs text-[var(--fg)] w-12 text-end">
                  {formData.speech.hold_threshold_ms ?? 350} ms
                </span>
              </div>
            }
          />
        )}

        <SettingRow
          label={t('settings.speechExtraRecordingBufferLabel')}
          description={t('settings.speechExtraRecordingBufferDesc')}
          control={
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={1000}
                step={25}
                value={formData.speech.extra_recording_buffer_ms ?? 0}
                onChange={(e) =>
                  updateSetting('speech', 'extra_recording_buffer_ms', Number(e.target.value))
                }
                className="w-28 accent-[var(--accent)]"
              />
              <span className="font-mono text-xs text-[var(--fg)] w-14 text-end tabular-nums">
                {formData.speech.extra_recording_buffer_ms ?? 0} ms
              </span>
            </div>
          }
        />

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
              <option value="external_script">{t('settings.speechPasteExternalScript')}</option>
              <option value="clipboard_only">{t('settings.speechPasteClipboardOnly')}</option>
            </select>
          }
        />

        {formData.speech.paste_method === 'external_script' && (
          <SettingRow
            label={t('settings.speechExternalPasteScriptLabel')}
            description={t('settings.speechExternalPasteScriptDesc')}
            control={
              <input
                type="text"
                value={formData.speech.external_paste_script || ''}
                onChange={(e) => updateSetting('speech', 'external_paste_script', e.target.value)}
                placeholder="C:\path\to\paste-script.bat"
                className="form-input text-xs w-full sm:w-72"
              />
            }
          />
        )}

        <SettingRow
          label={t('settings.speechAppendTrailingSpaceLabel')}
          description={t('settings.speechAppendTrailingSpaceDesc')}
          control={
            <Switch
              checked={Boolean(formData.speech.append_trailing_space)}
              onChange={(val) => updateSetting('speech', 'append_trailing_space', val)}
            />
          }
        />

        {formData.speech.paste_method !== 'clipboard_only' &&
          formData.speech.paste_method !== 'external_script' && (
            <>
              <SettingRow
                label={t('settings.speechPasteDelayLabel')}
                description={t('settings.speechPasteDelayDesc')}
                control={
                  <input
                    type="number"
                    min={0}
                    max={2000}
                    step={10}
                    value={formData.speech.paste_delay_ms ?? 50}
                    onChange={(e) =>
                      updateSetting(
                        'speech',
                        'paste_delay_ms',
                        Math.max(0, Math.min(2000, Number(e.target.value) || 0))
                      )
                    }
                    className="form-input text-xs w-28 tabular-nums"
                  />
                }
              />
              <SettingRow
                label={t('settings.speechPasteDelayAfterLabel')}
                description={t('settings.speechPasteDelayAfterDesc')}
                control={
                  <input
                    type="number"
                    min={0}
                    max={2000}
                    step={10}
                    value={formData.speech.paste_delay_after_ms ?? 0}
                    onChange={(e) =>
                      updateSetting(
                        'speech',
                        'paste_delay_after_ms',
                        Math.max(0, Math.min(2000, Number(e.target.value) || 0))
                      )
                    }
                    className="form-input text-xs w-28 tabular-nums"
                  />
                }
              />
            </>
          )}

        {formData.speech.paste_method !== 'clipboard_only' &&
          formData.speech.paste_method !== 'external_script' && (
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

        {formData.speech.auto_submit_after_paste &&
          formData.speech.paste_method !== 'clipboard_only' &&
          formData.speech.paste_method !== 'external_script' && (
            <SettingRow
              label={t('settings.speechAutoSubmitKeyLabel')}
              description={t('settings.speechAutoSubmitKeyDesc')}
              control={
                <select
                  value={formData.speech.auto_submit_key || 'enter'}
                  onChange={(e) => updateSetting('speech', 'auto_submit_key', e.target.value)}
                  className="form-input text-xs w-full sm:w-48 cursor-pointer"
                >
                  <option value="enter">Enter</option>
                  <option value="ctrl_enter">Ctrl + Enter</option>
                  <option value="cmd_enter">Super / Cmd + Enter</option>
                </select>
              }
            />
          )}

        {formData.speech.paste_method !== 'direct' &&
          formData.speech.paste_method !== 'clipboard_only' &&
          formData.speech.paste_method !== 'external_script' && (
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
          label={t('settings.speechLongFormChunkingLabel')}
          description={t('settings.speechLongFormChunkingDesc')}
          control={
            <Switch
              checked={formData.speech.long_form_chunking ?? true}
              onChange={(val) => updateSetting('speech', 'long_form_chunking', val)}
            />
          }
        />

        <SettingRow
          label={t('settings.speechShowTrayIconLabel')}
          description={t('settings.speechShowTrayIconDesc')}
          control={
            <Switch
              checked={formData.speech.show_tray_icon ?? true}
              onChange={(val) => updateSetting('speech', 'show_tray_icon', val)}
            />
          }
        />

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
          label={t('settings.speechAirpodsModeLabel')}
          description={t('settings.speechAirpodsModeDesc')}
          control={
            <Switch
              checked={Boolean(formData.speech.airpods_mode)}
              onChange={(val) => updateSetting('speech', 'airpods_mode', val)}
            />
          }
        />

        <SettingRow
          label={t('settings.speechSoundVolumeLabel')}
          description={t('settings.speechSoundVolumeDesc')}
          control={
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round((formData.speech.audio_feedback_volume ?? 1) * 100)}
                onChange={(e) =>
                  updateSetting(
                    'speech',
                    'audio_feedback_volume',
                    Math.max(0, Math.min(1, Number(e.target.value) / 100))
                  )
                }
                className="w-28 accent-[var(--accent)]"
              />
              <span className="font-mono text-xs text-[var(--fg)] w-10 text-end tabular-nums">
                {Math.round((formData.speech.audio_feedback_volume ?? 1) * 100)}%
              </span>
            </div>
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

        {(formData.speech.sound_theme || 'builtin') === 'custom' &&
          (
            [
              {
                field: 'sound_custom_start_path',
                labelKey: 'settings.speechSoundCustomStartLabel',
                descKey: 'settings.speechSoundCustomStartDesc',
                placeholder: 'C:\\sounds\\start.wav',
              },
              {
                field: 'sound_custom_stop_path',
                labelKey: 'settings.speechSoundCustomStopLabel',
                descKey: 'settings.speechSoundCustomStopDesc',
                placeholder: 'C:\\sounds\\stop.wav',
              },
            ] as const
          ).map(({ field, labelKey, descKey, placeholder }) => {
            const currentPath = formData.speech[field] || '';
            return (
              <SettingRow
                key={field}
                label={t(labelKey)}
                description={t(descKey)}
                control={
                  <ManagedPathInput
                    category="sounds"
                    value={currentPath}
                    onChange={(nextPath) => {
                      invalidateCustomSoundCueCache(currentPath);
                      updateSetting('speech', field, nextPath);
                    }}
                    filters={[{ name: 'Audio', extensions: [...AUDIO_SAMPLE_EXTENSIONS] }]}
                    dialogTitle={t('settings.speechSoundCustomBrowse')}
                    placeholder={placeholder}
                    className="w-full sm:w-72"
                    inputClassName="text-xs font-mono"
                    clearable={false}
                  />
                }
              />
            );
          })}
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
          label={t('settings.speechTranslateToEnglishLabel')}
          description={t('settings.speechTranslateToEnglishDesc')}
          control={
            <Switch
              checked={Boolean(formData.speech.translate_to_english)}
              onChange={(val) => updateSetting('speech', 'translate_to_english', val)}
            />
          }
        />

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

        {(formData.speech.filler_word_removal_enabled ?? true) && (
          <SettingRow
            label={t('settings.speechCustomFillersLabel')}
            description={t('settings.speechCustomFillersDesc')}
            control={
              <input
                type="text"
                value={
                  formData.speech.custom_filler_words === null ||
                  formData.speech.custom_filler_words === undefined
                    ? ''
                    : formData.speech.custom_filler_words.join(', ')
                }
                onChange={(e) => {
                  const raw = e.target.value;
                  if (!raw.trim()) {
                    updateSetting('speech', 'custom_filler_words', null);
                    return;
                  }
                  const list = raw
                    .split(/[,\n]/)
                    .map((s) => s.trim())
                    .filter(Boolean);
                  updateSetting('speech', 'custom_filler_words', list.length > 0 ? list : null);
                }}
                placeholder={t('settings.speechCustomFillersPlaceholder')}
                className="form-input text-xs w-full sm:w-72"
              />
            }
          />
        )}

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
                  <span className="font-mono w-10 text-end">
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

        {(formData.speech.llm_post_process_enabled ||
          Boolean(formData.ui.dictation_post_process_hotkey?.trim())) && (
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

        <CudaRuntimeSettingsRows
          cudaGpus={cudaGpus}
          useGpu={formData.speech.use_gpu ?? true}
          gpuDevice={formData.speech.gpu_device}
          autoReleaseModels={formData.speech.auto_release_models ?? true}
          onUseGpuChange={(checked) => updateSetting('speech', 'use_gpu', checked)}
          onGpuDeviceChange={(device) => updateSetting('speech', 'gpu_device', device)}
          onAutoReleaseChange={(checked) => updateSetting('speech', 'auto_release_models', checked)}
          childrenAfterGpuDevice={
            (localAsrDevices.length > 0 || effectiveGgufMeta) && (
              <SettingRow
                label={t('settings.speechLocalAsrDeviceIndexLabel')}
                description={t('settings.speechLocalAsrDeviceIndexDesc')}
                badge={
                  effectiveGgufMeta?.architecture ? (
                    <span className="inline-flex items-center gap-1 flex-wrap">
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] border border-[var(--border)] font-mono">
                        {t('settings.speechGgufMetaLabel', { arch: effectiveGgufMeta.architecture })}
                        {effectiveGgufMeta.supports_streaming ? ' • stream' : ''}
                        {effectiveGgufMeta.supports_vocabulary ? ' • vocab' : ''}
                      </span>
                      {effectiveGgufMeta.compatibility === 'maybe_incompatible' && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded font-medium"
                          style={{
                            backgroundColor:
                              'color-mix(in srgb, var(--c-processing) 16%, transparent)',
                            color: 'var(--c-processing)',
                          }}
                        >
                          {t('settings.speechGgufMaybeIncompatible')}
                        </span>
                      )}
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
            )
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

        <SettingRow
          label={t('settings.speechKeyboardDiagLabel')}
          description={t('settings.speechKeyboardDiagDesc')}
          control={
            <div className="flex flex-col items-end gap-1.5">
              <button
                type="button"
                disabled={kbdDiagRunning}
                onClick={() => {
                  setKbdDiagRunning(true);
                  setKbdDiagError(null);
                  setKbdDiagReport(null);
                  void api
                    .runKeyboardDiagnostic(5)
                    .then((report) => setKbdDiagReport(report))
                    .catch((err) => setKbdDiagError(String(err)))
                    .finally(() => setKbdDiagRunning(false));
                }}
                className="btn-secondary text-xs !py-1.5 !px-3"
              >
                {kbdDiagRunning
                  ? t('settings.speechKeyboardDiagRunning')
                  : t('settings.speechKeyboardDiagBtn')}
              </button>
              {kbdDiagReport && (
                <span className="text-[11px] font-mono text-[var(--fg-dim)] tabular-nums">
                  {t('settings.speechKeyboardDiagResult', {
                    down: kbdDiagReport.key_down,
                    up: kbdDiagReport.key_up,
                    mods: kbdDiagReport.changed_modifier,
                  })}
                </span>
              )}
              {kbdDiagError && (
                <span className="text-[11px] text-[var(--c-errored)]">{kbdDiagError}</span>
              )}
            </div>
          }
        />
      </SettingSection>
      )}
    </div>
  );
};
