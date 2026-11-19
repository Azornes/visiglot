import React from 'react';
import { Radio, Trash2, Sparkles, Clipboard, Edit3 } from 'lucide-react';
import { useTranslation } from '../../../i18n';
import type { AppSettings } from '../../../types';
import { readTextFromClipboard } from '../../../shared-ui';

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

  const handleRemoveEmptyLines = () => {
    if (!ocrText) return;
    const cleaned = ocrText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .join('\n');
    setOcrText(cleaned);
    setStatusMessage(t('ocr.middleCard.emptyLinesRemovedStatus', { defaultValue: 'Removed empty lines.' }));
    onShowToast?.(
      t('ocr.middleCard.emptyLinesRemovedToast', { defaultValue: 'Removed empty lines from text' }),
      'info'
    );
  };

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
    setStatusMessage(
      t('ocr.middleCard.formattingCleanedStatus', { defaultValue: 'Text formatting cleaned.' })
    );
    onShowToast?.(
      t('ocr.middleCard.formattingCleanedToast', { defaultValue: 'Normalized whitespace and quotation marks' }),
      'info'
    );
  };

  const handlePasteAndTranslate = async () => {
    try {
      const clip = await readTextFromClipboard();
      if (!clip || !clip.trim()) {
        setStatusMessage(t('ocr.middleCard.clipboardEmptyStatus', { defaultValue: 'Clipboard is empty.' }));
        onShowToast?.(
          t('ocr.middleCard.clipboardEmptyToast', { defaultValue: 'Clipboard does not contain text' }),
          'info'
        );
        return;
      }
      setOcrText(clip);
      setStatusMessage(
        t('ocr.middleCard.pastedAndTranslatingStatus', {
          count: clip.length,
          defaultValue: `Pasted text from clipboard (${clip.length} chars) and translating...`,
        })
      );
      onTranslateNow(clip);
    } catch (err) {
      console.error('Clipboard read error:', err);
      setStatusMessage(
        t('ocr.middleCard.clipboardErrorStatus', {
          error: String(err),
          defaultValue: `Clipboard error: ${err}`,
        })
      );
    }
  };

  return (
    <div className="dense-card flex flex-col h-full min-w-0">
      {/* Header */}
      <div className="dense-card-header">
        <div className="dense-card-title">
          <Radio size={15} color="var(--accent)" />
          <h3>{t('ocr.middleCard.textInputTitle', { defaultValue: 'Input Assistant' })}</h3>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30 font-mono">
            {isLive
              ? t('ocr.middleCard.liveAutoBadge', { defaultValue: 'Live (Auto)' })
              : t('ocr.middleCard.manualLabel', { defaultValue: 'Manual' })}
          </span>
          <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[10px] font-mono text-[var(--fg-dim)] px-1.5 py-0.5">
            TEXT
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="dense-card-body flex-1 flex flex-col gap-1.5 min-w-0">
        <div className="flex flex-col gap-1.5 min-w-0">
          {/* Translation mode while typing */}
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
                  {t('ocr.middleCard.liveAfterPauseTitle', { defaultValue: 'Live (after pause)' })}
                </span>
                <span className="block text-[9px] text-[var(--fg-dim)] truncate">
                  {t('ocr.middleCard.liveAfterPauseDesc', { defaultValue: 'Auto-translate ~600ms after typing' })}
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
                  {t('ocr.middleCard.manualRunCtrlEnterTitle', { defaultValue: 'Run only / Ctrl+Enter' })}
                </span>
                <span className="block text-[9px] text-[var(--fg-dim)] truncate">
                  {t('ocr.middleCard.manualRunCtrlEnterDesc', { defaultValue: 'Translate strictly on demand' })}
                </span>
              </div>
            </button>
          </div>

          {/* Custom glossary / dictionary */}
          <div className="flex flex-col min-w-0">
            <label htmlFor="text-glossary-select" className="text-[10.5px] font-medium text-[var(--fg-dim)] mb-0.5 truncate">
              {t('ocr.middleCard.glossary', { defaultValue: 'Terminology dictionary / Glossary:' })}
            </label>
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="flex-1 min-w-0">
                <select
                  id="text-glossary-select"
                  aria-label={t('ocr.middleCard.glossaryAria', { defaultValue: 'Terminology dictionary' })}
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
                  <option value="none">
                    {t('ocr.middleCard.glossaryNoneOpt', { defaultValue: 'No glossary (Default translation)' })}
                  </option>
                  <option value="vn_names">
                    {t('ocr.middleCard.glossaryVnOpt', { defaultValue: 'Games / Visual Novel (Preserve character names)' })}
                  </option>
                  <option value="it_tech">
                    {t('ocr.middleCard.glossaryItOpt', { defaultValue: 'IT / Programming (Preserve code terms)' })}
                  </option>
                  <option value="fantasy_rpg">
                    {t('ocr.middleCard.glossaryRpgOpt', { defaultValue: 'RPG & Fantasy (Locations / item names)' })}
                  </option>
                  <option value="custom">
                    {t('ocr.middleCard.glossaryCustomOpt', { defaultValue: 'User custom dictionary (custom_rules)' })}
                  </option>
                </select>
              </div>

              <div className="shrink-0 px-2 py-1 rounded bg-[var(--bg)] border border-[var(--border)] text-[10px] text-[var(--fg-dim)] flex items-center gap-1">
                <Edit3 size={11} className="text-[var(--accent)]" />
                <span>{t('ocr.middleCard.glossaryBadge', { defaultValue: 'Glossary' })}</span>
              </div>
            </div>
          </div>

          <div className="px-2 py-0.8 rounded bg-[var(--bg)] border border-[var(--border)] text-[9.5px] text-[var(--fg-dim)] truncate">
            {activeGlossary === 'none'
              ? t('ocr.middleCard.glossaryHintNone', {
                  defaultValue: 'Choose a glossary profile to protect proper nouns from mistranslation.',
                })
              : t('ocr.middleCard.glossaryHintActive', {
                  profile: activeGlossary,
                  defaultValue: `Active glossary: ${activeGlossary} — names and terms are protected.`,
                })}
          </div>
        </div>
      </div>

      {/* Footer: Editing tools */}
      <div className="dense-card-footer">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg)] shrink-0">
          <Sparkles size={13} color="var(--accent)" />
          <span>{t('ocr.middleCard.editToolsLabel', { defaultValue: 'Edit tools:' })}</span>
        </div>

        <div className="inline-flex items-center gap-1">
          {/* Remove empty lines */}
          <button
            type="button"
            onClick={handleRemoveEmptyLines}
            className="px-2 py-1 rounded text-[10.5px] font-medium transition-all flex items-center gap-1 bg-[var(--bg)] border border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border-strong)] cursor-pointer"
            title={t('ocr.middleCard.removeEmptyLinesTooltip', {
              defaultValue: 'Remove redundant blank lines from text',
            })}
          >
            <Trash2 size={10} className="text-[var(--accent)]" />
            <span>{t('ocr.middleCard.removeEmptyLinesBtn', { defaultValue: 'Remove blank lines' })}</span>
          </button>

          {/* Clean formatting */}
          <button
            type="button"
            onClick={handleCleanFormatting}
            className="px-2 py-1 rounded text-[10.5px] font-medium transition-all flex items-center gap-1 bg-[var(--bg)] border border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border-strong)] cursor-pointer"
            title={t('ocr.middleCard.cleanFormattingTooltip', {
              defaultValue: 'Normalize spaces, dialogue quotes, and tabs',
            })}
          >
            <Sparkles size={10} className="text-[var(--accent)]" />
            <span>{t('ocr.middleCard.cleanFormattingBtn', { defaultValue: 'Clean formatting' })}</span>
          </button>

          {/* Paste and translate */}
          <button
            type="button"
            onClick={handlePasteAndTranslate}
            className="px-2 py-1 rounded text-[10.5px] font-semibold bg-[var(--accent)] hover:brightness-110 text-white flex items-center gap-1 shadow-xs cursor-pointer active:scale-95 transition-all"
            title={t('ocr.middleCard.pasteAndTranslateTooltip', {
              defaultValue: 'Paste clipboard contents into input and translate immediately',
            })}
          >
            <Clipboard size={10} />
            <span>{t('ocr.middleCard.pasteAndTranslateBtn', { defaultValue: 'Paste & translate' })}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
