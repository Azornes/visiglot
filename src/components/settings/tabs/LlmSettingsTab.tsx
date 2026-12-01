import React, { useState } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  Eye,
  EyeOff,
  FolderOpen,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Server,
  Sliders,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { AppSettings, GrokWebStatus } from '../../../types';
import { useTranslation } from '../../../i18n';
import { CollapsibleCard, PathInput, SettingRow, SettingSection } from '../../../shared-ui';
import { SearchableSelect, type SearchableSelectGroup } from '../../common/SearchableSelect';
import { EngineStatusBanner, type ActiveEngineStatusSummary } from '../../common/ActiveEngineConfigCard';
import { SettingsSubTabBar } from '../SettingsSubTabBar';

export type LlmSettingsSubTab = 'provider' | 'roles';

export interface LlmConnectionTestResult {
  success: boolean;
  latency_ms: number;
  reply: string;
  error?: string | null;
}

export interface LlmSettingsTabProps {
  formData: AppSettings;
  llmPresetSelectGroups: SearchableSelectGroup[];
  showApiKey: boolean;
  onToggleShowApiKey: () => void;
  fetchingModels: boolean;
  llmTesting: boolean;
  llmTestResult: LlmConnectionTestResult | null;
  availableModels: string[];
  grokWebStatus: GrokWebStatus | null;
  grokWebLoading: boolean;
  grokTestLoading: boolean;
  grokTestResult: string | null;
  autoDetectedGrokProfile: string | null;
  grokCopyLoading: boolean;
  updateSetting: <S extends 'llm' | 'translation', F extends keyof AppSettings[S]>(
    section: S,
    field: F,
    value: AppSettings[S][F]
  ) => void;
  updateSection: <S extends 'llm' | 'translation'>(
    section: S,
    patch: Partial<AppSettings[S]>
  ) => void;
  onSwitchLlmProvider: (provider: string) => void;
  onResetLlmProvider: (provider: string) => void;
  onFetchLlmModels: () => void;
  onTestLlmConnection: () => void;
  onLaunchGrokWeb: () => void;
  onCheckGrokWebStatus: () => void;
  onTestGrokWeb: () => void;
  onUseDetectedGrokProfile: () => void;
  onCopyGrokProfile: () => void;
  activeSubTab?: LlmSettingsSubTab;
  onSubTabChange?: (subTab: LlmSettingsSubTab) => void;
}

