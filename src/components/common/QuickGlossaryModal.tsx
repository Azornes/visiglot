import React, { useState } from 'react';
import { BookOpen, Sparkles } from 'lucide-react';
import { Modal } from '../../shared-ui';
import { useTranslation } from '../../i18n';
import type { QuickGlossaryDraft } from '../../utils/glossary';
import { normalizeLanguageCode } from '../../utils/languages';

const QUICK_LANG_OPTIONS = [
  { code: '', labelKey: 'quickGlossary.anyLang' },
  { code: 'en', label: 'EN — English' },
  { code: 'pl', label: 'PL — Polski' },
  { code: 'de', label: 'DE — Deutsch' },
  { code: 'ar', label: 'AR — العربية' },
  { code: 'ja', label: 'JA — 日本語' },
  { code: 'zh', label: 'ZH — 中文' },
  { code: 'ko', label: 'KO — 한국어' },
  { code: 'fr', label: 'FR — Français' },
  { code: 'es', label: 'ES — Español' },
  { code: 'it', label: 'IT — Italiano' },
  { code: 'pt', label: 'PT — Português' },
  { code: 'ru', label: 'RU — Русский' },
  { code: 'uk', label: 'UK — Українська' },
  { code: 'cs', label: 'CS — Čeština' },
] as const;

function normalizeInitialLang(raw?: string): string {
  if (!raw) return '';
  const code = normalizeLanguageCode(raw);
  if (!code || code === 'auto') return '';
  return code;
}

export interface QuickGlossaryModalProps {
  isOpen: boolean;
  initialDraft: QuickGlossaryDraft | null;
  showRefreshLabel?: boolean;
  onClose: () => void;
  onSave: (draft: QuickGlossaryDraft) => void | Promise<void>;
}

export const QuickGlossaryModal: React.FC<QuickGlossaryModalProps> = (props) => {
  if (!props.isOpen) return null;
  const formKey = `${props.initialDraft?.source ?? ''}||${props.initialDraft?.target ?? ''}||${props.initialDraft?.source_lang ?? ''}||${props.initialDraft?.target_lang ?? ''}`;
  return <QuickGlossaryModalContent key={formKey} {...props} />;
};

