import React, { useState } from 'react';
import { Clock, Database, BookOpen, Plus, X, Check } from 'lucide-react';
import { useTranslation } from '../../i18n';
import type { GlossaryCandidate } from '../../services/subtitleQa';

export interface SubtitleTimeShiftBarProps {
  selectedCount: number;
  untranslatedCount: number;
  tmEntryCount: number;
  glossaryCandidates: GlossaryCandidate[];
  onShiftTime: (deltaMs: number, onlySelected: boolean) => void;
  onApplyTmPrefill: () => void;
  onAddGlossaryCandidate: (source: string, target: string) => void;
  onClose: () => void;
}

const PRESET_SHIFTS = [-500, -100, 100, 500];

export const SubtitleTimeShiftBar: React.FC<SubtitleTimeShiftBarProps> = ({
  selectedCount,
  untranslatedCount,
  tmEntryCount,
  glossaryCandidates,
  onShiftTime,
  onApplyTmPrefill,
  onAddGlossaryCandidate,
  onClose,
}) => {
  const { t } = useTranslation();
  const [customMs, setCustomMs] = useState<string>('250');
  const [onlySelected, setOnlySelected] = useState<boolean>(false);
  const [editingCandidate, setEditingCandidate] = useState<string | null>(null);
  const [candidateTarget, setCandidateTarget] = useState<string>('');

  const handleApplyCustom = () => {
    const parsed = Number(customMs);
    if (!Number.isFinite(parsed) || parsed === 0) return;
    onShiftTime(Math.round(parsed), onlySelected && selectedCount > 0);
  };

  return (
    <div
      data-testid="subtitles-tools-drawer"
      className="bg-[var(--bg-card)] border-b border-[var(--border)] px-2.5 py-2 flex flex-col gap-2 shrink-0 text-xs"
    >
      {/* Header strip matching QA / Queue / Dubbing panels */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Clock size={14} className="text-[var(--accent)] shrink-0" />
          <span className="text-xs font-semibold text-[var(--fg-heading)]">
            {t('subtitles.toolsBtn')}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="subtitles-tm-prefill-btn"
            disabled={untranslatedCount === 0 || tmEntryCount === 0}
            onClick={onApplyTmPrefill}
            className="btn-secondary !py-1 !px-2 text-[11px] inline-flex items-center gap-1 disabled:opacity-40"
            title={t('subtitles.tmPrefillTooltip')}
          >
            <Database size={11} className="text-[var(--accent)]" />
            <span>{t('subtitles.tmPrefillBtn', { count: tmEntryCount })}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="icon-btn icon-btn-sm"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* Row 1: Time Shift ±ms */}
      <div className="pt-1.5 border-t border-[var(--border)]/60 flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--fg-dim)] me-1">
          <Clock size={11} className="text-[var(--accent)]" />
          <span>{t('subtitles.timeShiftTitle')}</span>
        </span>

        {PRESET_SHIFTS.map((delta) => (
          <button
            key={delta}
            type="button"
            data-testid={`subtitles-timeshift-preset-${delta}`}
            onClick={() => onShiftTime(delta, onlySelected && selectedCount > 0)}
            className="px-2 py-0.5 rounded bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] font-mono text-[11px] transition cursor-pointer"
          >
            {delta > 0 ? `+${delta}ms` : `${delta}ms`}
          </button>
        ))}

        <div className="inline-flex items-center gap-1 ms-1">
          <input
            type="number"
            data-testid="subtitles-timeshift-custom-input"
            value={customMs}
            onChange={(e) => setCustomMs(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleApplyCustom();
            }}
            className="w-20 px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none font-mono text-[11px] text-center text-[var(--fg)]"
            aria-label={t('subtitles.timeShiftCustomAria')}
          />
          <button
            type="button"
            data-testid="subtitles-timeshift-apply-btn"
            onClick={handleApplyCustom}
            className="btn-secondary !py-0.5 !px-2 text-[11px]"
          >
            {t('subtitles.timeShiftApplyBtn')}
          </button>
        </div>

        {selectedCount > 0 && (
          <label className="inline-flex items-center gap-1 text-[10.5px] text-[var(--fg-dim)] cursor-pointer select-none ms-1">
            <input
              type="checkbox"
              checked={onlySelected}
              onChange={(e) => setOnlySelected(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{t('subtitles.timeShiftSelectedOnly', { count: selectedCount })}</span>
          </label>
        )}
      </div>

      {/* Row 2: Auto-Glossary Discovery */}
      <div className="pt-1.5 border-t border-[var(--border)]/60 flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--fg-dim)] me-1">
          <BookOpen size={11} className="text-[var(--accent)]" />
          <span>{t('subtitles.glossaryDiscoveryTitle')}</span>
        </span>

        {glossaryCandidates.length === 0 ? (
          <span className="text-[10.5px] text-[var(--fg-dim)] italic">
            {t('subtitles.glossaryDiscoveryEmpty')}
          </span>
        ) : (
          glossaryCandidates.slice(0, 10).map((cand) => {
            const isEditing = editingCandidate === cand.term;
            if (isEditing) {
              return (
                <span
                  key={cand.term}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--accent)]"
                >
                  <span className="font-semibold text-[10.5px] text-[var(--fg-heading)]">
                    {cand.term} →
                  </span>
                  <input
                    type="text"
                    value={candidateTarget}
                    onChange={(e) => setCandidateTarget(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && candidateTarget.trim()) {
                        onAddGlossaryCandidate(cand.term, candidateTarget.trim());
                        setEditingCandidate(null);
                      }
                      if (e.key === 'Escape') setEditingCandidate(null);
                    }}
                    className="w-24 px-1 py-0.2 rounded bg-[var(--bg)] border border-[var(--border)] outline-none text-[10.5px] text-[var(--fg)]"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (candidateTarget.trim()) {
                        onAddGlossaryCandidate(cand.term, candidateTarget.trim());
                        setEditingCandidate(null);
                      }
                    }}
                    className="text-emerald-400 hover:text-emerald-300 cursor-pointer"
                    aria-label={t('common.save')}
                  >
                    <Check size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingCandidate(null)}
                    className="text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer"
                    aria-label={t('common.cancel')}
                  >
                    <X size={10} />
                  </button>
                </span>
              );
            }

            return (
              <button
                key={cand.term}
                type="button"
                data-testid={`glossary-candidate-${cand.term}`}
                onClick={() => {
                  setEditingCandidate(cand.term);
                  setCandidateTarget(cand.term);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--control-bg)] hover:border-[var(--accent)] border border-[var(--border)] text-[10.5px] text-[var(--fg)] transition cursor-pointer"
                title={t('subtitles.glossaryCandidateTooltip', {
                  term: cand.term,
                  count: cand.count,
                })}
              >
                <Plus size={10} className="text-[var(--accent)]" />
                <span>{cand.term}</span>
                <span className="font-mono text-[9.5px] text-[var(--fg-dim)]">×{cand.count}</span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
