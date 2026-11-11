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
    setStatusMessage('Skanowanie pamięci gry i wyszukiwanie wątków tekstu...');
    onShowToast?.('Przeskanowano pamięć procesu w poszukiwaniu nowych wątków tekstu.', 'info');
  };

  return (
    <div className="dense-card flex flex-col h-full min-w-0">
      {/* Header */}
      <div className="dense-card-header">
        <div className="dense-card-title">
          <Gamepad2 size={15} color="var(--accent)" />
          <h3>{t('ocr.middleCard.gameHookTitle', 'Konfiguracja Hookera')}</h3>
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
                title="Odłącz proces gry"
              >
                <Unlink size={10} />
                <span>Odłącz</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1">
              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--bg)] text-[var(--fg-dim)] border border-[var(--border)]">
                Rozłączono
              </span>
              <button
                type="button"
                onClick={onRefreshProcesses}
                className="p-1 rounded text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--bg)] transition-all cursor-pointer"
                title="Odśwież listę procesów"
              >
                <RefreshCw size={11} className={isFetchingProcesses ? 'animate-spin text-[var(--accent)]' : ''} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Body: Główny selektor + Środek */}
      <div className="dense-card-body flex-1 flex flex-col gap-1.5 min-w-0">
        <div className="flex flex-col gap-1.5 min-w-0">
          {/* Główny selektor: Lista uruchomionych procesów gier */}
          <div className="flex flex-col min-w-0">
            <label htmlFor="game-process-select" className="text-[10.5px] font-medium text-[var(--fg-dim)] mb-0.5 truncate">
              {t('ocr.middleCard.selectGameProcess', 'Wybór procesu gry (.exe):')}
            </label>
            <div className="relative w-full">
              <select
                id="game-process-select"
                aria-label="Proces gry"
                value={isAttached && currentPid ? String(currentPid) : ''}
                onChange={handleProcessSelect}
                className="w-full h-[32px] pl-2.5 pr-8 bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--border-strong)] rounded-md text-[11px] text-[var(--fg)] outline-none focus:border-[var(--accent)] cursor-pointer truncate"
              >
                <option value="">
                  {isAttached ? `✓ Podłączono: ${currentProcessName} (PID ${currentPid})` : 'Wybierz uruchomioną grę (.exe)...'}
                </option>
                {hookableProcesses.map((proc) => (
                  <option key={proc.pid} value={String(proc.pid)}>
                    {proc.name} (PID: {proc.pid}) {proc.title ? `— ${proc.title}` : ''}
                  </option>
                ))}
                <option value="__open_modal__">🔍 Pełna lista z wyszukiwarką & Anti-Cheat...</option>
              </select>
            </div>
          </div>

          {/* Środek: Wybór przechwyconego wątku tekstowego + Przełącznik Auto / Ręczny */}
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="flex-1 min-w-0">
              <select
                id="hook-thread-select"
                aria-label="Wątek tekstu z gry"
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
                <option value="main_dialogue">Wątek #1 (Główny dialog - 0x004A12F0)</option>
                <option value="history_log">Wątek #2 (Historia / Log zdarzeń)</option>
                <option value="speaker_name">Wątek #3 (Imię mówcy - 0x004A18B0)</option>
                <option value="custom_hcode">Własny H-Code (/HSN-4*0@4D2A10)</option>
              </select>
            </div>

            {/* Przełącznik Auto / Ręczny */}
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
                title="Automatycznie wykrywaj aktywny wątek tekstu dialogu"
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
                title="Zablokuj pobieranie do wybranego wątku z listy"
              >
                Ręczny
              </button>
            </div>
          </div>

          {/* Środek: Podgląd pobieranego zdania (Live Sentence Preview) */}
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-[var(--bg)] border border-[var(--border)] text-xs min-w-0">
            <ScrollText size={12} className="text-[var(--accent)] shrink-0" />
            <span className="text-[10px] text-[var(--fg-dim)] shrink-0 font-medium">Podgląd:</span>
            <span className="font-mono text-[10px] text-[var(--fg)] truncate flex-1 min-w-0">
              {ocrText ? ocrText : 'Oczekiwanie na tekst z gry (otwórz dialog w grze)...'}
            </span>
          </div>
        </div>
      </div>

      {/* Dolny pasek: Filtry szumu z pamięci gry */}
      <div className="dense-card-footer">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg)] shrink-0">
          <Sliders size={13} color="var(--accent)" />
          <span>Filtry szumu:</span>
        </div>

        <div className="inline-flex items-center gap-1">
          {/* Usuń duplikaty znaków */}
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
            title="Usuń powtarzające się znaki z pamięci gry (np. 'WWiittaj')"
          >
            <Check size={10} className={removeDuplicateChars ? 'opacity-100' : 'opacity-0'} />
            <span>Usuń duplikaty znaków</span>
          </button>

          {/* Opóźnienie (np. 100 ms) */}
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
                title={`Opóźnienie pobierania tekstu: ${ms}ms`}
              >
                {ms}ms
              </button>
            ))}
          </div>

          {/* Przycisk Szukaj wątków */}
          <button
            type="button"
            onClick={handleSearchThreads}
            className="px-2 py-1 rounded text-[10.5px] font-medium transition-all flex items-center gap-1 bg-[var(--bg)] border border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border-strong)] cursor-pointer"
            title="Przeszukaj pamięć procesu gry w poszukiwaniu nowych wątków"
          >
            <Search size={10} className="text-[var(--accent)]" />
            <span>Szukaj wątków</span>
          </button>
        </div>
      </div>
    </div>
  );
};
