import { useState } from 'react';
import { X, Download, Sliders, Check } from 'lucide-react';
import type { SubtitleSettings } from '../../types';

interface DualSubSettingsDialogProps {
  initialSettings: SubtitleSettings;
  suggestedFileName: string;
  onExport: (options: {
    outputPath: string;
    useTranslated: boolean;
    mergeDual: boolean;
    secondaryOnTop: boolean;
    secondaryScale: number;
    secondaryAlpha: number;
    lineCharLimit: number;
  }) => void;
  onClose: () => void;
}

export const DualSubSettingsDialog = ({
  initialSettings,
  suggestedFileName,
  onExport,
  onClose,
}: DualSubSettingsDialogProps) => {
  const [outputPath, setOutputPath] = useState(suggestedFileName);
  const [useTranslated, setUseTranslated] = useState(true);
  const [mergeDual, setMergeDual] = useState(initialSettings.merge_dual_subs);
  const [secondaryOnTop, setSecondaryOnTop] = useState(initialSettings.secondary_on_top);
  const [secondaryScale, setSecondaryScale] = useState(initialSettings.secondary_scale);
  const [secondaryAlpha, setSecondaryAlpha] = useState(initialSettings.secondary_alpha);
  const [lineCharLimit, setLineCharLimit] = useState(initialSettings.line_char_limit);

  const handleSubmit = () => {
    onExport({
      outputPath,
      useTranslated,
      mergeDual,
      secondaryOnTop,
      secondaryScale,
      secondaryAlpha,
      lineCharLimit,
    });
    onClose();
  };

  return (
    <div className="modal-overlay">
      <div className="modal-card" style={{ maxWidth: '560px' }}>
        <div className="modal-header">
          <h3>
            <Download size={18} color="var(--accent)" />
            Eksport Napisów i Napisy Dwujęzyczne (Dual-Subs)
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="icon-btn"
            style={{ width: '28px', height: '28px' }}
          >
            <X size={15} />
          </button>
        </div>

        <div className="modal-body text-xs">
          <div className="form-group">
            <label className="form-label">Ścieżka pliku wyjściowego:</label>
            <input
              type="text"
              value={outputPath}
              onChange={(e) => setOutputPath(e.target.value)}
              className="form-input font-mono text-xs w-full"
            />
          </div>

          <div className="pt-2 border-t border-[var(--border)] flex flex-col gap-2.5">
            <label className="checkbox-tile compact">
              <input
                type="checkbox"
                checked={useTranslated}
                onChange={(e) => setUseTranslated(e.target.checked)}
              />
              <div className="checkbox-tile-content">
                <span className="tile-title">Eksportuj przetłumaczony tekst</span>
                <span className="tile-desc">Gdy odznaczone: eksportuje napisy z tekstem oryginalnym</span>
              </div>
            </label>

            <label className="checkbox-tile compact">
              <input
                type="checkbox"
                checked={mergeDual}
                onChange={(e) => {
                  setMergeDual(e.target.checked);
                  if (e.target.checked && !outputPath.endsWith('.ass')) {
                    setOutputPath(outputPath.replace(/\.[^.]+$/, '.ass'));
                  }
                }}
              />
              <div className="checkbox-tile-content">
                <span className="tile-title text-[var(--accent)]">Scal napisy dwujęzyczne (Dual-Subs w formacie ASS)</span>
                <span className="tile-desc">Wyświetla oba języki jednocześnie z konfigurowalną stylizacją</span>
              </div>
            </label>
          </div>

          {mergeDual && (
            <div className="settings-card" style={{ padding: '14px', background: 'var(--bg)' }}>
              <div className="flex items-center gap-2 font-semibold text-[var(--fg-heading)] mb-3">
                <Sliders size={15} color="var(--accent)" />
                Ustawienia stylizacji napisów dwujęzycznych:
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between text-[var(--fg)]">
                  <span>Pozycja napisów podrzędnych (oryginału):</span>
                  <select
                    value={secondaryOnTop ? 'top' : 'bottom'}
                    onChange={(e) => setSecondaryOnTop(e.target.value === 'top')}
                    className="sort-select"
                    style={{ padding: '4px 24px 4px 10px', fontSize: '11.5px' }}
                  >
                    <option value="top">Na górze ekranu</option>
                    <option value="bottom">Na dole ekranu (pod tłumaczeniem)</option>
                  </select>
                </div>

                <div>
                  <div className="flex justify-between text-[var(--fg-dim)] mb-1">
                    <span>Skala wielkości napisów podrzędnych:</span>
                    <span className="font-mono text-[var(--accent)] font-semibold">{secondaryScale}%</span>
                  </div>
                  <input
                    type="range"
                    min="40"
                    max="120"
                    value={secondaryScale}
                    onChange={(e) => setSecondaryScale(Number(e.target.value))}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[var(--fg-dim)] mb-1">
                    <span>Przezroczystość napisów podrzędnych (Alpha):</span>
                    <span className="font-mono text-[var(--accent)] font-semibold">{secondaryAlpha}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="90"
                    value={secondaryAlpha}
                    onChange={(e) => setSecondaryAlpha(Number(e.target.value))}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[var(--fg-dim)] mb-1">
                    <span>Limit znaków w linii (zawijanie wierszy):</span>
                    <span className="font-mono text-[var(--accent)] font-semibold">{lineCharLimit} znaków</span>
                  </div>
                  <input
                    type="range"
                    min="20"
                    max="80"
                    value={lineCharLimit}
                    onChange={(e) => setLineCharLimit(Number(e.target.value))}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary"
          >
            Anuluj
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            className="btn-primary"
          >
            <Check size={14} />
            <span>Zapisz i eksportuj</span>
          </button>
        </div>
      </div>
    </div>
  );
};
