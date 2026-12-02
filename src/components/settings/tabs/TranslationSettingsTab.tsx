import React, { useState } from 'react';
import { ArrowRight, BookOpen, Bot, Languages, Layers, Puzzle } from 'lucide-react';
import type {
  AppSettings,
  DynamicExtensionInfo,
  ModelStatus,
  NativePluginInfo,
  PluginConfigField,
} from '../../../types';
import { useTranslation } from '../../../i18n';
import { CollapsibleCard, SettingRow, SettingSection, Switch } from '../../../shared-ui';
import { LanguageSelect } from '../../common/LanguageSelect';
import { SearchableSelect } from '../../common/SearchableSelect';
import { buildTranslationSelectGroups } from '../../../utils/engineCategories';
import {
  getPluginDescriptor,
  normalizePluginId,
  resolvePluginModelState,
} from '../../../utils/pluginSchemas';
import type { ActiveEngineStatusSummary } from '../../common/ActiveEngineConfigCard';
import { TranslationTestSection } from '../EngineTestSections';
import { PluginShortcutRow } from '../PluginShortcutRow';
import { SettingsSubTabBar } from '../SettingsSubTabBar';
import { GlossaryManagerSection } from './GlossaryManagerSection';
import { TextCleanupRulesSection } from './TextCleanupRulesSection';
import { TranslationMemoryManagerSection } from './TranslationMemoryManagerSection';
import type { LanguagePreset } from '../../../utils/languages';

