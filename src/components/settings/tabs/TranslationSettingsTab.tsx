import React from 'react';
import { ArrowRight, Bot, Languages, Layers, Settings } from 'lucide-react';
import type {
  AppSettings,
  DynamicExtensionInfo,
  ModelStatus,
  NativePluginInfo,
  PluginConfigField,
} from '../../../types';
import { useTranslation } from '../../../i18n';
import { SettingRow, SettingSection } from '../../../shared-ui';
import { LanguageSelect } from '../../common/LanguageSelect';
import { SearchableSelect } from '../../common/SearchableSelect';
import { buildTranslationSelectGroups } from '../../../utils/engineCategories';
import {
  getPluginDescriptor,
  normalizePluginId,
  resolvePluginModelId,
} from '../../../utils/pluginSchemas';
import type { ActiveEngineStatusSummary } from '../../common/ActiveEngineConfigCard';
import { TranslationTestSection } from '../EngineTestSections';
import type { LanguagePreset } from '../../../utils/languages';

export interface RenderActiveEngineCardArgs {
  cleanId: string;
  titleName?: string;
  icon?: React.ReactNode;
  dynamicSchema?: PluginConfigField[];
  statusSummary?: ActiveEngineStatusSummary | null;
  statusActions?: React.ReactNode;
  openCardId?: string | null;
  children?: React.ReactNode;
  rendererFooter?: React.ReactNode;
  cardFooter?: React.ReactNode;
}

export interface TranslationSettingsTabProps {
  formData: AppSettings;
  dynamicTranslators: DynamicExtensionInfo[];
  nativeTranslatorPlugins: NativePluginInfo[];
  languagePresets: LanguagePreset[];
  normalizedTranslationProvider: string;
  modelStatuses: Record<string, ModelStatus | null>;
  modelDownloading: Record<string, boolean>;
  updateSetting: <S extends 'translation', F extends keyof AppSettings[S]>(
    section: S,
    field: F,
    value: AppSettings[S][F]
  ) => void;
  updateSection: <S extends 'translation'>(
    section: S,
    patch: Partial<AppSettings[S]>
  ) => void;
  onOpenLanguagePresets: () => void;
  renderActiveEngineCard: (args: RenderActiveEngineCardArgs) => React.ReactNode;
  onNavigateToLlm: () => void;
  onNavigateToPluginSettings: (pluginId: string) => void;
  onNavigateToInstalledPlugins: () => void;
  onDownloadModel: (engine: string, modelId: string) => void;
}

