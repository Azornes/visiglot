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
    const msg = next
      ? t('ocr.middleCard.clipboardWatcherOn', { defaultValue: 'Windows clipboard watcher enabled.' })
      : t('ocr.middleCard.clipboardWatcherOff', { defaultValue: 'Windows clipboard watcher paused.' });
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
    setStatusMessage(
      next
        ? t('ocr.middleCard.clipboardDedupOn', { defaultValue: 'Clipboard duplicate skipping enabled.' })
        : t('ocr.middleCard.clipboardDedupOff', { defaultValue: 'Duplicate skipping disabled.' })
    );
  };

  return (
    <div className="dense-card flex flex-col h-full min-w-0">
      {/* Header */}
      <div className="dense-card-header">
        <div className="dense-card-title">
          <Clipboard size={15} color="var(--accent)" />
          <h3>{t('ocr.middleCard.clipboardTitle', { defaultValue: 'Clipboard Monitor & Filters' })}</h3>
        </div>

        <div className="flex items-center gap-1.5">
          {isWatcherEnabled ? (
            <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-500/15 text-emerald-400 border border-emerald-500/35 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>{t('ocr.middleCard.watchingActive', { defaultValue: 'Listening' })}</span>
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/15 text-amber-400 border border-amber-500/35 flex items-center gap-1">
              <ShieldAlert size={10} />
              <span>{t('ocr.middleCard.watchingPaused', { defaultValue: 'Paused' })}</span>
            </span>
          )}

          <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[10px] font-mono text-[var(--fg-dim)] px-1.5 py-0.5">
            CLIPBOARD
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="dense-card-body flex-1 flex flex-col gap-1.5 min-w-0">
        <div className="flex flex-col gap-1.5 min-w-0">
          {/* Windows clipboard reaction mode */}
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
                  {t('ocr.middleCard.clipboardAutoTitle', { defaultValue: 'Automatic (Ctrl+C)' })}
                </span>
                <span className="block text-[9px] text-[var(--fg-dim)] truncate">
                  {t('ocr.middleCard.clipboardAutoDesc', { defaultValue: 'Translate immediately after copying' })}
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
                  {t('ocr.middleCard.clipboardHotkeyTitle', { defaultValue: 'Hotkey only' })}
                </span>
                <span className="block text-[9px] text-[var(--fg-dim)] truncate">
                  {t('ocr.middleCard.clipboardHotkeyDesc', { defaultValue: 'Waits for shortcut trigger' })}
                </span>
              </div>
            </button>
          </div>

          {/* Text clean rule + Ignore links/code */}
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="flex-1 min-w-0">
              <select
                id="clipboard-clean-rule-select"
                aria-label={t('ocr.middleCard.cleanRuleAria', { defaultValue: 'Text cleanup rule' })}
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
                <option value="join_broken_lines">
                  {t('ocr.middleCard.ruleJoinBrokenLines', { defaultValue: 'Join broken lines (PDF / games)' })}
                </option>
                <option value="keep_paragraphs">
                  {t('ocr.middleCard.ruleKeepParagraphs', { defaultValue: 'Preserve paragraph layout' })}
                </option>
                <option value="clean_spaces">
                  {t('ocr.middleCard.ruleCleanSpaces', { defaultValue: 'Clean double spaces and tabs' })}
                </option>
                <option value="raw">
                  {t('ocr.middleCard.ruleRaw', { defaultValue: 'Unchanged (exact text)' })}
                </option>
              </select>
            </div>

            {/* Ignore links and code */}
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
              title={t('ocr.middleCard.ignoreLinksCodeTooltip', {
                defaultValue: 'Ignore URLs (http://) and source code snippets',
              })}
            >
              <Check size={11} className={ignoreCode ? 'opacity-100' : 'opacity-0'} />
              <span>{t('ocr.middleCard.ignoreLinksCodeBtn', { defaultValue: 'Ignore links & code' })}</span>
            </button>
          </div>

          {/* Filter status strip */}
          <div className="flex items-center justify-between px-2 py-1 rounded bg-[var(--bg)] border border-[var(--border)] text-[10px] text-[var(--fg-dim)]">
            <span>
              {t('ocr.middleCard.filteringPrefix', { defaultValue: 'Filtering:' })}{' '}
              {cleanRule === 'join_broken_lines'
                ? t('ocr.middleCard.filteringJoinDesc', { defaultValue: 'Removing line breaks from PDF/games' })
                : t('ocr.middleCard.filteringStandard', { defaultValue: 'Standard' })}
            </span>
            <span className="font-mono">
              {dedup
                ? t('ocr.middleCard.dedupOnBadge', { defaultValue: 'Skip duplicates: ON' })
                : t('ocr.middleCard.dedupOffBadge', { defaultValue: 'Skip duplicates: OFF' })}
            </span>
          </div>
        </div>
      </div>

      {/* Footer: Quick actions */}
      <div className="dense-card-footer">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg)] shrink-0">
          <Zap size={13} color="var(--accent)" />
          <span>{t('ocr.middleCard.quickActionsLabel', { defaultValue: 'Quick actions:' })}</span>
        </div>

        <div className="inline-flex items-center gap-1">
          {/* Pause / Resume watcher */}
          <button
            type="button"
            onClick={toggleWatcher}
            className={`px-2 py-0.5 rounded text-[10.5px] font-medium transition-all border cursor-pointer ${
              !isWatcherEnabled
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/35 hover:bg-amber-500/30'
                : 'bg-[var(--bg)] text-[var(--fg-dim)] border-[var(--border)] hover:text-[var(--fg)]'
            }`}
            title={t('ocr.middleCard.toggleWatcherTooltip', {
              defaultValue: 'Start or pause automatic Windows clipboard watching',
            })}
          >
            {isWatcherEnabled
              ? t('ocr.middleCard.pauseWatcherBtn', { defaultValue: 'Pause watching' })
              : t('ocr.middleCard.resumeWatcherBtn', { defaultValue: 'Resume watching' })}
          </button>

          {/* Skip duplicates */}
          <button
            type="button"
            onClick={toggleDedup}
            className={`px-2 py-0.5 rounded text-[10.5px] font-medium transition-all border cursor-pointer ${
              dedup
                ? 'bg-[var(--accent)] text-white border-[var(--accent)] shadow-xs'
                : 'bg-[var(--bg)] text-[var(--fg-dim)] border-[var(--border)] hover:text-[var(--fg)]'
            }`}
            title={t('ocr.middleCard.skipDuplicatesTooltip', {
              defaultValue: 'Do not re-translate if the exact same text is copied again',
            })}
          >
            {t('ocr.middleCard.skipDuplicatesBtn', { defaultValue: 'Skip duplicates' })}
          </button>

          {/* Translate clipboard now */}
          <button
            type="button"
            onClick={onTranslateClipboardNow}
            className="px-2 py-1 rounded text-[10.5px] font-semibold bg-[var(--accent)] hover:brightness-110 text-white flex items-center gap-1 shadow-xs cursor-pointer active:scale-95 transition-all"
            title={t('ocr.middleCard.translateClipboardNowTooltip', {
              defaultValue: 'Grab current text from system clipboard and translate immediately',
            })}
          >
            <ArrowRight size={10} />
            <span>{t('ocr.middleCard.translateClipboardNowBtn', { defaultValue: 'Translate clipboard now' })}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