const QuickGlossaryModalContent: React.FC<QuickGlossaryModalProps> = ({
  isOpen,
  initialDraft,
  showRefreshLabel = false,
  onClose,
  onSave,
}) => {
  const { t } = useTranslation();

  const [source, setSource] = useState(() => initialDraft?.source?.trim() ?? '');
  const [target, setTarget] = useState(() => initialDraft?.target?.trim() ?? '');
  const [sourceLang, setSourceLang] = useState(() => normalizeInitialLang(initialDraft?.source_lang));
  const [targetLang, setTargetLang] = useState(() => normalizeInitialLang(initialDraft?.target_lang));
  const [caseSensitive, setCaseSensitive] = useState(() => Boolean(initialDraft?.case_sensitive));
  const [notes, setNotes] = useState(() => initialDraft?.notes?.trim() ?? '');
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedSource = source.trim();
    const trimmedTarget = target.trim();
    if (!trimmedSource || !trimmedTarget) {
      setError(t('quickGlossary.validationEmpty'));
      return;
    }
    setError('');
    setIsSaving(true);
    try {
      await onSave({
        source: trimmedSource,
        target: trimmedTarget,
        source_lang: sourceLang,
        target_lang: targetLang,
        case_sensitive: caseSensitive,
        notes: notes.trim(),
      });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('quickGlossary.title')}
      subtitle={t('quickGlossary.subtitle')}
      icon={<BookOpen size={15} className="text-[var(--accent)]" />}
      maxWidth={460}
      footer={
        <div className="flex items-center justify-end gap-2 w-full">
          <button
            type="button"
            data-testid="quick-glossary-cancel-btn"
            onClick={onClose}
            className="btn-secondary px-3 py-1.5 text-xs"
            disabled={isSaving}
          >
            {t('quickGlossary.cancelBtn')}
          </button>
          <button
            type="submit"
            form="quick-glossary-form"
            data-testid="quick-glossary-save-btn"
            className="btn-primary px-3.5 py-1.5 text-xs inline-flex items-center gap-1.5"
            disabled={isSaving}
          >
            <Sparkles size={12} />
            <span>
              {showRefreshLabel
                ? t('quickGlossary.saveAndApplyBtn')
                : t('quickGlossary.saveBtn')}
            </span>
          </button>
        </div>
      }
    >
      <form
        id="quick-glossary-form"
        data-testid="quick-glossary-form"
        onSubmit={handleSubmit}
        className="flex flex-col gap-3 text-xs"
      >
        <div className="flex flex-col gap-1">
          <label
            htmlFor="quick-glossary-source"
            className="text-[11px] font-semibold text-[var(--fg-heading)]"
          >
            {t('quickGlossary.sourceLabel')}
          </label>
          <input
            id="quick-glossary-source"
            data-testid="quick-glossary-source-input"
            type="text"
            autoFocus
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              if (error) setError('');
            }}
            placeholder={t('quickGlossary.sourcePlaceholder')}
            className="w-full px-2.5 py-1.5 rounded-md bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none text-xs text-[var(--fg)]"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor="quick-glossary-target"
            className="text-[11px] font-semibold text-[var(--fg-heading)]"
          >
            {t('quickGlossary.targetLabel')}
          </label>
          <input
            id="quick-glossary-target"
            data-testid="quick-glossary-target-input"
            type="text"
            value={target}
            onChange={(e) => {
              setTarget(e.target.value);
              if (error) setError('');
            }}
            placeholder={t('quickGlossary.targetPlaceholder')}
            className="w-full px-2.5 py-1.5 rounded-md bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none text-xs text-[var(--fg)]"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="flex flex-col gap-1">
            <label
              htmlFor="quick-glossary-source-lang"
              className="text-[11px] font-medium text-[var(--fg-dim)]"
            >
              {t('quickGlossary.sourceLangLabel')}
            </label>
            <select
              id="quick-glossary-source-lang"
              data-testid="quick-glossary-source-lang"
              value={sourceLang}
              onChange={(e) => setSourceLang(e.target.value)}
              className="w-full px-2 py-1.5 rounded-md bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none text-xs text-[var(--fg)]"
            >
              {QUICK_LANG_OPTIONS.map((opt) => (
                <option key={`src-${opt.code || 'any'}`} value={opt.code}>
                  {'labelKey' in opt ? t(opt.labelKey) : opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="quick-glossary-target-lang"
              className="text-[11px] font-medium text-[var(--fg-dim)]"
            >
              {t('quickGlossary.targetLangLabel')}
            </label>
            <select
              id="quick-glossary-target-lang"
              data-testid="quick-glossary-target-lang"
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              className="w-full px-2 py-1.5 rounded-md bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none text-xs text-[var(--fg)]"
            >
              {QUICK_LANG_OPTIONS.map((opt) => (
                <option key={`tgt-${opt.code || 'any'}`} value={opt.code}>
                  {'labelKey' in opt ? t(opt.labelKey) : opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor="quick-glossary-notes"
            className="text-[11px] font-medium text-[var(--fg-dim)]"
          >
            {t('quickGlossary.notesLabel')}
          </label>
          <input
            id="quick-glossary-notes"
            data-testid="quick-glossary-notes-input"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t('quickGlossary.notesPlaceholder')}
            className="w-full px-2.5 py-1.5 rounded-md bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none text-xs text-[var(--fg)]"
          />
        </div>

        <label className="inline-flex items-center gap-2 text-[11.5px] text-[var(--fg)] cursor-pointer select-none">
          <input
            type="checkbox"
            data-testid="quick-glossary-case-sensitive"
            checked={caseSensitive}
            onChange={(e) => setCaseSensitive(e.target.checked)}
            className="accent-[var(--accent)]"
          />
          <span>{t('quickGlossary.caseSensitiveLabel')}</span>
        </label>

        {error && (
          <div
            role="alert"
            className="px-2.5 py-1.5 rounded-md text-[11px] bg-red-500/10 border border-red-500/30 text-red-400"
          >
            {error}
          </div>
        )}
      </form>
    </Modal>
  );
};
