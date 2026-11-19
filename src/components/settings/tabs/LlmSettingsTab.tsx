import React from 'react';
import {
  Activity,
  CheckCircle2,
  Eye,
  EyeOff,
  FolderOpen,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Server,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { AppSettings, GrokWebStatus } from '../../../types';
import { useTranslation } from '../../../i18n';
import { PathInput, SettingRow, SettingSection } from '../../../shared-ui';
import { SearchableSelect, type SearchableSelectGroup } from '../../common/SearchableSelect';
import { EngineStatusBanner, type ActiveEngineStatusSummary } from '../../common/ActiveEngineConfigCard';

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
}) => {
  const { t } = useTranslation();

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2 mb-1">
          <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
            Modele LLM &amp; Sztuczna Inteligencja
          </h2>
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] font-semibold border border-[var(--accent)]/30">
            Multimodal AI
          </span>
        </div>
        <p className="text-xs text-[var(--fg-dim)]">
          Centralna konfiguracja modeli językowych i multimodalnych. Jeden spójny ekosystem AI dla tłumaczeń, odczytu tekstu z obrazów (Vision OCR), rozpoznawania mowy (STT), syntezy mowy (TTS) oraz asystenta czatu.
        </p>
      </div>

      {/* Sekcja: Dostawca i Połączenie */}
      <SettingSection title="Dostawca i Połączenie z modelem">
        <SettingRow
          label="Dostawca i preset silnika LLM"
          description="Błyskawiczne skonfigurowanie adresu bazowego, parametrów połączenia i zalecanych modeli"
          control={
            <div className="flex items-center gap-2">
              <SearchableSelect
                id="llm-provider-preset"
                value={formData.llm?.provider_preset || 'openai'}
                onChange={(val) => {
                  onSwitchLlmProvider(val);
                }}
                groups={llmPresetSelectGroups}
                placeholder="Wybierz dostawcę LLM..."
                searchPlaceholder="Szukaj dostawcy (OpenAI, Ollama, Groq, DeepSeek, LM Studio)..."
                className="w-72 sm:w-80"
              />
              <button
                type="button"
                onClick={() => {
                  const current = formData.llm?.provider_preset || 'openai';
                  onResetLlmProvider(current);
                }}
                title="Przywróć domyślne parametry fabryczne dla wybranego dostawcy"
                className="btn-secondary !py-1.5 !px-2.5 text-xs whitespace-nowrap cursor-pointer hover:border-[var(--accent)] flex items-center gap-1.5"
              >
                <RotateCcw size={12} />
                <span>Domyślne</span>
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
              sectionTitle: 'Ollama — Lokalny serwer LLM (:11434)',
              sectionDescription:
                'Zapewnia w 100% lokalną, prywatną sztuczną inteligencję bez wysyłania danych do chmury.',
              title: 'Upewnij się, że usługa Ollama jest uruchomiona lokalnie w tle.',
              tone: 'neutral',
              icon: <Server size={15} />,
              codeHint: 'ollama run llama3.2',
            },
            lm_studio: {
              sectionTitle: 'LM Studio — Lokalny serwer LLM (:1234)',
              sectionDescription: 'Lokalny serwer modeli LLM kompatybilny z OpenAI API.',
              title:
                'W aplikacji LM Studio załaduj wybrany model, przejdź do zakładki Developer (</>) i uruchom serwer przyciskiem Start Server.',
              tone: 'neutral',
              icon: <Server size={15} />,
            },
            openai: {
              sectionTitle: 'OpenAI Cloud API',
              sectionDescription: 'Oficjalna chmura OpenAI (GPT-4o, GPT-4.1, GPT-4o-mini).',
              title: hasApiKey
                ? 'Klucz API skonfigurowany — silnik OpenAI gotowy do użycia.'
                : 'Wymagany klucz API — wklej klucz z platform.openai.com w polu poniżej, aby aktywować.',
              tone: hasApiKey ? 'ready' : 'warning',
              icon: hasApiKey ? undefined : <KeyRound size={15} />,
            },
            groq: {
              sectionTitle: 'Groq Cloud LPU (Ultra-szybka inferencja)',
              sectionDescription: 'Błyskawiczne odpowiedzi dzięki procesorom LPU Groq.',
              title: hasApiKey
                ? 'Klucz API skonfigurowany — silnik Groq gotowy do użycia.'
                : 'Wymagany klucz API — pobierz darmowy klucz z console.groq.com i wklej w polu poniżej.',
              tone: hasApiKey ? 'ready' : 'warning',
              icon: hasApiKey ? undefined : <Sparkles size={15} />,
            },
            deepseek: {
              sectionTitle: 'DeepSeek API (DeepSeek-V3 / DeepSeek-R1)',
              sectionDescription: 'Ekonomiczne modele rozumujące i tłumaczeniowe DeepSeek.',
              title: hasApiKey
                ? 'Klucz API skonfigurowany — silnik DeepSeek gotowy do użycia.'
                : 'Wymagany klucz API — wygeneruj klucz w panelu platform.deepseek.com i wpisz poniżej.',
              tone: hasApiKey ? 'ready' : 'warning',
              icon: hasApiKey ? undefined : <KeyRound size={15} />,
            },
            openrouter: {
              sectionTitle: 'OpenRouter (Agregator setek modeli AI)',
              sectionDescription:
                'Dostęp do modeli Claude, Gemini, Llama i Mistral za pomocą jednego klucza z openrouter.ai.',
              title: hasApiKey
                ? 'Klucz API skonfigurowany — połączenie OpenRouter gotowe do użycia.'
                : 'Wymagany klucz API — wklej klucz z serwisu openrouter.ai w polu poniżej.',
              tone: hasApiKey ? 'ready' : 'warning',
              icon: hasApiKey ? undefined : <KeyRound size={15} />,
            },
            custom: {
              sectionTitle: 'Własny endpoint OpenAI-compatible',
              sectionDescription:
                'Połączenie z serwerami vLLM, LiteLLM, LocalAI, Jan lub własnym proxy OpenAI.',
              title: 'Skonfiguruj ręcznie adres bazowy API Base URL oraz nazwy modeli roboczych poniżej.',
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
          description="Adres bazowy zgodny ze standardem OpenAI (np. localhost:11434/v1 dla Ollama lub api.openai.com/v1)"
          control={
            <input
              type="text"
              value={formData.llm?.api_url || ''}
              onChange={(e) => updateSetting('llm', 'api_url', e.target.value)}
              placeholder="https://api.openai.com/v1"
              className="form-input text-xs w-full max-w-md font-mono"
            />
          }
        />

        <SettingRow
          label="Klucz API (API Key)"
          description="Klucz autoryzacyjny (dla lokalnych Ollama / LM Studio można pozostawić puste)"
          control={
            <div className="relative w-full max-w-md">
              <input
                type={showApiKey ? 'text' : 'password'}
                value={formData.llm?.api_key || ''}
                onChange={(e) => updateSetting('llm', 'api_key', e.target.value)}
                placeholder="sk-... lub opcjonalne dla localhost"
                className="form-input text-xs w-full font-mono pr-8"
              />
              <button
                type="button"
                onClick={onToggleShowApiKey}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg-heading)] transition-colors p-1 cursor-pointer"
                title={showApiKey ? 'Ukryj klucz' : 'Pokaż klucz'}
              >
                {showApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          }
        />

        <div className="p-4 bg-[var(--control-bg)]/30 border-t border-[var(--border)]/35 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-xs text-[var(--fg-dim)]">
              Sprawdź czy serwer odpowiada i pobierz listę dostępnych modeli:
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onFetchLlmModels}
                disabled={fetchingModels}
                className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
              >
                <RefreshCw size={12} className={fetchingModels ? 'animate-spin' : ''} />
                <span>{fetchingModels ? 'Pobieranie...' : 'Pobierz listę modeli'}</span>
              </button>
              <button
                type="button"
                onClick={onTestLlmConnection}
                disabled={llmTesting}
                className="btn-primary !py-1 !px-3 text-xs flex items-center gap-1.5"
              >
                <Activity size={12} className={llmTesting ? 'animate-spin' : ''} />
                <span>{llmTesting ? 'Testowanie...' : 'Testuj połączenie'}</span>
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
                      ? `Połączono pomyślnie (${llmTestResult.latency_ms} ms)`
                      : 'Błąd połączenia z modelem'}
                  </span>
                </div>
                <span className="text-[11px] opacity-80 font-mono">
                  {formData.llm?.model || 'gpt-4o-mini'}
                </span>
              </div>
              {llmTestResult.success && llmTestResult.reply && (
                <p className="text-[11px] opacity-90 font-mono">
                  Odpowiedź serwera: &quot;{llmTestResult.reply}&quot;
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
                <span>Pobrano {availableModels.length} modeli z serwera:</span>
                <span className="opacity-70">(Kliknij model, aby ustawić jako domyślny)</span>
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

      {/* Sekcja: Role modeli (Role-based Model Assignment) */}
      <SettingSection title="Przypisanie modeli do zadań (Specjalizacje)">
        <SettingRow
          label="Domyślny model bazowy"
          description="Główny model wykorzystywany jako ogólny fallback"
          control={
            <input
              type="text"
              value={formData.llm?.model || ''}
              onChange={(e) => updateSetting('llm', 'model', e.target.value)}
              placeholder="gpt-4o-mini"
              className="form-input text-xs w-64 font-mono"
            />
          }
        />

        <SettingRow
          label="Model do tłumaczeń tekstu i napisów"
          description="Wykorzystywany do precyzyjnego przekładu z zachowaniem stylu wypowiedzi i paczkowania napisów"
          control={
            <input
              type="text"
              value={formData.llm?.translation_model || ''}
              onChange={(e) => updateSetting('llm', 'translation_model', e.target.value)}
              placeholder="gpt-4o-mini lub llama3.1"
              className="form-input text-xs w-64 font-mono"
            />
          }
        />

        <SettingRow
          label="Model Vision / OCR (Odczyt ze zdjęć)"
          description="Multimodalny model z analizą obrazu do odczytywania tekstu z gier, wideo i trudnych grafik"
          control={
            <input
              type="text"
              value={formData.llm?.vision_model || ''}
              onChange={(e) => updateSetting('llm', 'vision_model', e.target.value)}
              placeholder="gpt-4o lub llava:latest"
              className="form-input text-xs w-64 font-mono"
            />
          }
        />

        <SettingRow
          label="Model mowy / STT (Transkrypcja audio)"
          description="Model do zamiany głosu i nagrań mikrofonowych na tekst"
          control={
            <input
              type="text"
              value={formData.llm?.audio_model || ''}
              onChange={(e) => updateSetting('llm', 'audio_model', e.target.value)}
              placeholder="whisper-1 lub whisper-large-v3-turbo"
              className="form-input text-xs w-64 font-mono"
            />
          }
        />

        <SettingRow
          label="Model syntezy mowy / TTS"
          description="Model generujący naturalny głos lektora do odczytywania tłumaczeń"
          control={
            <input
              type="text"
              value={formData.llm?.tts_model || ''}
              onChange={(e) => updateSetting('llm', 'tts_model', e.target.value)}
              placeholder="tts-1 lub kokoro"
              className="form-input text-xs w-64 font-mono"
            />
          }
        />

        <SettingRow
          label="Model asystenta i czatu"
          description="Dedykowany do okna Czatu AI: pytania o światy anime, kultywację Donghua i niuanse fabularne"
          control={
            <input
              type="text"
              value={formData.llm?.chat_model || ''}
              onChange={(e) => updateSetting('llm', 'chat_model', e.target.value)}
              placeholder="gpt-4o lub claude-3-5-sonnet"
              className="form-input text-xs w-64 font-mono"
            />
          }
        />
      </SettingSection>

      {/* Sekcja: Parametry generowania */}
      <SettingSection title="Parametry generowania (Hiperparametry)">
        <SettingRow
          label="Temperatura (Kreatywność / Ścisłość)"
          description={`Wartość: ${(formData.llm?.temperature ?? 0.3).toFixed(2)} (niższe = wierniejsze tłumaczenia, wyższe = większa kreatywność)`}
          control={
            <div className="flex items-center gap-3 w-64">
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
          label="Maksymalna liczba tokenów (Max Tokens)"
          description="Limit długości pojedynczej odpowiedzi zwracanej przez model"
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
          label="Nadrzędny prompt systemowy"
          description="Opcjonalna instrukcja bazowa dodawana do każdego zapytania do modelu"
          control={
            <textarea
              rows={2}
              value={formData.llm?.system_prompt || ''}
              onChange={(e) => updateSetting('llm', 'system_prompt', e.target.value)}
              placeholder="np. Zachowaj oryginalne nazewnictwo stopni kultywacji..."
              className="form-input text-xs w-full max-w-md font-mono resize-y"
            />
          }
        />
      </SettingSection>

      {/* Sekcja: Grok Web */}
      <SettingSection title={t('settings.grokWebTitle')}>
        <div className="p-4 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-[var(--border)]">
            <div className="flex items-center gap-2">
              <div className="font-semibold text-xs text-[var(--fg-heading)] flex items-center gap-1.5">
                <Sparkles size={14} className="text-[var(--accent)]" />
                <span>{t('settings.grokWebTitle')}</span>
              </div>
              {grokWebStatus && (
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
                      ? t('settings.grokStatusConnected')
                      : grokWebStatus.is_running
                        ? t('settings.grokStatusLoginRequired')
                        : t('settings.grokStatusDisconnected')}
                  </span>
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onLaunchGrokWeb}
                disabled={grokWebLoading}
                className="btn-secondary !py-1 !px-2.5 text-xs"
              >
                {grokWebLoading ? t('settings.grokLaunching') : t('settings.grokLaunchSession')}
              </button>
              <button
                type="button"
                onClick={onCheckGrokWebStatus}
                disabled={grokWebLoading}
                className="btn-secondary !py-1 !px-2.5 text-xs"
              >
                {grokWebLoading ? t('settings.grokChecking') : t('settings.grokCheckStatus')}
              </button>
              <button
                type="button"
                onClick={onTestGrokWeb}
                disabled={grokTestLoading}
                className="btn-secondary !py-1 !px-2.5 text-xs"
              >
                {grokTestLoading ? t('settings.grokTesting') : t('settings.grokTestTranslation')}
              </button>
            </div>
          </div>

          {/* Informacja o aktywnym profilu */}
          {grokWebStatus?.profile_dir && (
            <div className="text-[11px] text-[var(--fg-dim)] flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold text-[var(--fg)]">{t('settings.grokActiveProfile')}:</span>
              <code className="font-mono text-[10px] bg-[var(--bg)] px-2 py-0.5 rounded border border-[var(--border)] break-all">
                {grokWebStatus.profile_dir}
              </code>
            </div>
          )}

          {/* Baner wykrycia profilu z ocrTranslator3 */}
          {autoDetectedGrokProfile && formData.translation.grok_profile_dir !== autoDetectedGrokProfile && (
            <div className="p-3 rounded-lg border border-[var(--accent)]/30 bg-[var(--accent)]/10 text-xs space-y-2">
              <div className="flex items-center gap-2 font-semibold text-[var(--fg-heading)]">
                <FolderOpen size={14} className="text-[var(--accent)] shrink-0" />
                <span>{t('settings.grokDetectedPythonProfile')}</span>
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
                  {t('settings.grokUseDetectedProfile')}
                </button>
                <button
                  type="button"
                  onClick={onCopyGrokProfile}
                  disabled={grokCopyLoading}
                  className="btn-secondary !py-1 !px-2.5 text-xs"
                >
                  {grokCopyLoading ? t('settings.grokCopyingProfile') : t('settings.grokCopyProfile')}
                </button>
              </div>
            </div>
          )}

          {/* Konfiguracja szczegółowa parametrów Grok Web */}
          <div className="space-y-3 pt-2">
            <SettingRow
              label={t('settings.grokProfileDirLabel')}
              description={t('settings.grokProfileDirDesc')}
              control={
                <PathInput
                  value={formData.translation.grok_profile_dir || ''}
                  onChange={(val) => updateSetting('translation', 'grok_profile_dir', val)}
                  placeholder={t('settings.grokProfileDirPlaceholder')}
                  mode="directory"
                  dialogTitle={t('settings.grokProfileDirLabel')}
                  className="w-full max-w-md"
                />
              }
            />

            <SettingRow
              label={t('settings.grokBrowserLabel')}
              description={t('settings.grokBrowserDesc')}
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
                  className="form-input text-xs w-full max-w-md"
                >
                  <option value="auto">Auto (Google Chrome / Edge / Brave)</option>
                  <option value="chrome">Google Chrome</option>
                  <option value="edge">Microsoft Edge</option>
                  <option value="brave">Brave Browser</option>
                  <option value="custom">Własna ścieżka</option>
                </select>
              }
            />

            <SettingRow
              label={t('settings.grokBrowserPathLabel')}
              description={t('settings.grokBrowserPathDesc')}
              control={
                <PathInput
                  value={formData.translation.grok_chrome_path || ''}
                  onChange={(val) => updateSetting('translation', 'grok_chrome_path', val)}
                  placeholder="C:\Program Files\Google\Chrome\Application\chrome.exe"
                  mode="file"
                  filters={[{ name: 'Przeglądarka', extensions: ['exe'] }]}
                  dialogTitle={t('settings.grokBrowserPathLabel')}
                  className="w-full max-w-md"
                />
              }
            />

            <SettingRow
              label={t('settings.grokPlatformUrlLabel')}
              description={t('settings.grokPlatformUrlDesc')}
              control={
                <div className="flex items-center gap-2 w-full max-w-md">
                  <input
                    type="text"
                    value={formData.translation.grok_web_url || 'https://grok.com'}
                    onChange={(e) => updateSetting('translation', 'grok_web_url', e.target.value)}
                    placeholder="https://grok.com"
                    className="form-input text-xs flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => updateSetting('translation', 'grok_web_url', 'https://grok.com')}
                    className="btn-secondary !py-1 !px-2 text-[10px]"
                  >
                    grok.com
                  </button>
                  <button
                    type="button"
                    onClick={() => updateSetting('translation', 'grok_web_url', 'https://grok.x.ai')}
                    className="btn-secondary !py-1 !px-2 text-[10px]"
                  >
                    grok.x.ai
                  </button>
                </div>
              }
            />

            <SettingRow
              label={t('settings.grokPortLabel')}
              description={t('settings.grokPortDesc')}
              control={
                <input
                  type="number"
                  value={formData.translation.grok_port ?? 9222}
                  onChange={(e) => updateSetting('translation', 'grok_port', parseInt(e.target.value, 10) || 9222)}
                  min={1024}
                  max={65535}
                  className="form-input text-xs w-28"
                />
              }
            />
          </div>

          {grokTestResult && (
            <div className="text-xs font-mono p-2.5 rounded bg-[var(--bg)] border border-[var(--border)] mt-2">
              {grokTestResult}
            </div>
          )}
        </div>
      </SettingSection>
    </div>
  );
};
