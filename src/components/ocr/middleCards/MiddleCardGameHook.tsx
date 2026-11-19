import React from 'react';
import { Gamepad2, Search, RefreshCw, Unlink, ScrollText, Check, Sliders } from 'lucide-react';
import { useTranslation } from '../../../i18n';
import type { AppSettings, HookProcessInfo, HookStatus } from '../../../types';

export interface MiddleCardGameHookProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  hookStatus: HookStatus;
  hookableProcesses: HookProcessInfo[];
  isFetchingProcesses: boolean;
  onRefreshProcesses: () => void;
  onAttachProcess: (proc: HookProcessInfo) => void;
  onDetachProcess: () => void;
  onOpenFullModal: () => void;
  ocrText: string;
  setStatusMessage: (msg: string) => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info', details?: unknown) => void;
}

export const MiddleCardGameHook: React.FC<MiddleCardGameHookProps> = ({
  settings,
  onUpdateSettings,
  hookStatus,
  hookableProcesses,
  isFetchingProcesses,
  onRefreshProcesses,
  onAttachProcess,
  onDetachProcess,
  onOpenFullModal,
  ocrText,
  setStatusMessage,
  onShowToast,
}) => {
  const { t } = useTranslation();

  const isAttached = hookStatus.is_attached;
  const currentPid = hookStatus.pid;
  const currentProcessName = hookStatus.process_name;

  const hookThreadMode = settings.translation?.hook_thread_mode || 'auto';
  const selectedThread = settings.translation?.hook_selected_thread || 'main_dialogue';
  const hookDelayMs = settings.translation?.hook_delay_ms ?? 100;
  const removeDuplicateChars = settings.ocr?.text_clean?.remove_duplicate_chars ?? true;

  const handleProcessSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    if (!val) return;
    if (val === '__open_modal__') {
      onOpenFullModal();
      return;
    }
    const pid = Number(val);
    const proc = hookableProcesses.find((p) => p.pid === pid);
    if (proc) {
      onAttachProcess(proc);
    }
  };

  const handleSearchThreads = () => {
    onRefreshProcesses();
    setStatusMessage(
      t('ocr.middleCard.hookScanningMemory', {
        defaultValue: 'Scanning game memory and searching for text threads...',
      })
    );
    onShowToast?.(
      t('ocr.middleCard.hookMemoryScannedToast', {
        defaultValue: 'Process memory scanned for new text threads.',
      }),
      'info'
    );
  };

  return (
    <div className="dense-card flex flex-col h-full min-w-0">
      {/* Header */}
      <div className="dense-card-header">
        <div className="dense-card-title">
          <Gamepad2 size={15} color="var(--accent)" />
          <h3>{t('ocr.middleCard.gameHookTitle', { defaultValue: 'Hooker Configuration' })}</h3>
        </div>

        <div className="flex items-center gap-1.5">
          {isAttached ? (
            <div className="flex items-center gap-1">
              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-500/15 text-emerald-400 border border-emerald-500/35 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                <span className="truncate max-w-[100px]">{currentProcessName || `PID ${currentPid}`}</span>
              </span>
              <button
                type="button"
                onClick={onDetachProcess}
                className="px-1.5 py-0.5 rounded text-[10px] font-medium border border-red-500/30 text-red-400 hover:bg-red-500/15 flex items-center gap-1 cursor-pointer transition-all"
                title={t('ocr.middleCard.detachGameTooltip', { defaultValue: 'Detach game process' })}
              >
                <Unlink size={10} />
                <span>{t('ocr.middleCard.detachBtn', { defaultValue: 'Detach' })}</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1">
              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--bg)] text-[var(--fg-dim)] border border-[var(--border)]">
                {t('ocr.middleCard.disconnectedBadge', { defaultValue: 'Disconnected' })}
              </span>
              <button
                type="button"
                onClick={onRefreshProcesses}
                className="p-1 rounded text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--bg)] transition-all cursor-pointer"
                title={t('ocr.middleCard.refreshProcessesTooltip', { defaultValue: 'Refresh process list' })}
              >
                <RefreshCw size={11} className={isFetchingProcesses ? 'animate-spin text-[var(--accent)]' : ''} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="dense-card-body flex-1 flex flex-col gap-1.5 min-w-0">
        <div className="flex flex-col gap-1.5 min-w-0">
          {/* Running game process selector */}
          <div className="flex flex-col min-w-0">
            <label htmlFor="game-process-select" className="text-[10.5px] font-medium text-[var(--fg-dim)] mb-0.5 truncate">
              {t('ocr.middleCard.selectGameProcess', { defaultValue: 'Select game process (.exe):' })}
            </label>
            <div className="relative w-full">
              <select
                id="game-process-select"
                aria-label={t('ocr.middleCard.gameProcessAria', { defaultValue: 'Game process' })}
                value={isAttached && currentPid ? String(currentPid) : ''}
                onChange={handleProcessSelect}
                className="w-full h-[32px] pl-2.5 pr-8 bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--border-strong)] rounded-md text-[11px] text-[var(--fg)] outline-none focus:border-[var(--accent)] cursor-pointer truncate"
              >
                <option value="">
                  {isAttached
                    ? t('ocr.middleCard.attachedProcessOption', {
                        name: currentProcessName || '',
                        pid: currentPid ?? '',
                        defaultValue: `Attached: ${currentProcessName} (PID ${currentPid})`,
                      })
                    : t('ocr.middleCard.chooseRunningGameOpt', { defaultValue: 'Select running game (.exe)...' })}
                </option>
                {hookableProcesses.map((proc) => (
                  <option key={proc.pid} value={String(proc.pid)}>
                    {proc.name} (PID: {proc.pid}) {proc.title ? `— ${proc.title}` : ''}
                  </option>
                ))}
                <option value="__open_modal__">
                  {t('ocr.middleCard.openFullProcessListOpt', {
                    defaultValue: 'Full list with search & Anti-Cheat...',
                  })}
                </option>
              </select>
            </div>
          </div>

          {/* Captured text thread selector + Auto / Manual toggle */}
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="flex-1 min-w-0">
              <select
                id="hook-thread-select"
                aria-label={t('ocr.middleCard.gameThreadAria', { defaultValue: 'Game text thread' })}
                value={selectedThread}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    translation: {
                      ...settings.translation,
                      hook_selected_thread: e.target.value,
                    },
                  })
                }
                className="w-full h-[30px] px-2 bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--border-strong)] rounded-md text-[11px] text-[var(--fg)] outline-none focus:border-[var(--accent)] cursor-pointer truncate"
              >
                <option value="main_dialogue">
                  {t('ocr.middleCard.threadMainDialogue', { defaultValue: 'Thread #1 (Main dialogue - 0x004A12F0)' })}
                </option>
                <option value="history_log">
                  {t('ocr.middleCard.threadHistoryLog', { defaultValue: 'Thread #2 (History / Event log)' })}
                </option>
                <option value="speaker_name">
                  {t('ocr.middleCard.threadSpeakerName', { defaultValue: 'Thread #3 (Speaker name - 0x004A18B0)' })}
                </option>
                <option value="custom_hcode">
                  {t('ocr.middleCard.threadCustomHcode', { defaultValue: 'Custom H-Code (/HSN-4*0@4D2A10)' })}
                </option>
              </select>
            </div>

            {/* Auto / Manual toggle */}
            <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[10.5px] shrink-0">
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    translation: {
                      ...settings.translation,
                      hook_thread_mode: 'auto',
                    },
                  })
                }
                className={`px-2 py-0.5 rounded font-medium transition-all cursor-pointer ${
                  hookThreadMode === 'auto'
                    ? 'bg-[var(--accent)] text-white shadow-xs'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
                title={t('ocr.middleCard.autoThreadTooltip', {
                  defaultValue: 'Automatically detect active dialogue text thread',
                })}
              >
                Auto
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    translation: {
                      ...settings.translation,
                      hook_thread_mode: 'manual',
                    },
                  })
                }
                className={`px-2 py-0.5 rounded font-medium transition-all cursor-pointer ${
                  hookThreadMode === 'manual'
                    ? 'bg-[var(--accent)] text-white shadow-xs'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
                title={t('ocr.middleCard.manualThreadTooltip', {
                  defaultValue: 'Lock capture to the selected thread from the list',
                })}
              >
                {t('ocr.middleCard.manualLabel', { defaultValue: 'Manual' })}
              </button>
            </div>
          </div>

          {/* Live Sentence Preview */}
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-[var(--bg)] border border-[var(--border)] text-xs min-w-0">
            <ScrollText size={12} className="text-[var(--accent)] shrink-0" />
            <span className="text-[10px] text-[var(--fg-dim)] shrink-0 font-medium">
              {t('ocr.middleCard.previewLabel', { defaultValue: 'Preview:' })}
            </span>
            <span className="font-mono text-[10px] text-[var(--fg)] truncate flex-1 min-w-0">
              {ocrText ||
                t('ocr.middleCard.waitingGameText', {
                  defaultValue: 'Waiting for game text (open a dialogue in the game)...',
                })}
            </span>
          </div>
        </div>
      </div>

      {/* Footer: Memory noise filters */}
      <div className="dense-card-footer">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg)] shrink-0">
          <Sliders size={13} color="var(--accent)" />
          <span>{t('ocr.middleCard.noiseFiltersLabel', { defaultValue: 'Noise filters:' })}</span>
        </div>

        <div className="inline-flex items-center gap-1">
          {/* Remove duplicate chars */}
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({
                ...settings,
                ocr: {
                  ...settings.ocr,
                  text_clean: {
                    ...(settings.ocr.text_clean || {
                      enabled: true,
                      trim_symbols_noise: true,
                      remove_empty_lines: true,
                      remove_dialogue_brackets: false,
                      max_duplicate_chars: 2,
                      custom_rules: [],
                    }),
                    remove_duplicate_chars: !removeDuplicateChars,
                  },
                },
              })
            }
            className={`px-2 py-0.5 rounded text-[10.5px] font-medium transition-all flex items-center gap-1 border cursor-pointer ${
              removeDuplicateChars
                ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)] shadow-2xs'
                : 'bg-[var(--bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
            }`}
            title={t('ocr.middleCard.removeDuplicateCharsTooltip', {
              defaultValue: "Remove repeated characters from game memory (e.g. 'HHeelllloo')",
            })}
          >
            <Check size={10} className={removeDuplicateChars ? 'opacity-100' : 'opacity-0'} />
            <span>{t('ocr.middleCard.removeDuplicateCharsBtn', { defaultValue: 'Remove duplicate chars' })}</span>
          </button>

          {/* Delay selector */}
          <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[10px]">
            {([50, 100, 250] as const).map((ms) => (
              <button
                key={ms}
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    translation: {
                      ...settings.translation,
                      hook_delay_ms: ms,
                    },
                  })
                }
                className={`px-1.5 py-0.5 rounded font-medium transition-all cursor-pointer ${
                  hookDelayMs === ms
                    ? 'bg-[var(--accent)] text-white shadow-xs'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
                title={t('ocr.middleCard.hookDelayTooltip', {
                  ms,
                  defaultValue: `Text capture delay: ${ms}ms`,
                })}
              >
                {ms}ms
              </button>
            ))}
          </div>

          {/* Search threads button */}
          <button
            type="button"
            onClick={handleSearchThreads}
            className="px-2 py-1 rounded text-[10.5px] font-medium transition-all flex items-center gap-1 bg-[var(--bg)] border border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border-strong)] cursor-pointer"
            title={t('ocr.middleCard.searchThreadsTooltip', {
              defaultValue: 'Scan game process memory for new text threads',
            })}
          >
            <Search size={10} className="text-[var(--accent)]" />
            <span>{t('ocr.middleCard.searchThreadsBtn', { defaultValue: 'Find threads' })}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