export type TranslationSettingsSubTab = 'engine' | 'behavior';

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
  activeSubTab?: TranslationSettingsSubTab;
  onSubTabChange?: (subTab: TranslationSettingsSubTab) => void;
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
  activeSubTab: activeSubTabProp,
  onSubTabChange,
}) => {
  const { t } = useTranslation();
  const [localSubTab, setLocalSubTab] = useState<TranslationSettingsSubTab>('engine');
  const [pluginsOpen, setPluginsOpen] = useState(false);
  const subTab = activeSubTabProp ?? localSubTab;
  const setSubTab = (next: TranslationSettingsSubTab) => {
    if (onSubTabChange) onSubTabChange(next);
    else setLocalSubTab(next);
  };

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div>
          <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
            {t('settings.translationTabTitle')}
          </h2>
          <p className="text-xs text-[var(--fg-dim)] mt-1">
            {t('settings.translationTabDesc')}
          </p>
        </div>

        <SettingsSubTabBar<TranslationSettingsSubTab>
          activeId={subTab}
          onChange={setSubTab}
          items={[
            {
              id: 'engine',
              label: t('settings.subTabEngineAndLanguages'),
              icon: <Languages size={13} />,
            },
            {
              id: 'behavior',
              label: t('settings.translationSubTabBehaviorAndMemory'),
              icon: <BookOpen size={13} />,
            },
          ]}
        />
      </div>

      {subTab === 'engine' && (
        <>
          <SettingSection title={t('settings.translationDefaultProviderSection')}>
        <SettingRow
          label={t('settings.translationActiveEngineLabel')}
          description={t('settings.translationActiveEngineDesc')}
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
              placeholder={t('settings.translationSelectPlaceholder')}
              className="w-72 sm:w-80"
            />
          }
        />

        <SettingRow
          label={t('settings.translationDefaultPairLabel')}
          description={t('settings.translationDefaultPairDesc')}
          control={
            <div className="flex flex-wrap items-stretch gap-2">
              <LanguageSelect
                value={formData.translation.source_language}
                onChange={(lang) => updateSetting('translation', 'source_language', lang)}
                includeAuto={true}
                className="w-36"
              />
              <ArrowRight size={13} className="text-[var(--fg-dim)] shrink-0 self-center" />
              <LanguageSelect
                value={formData.translation.target_language}
                onChange={(lang) => updateSetting('translation', 'target_language', lang)}
                className="w-36"
              />
              <button
                type="button"
                onClick={onOpenLanguagePresets}
                className="btn-secondary !py-0 !px-3 h-[36px] text-xs"
                title={t('settings.translationPresetsTooltip')}
              >
                {t('settings.translationPresetsBtn')}
              </button>
            </div>
          }
        />

        <SettingRow
          label={t('settings.translationQuickPresetsLabel')}
          description={t('settings.translationQuickPresetsDesc')}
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
                sectionDescription: t('settings.translationGoogleFreeDesc'),
                title: t('settings.engineReadyNoKeysOrModels'),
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
                sectionTitle: t('settings.translationMultiPoolTitle'),
                sectionDescription: t('settings.translationMultiPoolDesc'),
                title: t('settings.translationMultiPoolStatus'),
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
                sectionTitle: t('settings.translationDisabledTitle'),
                sectionDescription: t('settings.translationDisabledDesc'),
                title: t('settings.translationDisabledStatus'),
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
                      {t('settings.translationLlmFooterHint')}
                    </span>
                    <button
                      type="button"
                      onClick={onNavigateToLlm}
                      className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1 cursor-pointer"
                    >
                      <span>{t('settings.translationLlmSettingsBtn')}</span>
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
                dynamicTrans?.description || t('settings.translationNoExtraConfigDesc'),
              title: t('settings.engineReadyNoExtraConfig'),
              tone: 'neutral',
              icon: <Languages size={15} />,
            },
          });
        })()}
      </SettingSection>

      {(() => {
        const {
          cleanId: transActiveProviderId,
          descriptor: transActiveDesc,
          requirement: transActiveReq,
          modelId: transActiveModelId,
          isModelMissing: isTransModelMissing,
          isDownloading: isTransModelDownloading,
        } = resolvePluginModelState({
          pluginId:
            normalizedTranslationProvider || formData.translation.active_provider || 'GoogleFree',
          formData,
          modelStatuses,
          modelDownloading,
        });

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

      <CollapsibleCard
        title={t('settings.translationDedicatedPluginsSection')}
        icon={<Puzzle size={15} className="text-[var(--accent)] shrink-0" />}
        isCollapsed={!pluginsOpen}
        onToggleCollapse={() => setPluginsOpen((prev) => !prev)}
        bodyClassName="!p-0"
      >
        <PluginShortcutRow
          label="DeepL Translator"
          description={t('settings.translationPluginDeeplDesc')}
          badgeLabel={
            formData.translation.deepl_api_key
              ? t('settings.badgeConfigured')
              : t('settings.badgeRequiresApiKey')
          }
          badgeTone={formData.translation.deepl_api_key ? 'success' : 'warning'}
          buttonTooltip={t('settings.configurePluginTooltip', { name: 'DeepL' })}
          onClick={() => onNavigateToPluginSettings('deepl_translator')}
        />

        {(() => {
          const llmConfigured = Boolean(
            formData.llm?.api_key ||
              formData.translation.openai_api_key ||
              formData.llm?.provider_preset === 'ollama' ||
              formData.llm?.provider_preset === 'lm_studio'
          );
          return (
            <PluginShortcutRow
              label={t('settings.llmTabTitle')}
              description={t('settings.translationPluginLlmDesc')}
              badgeLabel={
                llmConfigured ? t('settings.badgeLlmHub') : t('settings.badgeRequiresConfig')
              }
              badgeTone={llmConfigured ? 'purple' : 'warning'}
              buttonIcon={<Bot size={12} />}
              buttonLabel={t('settings.translationConfigureLlmBtn')}
              buttonClassName="text-[var(--accent)] hover:text-white"
              buttonTooltip={t('settings.translationConfigureLlmTooltip')}
              onClick={onNavigateToLlm}
            />
          );
        })()}

        <PluginShortcutRow
          label="Grok Web Translator"
          description={t('settings.translationPluginGrokDesc')}
          badgeLabel={t('settings.badgeDllPlugin')}
          badgeTone="blue"
          buttonTooltip={t('settings.configurePluginTooltip', { name: 'Grok' })}
          onClick={() => onNavigateToPluginSettings('grok_translator')}
        />

        <PluginShortcutRow
          label={t('settings.translationDynamicPluginsLabel')}
          description={t('settings.translationDynamicPluginsDesc')}
          badgeLabel={t('settings.translationJsPluginsCount', {
            count: dynamicTranslators.length,
          })}
          badgeTone="accent"
          buttonIcon={<Layers size={12} />}
          buttonLabel={t('settings.translationBrowsePluginsBtn')}
          buttonTooltip={t('settings.translationBrowsePluginsTooltip')}
          onClick={onNavigateToInstalledPlugins}
        />
      </CollapsibleCard>
      </>
      )}

      {subTab === 'behavior' && (
        <>
          <SettingSection title={t('settings.translationClipboardSection')}>
            <SettingRow
              label={t('settings.translationClipboardEnableLabel')}
              description={t('settings.translationClipboardEnableDesc')}
              control={
                <Switch
                  checked={Boolean(formData.translation.clipboard_watcher_enabled)}
                  onChange={(checked) => updateSetting('translation', 'clipboard_watcher_enabled', checked)}
                />
              }
            />

            <SettingRow
              label={t('settings.translationClipboardAutoLabel')}
              description={t('settings.translationClipboardAutoDesc')}
              control={
                <Switch
                  checked={Boolean(formData.translation.clipboard_watcher_auto_translate)}
                  onChange={(checked) =>
                    updateSetting('translation', 'clipboard_watcher_auto_translate', checked)
                  }
                />
              }
            />
          </SettingSection>

          <GlossaryManagerSection
            enabled={Boolean(formData.translation.glossary_enabled)}
            entries={formData.translation.glossary_entries || []}
            sourceLanguage={formData.translation.source_language || 'auto'}
            targetLanguage={formData.translation.target_language || 'Polish'}
            onToggleEnabled={(checked) => updateSetting('translation', 'glossary_enabled', checked)}
            onChangeEntries={(entries) => updateSetting('translation', 'glossary_entries', entries)}
          />

          <TextCleanupRulesSection
            enabled={Boolean(formData.translation.cleanup_rules_enabled)}
            rules={formData.translation.cleanup_rules || []}
            onToggleEnabled={(checked) => updateSetting('translation', 'cleanup_rules_enabled', checked)}
            onChangeRules={(rules) => updateSetting('translation', 'cleanup_rules', rules)}
          />

          <TranslationMemoryManagerSection />
        </>
      )}
    </div>
  );
};
