import React from 'react';
import { useTranslation } from '../../../i18n';
import { SettingRow, SettingSection, Switch } from '../../../shared-ui';
import {
  normalizeSecondaryAlphaPercent,
  normalizeSecondaryScalePercent,
} from '../../../services/subtitleOperations';
import type { AppSettings, DynamicExtensionInfo } from '../../../types';
import { DualSubStylingFields } from '../../subtitles/DualSubStylingFields';
import { SubtitlesTestSection } from '../EngineTestSections';

export interface SubtitlesSettingsTabProps {
  subtitles: AppSettings['subtitles'];
  translation: AppSettings['translation'];
  dynamicTranslators: DynamicExtensionInfo[];
  onUpdateSubtitleSetting: <K extends keyof AppSettings['subtitles']>(
    key: K,
    value: AppSettings['subtitles'][K]
  ) => void;
}

export const SubtitlesSettingsTab: React.FC<SubtitlesSettingsTabProps> = ({
  subtitles,
  translation,
  dynamicTranslators,
  onUpdateSubtitleSetting,
}) => {
  const { t } = useTranslation();

  const scalePercent = normalizeSecondaryScalePercent(subtitles.secondary_scale);
  const alphaPercent = normalizeSecondaryAlphaPercent(subtitles.secondary_alpha);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
          {t('nav.settingsTabs.subtitles', { defaultValue: 'Subtitles' })}
        </h2>
        <p className="text-xs text-[var(--fg-dim)] mt-1">
          {t('settings.subtitlesDesc', {
            defaultValue:
              'Advanced batching (chunking), LLM prompt profiles, and dual subtitles (Dual-Subs).',
          })}
        </p>
      </div>

      <SettingSection
        title={t('settings.chunkingSection', { defaultValue: 'Batch Parameters (Chunking)' })}
      >
        <SettingRow
          label={t('settings.defaultChunkSize', { defaultValue: 'Default batch size (lines)' })}
          description={t('settings.defaultChunkSizeDesc', {
            defaultValue: 'Number of subtitle lines sent per single LLM request',
          })}
          tooltipText={t('tooltips.subtitlesBatchConfig')}
          control={
            <input
              type="number"
              min={5}
              max={100}
              value={subtitles.default_chunk_size}
              onChange={(e) =>
                onUpdateSubtitleSetting('default_chunk_size', parseInt(e.target.value, 10) || 30)
              }
              className="form-input text-xs w-28 text-center font-mono"
            />
          }
        />

        <SettingRow
          label={t('settings.autoSaveInterval', { defaultValue: 'Auto-save interval (minutes)' })}
          description={t('settings.autoSaveIntervalDesc', {
            defaultValue: 'How often translation progress (.progress.json) is saved automatically',
          })}
          control={
            <input
              type="number"
              min={1}
              max={30}
              value={subtitles.auto_save_interval_mins}
              onChange={(e) =>
                onUpdateSubtitleSetting('auto_save_interval_mins', parseInt(e.target.value, 10) || 5)
              }
              className="form-input text-xs w-28 text-center font-mono"
            />
          }
        />

        <SettingRow
          label={t('settings.lineCharLimit', { defaultValue: 'Line character limit' })}
          description={t('settings.lineCharLimitDesc', {
            defaultValue: 'Maximum length of a single subtitle line before wrapping',
          })}
          control={
            <input
              type="number"
              min={20}
              max={120}
              value={subtitles.line_char_limit}
              onChange={(e) =>
                onUpdateSubtitleSetting('line_char_limit', parseInt(e.target.value, 10) || 45)
              }
              className="form-input text-xs w-28 text-center font-mono"
            />
          }
        />
      </SettingSection>

      <SettingSection
        title={t('settings.smartCleanupSection')}
      >
        <SettingRow
          label={t('settings.smartCleanupEnabled')}
          description={t('settings.smartCleanupEnabledDesc')}
          control={
            <span data-testid="settings-smart-cleanup-toggle" className="inline-flex">
              <Switch
                checked={subtitles.smart_cleanup_enabled !== false}
                ariaLabel={t('settings.smartCleanupEnabled')}
                onChange={(checked) => onUpdateSubtitleSetting('smart_cleanup_enabled', checked)}
              />
            </span>
          }
        />

        <SettingRow
          label={t('settings.smartCleanupLearnedRules')}
          description={t('settings.smartCleanupLearnedRulesDesc', {
            count: (subtitles.learned_cleanup_rules || []).length,
          })}
          control={
            <button
              type="button"
              disabled={(subtitles.learned_cleanup_rules || []).length === 0}
              onClick={() => onUpdateSubtitleSetting('learned_cleanup_rules', [])}
              className="btn-secondary !py-1 !px-3 text-xs disabled:opacity-40"
            >
              {t('settings.smartCleanupResetRulesBtn')}
            </button>
          }
        />
      </SettingSection>

      <SettingSection
        title={t('settings.promptProfilesSection', {
          defaultValue: 'Translation Prompt Profiles',
        })}
      >
        <SettingRow
          label={t('settings.activePromptProfile', { defaultValue: 'Active prompt profile' })}
          description={t('settings.activePromptProfileDesc', {
            defaultValue: 'Style and contextual instructions for the LLM model',
          })}
          tooltipText={t('tooltips.promptProfile')}
          control={
            <select
              value={subtitles.prompt_profile}
              onChange={(e) => onUpdateSubtitleSetting('prompt_profile', e.target.value)}
              className="form-input text-xs w-full sm:w-72 cursor-pointer"
            >
              <option value="general">
                {t('settings.promptProfileGeneral', { defaultValue: 'General' })}
              </option>
              <option value="english_polish">
                {t('settings.promptProfileEnPl', {
                  defaultValue: 'English → Polish (Natural dubbing)',
                })}
              </option>
              <option value="chinese_cultivation">
                {t('settings.promptProfileCultivation', {
                  defaultValue: 'Donghua / Xianxia (Cultivation terminology)',
                })}
              </option>
              <option value="custom">
                {t('settings.promptProfileCustom', { defaultValue: 'Custom prompt' })}
              </option>
            </select>
          }
        />

        <SettingRow
          label={t('settings.dubbingThreeStageLabel', {
            defaultValue: 'Three-stage dubbing adaptation (Translate → Reflect → Adapt)',
          })}
          description={t('settings.dubbingThreeStageDesc', {
            defaultValue:
              'Adds a second LLM pass that reviews translation accuracy and tightens lines to fit each subtitle slot (~15 chars/sec). Uses 2× LLM tokens; falls back to pass 1 on error.',
          })}
          control={
            <span data-testid="settings-three-stage-toggle" className="inline-flex">
              <Switch
                checked={Boolean(subtitles.dubbing_three_stage_translation)}
                ariaLabel={t('settings.dubbingThreeStageLabel', {
                  defaultValue: 'Three-stage dubbing adaptation (Translate → Reflect → Adapt)',
                })}
                onChange={(checked) =>
                  onUpdateSubtitleSetting('dubbing_three_stage_translation', checked)
                }
              />
            </span>
          }
        />

        <div className="p-4 border-t border-[var(--border)]/35 bg-[var(--control-bg)]/15 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[13.5px] font-medium text-[var(--fg-heading)]">
              {t('settings.customPromptLabel', {
                defaultValue: 'Customize system instruction (prompt)',
              })}
            </label>
            {subtitles.custom_prompt?.trim() && (
              <button
                type="button"
                onClick={() => onUpdateSubtitleSetting('custom_prompt', '')}
                className="text-[11px] text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer transition-colors"
              >
                {t('common.clear')}
              </button>
            )}
          </div>
          <textarea
            rows={4}
            value={subtitles.custom_prompt || ''}
            onChange={(e) => onUpdateSubtitleSetting('custom_prompt', e.target.value)}
            placeholder={t('settings.customPromptPlaceholder', {
              defaultValue: 'Enter a custom system prompt for the model...',
            })}
            className="form-input text-xs w-full font-mono resize-y"
          />
        </div>
      </SettingSection>

      <SubtitlesTestSection
        promptProfile={subtitles.prompt_profile || 'general'}
        customPrompt={subtitles.custom_prompt}
        activeProvider={translation.active_provider || 'mymemory'}
        sourceLanguage={translation.source_language || 'auto'}
        targetLanguage={translation.target_language || 'Polish'}
        dynamicTranslators={dynamicTranslators}
      />

      <SettingSection
        title={t('settings.dualSubsSection', {
          defaultValue: 'Default Dual Subtitles Settings (Dual Subs)',
        })}
      >
        <SettingRow
          label={t('settings.mergeDualSubs', { defaultValue: 'Merge dual subtitles' })}
          description={t('settings.mergeDualSubsDesc', {
            defaultValue: 'Generate dual-language subtitles (original + translation) by default',
          })}
          control={
            <Switch
              checked={subtitles.merge_dual_subs}
              ariaLabel={t('settings.mergeDualSubs', { defaultValue: 'Merge dual subtitles' })}
              onChange={(checked) => onUpdateSubtitleSetting('merge_dual_subs', checked)}
            />
          }
        />

        <div className={subtitles.merge_dual_subs ? '' : 'opacity-65 transition-opacity'}>
          <DualSubStylingFields
            variant="settings"
            secondaryOnTop={subtitles.secondary_on_top}
            onChangeSecondaryOnTop={(onTop) => onUpdateSubtitleSetting('secondary_on_top', onTop)}
            secondaryScale={scalePercent}
            onChangeSecondaryScale={(val) => onUpdateSubtitleSetting('secondary_scale', val || 80)}
            secondaryAlpha={alphaPercent}
            onChangeSecondaryAlpha={(val) => onUpdateSubtitleSetting('secondary_alpha', val || 0)}
          />
        </div>
      </SettingSection>
    </div>
  );
};
