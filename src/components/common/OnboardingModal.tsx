import React, { useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Cpu, Globe2, Mic, Sparkles } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { Modal } from '../../shared-ui';
import { buildCatalogFallbackItems, computeCatalogPicks, computeModelGrade } from '../../utils/modelCenter';
import type { AppSettings } from '../../types';

export interface OnboardingModalProps {
  isOpen: boolean;
  settings: AppSettings;
  onSavePatch: (patch: Partial<AppSettings>) => Promise<void> | void;
  onClose: () => void;
}

const LANG_OPTIONS = [
  { code: 'pl', label: 'Polski' },
  { code: 'en', label: 'English' },
  { code: 'de', label: 'Deutsch' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'uk', label: 'Українська' },
  { code: 'ar', label: 'العربية' },
  { code: 'ja', label: '日本語' },
  { code: 'zh', label: '中文' },
];

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  isOpen,
  settings,
  onSavePatch,
  onClose,
}) => {
  const { t } = useTranslation();
  const [step, setStep] = useState(0);
  const [preferredLangs, setPreferredLangs] = useState<string[]>(() =>
    settings.speech?.preferred_languages?.length ? settings.speech.preferred_languages : ['en', 'pl']
  );
  const [triggerMode, setTriggerMode] = useState<string>(
    settings.speech?.speech_trigger_mode || 'hold_or_toggle'
  );
  const [appendSpace, setAppendSpace] = useState<boolean>(
    Boolean(settings.speech?.append_trailing_space)
  );

  const recommendedModels = useMemo(() => {
    const items = buildCatalogFallbackItems();
    const picks = computeCatalogPicks(items, preferredLangs);
    const out: Array<{ backend: string; value: string; label: string; role: string; grade: string }> = [];
    for (const [key, role] of picks.entries()) {
      const found = items.find((i) => `${i.backend}::${i.value}` === key);
      if (!found) continue;
      const g = computeModelGrade(found, preferredLangs);
      out.push({
        backend: found.backend,
        value: found.value,
        label: found.label,
        role,
        grade: g ? `${g.letter} · ${g.error.toFixed(1)}%` : '—',
      });
    }
    return out;
  }, [preferredLangs]);

  const toggleLang = (code: string) => {
    setPreferredLangs((prev) =>
      prev.includes(code)
        ? prev.length > 1
          ? prev.filter((c) => c !== code)
          : prev
        : [...prev, code]
    );
  };

  const handleFinish = async (selectedModel?: { backend: string; value: string }) => {
    await onSavePatch({
      speech: {
        ...settings.speech,
        preferred_languages: preferredLangs,
        speech_trigger_mode: triggerMode,
        append_trailing_space: appendSpace,
        ...(selectedModel
          ? {
              active_provider: selectedModel.backend,
              runtime_model: selectedModel.value,
            }
          : {}),
      },
      ui: {
        ...settings.ui,
        onboarding_completed: true,
      },
    });
    setStep(0);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('onboarding.title')}
      subtitle={t('onboarding.subtitle')}
      icon={<Sparkles size={16} className="text-[var(--accent)]" />}
      maxWidth="34rem"
    >
      <div data-testid="onboarding-modal" className="flex flex-col gap-4">
        <div className="flex items-center gap-1.5">
          {[0, 1, 2].map((idx) => (
            <span
              key={idx}
              className="h-1.5 flex-1 rounded-full transition-colors"
              style={{
                backgroundColor: idx <= step ? 'var(--accent)' : 'var(--border)',
              }}
            />
          ))}
        </div>

        {step === 0 && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--fg-heading)]">
              <Globe2 size={15} className="text-[var(--accent)]" />
              <span>{t('onboarding.stepLanguagesTitle')}</span>
            </div>
            <p className="text-xs text-[var(--fg-dim)]">{t('onboarding.stepLanguagesDesc')}</p>
            <div className="grid grid-cols-3 gap-2">
              {LANG_OPTIONS.map((opt) => {
                const active = preferredLangs.includes(opt.code);
                return (
                  <button
                    key={opt.code}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleLang(opt.code)}
                    className="flex items-center justify-between px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors"
                    style={{
                      backgroundColor: active
                        ? 'color-mix(in srgb, var(--accent) 14%, var(--panel))'
                        : 'var(--control-bg)',
                      borderColor: active ? 'var(--accent)' : 'var(--border)',
                      color: active ? 'var(--fg-heading)' : 'var(--fg)',
                    }}
                  >
                    <span>{opt.label}</span>
                    {active && <Check size={12} className="text-[var(--accent)]" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--fg-heading)]">
              <Mic size={15} className="text-[var(--accent)]" />
              <span>{t('onboarding.stepDictationTitle')}</span>
            </div>
            <p className="text-xs text-[var(--fg-dim)]">{t('onboarding.stepDictationDesc')}</p>
            <div className="space-y-2">
              <label htmlFor="onboarding-trigger-mode" className="block text-xs text-[var(--fg-dim)]">
                {t('onboarding.triggerModeLabel')}
              </label>
              <select
                id="onboarding-trigger-mode"
                value={triggerMode}
                onChange={(e) => setTriggerMode(e.target.value)}
                className="form-input text-xs w-full cursor-pointer"
              >
                <option value="hold_or_toggle">{t('onboarding.triggerHoldOrToggle')}</option>
                <option value="push_to_talk">{t('onboarding.triggerPushToTalk')}</option>
                <option value="toggle">{t('onboarding.triggerToggle')}</option>
                <option value="vad">{t('onboarding.triggerVad')}</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs text-[var(--fg)] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={appendSpace}
                onChange={(e) => setAppendSpace(e.target.checked)}
              />
              <span>{t('settings.speechAppendTrailingSpaceLabel')}</span>
            </label>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--fg-heading)]">
              <Cpu size={15} className="text-[var(--accent)]" />
              <span>{t('onboarding.stepModelsTitle')}</span>
            </div>
            <p className="text-xs text-[var(--fg-dim)]">{t('onboarding.stepModelsDesc')}</p>
            <div className="space-y-2">
              {recommendedModels.length === 0 ? (
                <p className="text-xs text-[var(--fg-dim)]">{t('onboarding.noModelMatch')}</p>
              ) : (
                recommendedModels.map((m) => (
                  <button
                    key={`${m.backend}::${m.value}`}
                    type="button"
                    onClick={() => void handleFinish({ backend: m.backend, value: m.value })}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] hover:border-[var(--accent)] text-start cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--fg-heading)] truncate">
                        {m.label}
                      </div>
                      <div className="text-[11px] text-[var(--fg-dim)]">
                        {m.role === 'accurate'
                          ? t('modelCenter.pickAccurate')
                          : t('modelCenter.pickFastest')}
                      </div>
                    </div>
                    <span
                      className="text-[10px] px-2 py-0.5 rounded font-semibold tabular-nums shrink-0"
                      style={{
                        backgroundColor: 'color-mix(in srgb, var(--c-working) 16%, transparent)',
                        color: 'var(--c-working)',
                      }}
                    >
                      {m.grade}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
          <button
            type="button"
            onClick={() => (step === 0 ? onClose() : setStep((s) => s - 1))}
            className="btn-secondary inline-flex items-center gap-1 text-xs cursor-pointer"
          >
            <ChevronLeft size={13} className="rtl:rotate-180" />
            <span>{step === 0 ? t('common.cancel') : t('onboarding.back')}</span>
          </button>

          {step < 2 ? (
            <button
              type="button"
              onClick={() => setStep((s) => s + 1)}
              className="btn-primary inline-flex items-center gap-1 text-xs cursor-pointer"
            >
              <span>{t('onboarding.next')}</span>
              <ChevronRight size={13} className="rtl:rotate-180" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleFinish()}
              className="btn-primary inline-flex items-center gap-1 text-xs cursor-pointer"
            >
              <Check size={13} />
              <span>{t('onboarding.finish')}</span>
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
};
