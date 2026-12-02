import React, { useState } from 'react';
import { Camera, Plus, Puzzle, Sparkles, Trash2 } from 'lucide-react';
import type {
  AppSettings,
  DynamicExtensionInfo,
  ModelStatus,
  RegexRule,
  TextCleanSettings,
} from '../../../types';
import { useTranslation } from '../../../i18n';
import { CollapsibleCard, SettingRow, SettingSection } from '../../../shared-ui';
import { SearchableSelect, type SearchableSelectGroup } from '../../common/SearchableSelect';
import { canonicalizeOcrId } from '../../../utils/engineCategories';
import {
  getPluginDescriptor,
  normalizePluginId,
  resolvePluginModelState,
} from '../../../utils/pluginSchemas';
import { OcrTestSection } from '../EngineTestSections';
import { PluginShortcutRow } from '../PluginShortcutRow';
import { SettingsSubTabBar } from '../SettingsSubTabBar';
import type { RenderActiveEngineCardArgs } from './TranslationSettingsTab';

export type OcrSettingsSubTab = 'engine' | 'behavior';

export interface OcrSettingsTabProps {
  formData: AppSettings;
  ocrSelectGroups: SearchableSelectGroup[];
  dynamicOcrEngines: DynamicExtensionInfo[];
  modelStatuses: Record<string, ModelStatus | null>;
  modelDownloading: Record<string, boolean>;
  testFilterInput: string;
  testFilterOutput: string;
  onTestFilterInputChange: (val: string) => void;
  updateSetting: <S extends 'ocr', F extends keyof AppSettings[S]>(
    section: S,
    field: F,
    value: AppSettings[S][F]
  ) => void;
  renderActiveEngineCard: (args: RenderActiveEngineCardArgs) => React.ReactNode;
  onNavigateToPluginSettings: (pluginId: string) => void;
  onDownloadModel: (engine: string, modelId: string) => void;
  activeSubTab?: OcrSettingsSubTab;
  onSubTabChange?: (subTab: OcrSettingsSubTab) => void;
}