export const TranslationSettingsTab: React.FC<TranslationSettingsTabProps> = ({
  formData,
  dynamicTranslators,
  nativeTranslatorPlugins,
  languagePresets,
  normalizedTranslationProvider,
  modelStatuses,
  modelDownloading,
  updateSetting,
  updateSection,
  onOpenLanguagePresets,
  renderActiveEngineCard,
  onNavigateToLlm,
  onNavigateToPluginSettings,
  onNavigateToInstalledPlugins,
  onDownloadModel,
}) => {
  const { t } = useTranslation();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
          Tłumaczenia tekstu
        </h2>
        <p className="text-xs text-[var(--fg-dim)] mt-1">
          Zarządzaj dostawcami tłumaczeń maszynowych, silnikiem DeepL oraz automatycznym nasłuchem schowka systemowego.
        </p>
      </div>

      <SettingSection title="Domyślny dostawca tłumaczeń">
        <SettingRow
          label="Aktywny silnik tłumaczeń"
          description="Silnik roboczy wybierasz bezpośrednio w widoku OCR & Tłumacz (to pole jest z nim w pełni zsynchronizowane)"
          control={
            <SearchableSelect
              id="active-translation-provider"
              value={formData.translation.active_provider}
              onChange={(val) => updateSetting('translation', 'active_provider', val)}
              groups={buildTranslationSelectGroups({
                dynamicTranslators,
                nativePlugins: nativeTranslatorPlugins,
                disabledPlugins: formData.disabled_plugins,
                deeplApiKey: formData.translation.deepl_api_key,
                openaiApiKey: formData.translation.openai_api_key || formData.llm?.api_key,
                openaiApiUrl: formData.translation.openai_api_url,
                hideUnready: true,
              })}
              placeholder="Wybierz tłumacza..."
            />
          }
        />

        <SettingRow
          label="Domyślna para językowa"
          description="Język źródłowy i docelowy dla nowych zadań"
          control={
            <div className="flex items-center gap-2">
              <LanguageSelect
                value={formData.translation.source_language}
                onChange={(lang) => updateSetting('translation', 'source_language', lang)}
                className="w-28"
              />
              <ArrowRight size={13} className="text-[var(--fg-dim)] shrink-0" />
              <LanguageSelect
                value={formData.translation.target_language}
                onChange={(lang) => updateSetting('translation', 'target_language', lang)}
                className="w-28"
              />
              <button
                type="button"
                onClick={onOpenLanguagePresets}
                className="btn-secondary !py-1 !px-2 text-xs"
                title="Zarządzaj zapisanymi parami językowymi"
              >
                Presety
              </button>
            </div>
          }
        />

        <SettingRow
          label="Szybkie presety językowe"
          description="Błyskawiczne przełączanie najpopularniejszych par językowych"
          control={
            <div className="flex items-center gap-1.5 flex-wrap">
              {languagePresets.slice(0, 5).map((preset) => (
                <button
                  key={preset.id || preset.label}
                  type="button"
                  onClick={() =>
                    updateSection('translation', {
                      source_language: preset.from,
                      target_language: preset.to,
                    })
                  }
                  className="px-2 py-0.5 rounded text-[11px] bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] transition-colors cursor-pointer inline-flex items-center gap-1"
                >
                  <span>{preset.from.toUpperCase()}</span>
                  <ArrowRight size={10} className="shrink-0" />
                  <span>{preset.to.toUpperCase()}</span>
                </button>
              ))}
            </div>
          }
        />

        {/* Contextual Translation Provider Status & Configuration Panel */}
        {(() => {
          const p = formData.translation.active_provider || 'GoogleFree';
          const isGoogleFree = p === 'GoogleFree' || p === 'google_free';
          const rawTransId = p.replace(/^(plugin|dynamic|builtin):/i, '').trim();
          const dynamicTrans = dynamicTranslators.find(
            (d) => d.id.toLowerCase() === rawTransId.toLowerCase()
          );
          const cleanTransId = dynamicTrans
            ? dynamicTrans.id
            : normalizePluginId(p.replace(/^plugin:/, ''), 'translator');
          const transDesc = getPluginDescriptor(cleanTransId, dynamicTrans?.configSchema);
          const hasConfig = transDesc.schema.length > 0 || Boolean(transDesc.capabilities?.modelRequirement);

          if (isGoogleFree) {
            return renderActiveEngineCard({
              cleanId: 'google_free_translator',
              icon: <Languages size={14} className="text-[var(--accent)] shrink-0" />,
              statusSummary: {
                sectionTitle: 'Google Translate (Web Scraper)',
                sectionDescription:
                  'W 100% bezpłatny i nielimitowany tłumacz online. Działa natychmiast bez podawania kluczy API i bez rejestracji.',
                title: 'Silnik gotowy od zaraz — nie wymaga kluczy API ani pobierania modeli.',
                tone: 'ready',
              },
            });
          }

          if (p === 'Multi') {
            return renderActiveEngineCard({
              cleanId: 'Multi',
              icon: <Layers size={14} className="text-[var(--accent)] shrink-0" />,
              openCardId: null,
              statusSummary: {
                sectionTitle: 'Multi-Translators Pool (Równoległy)',
                sectionDescription:
                  'Równoległe zapytania do wielu dostawców tłumaczeń z automatycznym fallbackiem w przypadku błędu.',
                title: 'Aktywna pula wielosilnikowa — silniki podrzędne dziedziczą swoją konfigurację.',
                tone: 'neutral',
                icon: <Layers size={15} />,
              },
            });
          }

          if (p === 'Disabled') {
            return renderActiveEngineCard({
              cleanId: 'Disabled',
              icon: <Languages size={14} className="text-[var(--fg-dim)] shrink-0" />,
              openCardId: null,
              statusSummary: {
                sectionTitle: 'Tłumaczenie wyłączone',
                sectionDescription:
                  'Aplikacja działa w trybie samego rozpoznawania tekstu (OCR) bez wysyłania zapytań do tłumaczy.',
                title: 'Tłumaczenie jest wyłączone — rozpoznany tekst nie jest przekazywany do tłumaczy.',
                tone: 'neutral',
              },
            });
          }

          if (hasConfig) {
            return renderActiveEngineCard({
              cleanId: dynamicTrans ? `dynamic:${dynamicTrans.id}` : cleanTransId,
              titleName: dynamicTrans?.name,
              icon: <Languages size={14} className="text-[var(--accent)] shrink-0" />,
              dynamicSchema: dynamicTrans?.configSchema,
              rendererFooter:
                cleanTransId === 'custom_llm_translator' ? (
                  <div className="px-4 py-3 flex items-center justify-between gap-2 bg-[var(--control-bg)]/20">
                    <span className="text-[11px] text-[var(--fg-dim)]">
                      Zarządzaj zaawansowanymi profilami modeli w zakładce AI &amp; LLM.
                    </span>
                    <button
                      type="button"
                      onClick={onNavigateToLlm}
                      className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1 cursor-pointer"
                    >
                      <span>Ustawienia LLM</span>
                      <ArrowRight size={11} />
                    </button>
                  </div>
                ) : undefined,
            });
          }

          return renderActiveEngineCard({
            cleanId: cleanTransId,
            titleName: dynamicTrans?.name || p,
            icon: <Languages size={14} className="text-[var(--accent)] shrink-0" />,
            openCardId: p,
            statusSummary: {
              sectionTitle: dynamicTrans?.name || p,
              sectionDescription:
                dynamicTrans?.description ||
                'Moduł tłumaczenia bez dodatkowych parametrów konfiguracyjnych.',
              title: 'Silnik gotowy do użycia — nie wymaga dodatkowej konfiguracji.',
              tone: 'neutral',
              icon: <Languages size={15} />,
            },
          });
        })()}
      </SettingSection>

      {(() => {
        const transActiveProviderId = normalizePluginId(
          normalizedTranslationProvider || formData.translation.active_provider || 'GoogleFree'
        );
        const transActiveDesc = getPluginDescriptor(transActiveProviderId);
        const transActiveReq = transActiveDesc.capabilities?.modelRequirement;
        const transActiveModelId = transActiveReq
          ? resolvePluginModelId(transActiveProviderId, transActiveDesc, formData)
          : '';
        const transActiveStatusKey = transActiveReq ? `${transActiveReq.engine}:${transActiveModelId}` : '';
        const transActiveModelStatus = transActiveReq ? modelStatuses[transActiveStatusKey] : undefined;
        const isTransModelMissing = Boolean(
          transActiveReq &&
            transActiveModelStatus &&
            (!transActiveModelStatus.installed || (transActiveReq.isBinaryTool && !transActiveModelStatus.has_binary))
        );
        const isTransModelDownloading = Boolean(transActiveReq && modelDownloading[transActiveStatusKey]);

        return (
          <TranslationTestSection
            activeProvider={formData.translation.active_provider || 'GoogleFree'}
            normalizedProvider={normalizedTranslationProvider || 'GoogleFree'}
            sourceLanguage={formData.translation.source_language || 'auto'}
            targetLanguage={formData.translation.target_language || 'Polish'}
            deeplApiKey={formData.translation.deepl_api_key}
            disabledPlugins={formData.disabled_plugins}
            dynamicTranslators={dynamicTranslators}
            isModelMissing={isTransModelMissing}
            missingReason={t('settings.translationModelMissingNotice', {
              engine: transActiveDesc.title || transActiveProviderId,
            })}
            onDownloadModel={
              transActiveReq ? () => onDownloadModel(transActiveReq.engine, transActiveModelId) : undefined
            }
            isDownloadingModel={isTransModelDownloading}
          />
        );
      })()}

      <SettingSection title="Nasłuch schowka (Clipboard Watcher)">
        <SettingRow
          label="Automatyczny nasłuch schowka"
          description="Przechwytuj i tłumacz kopiowany tekst ze schowka systemowego"
          control={
            <label className="switch">
              <input
                type="checkbox"
                className="switch-input"
                checked={formData.translation.clipboard_watcher_enabled}
                onChange={(e) => updateSetting('translation', 'clipboard_watcher_enabled', e.target.checked)}
              />
              <span className="switch-track" />
            </label>
          }
        />

        <SettingRow
          label="Automatyczne tłumaczenie po skopiowaniu"
          description="Natychmiast wykonaj tłumaczenie po wykryciu nowego tekstu"
          control={
            <label className="switch">
              <input
                type="checkbox"
                className="switch-input"
                checked={formData.translation.clipboard_watcher_auto_translate}
                onChange={(e) => updateSetting('translation', 'clipboard_watcher_auto_translate', e.target.checked)}
              />
              <span className="switch-track" />
            </label>
          }
        />
      </SettingSection>

      <SettingSection title="Dedykowane wtyczki tłumaczeń">
        <SettingRow
          label="DeepL Translator"
          description="Oficjalny silnik tłumaczeń neuronowych DeepL (Free / Pro API)"
          badge={
            formData.translation.deepl_api_key ? (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium border border-emerald-500/30">
                Skonfigurowany
              </span>
            ) : (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30">
                Wymaga klucza API
              </span>
            )
          }
          control={
            <button
              type="button"
              onClick={() => onNavigateToPluginSettings('deepl_translator')}
              className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
              title="Otwórz pełne ustawienia wtyczki DeepL"
            >
              <Settings size={12} />
              <span>Konfiguruj wtyczkę</span>
              <ArrowRight size={11} />
            </button>
          }
        />

        <SettingRow
          label="Modele LLM & Sztuczna Inteligencja"
          description="Tłumaczenia kontekstowe oparte na modelach OpenAI, Groq, Gemini, Ollama, Claude, DeepSeek"
          badge={
            formData.llm?.api_key ||
            formData.translation.openai_api_key ||
            formData.llm?.provider_preset === 'ollama' ||
            formData.llm?.provider_preset === 'lm_studio' ? (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 font-medium border border-purple-500/30">
                Centrum LLM
              </span>
            ) : (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium border border-amber-500/30">
                Wymaga konfiguracji
              </span>
            )
          }
          control={
            <button
              type="button"
              onClick={onNavigateToLlm}
              className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5 text-[var(--accent)] hover:text-white"
              title="Przejdź do konfiguracji modeli LLM & AI"
            >
              <Bot size={12} />
              <span>Konfiguruj modele LLM</span>
              <ArrowRight size={11} />
            </button>
          }
        />

        <SettingRow
          label="Grok Web Translator"
          description="Tłumaczenie oparte o silnik xAI Grok z automatyczną sesją przeglądarki"
          badge={
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 font-medium border border-blue-500/30">
              Wtyczka DLL
            </span>
          }
          control={
            <button
              type="button"
              onClick={() => onNavigateToPluginSettings('grok_translator')}
              className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
              title="Otwórz pełne ustawienia wtyczki Grok"
            >
              <Settings size={12} />
              <span>Konfiguruj wtyczkę</span>
              <ArrowRight size={11} />
            </button>
          }
        />

        <SettingRow
          label="Dynamiczne wtyczki tłumaczeń"
          description="Zarządzaj wtyczkami internetowymi i scraperami QuickJS"
          badge={
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)] font-medium border border-[var(--accent)]/30">
              {dynamicTranslators.length} wtyczek JS
            </span>
          }
          control={
            <button
              type="button"
              onClick={onNavigateToInstalledPlugins}
              className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
              title="Przejdź do zakładki Wtyczki"
            >
              <Layers size={12} />
              <span>Przeglądaj wtyczki</span>
              <ArrowRight size={11} />
            </button>
          }
        />
      </SettingSection>
    </div>
  );
};
