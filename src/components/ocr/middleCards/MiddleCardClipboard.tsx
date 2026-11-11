import React from 'react';
import { Clipboard, Check, Zap, ArrowRight, ShieldAlert } from 'lucide-react';
import { useTranslation } from '../../../i18n';
import type { AppSettings } from '../../../types';

export interface MiddleCardClipboardProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  onTranslateClipboardNow: () => void;
  setStatusMessage: (msg: string) => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info', details?: unknown) => void;
}

export const MiddleCardClipboard: React.FC<MiddleCardClipboardProps> = ({
  settings,
  onUpdateSettings,
  onTranslateClipboardNow,
  setStatusMessage,
  onShowToast,
}) => {
  const { t } = useTranslation();

  const isWatcherEnabled = Boolean(settings.translation?.clipboard_watcher_enabled);
  const isAuto = (settings.translation?.clipboard_reaction_mode || 'auto') === 'auto';
  const cleanRule = settings.translation?.clipboard_clean_rule || 'join_broken_lines';
  const ignoreCode = Boolean(settings.translation?.clipboard_ignore_code);
  const dedup = settings.translation?.clipboard_dedup !== false;

  const toggleWatcher = () => {
    const next = !isWatcherEnabled;
    onUpdateSettings({
      ...settings,
      translation: {
        ...settings.translation,
        clipboard_watcher_enabled: next,
      },
    });
    const msg = next ? 'Włączono nasłuch schowka Windows.' : 'Wstrzymano nasłuch schowka Windows.';
    setStatusMessage(msg);
    onShowToast?.(msg, next ? 'success' : 'info');
  };

  const toggleDedup = () => {
    const next = !dedup;
    onUpdateSettings({
      ...settings,
      translation: {
        ...settings.translation,
        clipboard_dedup: next,
      },
    });
    setStatusMessage(next ? 'Włączono pomijanie duplikatów schowka.' : 'Wyłączono pomijanie duplikatów.');
  };

  return (
    <div className="dense-card flex flex-col h-full min-w-0">
      {/* Header */}
      <div className="dense-card-header">
        <div className="dense-card-title">
          <Clipboard size={15} color="var(--accent)" />
          <h3>{t('ocr.middleCard.clipboardTitle', 'Monitor i Filtry Schowka')}</h3>
        </div>

        <div className="flex items-center gap-1.5">
          {isWatcherEnabled ? (
            <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-500/15 text-emerald-400 border border-emerald-500/35 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>Nasłuch aktywny</span>
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/15 text-amber-400 border border-amber-500/35 flex items-center gap-1">
              <ShieldAlert size={10} />
              <span>Wstrzymany</span>
            </span>
          )}

          <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[10px] font-mono text-[var(--fg-dim)] px-1.5 py-0.5">
            CLIPBOARD
          </div>
        </div>
      </div>

      {/* Body: Główny selektor + Środek */}
      <div className="dense-card-body flex-1 flex flex-col gap-1.5 min-w-0">
        <div className="flex flex-col gap-1.5 min-w-0">
          {/* Główny selektor: Tryb reakcji na schowek Windows */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  translation: {
                    ...settings.translation,
                    clipboard_reaction_mode: 'auto',
                    clipboard_watcher_auto_translate: true,
                  },
                })
              }
              className={`p-1.5 rounded-lg border text-left flex items-start gap-1.5 transition-all cursor-pointer ${
                isAuto
                  ? 'bg-[var(--accent)]/10 border-[var(--accent)] ring-1 ring-[var(--accent)]/40 shadow-xs'
                  : 'bg-[var(--bg)] border-[var(--border)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div
                className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                  isAuto ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border-strong)] bg-transparent'
                }`}
              >
                {isAuto && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
              </div>
              <div className="flex-1 min-w-0">
                <span className="block text-[11px] font-semibold text-[var(--fg-heading)] truncate">
                  Automatycznie (Ctrl+C)
                </span>
                <span className="block text-[9px] text-[var(--fg-dim)] truncate">
                  Tłumacz natychmiast po skopiowaniu
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  translation: {
                    ...settings.translation,
                    clipboard_reaction_mode: 'hotkey',
                    clipboard_watcher_auto_translate: false,
                  },
                })
              }
              className={`p-1.5 rounded-lg border text-left flex items-start gap-1.5 transition-all cursor-pointer ${
                !isAuto
                  ? 'bg-[var(--accent)]/10 border-[var(--accent)] ring-1 ring-[var(--accent)]/40 shadow-xs'
                  : 'bg-[var(--bg)] border-[var(--border)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div
                className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                  !isAuto ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border-strong)] bg-transparent'
                }`}
              >
                {!isAuto && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
              </div>
              <div className="flex-1 min-w-0">
                <span className="block text-[11px] font-semibold text-[var(--fg-heading)] truncate">
                  Tylko po skrócie
                </span>
                <span className="block text-[9px] text-[var(--fg-dim)] truncate">
                  Czeka na wywołanie skrótem
                </span>
              </div>
            </button>
          </div>

          {/* Środek: Reguła czyszczenia tekstu + Ignoruj linki i kod */}
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="flex-1 min-w-0">
              <select
                id="clipboard-clean-rule-select"
                aria-label="Reguła czyszczenia tekstu"
                value={cleanRule}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    translation: {
                      ...settings.translation,
                      clipboard_clean_rule: e.target.value,
                    },
                  })
                }
                className="w-full h-[30px] px-2 bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--border-strong)] rounded-md text-[11px] text-[var(--fg)] outline-none focus:border-[var(--accent)] cursor-pointer truncate"
              >
                <option value="join_broken_lines">Łącz połamane linie (PDF / gry)</option>
                <option value="keep_paragraphs">Zachowaj układ akapitów</option>
                <option value="clean_spaces">Wyczyść podwójne spacje i taby</option>
                <option value="raw">Bez zmian (dokładny tekst)</option>
              </select>
            </div>

            {/* Przełącznik Ignoruj linki i kod */}
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  translation: {
                    ...settings.translation,
                    clipboard_ignore_code: !ignoreCode,
                  },
                })
              }
              className={`h-[30px] px-2.5 rounded-md text-[10.5px] font-medium border flex items-center gap-1.5 transition-all cursor-pointer shrink-0 ${
                ignoreCode
                  ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)] shadow-2xs'
                  : 'bg-[var(--bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
              title="Ignoruj adresy URL (http://) oraz fragmenty kodu źródłowego"
            >
              <Check size={11} className={ignoreCode ? 'opacity-100' : 'opacity-0'} />
              <span>Ignoruj linki i kod</span>
            </button>
          </div>

          {/* Pomocniczy wskaźnik stanu filtrów */}
          <div className="flex items-center justify-between px-2 py-1 rounded bg-[var(--bg)] border border-[var(--border)] text-[10px] text-[var(--fg-dim)]">
            <span>Filtrowanie: {cleanRule === 'join_broken_lines' ? 'Usuwanie podziałów wiersza z PDF/gier' : 'Standard'}</span>
            <span className="font-mono">{dedup ? 'Pomiń duplikaty: WŁ' : 'Pomiń duplikaty: WYŁ'}</span>
          </div>
        </div>
      </div>

      {/* Dolny pasek: Szybkie akcje */}
      <div className="dense-card-footer">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg)] shrink-0">
          <Zap size={13} color="var(--accent)" />
          <span>Szybkie akcje:</span>
        </div>

        <div className="inline-flex items-center gap-1">
          {/* Wstrzymaj / Wznów nasłuch */}
          <button
            type="button"
            onClick={toggleWatcher}
            className={`px-2 py-0.5 rounded text-[10.5px] font-medium transition-all border cursor-pointer ${
              !isWatcherEnabled
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/35 hover:bg-amber-500/30'
                : 'bg-[var(--bg)] text-[var(--fg-dim)] border-[var(--border)] hover:text-[var(--fg)]'
            }`}
            title="Włącz lub zatrzymaj automatyczny nasłuch schowka Windows"
          >
            {isWatcherEnabled ? 'Wstrzymaj nasłuch' : 'Wznów nasłuch'}
          </button>

          {/* Pomiń duplikaty */}
          <button
            type="button"
            onClick={toggleDedup}
            className={`px-2 py-0.5 rounded text-[10.5px] font-medium transition-all border cursor-pointer ${
              dedup
                ? 'bg-[var(--accent)] text-white border-[var(--accent)] shadow-xs'
                : 'bg-[var(--bg)] text-[var(--fg-dim)] border-[var(--border)] hover:text-[var(--fg)]'
            }`}
            title="Nie tłumacz ponownie, jeśli skopiowano dokładnie ten sam tekst"
          >
            Pomiń duplikaty
          </button>

          {/* Przetłumacz schowek teraz */}
          <button
            type="button"
            onClick={onTranslateClipboardNow}
            className="px-2 py-1 rounded text-[10.5px] font-semibold bg-[var(--accent)] hover:brightness-110 text-white flex items-center gap-1 shadow-xs cursor-pointer active:scale-95 transition-all"
            title="Pobierz aktualny tekst ze schowka systemowego i natychmiast przetłumacz"
          >
            <ArrowRight size={10} />
            <span>Przetłumacz schowek teraz</span>
          </button>
        </div>
      </div>
    </div>
  );
};
