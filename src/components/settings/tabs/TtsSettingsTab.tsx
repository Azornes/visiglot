import React from 'react';
import { ArrowRight, Play, RefreshCw, RotateCcw, Settings, Square, Volume2 } from 'lucide-react';
import type { AppSettings, ModelStatus } from '../../../types';
import { useTranslation } from '../../../i18n';
import { SettingRow, SettingSection } from '../../../shared-ui';
import { SearchableSelect, type SearchableSelectGroup } from '../../common/SearchableSelect';
import { getPluginDescriptor, normalizePluginId } from '../../../utils/pluginSchemas';
import type { UnifiedPluginItem } from '../settingsPluginMetadata';
import type { RenderActiveEngineCardArgs } from './TranslationSettingsTab';
import type { EngineTestFeedback } from './SpeechSettingsTab';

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
}) => {
  const { t } = useTranslation();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
          {t('settings.ttsTabTitle')}
        </h2>
        <p className="text-xs text-[var(--fg-dim)] mt-1">
          {t('settings.ttsTabDesc')}
        </p>
      </div>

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
              className="w-72 sm:w-80"
            />
          }
        />

        {/* System voices row only for built-in Web Speech */}
        {(formData.tts.active_provider === 'web_speech' || !formData.tts.active_provider) && (
          <SettingRow
            label={t('settings.ttsSystemVoiceLabel')}
            description={t('settings.ttsSystemVoiceDesc')}
            control={
              <div className="flex items-center gap-2">
                <select
                  value={formData.tts.voice || 'default'}
                  onChange={(e) => updateSetting('tts', 'voice', e.target.value)}
                  className="form-select bg-[var(--control-bg)] border border-[var(--border)] rounded-md px-2.5 py-1.5 text-xs text-[var(--fg)] max-w-xs"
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
                  className="btn-secondary !p-1.5"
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
                className="w-32 accent-[var(--accent)] cursor-pointer"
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
                className="w-32 accent-[var(--accent)] cursor-pointer"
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
                className="w-32 accent-[var(--accent)] cursor-pointer"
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
        <SettingRow
          label={t('settings.ttsSampleTextLabel')}
          description={t('settings.ttsSampleTextDesc')}
          control={
            <input
              type="text"
              value={ttsTestText}
              onChange={(e) => onTtsTestTextChange(e.target.value)}
              placeholder={t('settings.ttsSampleTextPlaceholder')}
              className="form-input text-xs w-64 sm:w-72"
            />
          }
        />

        <SettingRow
          label={t('settings.ttsLivePreviewLabel')}
          description={t('settings.ttsLivePreviewDesc')}
          control={
            <button
              type="button"
              onClick={onToggleTtsTest}
              className={`btn-secondary text-xs !py-1.5 !px-3 flex items-center gap-1.5 ${
                isTestingTts ? 'border-teal-400 text-teal-400 animate-pulse' : ''
              }`}
            >
              {isTestingTts ? <Square size={13} /> : <Play size={13} />}
              <span>{isTestingTts ? t('settings.ttsStopPreviewBtn') : t('settings.ttsStartPreviewBtn')}</span>
            </button>
          }
        />

        {ttsFeedback && (
          <div
            className={`p-3 rounded-md border text-xs mt-2 ${
              ttsFeedback.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <div className="font-semibold mb-0.5">{ttsFeedback.title}</div>
            <div>{ttsFeedback.message}</div>
            {ttsFeedback.action && (
              <button
                type="button"
                onClick={ttsFeedback.action.onClick}
                className="btn-secondary !py-1 !px-2 mt-2 text-xs"
              >
                {ttsFeedback.action.label}
              </button>
            )}
          </div>
        )}
      </SettingSection>

      <SettingSection title={t('settings.ttsAutomationSection')}>
        <SettingRow
          label={t('settings.ttsAutoReadTranslationLabel')}
          description={t('settings.ttsAutoReadTranslationDesc')}
          control={
            <label className="switch">
              <input
                type="checkbox"
                className="switch-input"
                checked={Boolean(formData.tts.auto_read_translation)}
                onChange={(e) => updateSetting('tts', 'auto_read_translation', e.target.checked)}
              />
              <span className="switch-track" />
            </label>
          }
        />

        <SettingRow
          label={t('settings.ttsAutoReadOcrLabel')}
          description={t('settings.ttsAutoReadOcrDesc')}
          control={
            <label className="switch">
              <input
                type="checkbox"
                className="switch-input"
                checked={Boolean(formData.tts.auto_read_ocr)}
                onChange={(e) => updateSetting('tts', 'auto_read_ocr', e.target.checked)}
              />
              <span className="switch-track" />
            </label>
          }
        />

        <SettingRow
          label={t('settings.ttsAutoReadClipboardLabel')}
          description={t('settings.ttsAutoReadClipboardDesc')}
          control={
            <label className="switch">
              <input
                type="checkbox"
                className="switch-input"
                checked={Boolean(formData.tts.auto_read_clipboard)}
                onChange={(e) => updateSetting('tts', 'auto_read_clipboard', e.target.checked)}
              />
              <span className="switch-track" />
            </label>
          }
        />
      </SettingSection>

      <SettingSection title={t('settings.ttsDedicatedPluginsSection')}>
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
      </SettingSection>
    </div>
  );
};