export const LlmSettingsTab: React.FC<LlmSettingsTabProps> = ({
  formData,
  llmPresetSelectGroups,
  showApiKey,
  onToggleShowApiKey,
  fetchingModels,
  llmTesting,
  llmTestResult,
  availableModels,
  grokWebStatus,
  grokWebLoading,
  grokTestLoading,
  grokTestResult,
  autoDetectedGrokProfile,
  grokCopyLoading,
  updateSetting,
  updateSection,
  onSwitchLlmProvider,
  onResetLlmProvider,
  onFetchLlmModels,
  onTestLlmConnection,
  onLaunchGrokWeb,
  onCheckGrokWebStatus,
  onTestGrokWeb,
  onUseDetectedGrokProfile,
  onCopyGrokProfile,
  activeSubTab: activeSubTabProp,
  onSubTabChange,
}) => {
  const { t } = useTranslation();
  const [localSubTab, setLocalSubTab] = useState<LlmSettingsSubTab>('provider');
  const [grokManualOpen, setGrokManualOpen] = useState<boolean | null>(null);
  const subTab = activeSubTabProp ?? localSubTab;
  const setSubTab = (next: LlmSettingsSubTab) => {
    if (onSubTabChange) onSubTabChange(next);
    else setLocalSubTab(next);
  };
  const isGrokPreset = (formData.llm?.provider_preset || '').toLowerCase() === 'grok_web';
  const isGrokOpen = grokManualOpen ?? isGrokPreset;

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
              {t('settings.llmTabTitle')}
            </h2>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] font-semibold border border-[var(--accent)]/30">
              Multimodal AI
            </span>
          </div>
          <p className="text-xs text-[var(--fg-dim)]">
            {t('settings.llmTabDesc')}
          </p>
        </div>

        <SettingsSubTabBar<LlmSettingsSubTab>
          activeId={subTab}
          onChange={setSubTab}
          items={[
            {
              id: 'provider',
              label: t('settings.llmSubTabProvider'),
              icon: <Bot size={13} />,
            },
            {
              id: 'roles',
              label: t('settings.llmSubTabRolesAndParams'),
              icon: <Sliders size={13} />,
            },
          ]}
        />
      </div>

      {subTab === 'provider' && (
        <>
          {/* Section: Provider & Connection */}
          <SettingSection title={t('settings.llmProviderSection')}>
        <SettingRow
          label={t('settings.llmProviderPresetLabel')}
          description={t('settings.llmProviderPresetDesc')}
          control={
            <div className="flex items-stretch gap-2 w-full sm:w-[26rem]">
              <SearchableSelect
                id="llm-provider-preset"
                value={formData.llm?.provider_preset || 'openai'}
                onChange={(val) => {
                  onSwitchLlmProvider(val);
                }}
                groups={llmPresetSelectGroups}
                placeholder={t('settings.llmSelectPlaceholder')}
                searchPlaceholder={t('settings.llmSearchPlaceholder')}
                className="flex-1 min-w-0"
              />
              <button
                type="button"
                onClick={() => {
                  const current = formData.llm?.provider_preset || 'openai';
                  onResetLlmProvider(current);
                }}
                title={t('settings.llmResetDefaultsTooltip')}
                className="btn-secondary !py-0 !px-3 h-[36px] text-xs whitespace-nowrap cursor-pointer hover:border-[var(--accent)] flex items-center gap-1.5 shrink-0"
              >
                <RotateCcw size={12} />
                <span>{t('settings.llmResetDefaultsBtn')}</span>
              </button>
            </div>
          }
        />

        {/* Contextual LLM Provider Requirements Card */}
        {(() => {
          const preset = formData.llm?.provider_preset || 'openai';
          const hasApiKey = Boolean(formData.llm?.api_key?.trim());

          const presetMap: Record<string, ActiveEngineStatusSummary> = {
            ollama: {
              sectionTitle: t('settings.llmOllamaTitle'),
              sectionDescription: t('settings.llmOllamaDesc'),
              title: t('settings.llmOllamaStatus'),
              tone: 'neutral',
              icon: <Server size={15} />,
              codeHint: 'ollama run llama3.2',
            },
            lm_studio: {
              sectionTitle: t('settings.llmLmStudioTitle'),
              sectionDescription: t('settings.llmLmStudioDesc'),
              title: t('settings.llmLmStudioStatus'),
              tone: 'neutral',
              icon: <Server size={15} />,
            },
            openai: {
              sectionTitle: 'OpenAI Cloud API',
              sectionDescription: t('settings.llmOpenaiDesc'),
              title: hasApiKey ? t('settings.llmOpenaiReady') : t('settings.llmOpenaiNeedsKey'),
              tone: hasApiKey ? 'ready' : 'warning',
              icon: hasApiKey ? undefined : <KeyRound size={15} />,
            },
            groq: {
              sectionTitle: t('settings.llmGroqTitle'),
              sectionDescription: t('settings.llmGroqDesc'),
              title: hasApiKey ? t('settings.llmGroqReady') : t('settings.llmGroqNeedsKey'),
              tone: hasApiKey ? 'ready' : 'warning',
              icon: hasApiKey ? undefined : <Sparkles size={15} />,
            },
            deepseek: {
              sectionTitle: 'DeepSeek API (DeepSeek-V3 / DeepSeek-R1)',
              sectionDescription: t('settings.llmDeepseekDesc'),
              title: hasApiKey ? t('settings.llmDeepseekReady') : t('settings.llmDeepseekNeedsKey'),
              tone: hasApiKey ? 'ready' : 'warning',
              icon: hasApiKey ? undefined : <KeyRound size={15} />,
            },
            openrouter: {
              sectionTitle: t('settings.llmOpenRouterTitle'),
              sectionDescription: t('settings.llmOpenRouterDesc'),
              title: hasApiKey ? t('settings.llmOpenRouterReady') : t('settings.llmOpenRouterNeedsKey'),
              tone: hasApiKey ? 'ready' : 'warning',
              icon: hasApiKey ? undefined : <KeyRound size={15} />,
            },
            custom: {
              sectionTitle: t('settings.llmCustomTitle'),
              sectionDescription: t('settings.llmCustomDesc'),
              title: t('settings.llmCustomStatus'),
              tone: 'neutral',
              icon: <Server size={15} />,
            },
          };

          const summary = presetMap[preset];
          return summary ? (
            <div className="border-b border-[var(--border)]/35">
              <EngineStatusBanner summary={summary} flat />
            </div>
          ) : null;
        })()}

        <SettingRow
          label="API Base URL"
          description={t('settings.llmApiUrlDesc')}
          control={
            <input
              type="text"
              value={formData.llm?.api_url || ''}
              onChange={(e) => updateSetting('llm', 'api_url', e.target.value)}
              placeholder="https://api.openai.com/v1"
              className="form-input text-xs w-full sm:w-[26rem] h-[34px] font-mono"
            />
          }
        />

        <SettingRow
          label={t('settings.llmApiKeyLabel')}
          description={t('settings.llmApiKeyDesc')}
          control={
            <div className="relative w-full sm:w-[26rem]">
              <input
                type={showApiKey ? 'text' : 'password'}
                value={formData.llm?.api_key || ''}
                onChange={(e) => updateSetting('llm', 'api_key', e.target.value)}
                placeholder={t('settings.llmApiKeyPlaceholder')}
                className="form-input text-xs w-full h-[34px] font-mono !pr-9"
              />
              <button
                type="button"
                onClick={onToggleShowApiKey}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg-heading)] transition-colors p-1 cursor-pointer"
                title={showApiKey ? t('settings.llmHideKeyTooltip') : t('settings.llmShowKeyTooltip')}
              >
                {showApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          }
        />

        <div className="p-4 bg-[var(--control-bg)]/30 border-t border-[var(--border)]/35 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-xs text-[var(--fg-dim)]">
              {t('settings.llmTestConnectionHint')}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onFetchLlmModels}
                disabled={fetchingModels}
                className="btn-secondary h-[32px] !py-0 !px-3 text-xs flex items-center gap-1.5"
              >
                <RefreshCw size={12} className={fetchingModels ? 'animate-spin' : ''} />
                <span>{fetchingModels ? t('settings.llmFetchingModels') : t('settings.llmFetchModelsBtn')}</span>
              </button>
              <button
                type="button"
                onClick={onTestLlmConnection}
                disabled={llmTesting}
                className="btn-primary h-[32px] !py-0 !px-3 text-xs flex items-center gap-1.5"
              >
                <Activity size={12} className={llmTesting ? 'animate-spin' : ''} />
                <span>{llmTesting ? t('settings.llmTestingBtn') : t('settings.llmTestConnectionBtn')}</span>
              </button>
            </div>
          </div>

          {llmTestResult && (
            <div
              className={`p-3 rounded-lg border text-xs space-y-1 ${
                llmTestResult.success
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-red-500/10 border-red-500/30 text-red-300'
              }`}
            >
              <div className="flex items-center justify-between font-semibold">
                <div className="flex items-center gap-1.5">
                  {llmTestResult.success ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                  <span>
                    {llmTestResult.success
                      ? t('settings.llmConnectedSuccess', { ms: llmTestResult.latency_ms })
                      : t('settings.llmConnectionError')}
                  </span>
                </div>
                <span className="text-[11px] opacity-80 font-mono">
                  {formData.llm?.model || 'gpt-4o-mini'}
                </span>
              </div>
              {llmTestResult.success && llmTestResult.reply && (
                <p className="text-[11px] opacity-90 font-mono">
                  {t('settings.llmServerReply', { reply: llmTestResult.reply })}
                </p>
              )}
              {!llmTestResult.success && llmTestResult.error && (
                <p className="text-[11px] opacity-90 break-all font-mono">
                  {llmTestResult.error}
                </p>
              )}
            </div>
          )}

          {availableModels.length > 0 && (
            <div className="p-2.5 rounded-lg bg-[var(--bg)] border border-[var(--border)]/50 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[var(--fg-dim)]">
                <span>{t('settings.llmFetchedModelsCount', { count: availableModels.length })}</span>
                <span className="opacity-70">{t('settings.llmClickToSelectModelHint')}</span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap max-h-32 overflow-y-auto pr-1">
                {availableModels.slice(0, 30).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => updateSection('llm', { model: m, translation_model: m })}
                    className="text-[10px] px-2 py-0.5 rounded bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] font-mono transition-colors"
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </SettingSection>
      </>
      )}

      {subTab === 'roles' && (
        <>
          {/* Section: Role-based Model Assignment */}
          <SettingSection title={t('settings.llmRolesSection')}>
        <SettingRow
          label={t('settings.llmBaseModelLabel')}
          description={t('settings.llmBaseModelDesc')}
          control={
            <input
              type="text"
              value={formData.llm?.model || ''}
              onChange={(e) => updateSetting('llm', 'model', e.target.value)}
              placeholder="gpt-4o-mini"
              className="form-input text-xs w-full sm:w-80 font-mono"
            />
          }
        />

        <SettingRow
          label={t('settings.llmTranslationModelLabel')}
          description={t('settings.llmTranslationModelDesc')}
          control={
            <input
              type="text"
              value={formData.llm?.translation_model || ''}
              onChange={(e) => updateSetting('llm', 'translation_model', e.target.value)}
              placeholder="gpt-4o-mini / llama3.1"
              className="form-input text-xs w-full sm:w-80 font-mono"
            />
          }
        />

        <SettingRow
          label={t('settings.llmVisionModelLabel')}
          description={t('settings.llmVisionModelDesc')}
          control={
            <input
              type="text"
              value={formData.llm?.vision_model || ''}
              onChange={(e) => updateSetting('llm', 'vision_model', e.target.value)}
              placeholder="gpt-4o / llava:latest"
              className="form-input text-xs w-full sm:w-80 font-mono"
            />
          }
        />

        <SettingRow
          label={t('settings.llmAudioModelLabel')}
          description={t('settings.llmAudioModelDesc')}
          control={
            <input
              type="text"
              value={formData.llm?.audio_model || ''}
              onChange={(e) => updateSetting('llm', 'audio_model', e.target.value)}
              placeholder="whisper-1 / whisper-large-v3-turbo"
              className="form-input text-xs w-full sm:w-80 font-mono"
            />
          }
        />

        <SettingRow
          label={t('settings.llmTtsModelLabel')}
          description={t('settings.llmTtsModelDesc')}
          control={
            <input
              type="text"
              value={formData.llm?.tts_model || ''}
              onChange={(e) => updateSetting('llm', 'tts_model', e.target.value)}
              placeholder="tts-1 / kokoro"
              className="form-input text-xs w-full sm:w-80 font-mono"
            />
          }
        />

        <SettingRow
          label={t('settings.llmChatModelLabel')}
          description={t('settings.llmChatModelDesc')}
          control={
            <input
              type="text"
              value={formData.llm?.chat_model || ''}
              onChange={(e) => updateSetting('llm', 'chat_model', e.target.value)}
              placeholder="gpt-4o / claude-3-5-sonnet"
              className="form-input text-xs w-full sm:w-80 font-mono"
            />
          }
        />
      </SettingSection>

      {/* Section: Generation Parameters */}
      <SettingSection title={t('settings.llmHyperparamsSection')}>
        <SettingRow
          label={t('settings.llmTemperatureLabel')}
          description={t('settings.llmTemperatureDesc', {
            value: (formData.llm?.temperature ?? 0.3).toFixed(2),
          })}
          control={
            <div className="flex items-center gap-3 w-full sm:w-80">
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={formData.llm?.temperature ?? 0.3}
                onChange={(e) => updateSetting('llm', 'temperature', parseFloat(e.target.value))}
                className="range-input flex-1"
              />
              <span className="text-xs font-mono w-10 text-right">
                {(formData.llm?.temperature ?? 0.3).toFixed(2)}
              </span>
            </div>
          }
        />

        <SettingRow
          label={t('settings.llmMaxTokensLabel')}
          description={t('settings.llmMaxTokensDesc')}
          control={
            <input
              type="number"
              min={128}
              max={32768}
              step={128}
              value={formData.llm?.max_tokens ?? 2048}
              onChange={(e) => updateSetting('llm', 'max_tokens', parseInt(e.target.value, 10) || 2048)}
              className="form-input text-xs w-28 text-center font-mono"
            />
          }
        />

        <SettingRow
          label={t('settings.llmSystemPromptLabel')}
          description={t('settings.llmSystemPromptDesc')}
          control={
            <textarea
              rows={2}
              value={formData.llm?.system_prompt || ''}
              onChange={(e) => updateSetting('llm', 'system_prompt', e.target.value)}
              placeholder={t('settings.llmSystemPromptPlaceholder')}
              className="form-input text-xs w-full sm:w-80 font-mono resize-y"
            />
          }
        />
      </SettingSection>
        </>
      )}

      {subTab === 'provider' && (
        <CollapsibleCard
          title={t('tooltips.grokWebTitle')}
          icon={<Sparkles size={14} className="text-[var(--accent)] shrink-0" />}
          badge={
            grokWebStatus ? (
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full border inline-flex items-center gap-1.5 ${
                  grokWebStatus.is_running && grokWebStatus.is_logged_in
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                    : grokWebStatus.is_running
                      ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                      : 'bg-red-500/15 text-red-400 border-red-500/30'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    grokWebStatus.is_running && grokWebStatus.is_logged_in
                      ? 'bg-emerald-400 animate-pulse'
                      : grokWebStatus.is_running
                        ? 'bg-amber-400'
                        : 'bg-red-400'
                  }`}
                />
                <span>
                  {grokWebStatus.is_running && grokWebStatus.is_logged_in
                    ? t('tooltips.grokStatusConnected')
                    : grokWebStatus.is_running
                      ? t('tooltips.grokStatusLoginRequired')
                      : t('tooltips.grokStatusDisconnected')}
                </span>
              </span>
            ) : undefined
          }
          isCollapsed={!isGrokOpen}
          onToggleCollapse={() => setGrokManualOpen(!isGrokOpen)}
          bodyClassName="!p-0"
        >
          <div className="px-4 py-2.5 bg-[var(--control-bg)]/20 border-b border-[var(--border)]/35 flex items-center justify-between flex-wrap gap-2">
            <div className="text-[11px] text-[var(--fg-dim)] flex items-center gap-1.5 flex-wrap min-w-0">
              {grokWebStatus?.profile_dir ? (
                <>
                  <span className="font-semibold text-[var(--fg)]">{t('tooltips.grokActiveProfile')}:</span>
                  <code className="font-mono text-[10px] bg-[var(--bg)] px-2 py-0.5 rounded border border-[var(--border)] break-all">
                    {grokWebStatus.profile_dir}
                  </code>
                </>
              ) : (
                <span>{t('tooltips.grokBrowserDesc')}</span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={onLaunchGrokWeb}
                disabled={grokWebLoading}
                className="btn-secondary h-[30px] !py-0 !px-2.5 text-xs"
              >
                {grokWebLoading ? t('tooltips.grokLaunching') : t('tooltips.grokLaunchSession')}
              </button>
              <button
                type="button"
                onClick={onCheckGrokWebStatus}
                disabled={grokWebLoading}
                className="btn-secondary h-[30px] !py-0 !px-2.5 text-xs"
              >
                {grokWebLoading ? t('tooltips.grokChecking') : t('tooltips.grokCheckStatus')}
              </button>
              <button
                type="button"
                onClick={onTestGrokWeb}
                disabled={grokTestLoading}
                className="btn-secondary h-[30px] !py-0 !px-2.5 text-xs"
              >
                {grokTestLoading ? t('tooltips.grokTesting') : t('tooltips.grokTestTranslation')}
              </button>
            </div>
          </div>

          {autoDetectedGrokProfile && formData.translation.grok_profile_dir !== autoDetectedGrokProfile && (
            <div className="m-4 mb-0 p-3 rounded-lg border border-[var(--accent)]/30 bg-[var(--accent)]/10 text-xs space-y-2">
              <div className="flex items-center gap-2 font-semibold text-[var(--fg-heading)]">
                <FolderOpen size={14} className="text-[var(--accent)] shrink-0" />
                <span>{t('tooltips.grokDetectedPythonProfile')}</span>
              </div>
              <div className="font-mono text-[11px] text-[var(--fg-dim)] break-all bg-[var(--bg)] p-1.5 rounded border border-[var(--border)]">
                {autoDetectedGrokProfile}
              </div>
              <div className="flex items-center gap-2 flex-wrap pt-1">
                <button
                  type="button"
                  onClick={onUseDetectedGrokProfile}
                  className="btn-secondary !py-1 !px-2.5 text-xs text-[var(--accent)] font-medium"
                >
                  {t('tooltips.grokUseDetectedProfile')}
                </button>
                <button
                  type="button"
                  onClick={onCopyGrokProfile}
                  disabled={grokCopyLoading}
                  className="btn-secondary !py-1 !px-2.5 text-xs"
                >
                  {grokCopyLoading ? t('tooltips.grokCopyingProfile') : t('tooltips.grokCopyProfile')}
                </button>
              </div>
            </div>
          )}

          <SettingRow
            label={t('tooltips.grokProfileDirLabel')}
            description={t('tooltips.grokProfileDirDesc')}
            control={
              <PathInput
                value={formData.translation.grok_profile_dir || ''}
                onChange={(val) => updateSetting('translation', 'grok_profile_dir', val)}
                placeholder={t('tooltips.grokProfileDirPlaceholder')}
                mode="directory"
                dialogTitle={t('tooltips.grokProfileDirLabel')}
                className="w-full sm:w-[26rem]"
                inputClassName="!bg-[var(--bg)] h-[34px]"
              />
            }
          />

          <SettingRow
            label={t('tooltips.grokBrowserLabel')}
            description={t('tooltips.grokBrowserDesc')}
            control={
              <select
                value={formData.translation.grok_browser_type || 'auto'}
                onChange={(e) =>
                  updateSetting(
                    'translation',
                    'grok_browser_type',
                    e.target.value as 'auto' | 'chrome' | 'edge' | 'brave' | 'custom'
                  )
                }
                className="form-input text-xs w-full sm:w-[26rem] h-[34px] !py-0 cursor-pointer"
              >
                <option value="auto">Auto (Google Chrome / Edge / Brave)</option>
                <option value="chrome">Google Chrome</option>
                <option value="edge">Microsoft Edge</option>
                <option value="brave">Brave Browser</option>
                <option value="custom">{t('settings.grokCustomBrowserOption')}</option>
              </select>
            }
          />

          <SettingRow
            label={t('tooltips.grokBrowserPathLabel')}
            description={t('tooltips.grokBrowserPathDesc')}
            control={
              <PathInput
                value={formData.translation.grok_chrome_path || ''}
                onChange={(val) => updateSetting('translation', 'grok_chrome_path', val)}
                placeholder="C:\Program Files\Google\Chrome\Application\chrome.exe"
                mode="file"
                filters={[{ name: t('settings.grokBrowserFilterName'), extensions: ['exe'] }]}
                dialogTitle={t('tooltips.grokBrowserPathLabel')}
                className="w-full sm:w-[26rem]"
                inputClassName="!bg-[var(--bg)] h-[34px]"
              />
            }
          />

          <SettingRow
            label={t('tooltips.grokPlatformUrlLabel')}
            description={t('tooltips.grokPlatformUrlDesc')}
            control={
              <div className="flex items-stretch gap-1.5 w-full sm:w-[26rem]">
                <input
                  type="text"
                  value={formData.translation.grok_web_url || 'https://grok.com'}
                  onChange={(e) => updateSetting('translation', 'grok_web_url', e.target.value)}
                  placeholder="https://grok.com"
                  className="form-input text-xs flex-1 min-w-0 h-[34px] font-mono"
                />
                <button
                  type="button"
                  onClick={() => updateSetting('translation', 'grok_web_url', 'https://grok.com')}
                  className="btn-secondary h-[34px] !py-0 !px-2.5 text-[11px] shrink-0"
                >
                  grok.com
                </button>
                <button
                  type="button"
                  onClick={() => updateSetting('translation', 'grok_web_url', 'https://grok.x.ai')}
                  className="btn-secondary h-[34px] !py-0 !px-2.5 text-[11px] shrink-0"
                >
                  grok.x.ai
                </button>
              </div>
            }
          />

          <SettingRow
            label={t('tooltips.grokPortLabel')}
            description={t('tooltips.grokPortDesc')}
            control={
              <input
                type="number"
                value={formData.translation.grok_port ?? 9222}
                onChange={(e) => updateSetting('translation', 'grok_port', parseInt(e.target.value, 10) || 9222)}
                min={1024}
                max={65535}
                className="form-input text-xs w-28 h-[34px] text-center font-mono"
              />
            }
          />

          {grokTestResult && (
            <div className="mx-4 mb-4 text-xs font-mono p-2.5 rounded bg-[var(--bg)] border border-[var(--border)]">
              {grokTestResult}
            </div>
          )}
        </CollapsibleCard>
      )}
    </div>
  );
};
