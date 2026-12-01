import React from 'react';
import { useTranslation } from '../../../i18n';
import { SettingRow, SettingSection } from '../../../shared-ui';
import type { AppSettings, DynamicExtensionInfo } from '../../../types';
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

  const scalePercent = Math.min(
    120,
    Math.max(
      40,
      subtitles.secondary_scale > 0 && subtitles.secondary_scale <= 3
        ? Math.round(subtitles.secondary_scale * 100)
        : Math.round(subtitles.secondary_scale ?? 80)
    )
  );
  const alphaPercent = Math.min(
    90,
    Math.max(
      0,
      subtitles.secondary_alpha > 0 && subtitles.secondary_alpha <= 1
        ? Math.round(subtitles.secondary_alpha * 100)
        : Math.round(subtitles.secondary_alpha ?? 50)
    )
  );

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
            <label className="switch">
              <input
                type="checkbox"
                data-testid="settings-smart-cleanup-toggle"
                className="switch-input"
                checked={subtitles.smart_cleanup_enabled !== false}
                onChange={(e) => onUpdateSubtitleSetting('smart_cleanup_enabled', e.target.checked)}
              />
              <span className="switch-track" />
            </label>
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

        <div className="p-4 border-t border-[var(--border)]/35 bg-[var(--control-bg)]/15 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[11px] text-[var(--fg-dim)] font-medium">
              {t('settings.customPromptLabel', {
                defaultValue: 'Customize system instruction (Prompt):',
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
        activeProvider={translation.active_provider || 'GoogleFree'}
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
            <label className="switch">
              <input
                type="checkbox"
                className="switch-input"
                checked={subtitles.merge_dual_subs}
                onChange={(e) => onUpdateSubtitleSetting('merge_dual_subs', e.target.checked)}
              />
              <span className="switch-track" />
            </label>
          }
        />

        <SettingRow
          label={t('settings.secondaryPosition', {
            defaultValue: 'Secondary subtitle position (original)',
          })}
          description={t('settings.secondaryPositionDesc', {
            defaultValue: 'Where to place the original text relative to the translation',
          })}
          control={
            <select
              value={subtitles.secondary_on_top ? 'top' : 'bottom'}
              onChange={(e) => onUpdateSubtitleSetting('secondary_on_top', e.target.value === 'top')}
              className="form-input text-xs w-full sm:w-72 cursor-pointer"
            >
              <option value="top">
                {t('settings.secondaryPosTop', { defaultValue: 'Top (original above translation)' })}
              </option>
              <option value="bottom">
                {t('settings.secondaryPosBottom', {
                  defaultValue: 'Bottom (original below translation)',
                })}
              </option>
            </select>
          }
        />

        <SettingRow
          label={t('settings.secondaryScale', { defaultValue: 'Secondary font size scale' })}
          description={t('settings.secondaryScaleDesc', {
            defaultValue: 'Secondary language font size percentage (40% – 120%)',
          })}
          control={
            <div className="flex items-center gap-3">
              <input
                type="range"
                step={5}
                min={40}
                max={120}
                value={scalePercent}
                onChange={(e) =>
                  onUpdateSubtitleSetting('secondary_scale', parseInt(e.target.value, 10) || 80)
                }
                className="w-36 sm:w-44 accent-[var(--accent)] cursor-pointer"
              />
              <span className="font-mono text-xs w-12 text-right">{scalePercent}%</span>
            </div>
          }
        />

        <SettingRow
          label={t('settings.secondaryAlpha', { defaultValue: 'Secondary text transparency (Alpha)' })}
          description={t('settings.secondaryAlphaDesc', {
            defaultValue: 'Transparency of original subtitles (0% = opaque, 90% = semi-transparent)',
          })}
          control={
            <div className="flex items-center gap-3">
              <input
                type="range"
                step={5}
                min={0}
                max={90}
                value={alphaPercent}
                onChange={(e) =>
                  onUpdateSubtitleSetting('secondary_alpha', parseInt(e.target.value, 10) || 0)
                }
                className="w-36 sm:w-44 accent-[var(--accent)] cursor-pointer"
              />
              <span className="font-mono text-xs w-12 text-right">{alphaPercent}%</span>
            </div>
          }
        />
      </SettingSection>
    </div>
  );
};
