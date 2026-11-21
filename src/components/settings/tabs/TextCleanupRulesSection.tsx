import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  FlaskConical,
  Plus,
  Regex,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { TextCleanupRule, TextCleanupStage } from '../../../types';
import { useTranslation } from '../../../i18n';
import { SettingRow, SettingSection } from '../../../shared-ui';
import {
  BUILT_IN_CLEANUP_PRESETS,
  applyTextCleanupRules,
  createTextCleanupRule,
  validateCleanupPattern,
  type CleanupPresetSpec,
} from '../../../utils/textCleanupRules';

export interface TextCleanupRulesSectionProps {
  enabled: boolean;
  rules: TextCleanupRule[];
  onToggleEnabled: (enabled: boolean) => void;
  onChangeRules: (rules: TextCleanupRule[]) => void;
}

const DEFAULT_SANDBOX_SAMPLE = '<color=#ffcc00>[LB] Ancient   Dragon!</color>';

export const TextCleanupRulesSection: React.FC<TextCleanupRulesSectionProps> = ({
  enabled,
  rules,
  onToggleEnabled,
  onChangeRules,
}) => {
  const { t } = useTranslation();

  const [stage, setStage] = useState<TextCleanupStage>('pre');
  const [pattern, setPattern] = useState('');
  const [replacement, setReplacement] = useState('');
  const [isRegex, setIsRegex] = useState(true);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [sandboxInput, setSandboxInput] = useState(DEFAULT_SANDBOX_SAMPLE);

  const activeCount = useMemo(() => rules.filter((r) => r.enabled).length, [rules]);

  const liveValidation = useMemo(() => {
    if (!pattern) return { valid: true };
    return validateCleanupPattern(pattern, isRegex);
  }, [pattern, isRegex]);

  const preResult = useMemo(
    () => applyTextCleanupRules(sandboxInput, rules, 'pre', true),
    [sandboxInput, rules]
  );

  const postResult = useMemo(
    () => applyTextCleanupRules(preResult.text, rules, 'post', true),
    [preResult.text, rules]
  );

  const handleAddRule = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const validation = validateCleanupPattern(pattern, isRegex);
    if (!validation.valid) {
      setFormError(
        validation.error
          ? `${t('settings.cleanupInvalidRegexPrefix')}: ${validation.error}`
          : t('settings.cleanupInvalidRegexPrefix')
      );
      return;
    }

    const nextRule = createTextCleanupRule({
      stage,
      pattern,
      replacement,
      is_regex: isRegex,
      case_sensitive: caseSensitive,
      enabled: true,
    });

    onChangeRules([...rules, nextRule]);
    setPattern('');
    setReplacement('');
    setFormError(null);
    if (!enabled) {
      onToggleEnabled(true);
    }
  };

  const handleAddPreset = (preset: CleanupPresetSpec) => {
    const alreadyExists = rules.some(
      (r) => r.stage === preset.stage && r.pattern === preset.pattern && r.is_regex === preset.is_regex
    );
    if (alreadyExists) {
      if (!enabled) onToggleEnabled(true);
      return;
    }
    const nextRule = createTextCleanupRule({
      name: t(preset.labelKey),
      stage: preset.stage,
      pattern: preset.pattern,
      replacement: preset.replacement,
      is_regex: preset.is_regex,
      case_sensitive: preset.case_sensitive,
      enabled: true,
    });
    onChangeRules([...rules, nextRule]);
    if (!enabled) {
      onToggleEnabled(true);
    }
  };

  const handleToggleRule = (id: string) => {
    onChangeRules(rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)));
  };

  const handleDeleteRule = (id: string) => {
    onChangeRules(rules.filter((r) => r.id !== id));
  };

  const displayedError =
    formError ||
    (!liveValidation.valid && pattern
      ? `${t('settings.cleanupInvalidRegexPrefix')}: ${liveValidation.error || ''}`
      : null);

  return (
    <SettingSection
      title={t('settings.cleanupRulesTitle')}
      description={t('settings.cleanupRulesDesc')}
    >
      <div data-testid="cleanup-rules-section" className="divide-y divide-[var(--border)]">
        {/* Master Enable Toggle */}
        <SettingRow
          label={t('settings.cleanupRulesEnabledLabel')}
          description={t('settings.cleanupRulesEnabledDesc')}
          badge={
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)] font-mono font-semibold border border-[var(--accent)]/30">
              {activeCount}/{rules.length}
            </span>
          }
          control={
            <label className="switch">
              <input
                type="checkbox"
                data-testid="cleanup-rules-enabled-toggle"
                className="switch-input"
                checked={enabled}
                onChange={(e) => onToggleEnabled(e.target.checked)}
              />
              <span className="switch-track" />
            </label>
          }
        />

        {/* 1-Click Presets Strip */}
        <div className="px-4 py-3 space-y-2 bg-[var(--bg)]/40">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--fg-dim)]">
            <Sparkles size={12} className="text-[var(--accent)]" />
            <span>{t('settings.cleanupPresetsLabel')}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {BUILT_IN_CLEANUP_PRESETS.map((preset) => {
              const isAdded = rules.some(
                (r) => r.stage === preset.stage && r.pattern === preset.pattern && r.is_regex === preset.is_regex
              );
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`cleanup-preset-${preset.id}`}
                  onClick={() => handleAddPreset(preset)}
                  className={`px-2 py-1 rounded text-[11px] border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                    isAdded
                      ? 'bg-[var(--accent)]/15 border-[var(--accent)]/40 text-[var(--accent)]'
                      : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg)] hover:border-[var(--accent)]'
                  }`}
                >
                  <Plus size={11} />
                  <span>{t(preset.labelKey)}</span>
                  <span className="text-[9px] uppercase font-mono opacity-75">
                    {preset.stage === 'pre' ? t('settings.cleanupStagePre') : t('settings.cleanupStagePost')}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Add Custom Rule Form */}
        <form onSubmit={handleAddRule} className="px-4 py-3 space-y-2.5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
            <div className="md:col-span-2">
              <select
                data-testid="cleanup-rule-stage-select"
                aria-label={t('settings.cleanupStagePre')}
                value={stage}
                onChange={(e) => setStage(e.target.value === 'post' ? 'post' : 'pre')}
                className="w-full px-2 py-1.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-xs text-[var(--fg)] focus:border-[var(--accent)] outline-none"
              >
                <option value="pre">{t('settings.cleanupStagePre')}</option>
                <option value="post">{t('settings.cleanupStagePost')}</option>
              </select>
            </div>
            <div className="md:col-span-4">
              <input
                type="text"
                data-testid="cleanup-rule-pattern-input"
                value={pattern}
                onChange={(e) => {
                  setPattern(e.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder={t('settings.cleanupPatternPlaceholder')}
                className="w-full px-2.5 py-1.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-xs font-mono text-[var(--fg)] focus:border-[var(--accent)] outline-none"
              />
            </div>
            <div className="md:col-span-4">
              <input
                type="text"
                data-testid="cleanup-rule-replacement-input"
                value={replacement}
                onChange={(e) => setReplacement(e.target.value)}
                placeholder={t('settings.cleanupReplacementPlaceholder')}
                className="w-full px-2.5 py-1.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-xs font-mono text-[var(--fg)] focus:border-[var(--accent)] outline-none"
              />
            </div>
            <div className="md:col-span-2 flex justify-end">
              <button
                type="submit"
                data-testid="cleanup-rule-add-btn"
                disabled={!pattern || !liveValidation.valid}
                className="btn-primary !py-1.5 !px-3 text-xs w-full flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <Plus size={12} />
                <span>{t('settings.cleanupAddRuleBtn')}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[11px] text-[var(--fg-dim)]">
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                data-testid="cleanup-rule-regex-toggle"
                checked={isRegex}
                onChange={(e) => setIsRegex(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <Regex size={12} />
              <span>{t('settings.cleanupRegexLabel')}</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                data-testid="cleanup-rule-case-toggle"
                checked={caseSensitive}
                onChange={(e) => setCaseSensitive(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>{t('settings.cleanupCaseSensitiveLabel')}</span>
            </label>
          </div>

          {displayedError && (
            <div
              data-testid="cleanup-rule-error"
              role="alert"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs border border-[var(--c-errored)]/40 bg-[var(--c-errored)]/10 text-[var(--c-errored)]"
            >
              <AlertCircle size={13} className="shrink-0" />
              <span className="break-all">{displayedError}</span>
            </div>
          )}
        </form>

        {/* Active Rules List */}
        <div data-testid="cleanup-rules-list" className="px-4 py-3 space-y-1.5">
          {rules.length === 0 ? (
            <p className="text-xs text-[var(--fg-dim)] italic py-2">
              {t('settings.cleanupEmptyList')}
            </p>
          ) : (
            rules.map((rule) => (
              <div
                key={rule.id}
                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border transition-colors ${
                  rule.enabled
                    ? 'border-[var(--border)] bg-[var(--panel)]'
                    : 'border-[var(--border)]/60 bg-[var(--bg)] opacity-60'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                  <input
                    type="checkbox"
                    checked={rule.enabled}
                    onChange={() => handleToggleRule(rule.id)}
                    aria-label={rule.name || rule.pattern}
                    className="accent-[var(--accent)] shrink-0 cursor-pointer"
                  />
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded font-mono font-semibold uppercase shrink-0 border ${
                      rule.stage === 'pre'
                        ? 'bg-[var(--accent)]/15 text-[var(--accent)] border-[var(--accent)]/30'
                        : 'bg-[var(--c-working)]/15 text-[var(--c-working)] border-[var(--c-working)]/30'
                    }`}
                  >
                    {rule.stage === 'pre' ? t('settings.cleanupStagePre') : t('settings.cleanupStagePost')}
                  </span>
                  {rule.is_regex && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded font-mono bg-[var(--control-bg)] text-[var(--fg-dim)] border border-[var(--border)] shrink-0">
                      REGEX
                    </span>
                  )}
                  <code className="text-xs font-mono text-[var(--fg-heading)] bg-[var(--bg)] px-1.5 py-0.5 rounded border border-[var(--border)] truncate max-w-[260px]">
                    {rule.pattern}
                  </code>
                  <ArrowRight size={11} className="text-[var(--fg-dim)] shrink-0" />
                  <code className="text-xs font-mono text-[var(--accent)] bg-[var(--bg)] px-1.5 py-0.5 rounded border border-[var(--border)] truncate max-w-[180px]">
                    {rule.replacement === '' ? '∅' : rule.replacement}
                  </code>
                  {rule.name && (
                    <span className="text-[11px] text-[var(--fg-dim)] truncate">
                      ({rule.name})
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  data-testid={`cleanup-rule-delete-${rule.id}`}
                  onClick={() => handleDeleteRule(rule.id)}
                  className="p-1 rounded text-[var(--fg-dim)] hover:text-[var(--c-errored)] cursor-pointer shrink-0"
                  aria-label={`${t('common.delete')} ${rule.name || rule.pattern}`}
                  title={t('common.delete')}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))
          )}
        </div>

        {/* Live Pre/Post Sandbox Tester */}
        <div className="px-4 py-3 space-y-2 bg-[var(--bg)]/40">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fg-heading)]">
              <FlaskConical size={13} className="text-[var(--accent)]" />
              <span>{t('settings.cleanupSandboxTitle')}</span>
            </div>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)]">
              {t('settings.cleanupSandboxAppliedBadge', {
                count: preResult.appliedCount + postResult.appliedCount,
              })}
            </span>
          </div>

          <input
            type="text"
            data-testid="cleanup-sandbox-input"
            value={sandboxInput}
            onChange={(e) => setSandboxInput(e.target.value)}
            placeholder={t('settings.cleanupSandboxPlaceholder')}
            className="w-full px-2.5 py-1.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-xs font-mono text-[var(--fg)] focus:border-[var(--accent)] outline-none"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div className="p-2 rounded border border-[var(--border)] bg-[var(--panel)] space-y-1">
              <div className="text-[10px] uppercase tracking-wider font-semibold text-[var(--fg-dim)]">
                {t('settings.cleanupSandboxPreLabel')}
              </div>
              <div
                data-testid="cleanup-sandbox-pre-output"
                className="font-mono text-xs text-[var(--fg-heading)] whitespace-pre-wrap break-all min-h-[18px]"
              >
                {preResult.text || '—'}
              </div>
            </div>
            <div className="p-2 rounded border border-[var(--border)] bg-[var(--panel)] space-y-1">
              <div className="text-[10px] uppercase tracking-wider font-semibold text-[var(--accent)]">
                {t('settings.cleanupSandboxPostLabel')}
              </div>
              <div
                data-testid="cleanup-sandbox-post-output"
                className="font-mono text-xs text-[var(--fg-heading)] whitespace-pre-wrap break-all min-h-[18px]"
              >
                {postResult.text || '—'}
              </div>
            </div>
          </div>
        </div>
      </div>
    </SettingSection>
  );
};
