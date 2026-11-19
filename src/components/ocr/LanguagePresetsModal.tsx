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
      title="Presety Językowe (Szybki wybór)"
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
            title="Przywróć domyślne 4 presety (Chiński, Angielski, Japoński, Koreański -> PL)"
          >
            <RotateCcw size={11} />
            <span>Przywróć domyślne</span>
          </button>

          <button
            type="button"
            data-testid="language-presets-close-btn"
            onClick={onClose}
            className="btn btn-secondary text-xs px-3 py-1 cursor-pointer"
          >
            Gotowe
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
            Bieżąca para w aplikacji:
          </span>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[var(--accent)] font-semibold inline-flex items-center gap-1">
            <span>{currentFrom.toUpperCase()}</span>
            <ArrowRight size={10} className="shrink-0" />
            <span>{currentTo.toUpperCase()}</span>
          </span>
        </div>

        <div className="text-xs text-[var(--fg-dim)] flex items-center gap-1.5">
          <span>{getLanguageDisplayName(currentFrom)}</span>
          <ArrowRight size={12} className="text-[var(--accent)] shrink-0" />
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
                ? 'Ta para jest już na liście presetów'
                : 'Zapisz jako nowy preset'
            }
          >
            {isCurrentAlreadyInPresets ? (
              <>
                <Check size={12} />
                <span>Dodano</span>
              </>
            ) : (
              <>
                <Plus size={12} />
                <span>Dodaj preset</span>
              </>
            )}
          </button>
        </div>
        {isCurrentAlreadyInPresets && (
          <span className="text-[10px] text-[var(--fg-dim)] italic">
            Ta para językowa znajduje się już na Twojej liście presetów.
          </span>
        )}
      </div>

      {/* Section 2: Configured Presets List */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[var(--fg-heading)]">
            Twoje aktywne presety ({presets.length}):
          </span>
          <span className="text-[10.5px] text-[var(--fg-dim)]">
            Kliknij preset, aby go aktywować
          </span>
        </div>

        <div className="flex flex-col gap-1 max-h-56 overflow-y-auto pr-0.5">
          {presets.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--fg-dim)] border border-dashed border-[var(--border)] rounded-lg">
              Brak zapisanych presetów. Dodaj bieżącą parę lub przywróć domyślne.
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
                    className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                    title="Ustaw ten preset w aplikacji"
                  >
                    <span className="text-xs font-semibold text-[var(--fg-heading)] truncate">
                      {preset.label}
                    </span>
                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-[var(--bg)] border border-[var(--border)] text-[var(--accent)] font-semibold shrink-0 inline-flex items-center gap-1">
                      <span>{preset.from.toUpperCase()}</span>
                      <ArrowRight size={9} className="shrink-0" />
                      <span>{preset.to.toUpperCase()}</span>
                    </span>
                    {isCurrent && (
                      <span className="text-[9.5px] font-semibold text-emerald-500 flex items-center gap-0.5 shrink-0">
                        <Check size={11} /> Aktywny
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDelete(preset.id)}
                    className="p-1 rounded text-[var(--fg-dim)] hover:text-red-500 hover:bg-red-500/10 transition-colors ml-2 cursor-pointer shrink-0"
                    title="Usuń ten preset"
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
