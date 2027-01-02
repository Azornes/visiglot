import React, { useState } from 'react';
import {
  Activity,
  Bot,
  KeyRound,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Server,
  Sliders,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AppSettings, LocalLlmRouterStatus } from '../../../types';
import { api } from '../../../api/tauri';
import { useTranslation } from '../../../i18n';
import {
  SecretInput,
  SettingRow,
  SettingSection,
} from '../../../shared-ui';
import { SearchableSelect, type SearchableSelectGroup } from '../../common/SearchableSelect';
import { EngineStatusBanner, type ActiveEngineStatusSummary } from '../../common/ActiveEngineConfigCard';
import { TestFeedbackBanner } from '../EngineTestSections';
import { SettingsSubTabBar } from '../SettingsSubTabBar';
import { useControlledSubTab } from '../hooks/useControlledSubTab';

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
  fetchingModels: boolean;
  llmTesting: boolean;
  llmTestResult: LlmConnectionTestResult | null;
  availableModels: string[];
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
  activeSubTab?: LlmSettingsSubTab;
  onSubTabChange?: (subTab: LlmSettingsSubTab) => void;
}

export const LlmSettingsTab: React.FC<LlmSettingsTabProps> = ({
  formData,
  llmPresetSelectGroups,
  fetchingModels,
  llmTesting,
  llmTestResult,
  availableModels,
  updateSetting,
  updateSection,
  onSwitchLlmProvider,
  onResetLlmProvider,
  onFetchLlmModels,
  onTestLlmConnection,
  activeSubTab: activeSubTabProp,
  onSubTabChange,
}) => {
  const { t } = useTranslation();
  const [subTab, setSubTab] = useControlledSubTab<LlmSettingsSubTab>(
    activeSubTabProp,
    onSubTabChange,
    'provider'
  );
  const [routerBusy, setRouterBusy] = useState(false);
  const [routerStatus, setRouterStatus] = useState<LocalLlmRouterStatus | null>(null);
  const [routerNote, setRouterNote] = useState<string | null>(null);

  const apiUrl = (formData.llm?.api_url || '').trim();
  const isLoopbackUrl = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(apiUrl);

  const handleCheckRouter = async () => {
    setRouterBusy(true);
    setRouterNote(null);
    try {
      const status = await api.getLocalLlmRouterStatus(apiUrl);
      setRouterStatus(status);
      setRouterNote(status.message);
    } catch (err) {
      setRouterNote(String(err));
    } finally {
      setRouterBusy(false);
    }
  };

  const handleRouterAction = async (action: 'unload_all' | 'pause' | 'resume') => {
    setRouterBusy(true);
    setRouterNote(null);
    try {
      const res = await api.controlLocalLlmRouter(apiUrl, action);
      setRouterNote(res.message);
      const refreshed = await api.getLocalLlmRouterStatus(apiUrl);
      setRouterStatus(refreshed);
    } catch (err) {
      setRouterNote(String(err));
    } finally {
      setRouterBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
              {t('settings.llmTabTitle')}
            </h2>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--fg-heading)] font-semibold border border-[var(--accent)]/50">
              {t('settings.llmMultimodalBadge', { defaultValue: 'Multimodal AI' })}
            </span>
          </div>
          <p className="text-xs text-[var(--fg-dim)]">
            {t('settings.llmTabDesc')}
          </p>
        </div>

        <SettingsSubTabBar<LlmSettingsSubTab>
          activeId={subTab}
          onChange={setSubTab}
          ariaLabel={t('settings.llmTabTitle')}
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
            <div className="flex items-stretch gap-2 w-full sm:w-[30rem]">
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
          label={t('settings.llmApiBaseUrlLabel', { defaultValue: 'API Base URL' })}
          description={t('settings.llmApiUrlDesc')}
          control={
            <input
              type="text"
              dir="ltr"
              value={formData.llm?.api_url || ''}
              onChange={(e) => updateSetting('llm', 'api_url', e.target.value)}
              placeholder="https://api.openai.com/v1"
              className="form-input text-xs w-full sm:w-[30rem] h-[34px] font-mono"
            />
          }
        />

        <SettingRow
          label={t('settings.llmApiKeyLabel')}
          description={t('settings.llmApiKeyDesc')}
          control={
            <SecretInput
              value={formData.llm?.api_key || ''}
              onChange={(val) => updateSetting('llm', 'api_key', val)}
              placeholder={
                formData.llm?.provider_preset === 'ollama' ||
                formData.llm?.provider_preset === 'lm_studio'
                  ? t('settings.llmApiKeyPlaceholder')
                  : 'sk-...'
              }
              ariaLabel={t('settings.llmApiKeyLabel')}
              className="w-full sm:w-[30rem]"
            />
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
            <TestFeedbackBanner
              containerClassName=""
              feedback={{
                type: llmTestResult.success ? 'success' : 'error',
                title: llmTestResult.success
                  ? t('settings.llmConnectedSuccess', { ms: llmTestResult.latency_ms })
                  : t('settings.llmConnectionError'),
                message: llmTestResult.success
                  ? llmTestResult.reply
                    ? t('settings.llmServerReply', { reply: llmTestResult.reply })
                    : ''
                  : llmTestResult.error || '',
                headerBadge: formData.llm?.model || 'gpt-4o-mini',
              }}
            />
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

          {isLoopbackUrl && (
            <div
              data-testid="llm-local-router-panel"
              className="p-3 rounded-lg bg-[var(--bg)] border border-[var(--border)] space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--fg-heading)]">
                  <Server size={13} className="text-[var(--accent)]" />
                  <span>
                    {t('settings.llmRouterTitle', {
                      defaultValue: 'Local GPU Router (llama-swap / Ollama)',
                    })}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={routerBusy}
                    onClick={() => void handleCheckRouter()}
                    data-testid="llm-router-check-btn"
                    className="btn-secondary !py-1 !px-2 text-[10.5px] inline-flex items-center gap-1 disabled:opacity-45 cursor-pointer"
                  >
                    <RefreshCw size={11} className={routerBusy ? 'animate-spin' : ''} />
                    <span>{t('settings.llmRouterCheck', { defaultValue: 'Check status' })}</span>
                  </button>
                  <button
                    type="button"
                    disabled={routerBusy}
                    onClick={() => void handleRouterAction('unload_all')}
                    data-testid="llm-router-unload-btn"
                    className="btn-secondary !py-1 !px-2 text-[10.5px] inline-flex items-center gap-1 disabled:opacity-45 cursor-pointer"
                  >
                    <Trash2 size={11} />
                    <span>{t('settings.llmRouterUnload', { defaultValue: 'Unload VRAM' })}</span>
                  </button>
                  <button
                    type="button"
                    disabled={routerBusy}
                    onClick={() => void handleRouterAction('pause')}
                    data-testid="llm-router-pause-btn"
                    className="btn-secondary !py-1 !px-2 text-[10.5px] inline-flex items-center gap-1 disabled:opacity-45 cursor-pointer"
                  >
                    <Pause size={11} />
                    <span>{t('settings.llmRouterPause', { defaultValue: 'Pause' })}</span>
                  </button>
                  <button
                    type="button"
                    disabled={routerBusy}
                    onClick={() => void handleRouterAction('resume')}
                    data-testid="llm-router-resume-btn"
                    className="btn-secondary !py-1 !px-2 text-[10.5px] inline-flex items-center gap-1 disabled:opacity-45 cursor-pointer"
                  >
                    <Play size={11} />
                    <span>{t('settings.llmRouterResume', { defaultValue: 'Resume' })}</span>
                  </button>
                </div>
              </div>
              {routerNote && (
                <div className="text-[10.5px] font-mono text-[var(--fg-dim)]">{routerNote}</div>
              )}
              {routerStatus && routerStatus.runningModels.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {routerStatus.runningModels.map((m) => (
                    <span
                      key={m}
                      className="text-[10px] px-2 py-0.5 rounded bg-[var(--c-working)]/15 text-[var(--c-working)] border border-[var(--c-working)]/35 font-mono"
                    >
                      {m}
                    </span>
                  ))}
                </div>
              )}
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
        {(
          [
            {
              field: 'model',
              labelKey: 'settings.llmBaseModelLabel',
              descKey: 'settings.llmBaseModelDesc',
              placeholder: 'gpt-4o-mini',
            },
            {
              field: 'translation_model',
              labelKey: 'settings.llmTranslationModelLabel',
              descKey: 'settings.llmTranslationModelDesc',
              placeholder: 'gpt-4o-mini / llama3.1',
            },
            {
              field: 'vision_model',
              labelKey: 'settings.llmVisionModelLabel',
              descKey: 'settings.llmVisionModelDesc',
              placeholder: 'gpt-4o / llava:latest',
            },
            {
              field: 'audio_model',
              labelKey: 'settings.llmAudioModelLabel',
              descKey: 'settings.llmAudioModelDesc',
              placeholder: 'whisper-1 / whisper-large-v3-turbo',
            },
            {
              field: 'tts_model',
              labelKey: 'settings.llmTtsModelLabel',
              descKey: 'settings.llmTtsModelDesc',
              placeholder: 'tts-1 / kokoro',
            },
            {
              field: 'chat_model',
              labelKey: 'settings.llmChatModelLabel',
              descKey: 'settings.llmChatModelDesc',
              placeholder: 'gpt-4o / claude-3-5-sonnet',
            },
          ] as const
        ).map(({ field, labelKey, descKey, placeholder }) => (
          <SettingRow
            key={field}
            label={t(labelKey)}
            description={t(descKey)}
            control={
              <input
                type="text"
                value={formData.llm?.[field] || ''}
                onChange={(e) => updateSetting('llm', field, e.target.value)}
                placeholder={placeholder}
                className="form-input text-xs w-full sm:w-80 font-mono"
              />
            }
          />
        ))}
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
    </div>
  );
};
