import React from 'react';
import { Radio, Trash2, Sparkles, Clipboard, Edit3 } from 'lucide-react';
import { useTranslation } from '../../../i18n';
import type { AppSettings } from '../../../types';
import { readTextFromClipboard } from '../../../utils/clipboard';

export interface MiddleCardTextInputProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  ocrText: string;
  setOcrText: React.Dispatch<React.SetStateAction<string>>;
  onTranslateNow: (text?: string) => void;
  setStatusMessage: (msg: string) => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info', details?: unknown) => void;
}

export const MiddleCardTextInput: React.FC<MiddleCardTextInputProps> = ({
  settings,
  onUpdateSettings,
  ocrText,
  setOcrText,
  onTranslateNow,
  setStatusMessage,
  onShowToast,
}) => {
  const { t } = useTranslation();

  const isLive = settings.translation?.text_translation_mode === 'live';
  const activeGlossary = settings.translation?.text_active_glossary || 'none';

  // Edycja tekstu: Usuń puste linie
  const handleRemoveEmptyLines = () => {
    if (!ocrText) return;
    const cleaned = ocrText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .join('\n');
    setOcrText(cleaned);
    setStatusMessage('Usunięto puste linie.');
    onShowToast?.('Usunięto puste linie z tekstu', 'info');
  };

  // Edycja tekstu: Wyczyść formatowanie (wielokrotne spacje, trim linii, ujednolicenie znaków)
  const handleCleanFormatting = () => {
    if (!ocrText) return;
    const cleaned = ocrText
      .replace(/[ \t]+/g, ' ') // Collapse spaces and tabs
      .replace(/[“”„”]/g, '"') // Normalize dialogue quotes
      .replace(/[’‘`]/g, "'") // Normalize apostrophes
      .split(/\r?\n/)
      .map((line) => line.trim())
      .join('\n')
      .trim();
    setOcrText(cleaned);
    setStatusMessage('Wyczyszczono formatowanie tekstu.');
    onShowToast?.('Znormalizowano białe znaki i cudzysłowy', 'info');
  };

  // Edycja tekstu: Wklej i przetłumacz
  const handlePasteAndTranslate = async () => {
    try {
      const clip = await readTextFromClipboard();
      if (!clip || !clip.trim()) {
        setStatusMessage('Schowek jest pusty.');
        onShowToast?.('Schowek nie zawiera tekstu', 'info');
        return;
      }
      setOcrText(clip);
      setStatusMessage(`Wklejono tekst ze schowka (${clip.length} zn.) i tłumaczę...`);
      onTranslateNow(clip);
    } catch (err) {
      console.error('Błąd czytania ze schowka:', err);
      setStatusMessage(`Błąd schowka: ${err}`);
    }
  };

  return (
    <div className="dense-card flex flex-col h-full min-w-0">
      {/* Header */}
      <div className="dense-card-header">
        <div className="dense-card-title">
          <Radio size={15} color="var(--accent)" />
          <h3>{t('ocr.middleCard.textInputTitle', 'Asystent Wprowadzania')}</h3>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30 font-mono">
            {isLive ? 'Na żywo (Auto)' : 'Ręczny'}
          </span>
          <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[10px] font-mono text-[var(--fg-dim)] px-1.5 py-0.5">
            TEXT
          </div>
        </div>
      </div>

      {/* Body: Główny selektor + Środek */}
      <div className="dense-card-body flex-1 flex flex-col gap-1.5 min-w-0">
        <div className="flex flex-col gap-1.5 min-w-0">
          {/* Główny selektor: Tryb tłumaczenia podczas pisania */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  translation: {
                    ...settings.translation,
                    text_translation_mode: 'live',
                  },
                })
              }
              className={`p-1.5 rounded-lg border text-left flex items-start gap-1.5 transition-all cursor-pointer ${
                isLive
                  ? 'bg-[var(--accent)]/10 border-[var(--accent)] ring-1 ring-[var(--accent)]/40 shadow-xs'
                  : 'bg-[var(--bg)] border-[var(--border)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div
                className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                  isLive ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border-strong)] bg-transparent'
                }`}
              >
                {isLive && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
              </div>
              <div className="flex-1 min-w-0">
                <span className="block text-[11px] font-semibold text-[var(--fg-heading)] truncate">
                  Na żywo (po pauzie)
                </span>
                <span className="block text-[9px] text-[var(--fg-dim)] truncate">
                  Auto-tłumaczenie ~600ms po wpisaniu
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
                    text_translation_mode: 'manual',
                  },
                })
              }
              className={`p-1.5 rounded-lg border text-left flex items-start gap-1.5 transition-all cursor-pointer ${
                !isLive
                  ? 'bg-[var(--accent)]/10 border-[var(--accent)] ring-1 ring-[var(--accent)]/40 shadow-xs'
                  : 'bg-[var(--bg)] border-[var(--border)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div
                className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                  !isLive ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border-strong)] bg-transparent'
                }`}
              >
                {!isLive && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
              </div>
              <div className="flex-1 min-w-0">
                <span className="block text-[11px] font-semibold text-[var(--fg-heading)] truncate">
                  Tylko Uruchom / Ctrl+Enter
                </span>
                <span className="block text-[9px] text-[var(--fg-dim)] truncate">
                  Tłumaczenie wyłącznie na żądanie
                </span>
              </div>
            </button>
          </div>

          {/* Środek: Wybór własnego słownika / glosariusza */}
          <div className="flex flex-col min-w-0">
            <label htmlFor="text-glossary-select" className="text-[10.5px] font-medium text-[var(--fg-dim)] mb-0.5 truncate">
              {t('ocr.middleCard.glossary', 'Słownik terminów / Glosariusz:')}
            </label>
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="flex-1 min-w-0">
                <select
                  id="text-glossary-select"
                  aria-label="Słownik terminów"
                  value={activeGlossary}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      translation: {
                        ...settings.translation,
                        text_active_glossary: e.target.value,
                      },
                    })
                  }
                  className="w-full h-[30px] px-2 bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--border-strong)] rounded-md text-[11px] text-[var(--fg)] outline-none focus:border-[var(--accent)] cursor-pointer truncate"
                >
                  <option value="none">Brak słownika (Domyślne tłumaczenie)</option>
                  <option value="vn_names">Gry / Visual Novel (Zachowuj imiona postaci)</option>
                  <option value="it_tech">IT / Programowanie (Zachowuj terminy kodu)</option>
                  <option value="fantasy_rpg">RPG & Fantasy (Nazewnictwo lokacji / przedmiotów)</option>
                  <option value="custom">Własny słownik użytkownika (custom_rules)</option>
                </select>
              </div>

              <div className="shrink-0 px-2 py-1 rounded bg-[var(--bg)] border border-[var(--border)] text-[10px] text-[var(--fg-dim)] flex items-center gap-1">
                <Edit3 size={11} className="text-[var(--accent)]" />
                <span>Glosariusz</span>
              </div>
            </div>
          </div>

          <div className="px-2 py-0.8 rounded bg-[var(--bg)] border border-[var(--border)] text-[9.5px] text-[var(--fg-dim)] truncate">
            {activeGlossary === 'none'
              ? 'Wybierz profil słownika, aby chronić wybrane nazwy własne przed błędnym tłumaczeniem.'
              : `Aktywny glosariusz: ${activeGlossary} — imiona i terminy są chronione.`}
          </div>
        </div>
      </div>

      {/* Dolny pasek: Narzędzia edycji */}
      <div className="dense-card-footer">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg)] shrink-0">
          <Sparkles size={13} color="var(--accent)" />
          <span>Narzędzia edycji:</span>
        </div>

        <div className="inline-flex items-center gap-1">
          {/* Usuń puste linie */}
          <button
            type="button"
            onClick={handleRemoveEmptyLines}
            className="px-2 py-1 rounded text-[10.5px] font-medium transition-all flex items-center gap-1 bg-[var(--bg)] border border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border-strong)] cursor-pointer"
            title="Usuń zbędne puste wiersze z tekstu"
          >
            <Trash2 size={10} className="text-[var(--accent)]" />
            <span>Usuń puste linie</span>
          </button>

          {/* Wyczyść formatowanie */}
          <button
            type="button"
            onClick={handleCleanFormatting}
            className="px-2 py-1 rounded text-[10.5px] font-medium transition-all flex items-center gap-1 bg-[var(--bg)] border border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border-strong)] cursor-pointer"
            title="Znormalizuj spacje, cudzysłowy dialogowe i tabulatory"
          >
            <Sparkles size={10} className="text-[var(--accent)]" />
            <span>Wyczyść formatowanie</span>
          </button>

          {/* Wklej i przetłumacz */}
          <button
            type="button"
            onClick={handlePasteAndTranslate}
            className="px-2 py-1 rounded text-[10.5px] font-semibold bg-[var(--accent)] hover:brightness-110 text-white flex items-center gap-1 shadow-xs cursor-pointer active:scale-95 transition-all"
            title="Wklej zawartość schowka do pola tekstowego i natychmiast rozpocznij tłumaczenie"
          >
            <Clipboard size={10} />
            <span>Wklej i przetłumacz</span>
          </button>
        </div>
      </div>
    </div>
  );
};