export const OcrSettingsTab: React.FC<OcrSettingsTabProps> = ({
  formData,
  ocrSelectGroups,
  dynamicOcrEngines,
  modelStatuses,
  modelDownloading,
  testFilterInput,
  testFilterOutput,
  onTestFilterInputChange,
  updateSetting,
  renderActiveEngineCard,
  onNavigateToPluginSettings,
  onDownloadModel,
  activeSubTab: activeSubTabProp,
  onSubTabChange,
}) => {
  const { t } = useTranslation();
  const [localSubTab, setLocalSubTab] = useState<OcrSettingsSubTab>('engine');
  const [pluginsOpen, setPluginsOpen] = useState(false);
  const subTab = activeSubTabProp ?? localSubTab;
  const setSubTab = (next: OcrSettingsSubTab) => {
    if (onSubTabChange) onSubTabChange(next);
    else setLocalSubTab(next);
  };

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div>
          <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
            {t('settings.ocrTabTitle')}
          </h2>
          <p className="text-xs text-[var(--fg-dim)] mt-1">
            {t('settings.ocrTabDesc')}
          </p>
        </div>

        <SettingsSubTabBar<OcrSettingsSubTab>
          activeId={subTab}
          onChange={setSubTab}
          items={[
            {
              id: 'engine',
              label: t('settings.subTabEngineAndModel'),
              icon: <Camera size={13} />,
            },
            {
              id: 'behavior',
              label: t('settings.ocrSubTabTextCleanup'),
              icon: <Sparkles size={13} />,
            },
          ]}
        />
      </div>

      {subTab === 'engine' && (
        <>
          <SettingSection title={t('settings.ocrDefaultEngineSection')}>
        <SettingRow
          label={t('settings.ocrDefaultEngineLabel')}
          description={t('settings.ocrDefaultEngineDesc')}
          control={
            <SearchableSelect
              id="active-ocr-engine"
              value={canonicalizeOcrId(formData.ocr.active_engine || 'windows_ocr')}
              onChange={(val) => updateSetting('ocr', 'active_engine', val)}
              groups={ocrSelectGroups}
              placeholder={t('settings.ocrSelectPlaceholder')}
              searchPlaceholder={t('settings.ocrSearchPlaceholder')}
              className="w-72 sm:w-80"
            />
          }
        />

        {/* Contextual OCR status & configuration card */}
        {(() => {
          const activeOcrId = canonicalizeOcrId(formData.ocr.active_engine || 'windows_ocr');
          const cleanOcrId = normalizePluginId(activeOcrId.replace(/^plugin:/, ''));
          const dynamicOcr = dynamicOcrEngines.find((d) => normalizePluginId(d.id) === cleanOcrId);
          const ocrDesc = getPluginDescriptor(cleanOcrId, dynamicOcr?.configSchema);
          const hasConfig = ocrDesc.schema.length > 0 || Boolean(ocrDesc.capabilities?.modelRequirement);

          if (activeOcrId === 'windows_ocr') {
            return renderActiveEngineCard({
              cleanId: 'windows_ocr',
              icon: <Camera size={14} className="text-[var(--accent)] shrink-0" />,
              statusSummary: {
                sectionTitle: 'Windows Media OCR (WinRT)',
                sectionDescription: t('settings.ocrWindowsDesc'),
                title: t('settings.engineReadyNoKeysOrModels'),
                tone: 'ready',
              },
            });
          }

          if (activeOcrId === 'google_free') {
            return renderActiveEngineCard({
              cleanId: 'google_free',
              icon: <Camera size={14} className="text-[var(--accent)] shrink-0" />,
              openCardId: 'google_vision_free',
              statusSummary: {
                sectionTitle: 'Google Vision Free Proxy',
                sectionDescription: t('settings.ocrGoogleFreeDesc'),
                title: t('settings.engineReadyNoKeysOrFiles'),
                tone: 'ready',
              },
            });
          }

          if (hasConfig) {
            return renderActiveEngineCard({
              cleanId: cleanOcrId,
              titleName: dynamicOcr?.name,
              icon: <Puzzle size={14} className="text-[var(--accent)] shrink-0" />,
              dynamicSchema: dynamicOcr?.configSchema,
            });
          }

          return renderActiveEngineCard({
            cleanId: cleanOcrId,
            titleName: dynamicOcr?.name || activeOcrId,
            icon: <Puzzle size={14} className="text-[var(--accent)] shrink-0" />,
            openCardId: activeOcrId,
            statusSummary: {
              sectionTitle: dynamicOcr?.name || activeOcrId,
              sectionDescription: dynamicOcr?.description || t('settings.ocrNoExtraConfigDesc'),
              title: t('settings.engineReadyNoExtraConfig'),
              tone: 'neutral',
              icon: <Puzzle size={15} />,
            },
          });
        })()}
      </SettingSection>

      {(() => {
        const {
          cleanId: ocrActiveEngineId,
          descriptor: ocrActiveDesc,
          requirement: ocrActiveReq,
          modelId: ocrActiveModelId,
          isModelMissing: isOcrModelMissing,
          isDownloading: isOcrModelDownloading,
        } = resolvePluginModelState({
          pluginId: formData.ocr.active_engine || 'windows_ocr',
          formData,
          modelStatuses,
          modelDownloading,
        });

        return (
          <OcrTestSection
            activeEngine={formData.ocr.active_engine || 'windows_ocr'}
            sourceLanguage={formData.translation.source_language || 'auto'}
            isMultiEngine={Boolean(formData.ocr.is_multi_engine)}
            dynamicOcrEngines={dynamicOcrEngines}
            isModelMissing={isOcrModelMissing}
            missingReason={
              ocrActiveReq?.isBinaryTool
                ? t('settings.ocrBinaryMissingNotice', {
                    engine: ocrActiveDesc.title || ocrActiveEngineId,
                  })
                : t('settings.ocrModelMissingNotice', {
                    engine: ocrActiveDesc.title || ocrActiveEngineId,
                  })
            }
            onDownloadModel={
              ocrActiveReq ? () => onDownloadModel(ocrActiveReq.engine, ocrActiveModelId) : undefined
            }
            isDownloadingModel={isOcrModelDownloading}
          />
        );
      })()}

      <CollapsibleCard
        title={t('settings.ocrDedicatedPluginsSection')}
        icon={<Puzzle size={15} className="text-[var(--accent)] shrink-0" />}
        isCollapsed={!pluginsOpen}
        onToggleCollapse={() => setPluginsOpen((prev) => !prev)}
        bodyClassName="!p-0"
      >
        {!formData.disabled_plugins?.includes('one_ocr') && (
          <PluginShortcutRow
            label="Windows OneOCR (Snipping Tool / Photos AI)"
            description={t('settings.ocrPluginOneOcrDesc')}
            badgeLabel="Windows 11 AI"
            badgeTone="info"
            buttonTooltip={t('settings.configurePluginTooltip', { name: 'Windows OneOCR' })}
            onClick={() => onNavigateToPluginSettings('one_ocr')}
          />
        )}

        {!formData.disabled_plugins?.includes('tesseract_ocr') && (
          <PluginShortcutRow
            label="Tesseract OCR"
            description={t('settings.ocrPluginTesseractDesc')}
            badgeLabel={
              modelStatuses['tesseract_ocr:tesseract']?.installed
                ? t('settings.badgeConfigured')
                : t('settings.badgeRequiresPath')
            }
            badgeTone={modelStatuses['tesseract_ocr:tesseract']?.installed ? 'success' : 'warning'}
            buttonTooltip={t('settings.configurePluginTooltip', { name: 'Tesseract OCR' })}
            onClick={() => onNavigateToPluginSettings('tesseract_ocr')}
          />
        )}

        {!formData.disabled_plugins?.includes('capture2text_ocr') && (
          <PluginShortcutRow
            label="Capture2Text CLI"
            description={t('settings.ocrPluginCapture2TextDesc')}
            badgeLabel={
              modelStatuses['capture2text_ocr:capture2text']?.installed
                ? t('settings.badgeConfigured')
                : t('settings.badgeRequiresPath')
            }
            badgeTone={
              modelStatuses['capture2text_ocr:capture2text']?.installed ? 'success' : 'warning'
            }
            buttonTooltip={t('settings.configurePluginTooltip', { name: 'Capture2Text' })}
            onClick={() => onNavigateToPluginSettings('capture2text_ocr')}
          />
        )}

        {!formData.disabled_plugins?.includes('pp_ocrv6') && (
          <PluginShortcutRow
            label="PP-OCRv6 (PaddlePaddle ONNX)"
            description={t('settings.ocrPluginPpOcrv6Desc')}
            badgeLabel={
              (formData.ocr.pp_ocrv6_tier === 'base'
                ? 'MEDIUM'
                : formData.ocr.pp_ocrv6_tier?.toUpperCase()) || 'SMALL'
            }
            badgeTone="success"
            buttonTooltip={t('settings.configurePluginTooltip', { name: 'PP-OCRv6' })}
            onClick={() => onNavigateToPluginSettings('pp_ocrv6')}
          />
        )}

        {!formData.disabled_plugins?.includes('pp_doclayout') && (
          <PluginShortcutRow
            label={t('settings.ocrPluginDocLayoutLabel')}
            description={t('settings.ocrPluginDocLayoutDesc')}
            badgeLabel="DocLayout ONNX"
            badgeTone="purple"
            buttonTooltip={t('settings.configurePluginTooltip', { name: 'PP-DocLayout' })}
            onClick={() => onNavigateToPluginSettings('pp_doclayout')}
          />
        )}

        {!formData.disabled_plugins?.includes('mirage_ocr') && (
          <PluginShortcutRow
            label="Mirage OCR (Cactus Compute VLM)"
            description={t('settings.ocrPluginMirageDesc')}
            badgeLabel="VLM Model"
            badgeTone="warning"
            buttonTooltip={t('settings.configurePluginTooltip', { name: 'Mirage OCR' })}
            onClick={() => onNavigateToPluginSettings('mirage_ocr')}
          />
        )}

        {!formData.disabled_plugins?.includes('baidu_ocr') && (
          <PluginShortcutRow
            label="Baidu AIP OCR"
            description={t('settings.ocrPluginBaiduDesc')}
            badgeLabel={
              formData.ocr.baidu_api_key
                ? t('settings.badgeConfigured')
                : t('settings.badgeRequiresApiKey')
            }
            badgeTone={formData.ocr.baidu_api_key ? 'success' : 'warning'}
            buttonTooltip={t('settings.configurePluginTooltip', { name: 'Baidu OCR' })}
            onClick={() => onNavigateToPluginSettings('baidu_ocr')}
          />
        )}

        {!formData.disabled_plugins?.includes('google_vision_ocr') && (
          <PluginShortcutRow
            label="Google Cloud Vision OCR"
            description={t('settings.ocrPluginGoogleVisionDesc')}
            badgeLabel={
              formData.ocr.google_vision_creds_path
                ? t('settings.badgeConfigured')
                : t('settings.badgeRequiresCredentials')
            }
            badgeTone={formData.ocr.google_vision_creds_path ? 'success' : 'warning'}
            buttonTooltip={t('settings.configurePluginTooltip', { name: 'Google Cloud Vision' })}
            onClick={() => onNavigateToPluginSettings('google_vision_ocr')}
          />
        )}
      </CollapsibleCard>
      </>
      )}

      {subTab === 'behavior' && (
        <SettingSection title={t('settings.ocrFiltersSection')}>
        {(() => {
          const cleanConf: TextCleanSettings = formData.ocr.text_clean || {
            enabled: true,
            remove_duplicate_chars: false,
            max_duplicate_chars: 2,
            trim_symbols_noise: true,
            remove_empty_lines: true,
            remove_dialogue_brackets: false,
            custom_rules: [],
          };

          const updateClean = (next: TextCleanSettings) => {
            updateSetting('ocr', 'text_clean', next);
          };

          return (
            <>
              <SettingRow
                label={t('settings.ocrFilterMasterLabel')}
                description={t('settings.ocrFilterMasterDesc')}
                tooltipText={t('tooltips.textCleanMaster')}
                control={
                  <label className="switch">
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={cleanConf.enabled}
                      onChange={(e) => updateClean({ ...cleanConf, enabled: e.target.checked })}
                    />
                    <span className="switch-track" />
                  </label>
                }
              />

              <SettingRow
                label={t('settings.ocrFilterDuplicatesLabel')}
                description={t('settings.ocrFilterDuplicatesDesc')}
                tooltipText={t('tooltips.cleanDuplicateChars')}
                control={
                  <label className="switch">
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={cleanConf.remove_duplicate_chars}
                      onChange={(e) => updateClean({ ...cleanConf, remove_duplicate_chars: e.target.checked })}
                    />
                    <span className="switch-track" />
                  </label>
                }
              />

              <SettingRow
                label={t('settings.ocrFilterNoiseLabel')}
                description={t('settings.ocrFilterNoiseDesc')}
                tooltipText={t('tooltips.cleanSymbolsNoise')}
                control={
                  <label className="switch">
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={cleanConf.trim_symbols_noise}
                      onChange={(e) => updateClean({ ...cleanConf, trim_symbols_noise: e.target.checked })}
                    />
                    <span className="switch-track" />
                  </label>
                }
              />

              <SettingRow
                label={t('settings.ocrFilterEmptyLinesLabel')}
                description={t('settings.ocrFilterEmptyLinesDesc')}
                tooltipText={t('tooltips.cleanEmptyLines')}
                control={
                  <label className="switch">
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={cleanConf.remove_empty_lines}
                      onChange={(e) => updateClean({ ...cleanConf, remove_empty_lines: e.target.checked })}
                    />
                    <span className="switch-track" />
                  </label>
                }
              />

              <SettingRow
                label={t('settings.ocrFilterBracketsLabel')}
                description={t('settings.ocrFilterBracketsDesc')}
                tooltipText={t('tooltips.cleanDialogueBrackets')}
                control={
                  <label className="switch">
                    <input
                      type="checkbox"
                      className="switch-input"
                      checked={cleanConf.remove_dialogue_brackets}
                      onChange={(e) => updateClean({ ...cleanConf, remove_dialogue_brackets: e.target.checked })}
                    />
                    <span className="switch-track" />
                  </label>
                }
              />

              {/* RegEx Rules Table */}
              <div className="p-4 border-t border-[var(--border)]/35 space-y-3 bg-[var(--control-bg)]/10">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--fg-heading)]">
                    {t('settings.ocrRegexRulesHeader')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const newRule: RegexRule = {
                        id: `rule_${Date.now()}`,
                        name: t('settings.ocrRegexNewRuleName'),
                        pattern: '',
                        replacement: '',
                        enabled: true,
                      };
                      updateClean({
                        ...cleanConf,
                        custom_rules: [...(cleanConf.custom_rules || []), newRule],
                      });
                    }}
                    className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5"
                  >
                    <Plus size={12} /> {t('settings.ocrRegexAddRule')}
                  </button>
                </div>

                {!cleanConf.custom_rules || cleanConf.custom_rules.length === 0 ? (
                  <div className="text-xs text-[var(--fg-dim)] py-2 opacity-75">
                    {t('settings.ocrRegexNoRules')}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {cleanConf.custom_rules.map((rule, idx) => (
                      <div
                        key={rule.id}
                        className="flex items-center gap-2 p-2 rounded bg-[var(--control-bg)]/40 border border-[var(--border)] text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={(e) => {
                            const next = [...cleanConf.custom_rules];
                            next[idx] = { ...next[idx], enabled: e.target.checked };
                            updateClean({ ...cleanConf, custom_rules: next });
                          }}
                        />
                        <input
                          type="text"
                          value={rule.name}
                          onChange={(e) => {
                            const next = [...cleanConf.custom_rules];
                            next[idx] = { ...next[idx], name: e.target.value };
                            updateClean({ ...cleanConf, custom_rules: next });
                          }}
                          placeholder={t('settings.ocrRegexNamePlaceholder')}
                          className="w-1/4 px-2 py-1 bg-[var(--bg)] border border-[var(--border)] rounded text-[var(--fg)]"
                        />
                        <input
                          type="text"
                          value={rule.pattern}
                          onChange={(e) => {
                            const next = [...cleanConf.custom_rules];
                            next[idx] = { ...next[idx], pattern: e.target.value };
                            updateClean({ ...cleanConf, custom_rules: next });
                          }}
                          placeholder={t('settings.ocrRegexPatternPlaceholder')}
                          className="flex-1 px-2 py-1 bg-[var(--bg)] border border-[var(--border)] rounded font-mono text-[var(--fg)]"
                        />
                        <input
                          type="text"
                          value={rule.replacement}
                          onChange={(e) => {
                            const next = [...cleanConf.custom_rules];
                            next[idx] = { ...next[idx], replacement: e.target.value };
                            updateClean({ ...cleanConf, custom_rules: next });
                          }}
                          placeholder={t('settings.ocrRegexReplacementPlaceholder')}
                          className="w-1/4 px-2 py-1 bg-[var(--bg)] border border-[var(--border)] rounded font-mono text-[var(--fg)]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const next = cleanConf.custom_rules.filter((_, i) => i !== idx);
                            updateClean({ ...cleanConf, custom_rules: next });
                          }}
                          className="p-1 text-[var(--fg-dim)] hover:text-red-400"
                          aria-label={t('settings.ocrRegexDeleteRule')}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Live Playground */}
                <div className="pt-2">
                  <label className="text-[11px] text-[var(--fg-dim)] block mb-1">
                    {t('settings.ocrFilterPlaygroundLabel')}
                  </label>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                    <textarea
                      rows={2}
                      value={testFilterInput}
                      onChange={(e) => onTestFilterInputChange(e.target.value)}
                      className="w-full p-2 rounded bg-[var(--bg)] border border-[var(--border)] font-mono text-xs text-[var(--fg)] resize-none"
                      placeholder={t('settings.ocrFilterPlaygroundInputPlaceholder')}
                    />
                    <div className="w-full p-2 rounded bg-[var(--bg)] border border-[var(--border)] font-mono text-xs text-emerald-400 min-h-[50px] whitespace-pre-wrap select-text">
                      {testFilterOutput || t('settings.ocrFilterPlaygroundOutputPlaceholder')}
                    </div>
                  </div>
                </div>
              </div>
            </>
          );
        })()}
        </SettingSection>
      )}
    </div>
  );
};
