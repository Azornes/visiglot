import React, { useState } from 'react';
import { Gamepad2, Search, RefreshCw, Terminal, AlertTriangle } from 'lucide-react';
import { Modal } from '../../shared-ui';
import type { HookProcessInfo, HookStatus } from '../../types';
import { useTranslation } from '../../i18n';

export interface TextHookerModalProps {
  isOpen: boolean;
  closeOnEscape?: boolean;
  onClose: () => void;
  hookableProcesses: HookProcessInfo[];
  hookStatus: HookStatus;
  isFetchingProcesses: boolean;
  onRefresh: () => void;
  onAttachProcess: (proc: HookProcessInfo) => void;
  onAntiCheatWarning: (proc: HookProcessInfo) => void;
}

export const TextHookerModal: React.FC<TextHookerModalProps> = ({
  isOpen,
  closeOnEscape = true,
  onClose,
  hookableProcesses,
  hookStatus,
  isFetchingProcesses,
  onRefresh,
  onAttachProcess,
  onAntiCheatWarning,
}) => {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');

  if (!isOpen) return null;

  const filtered = hookableProcesses.filter(
    (p) =>
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.title.toLowerCase().includes(search.toLowerCase()) ||
      p.pid.toString().includes(search)
  );

  return (
    <Modal
      isOpen={isOpen}
      closeOnEscape={closeOnEscape}
      onClose={onClose}
      title={t('textHooker.title', { defaultValue: 'Select Game Process (Text Hooker)' })}
      icon={<Gamepad2 size={16} color="var(--accent)" />}
      maxWidth="540px"
      maxHeight="82vh"
      bodyClassName="p-0 flex flex-col min-h-0"
      footer={
        <div className="flex justify-end w-full">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary text-xs px-3 py-1 cursor-pointer"
          >
            {t('common.close', { defaultValue: 'Close' })}
          </button>
        </div>
      }
    >
      {/* Search and Refresh Bar */}
      <div className="p-3 border-b border-[var(--border)] bg-[var(--bg)]/50 flex items-center gap-2">
        <div className="relative flex-1">
          <Search size={13} className="absolute start-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]" />
          <input
            type="text"
            data-testid="text-hooker-search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('textHooker.filterPlaceholder', {
              defaultValue: 'Filter processes (e.g. visual_novel, yuzu, unity)...',
            })}
            aria-label={t('textHooker.filterPlaceholder', {
              defaultValue: 'Filter processes (e.g. visual_novel, yuzu, unity)...',
            })}
            className="w-full ps-8 pe-2.5 py-1.5 bg-[var(--bg)] border border-[var(--border)] rounded-md text-xs text-[var(--fg)] outline-none focus:border-[var(--accent)]"
          />
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={isFetchingProcesses}
          className="btn-secondary h-[30px] px-2.5 text-xs flex items-center gap-1.5 shrink-0 cursor-pointer"
          title={t('tooltips.refreshProcesses')}
        >
          <RefreshCw size={12} className={isFetchingProcesses ? 'animate-spin' : ''} />
          <span>{t('common.refresh', { defaultValue: 'Refresh' })}</span>
        </button>
      </div>

      {/* Named Pipe info tip */}
      <div className="px-3 py-2 bg-[var(--accent)]/10 border-b border-[var(--accent)]/20 text-[11px] text-[var(--fg-dim)] flex items-center gap-2">
        <Terminal size={13} color="var(--accent)" className="shrink-0" />
        <span>
          {t('textHooker.namedPipePrefix', { defaultValue: 'Named Pipe support: works natively with' })}{' '}
          <code>\\.\pipe\ocr_translator_hook</code> {t('common.and', { defaultValue: 'and' })}{' '}
          <code>\\.\pipe\textractor</code> (Textractor / Luna / Injector DLL).
        </span>
      </div>

      {/* Process list */}
      <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1 min-h-[220px]">
        {isFetchingProcesses ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-[var(--fg-dim)]">
            <RefreshCw size={20} className="animate-spin text-[var(--accent)]" />
            <span>{t('textHooker.scanning', { defaultValue: 'Scanning active windows and processes...' })}</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--fg-dim)]">
            {t('textHooker.empty', {
              defaultValue: 'No processes matching the filter. Make sure the game is running and visible in the taskbar.',
            })}
          </div>
        ) : (
          filtered.map((proc) => {
            const isCurrent = hookStatus.pid === proc.pid;
            const handleActivate = () => {
              if (proc.is_anticheat_protected) {
                onAntiCheatWarning(proc);
              } else {
                onAttachProcess(proc);
              }
            };
            return (
              <div
                key={proc.pid}
                data-testid={`text-hooker-proc-${proc.pid}`}
                onClick={handleActivate}
                className={`flex items-center justify-between p-2 rounded-lg border cursor-pointer transition-all ${
                  isCurrent
                    ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)]'
                    : 'bg-[var(--bg-input)]/40 border-[var(--border)] hover:bg-[var(--bg-input)] hover:border-[var(--accent)]/60'
                }`}
              >
                <div className="flex-1 min-w-0 me-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-semibold text-xs text-[var(--fg)] truncate">
                      {proc.title || proc.name}
                    </span>
                    <span className="text-[10px] font-mono px-1 py-0.2 rounded bg-[var(--bg)] border border-[var(--border)] text-[var(--fg-dim)]">
                      PID: {proc.pid}
                    </span>
                    {proc.is_anticheat_protected && (
                      <span
                        className="inline-flex items-center gap-1 text-[9.5px] px-1.5 py-0.2 rounded font-medium bg-amber-500/15 text-amber-400 border border-amber-500/30"
                        title={t('tooltips.antiCheatWarning', { name: proc.anticheat_name || 'Anti-Cheat' })}
                      >
                        <AlertTriangle size={10} />
                        <span>
                          {t('textHooker.antiCheatBadge', {
                            name: proc.anticheat_name || 'Anti-Cheat',
                            defaultValue: '{{name}} (OCR Recommended)',
                          })}
                        </span>
                      </span>
                    )}
                  </div>
                  <span className="text-[10.5px] text-[var(--fg-dim)] block font-mono truncate">
                    {proc.name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleActivate();
                  }}
                  className={`text-xs font-semibold px-2.5 py-1 rounded transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-emerald-500 text-white'
                      : proc.is_anticheat_protected
                      ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40'
                      : 'btn-primary'
                  }`}
                >
                  {isCurrent
                    ? t('textHooker.attached', { defaultValue: 'Attached' })
                    : proc.is_anticheat_protected
                    ? t('textHooker.warning', { defaultValue: 'Warning' })
                    : t('textHooker.attach', { defaultValue: 'Attach' })}
                </button>
              </div>
            );
          })
        )}
      </div>
    </Modal>
  );
};
