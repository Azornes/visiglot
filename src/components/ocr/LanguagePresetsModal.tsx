import React, { useState } from 'react';
import { Sparkles, Plus, Trash2, RotateCcw, Check, ArrowRight } from 'lucide-react';
import { Modal } from '../../shared-ui';
import {
  type LanguagePreset,
  DEFAULT_LANGUAGE_PRESETS,
  formatLanguagePairLabel,
  saveLanguagePresets,
  getLanguageDisplayName,
} from '../../utils/languages';
import { useTranslation } from '../../i18n';

interface LanguagePresetsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentFrom: string;
  currentTo: string;
  presets: LanguagePreset[];
  onSelectPreset?: (preset: LanguagePreset) => void;
}

export const LanguagePresetsModal: React.FC<LanguagePresetsModalProps> = ({
  isOpen,
  onClose,
  currentFrom,
  currentTo,
  presets,
  onSelectPreset,
}) => {
  const { t } = useTranslation();
  const [customLabel, setCustomLabel] = useState('');

  if (!isOpen) return null;

  const currentLabel = formatLanguagePairLabel(currentFrom, currentTo);
  const isCurrentAlreadyInPresets = presets.some(
    (p) => p.from === currentFrom && p.to === currentTo
  );

  const handleAddCurrent = () => {
    if (isCurrentAlreadyInPresets) return;
    const newPreset: LanguagePreset = {
      id: `${currentFrom}-${currentTo}-${Date.now()}`,
      label: customLabel.trim() || currentLabel,
      from: currentFrom,
      to: currentTo,
    };
    const updated = [...presets, newPreset];
    saveLanguagePresets(updated);
    setCustomLabel('');
  };

  const handleDelete = (id: string) => {
    const updated = presets.filter((p) => p.id !== id);
    saveLanguagePresets(updated);
  };

  const handleResetDefaults = () => {
    saveLanguagePresets(DEFAULT_LANGUAGE_PRESETS);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('languagePresets.title', { defaultValue: 'Language Presets (Quick Pick)' })}
      icon={<Sparkles size={16} className="text-[var(--accent)]" />}
      maxWidth="448px"
      maxHeight="85vh"
      bodyClassName="p-4 flex flex-col gap-4 overflow-y-auto"
      footer={
        <div className="flex items-center justify-between w-full">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="text-[11px] font-medium text-[var(--fg-dim)] hover:text-[var(--accent)] flex items-center gap-1 transition-colors cursor-pointer"
            title={t('languagePresets.resetTooltip', {
              defaultValue: 'Restore default 4 presets (Chinese, English, Japanese, Korean -> PL)',
            })}
          >
            <RotateCcw size={11} />
            <span>{t('languagePresets.resetDefaults', { defaultValue: 'Restore defaults' })}</span>
          </button>

          <button
            type="button"
            data-testid="language-presets-close-btn"
            onClick={onClose}
            className="btn btn-secondary text-xs px-3 py-1 cursor-pointer"
          >
            {t('common.done', { defaultValue: 'Done' })}
          </button>
        </div>
      }
    >
      {/* Section 1: Add Current Language Pair */}
      <div
        data-testid="language-presets-modal-body"
        className="p-3 rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/30 flex flex-col gap-2.5"
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[var(--fg-heading)]">
            {t('languagePresets.currentPair', { defaultValue: 'Current app language pair:' })}
          </span>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[var(--accent)] font-semibold inline-flex items-center gap-1">
            <span>{currentFrom.toUpperCase()}</span>
            <ArrowRight size={10} className="shrink-0 rtl:rotate-180" />
            <span>{currentTo.toUpperCase()}</span>
          </span>
        </div>

        <div className="text-xs text-[var(--fg-dim)] flex items-center gap-1.5">
          <span>{getLanguageDisplayName(currentFrom)}</span>
          <ArrowRight size={12} className="text-[var(--accent)] shrink-0 rtl:rotate-180" />
          <span>{getLanguageDisplayName(currentTo)}</span>
        </div>

        <div className="flex items-center gap-2 mt-1">
          <input
            type="text"
            placeholder={currentLabel}
            value={customLabel}
            onChange={(e) => setCustomLabel(e.target.value)}
            disabled={isCurrentAlreadyInPresets}
            className="flex-1 bg-[var(--bg)] border border-[var(--border)] rounded-md px-2.5 py-1 text-xs text-[var(--fg)] placeholder:text-[var(--fg-dim)] focus:outline-none focus:border-[var(--accent)]"
          />
          <button
            type="button"
            onClick={handleAddCurrent}
            disabled={isCurrentAlreadyInPresets}
            className={`px-3 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all shadow-xs ${
              isCurrentAlreadyInPresets
                ? 'bg-[var(--control-bg)] text-[var(--fg-dim)] border border-[var(--border)] opacity-60 cursor-not-allowed'
                : 'btn-primary active:scale-95 cursor-pointer'
            }`}
            title={
              isCurrentAlreadyInPresets
                ? t('languagePresets.alreadyInListTitle', { defaultValue: 'This pair is already in your presets list' })
                : t('languagePresets.saveAsNewTitle', { defaultValue: 'Save as a new preset' })
            }
          >
            {isCurrentAlreadyInPresets ? (
              <>
                <Check size={12} />
                <span>{t('languagePresets.added', { defaultValue: 'Added' })}</span>
              </>
            ) : (
              <>
                <Plus size={12} />
                <span>{t('languagePresets.addPreset', { defaultValue: 'Add preset' })}</span>
              </>
            )}
          </button>
        </div>
        {isCurrentAlreadyInPresets && (
          <span className="text-[10px] text-[var(--fg-dim)] italic">
            {t('languagePresets.alreadyExistsNote', {
              defaultValue: 'This language pair is already on your presets list.',
            })}
          </span>
        )}
      </div>

      {/* Section 2: Configured Presets List */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[var(--fg-heading)]">
            {t('languagePresets.activePresets', {
              count: presets.length,
              defaultValue: 'Your active presets ({{count}}):',
            })}
          </span>
          <span className="text-[10.5px] text-[var(--fg-dim)]">
            {t('languagePresets.clickToActivate', { defaultValue: 'Click a preset to activate' })}
          </span>
        </div>

        <div className="flex flex-col gap-1 max-h-56 overflow-y-auto pe-0.5">
          {presets.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--fg-dim)] border border-dashed border-[var(--border)] rounded-lg">
              {t('languagePresets.empty', {
                defaultValue: 'No saved presets. Add the current pair or restore defaults.',
              })}
            </div>
          ) : (
            presets.map((preset) => {
              const isCurrent =
                preset.from === currentFrom && preset.to === currentTo;

              return (
                <div
                  key={preset.id}
                  className={`flex items-center justify-between p-2 rounded-lg border transition-all ${
                    isCurrent
                      ? 'bg-[var(--accent)]/10 border-[var(--accent)] shadow-xs'
                      : 'bg-[var(--control-bg)]/40 border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-hover)]/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectPreset?.(preset);
                      onClose();
                    }}
                    className="flex items-center gap-2 min-w-0 flex-1 text-start cursor-pointer"
                    title={t('languagePresets.activateTitle', { defaultValue: 'Apply this preset in the app' })}
                  >
                    <span className="text-xs font-semibold text-[var(--fg-heading)] truncate">
                      {preset.label}
                    </span>
                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-[var(--bg)] border border-[var(--border)] text-[var(--accent)] font-semibold shrink-0 inline-flex items-center gap-1">
                      <span>{preset.from.toUpperCase()}</span>
                      <ArrowRight size={9} className="shrink-0 rtl:rotate-180" />
                      <span>{preset.to.toUpperCase()}</span>
                    </span>
                    {isCurrent && (
                      <span className="text-[9.5px] font-semibold text-emerald-500 flex items-center gap-0.5 shrink-0">
                        <Check size={11} /> {t('common.active', { defaultValue: 'Active' })}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDelete(preset.id)}
                    className="p-1 rounded text-[var(--fg-dim)] hover:text-red-500 hover:bg-red-500/10 transition-colors ms-2 cursor-pointer shrink-0"
                    title={t('languagePresets.deleteTitle', { defaultValue: 'Delete this preset' })}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
};
