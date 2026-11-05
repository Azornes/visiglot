import React, { useState } from 'react';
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

export const DualSubSettingsDialog: React.FC<DualSubSettingsDialogProps> = ({
  initialSettings,
  suggestedFileName,
  onExport,
  onClose,
}) => {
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-6">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/50">
          <div className="flex items-center gap-2 font-bold text-white">
            <Download className="w-5 h-5 text-emerald-400" />
            Eksport Napisów i Napisy Dwujęzyczne (Dual-Subs)
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 flex flex-col gap-4 text-xs">
          <div>
            <label className="block text-slate-300 font-semibold mb-1">Ścieżka pliku wyjściowego:</label>
            <input
              type="text"
              value={outputPath}
              onChange={(e) => setOutputPath(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-blue-500 font-mono"
            />
          </div>

          <div className="pt-2 border-t border-slate-800 space-y-3">
            <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={useTranslated}
                onChange={(e) => setUseTranslated(e.target.checked)}
                className="rounded bg-slate-800 border-slate-700 text-blue-500"
              />
              Eksportuj przetłumaczony tekst (jeśli wyłączone: eksportuje tylko oryginał)
            </label>

            <label className="flex items-center gap-2 text-slate-200 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={mergeDual}
                onChange={(e) => {
                  setMergeDual(e.target.checked);
                  if (e.target.checked && !outputPath.endsWith('.ass')) {
                    setOutputPath(outputPath.replace(/\.[^.]+$/, '.ass'));
                  }
                }}
                className="rounded bg-slate-800 border-slate-700 text-emerald-500"
              />
              <span className="text-emerald-400">Scal napisy dwujęzyczne (Dual-Subs w formacie ASS)</span>
            </label>
          </div>

          {mergeDual && (
            <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-4 animate-in fade-in">
              <div className="flex items-center gap-2 font-semibold text-slate-200">
                <Sliders className="w-4 h-4 text-emerald-400" />
                Ustawienia napisów dwujęzycznych:
              </div>

              <div className="space-y-3">
                <label className="flex items-center justify-between text-slate-300 cursor-pointer">
                  <span>Pozycja napisów podrzędnych (oryginalnych):</span>
                  <select
                    value={secondaryOnTop ? 'top' : 'bottom'}
                    onChange={(e) => setSecondaryOnTop(e.target.value === 'top')}
                    className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-200"
                  >
                    <option value="top">Na górze ekranu</option>
                    <option value="bottom">Na dole ekranu (pod tłumaczeniem)</option>
                  </select>
                </label>

                <div>
                  <div className="flex justify-between text-slate-300 mb-1">
                    <span>Skala wielkości napisów podrzędnych:</span>
                    <span className="font-mono text-emerald-400">{secondaryScale}%</span>
                  </div>
                  <input
                    type="range"
                    min="40"
                    max="120"
                    value={secondaryScale}
                    onChange={(e) => setSecondaryScale(Number(e.target.value))}
                    className="w-full accent-emerald-500"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-slate-300 mb-1">
                    <span>Przezroczystość napisów podrzędnych (Alpha):</span>
                    <span className="font-mono text-emerald-400">{secondaryAlpha}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="90"
                    value={secondaryAlpha}
                    onChange={(e) => setSecondaryAlpha(Number(e.target.value))}
                    className="w-full accent-emerald-500"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-slate-300 mb-1">
                    <span>Limit znaków w linii (zawijanie):</span>
                    <span className="font-mono text-emerald-400">{lineCharLimit} znaków</span>
                  </div>
                  <input
                    type="range"
                    min="20"
                    max="80"
                    value={lineCharLimit}
                    onChange={(e) => setLineCharLimit(Number(e.target.value))}
                    className="w-full accent-emerald-500"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-slate-800 bg-slate-950/50 flex justify-end gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-medium transition"
          >
            Anuluj
          </button>
          <button
            onClick={handleSubmit}
            className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-lg shadow-emerald-600/20"
          >
            <Check className="w-4 h-4" />
            Zapisz i eksportuj
          </button>
        </div>
      </div>
    </div>
  );
};
