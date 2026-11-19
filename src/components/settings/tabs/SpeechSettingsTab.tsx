import React from 'react';
import { ArrowRight, Cpu, Download, Mic, Play, RefreshCw, Settings, Square, Volume2 } from 'lucide-react';
import type { AppSettings } from '../../../types';
import type { AudioInputDevice, EdgeModelStatus } from '../../../utils/audioRecorder';
import { useTranslation } from '../../../i18n';
import { SettingRow, SettingSection } from '../../../shared-ui';
import { LanguageSelect } from '../../common/LanguageSelect';
import { SearchableSelect, type SearchableSelectGroup } from '../../common/SearchableSelect';
import { getPluginDescriptor, normalizePluginId } from '../../../utils/pluginSchemas';
import type { RenderActiveEngineCardArgs } from './TranslationSettingsTab';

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
}) => {
  const { t } = useTranslation();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
          {t('settings.speechTabTitle')}
        </h2>
        <p className="text-xs text-[var(--fg-dim)] mt-1">
          {t('settings.speechTabDesc')}
        </p>
      </div>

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
              className="w-72 sm:w-80"
            />
          }
        />

        <SettingRow
          label={t('settings.speechMicrophoneLabel')}
          description={t('settings.speechMicrophoneDesc')}
          control={
            <div className="flex items-center gap-2">
              <select
                value={formData.speech.microphone_device_id || 'default'}
                onChange={(e) => updateSetting('speech', 'microphone_device_id', e.target.value)}
                className="form-select bg-[var(--control-bg)] border border-[var(--border)] rounded-md px-2.5 py-1.5 text-xs text-[var(--fg)] max-w-xs"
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
                className="btn-secondary !p-1.5"
                title={t('settings.speechRefreshMicsTooltip')}
              >
                <RefreshCw size={13} className={isLoadingDevices ? 'animate-spin' : ''} />
              </button>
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
              className="w-36"
            />
          }
        />

        {/* Contextual Speech-to-Text Status & Configuration Panel */}
        {(() => {
          const p = formData.speech.active_provider;
          const cleanSpeechId = normalizePluginId((p || 'chrome_speech').replace(/^plugin:/, ''));
          const isBuiltin =
            cleanSpeechId === 'ChromeSpeech' ||
            cleanSpeechId === 'WebSpeech' ||
            cleanSpeechId === 'chrome_speech' ||
            !p;
          const isEdge = p === 'Edge';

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
                className={`btn-secondary text-xs !py-1 !px-2.5 flex items-center gap-1.5 ${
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
              className={`btn-secondary text-xs !py-1 !px-2.5 flex items-center gap-1.5 ${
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

      <SettingSection title={t('settings.speechDedicatedPluginsSection')}>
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
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 font-medium border border-indigo-500/30">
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

        <div className="p-4 border-t border-[var(--border)]/35 space-y-2">
          <div className="flex items-center justify-between mb-1">
            <label className="text-[11px] text-[var(--fg-dim)]">
              {t('settings.speechEdgeTitle', { lang: formData.speech.language || 'en-US' })}:
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onCheckEdgeModel}
                disabled={isCheckingEdgeModel}
                className="btn-secondary !py-0.5 !px-2 text-[11px]"
              >
                {isCheckingEdgeModel ? t('settings.speechEdgeChecking') : t('settings.speechEdgeCheckBtn')}
              </button>
              {edgeModelStatus === 'downloadable' && (
                <button
                  type="button"
                  onClick={onInstallEdgeModel}
                  disabled={isInstallingEdgeModel}
                  className="btn-primary !py-0.5 !px-2 text-[11px]"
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
      </SettingSection>
    </div>
  );
};
