import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ScrollText,
  X,
  Search,
  Copy,
  Check,
  Trash2,
  Download,
  FolderOpen,
  AlertCircle,
  AlertTriangle,
  Info,
  ChevronDown,
  ChevronRight,
  Server,
  RefreshCw,
} from 'lucide-react';
import { logger, type LogEntry, type LogLevel } from '../../services/logger';
import { api } from '../../api/tauri';
import type { SystemDiagnostics } from '../../types';
import { writeTextToClipboard } from '../../utils/clipboard';

interface LogViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialFilter?: LogLevel | 'all' | 'backend';
}

export const LogViewerModal: React.FC<LogViewerModalProps> = ({
  isOpen,
  onClose,
  initialFilter = 'all',
}) => {
  const [logs, setLogs] = useState<LogEntry[]>(() => logger.getLogs());
  const [filterLevel, setFilterLevel] = useState<LogLevel | 'all' | 'backend'>(initialFilter);
  const [searchQuery, setSearchQuery] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  // Backend log file state
  const [backendLogs, setBackendLogs] = useState<string[]>([]);
  const [isLoadingBackend, setIsLoadingBackend] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);

  // System diagnostics state
  const [diagnostics, setDiagnostics] = useState<SystemDiagnostics | null>(null);
  const [copiedPath, setCopiedPath] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);

  // Sync logs from logger
  useEffect(() => {
    if (!isOpen) return;

    setLogs(logger.getLogs());
    const unsubscribe = logger.subscribe(() => {
      setLogs(logger.getLogs());
    });

    api.getSystemDiagnostics().then(setDiagnostics).catch(() => {});

    return () => {
      unsubscribe();
    };
  }, [isOpen]);

  // Load backend logs when switching to backend tab
  useEffect(() => {
    if (!isOpen || filterLevel !== 'backend') return;

    loadBackendLogs();
  }, [isOpen, filterLevel]);

  const loadBackendLogs = async () => {
    setIsLoadingBackend(true);
    setBackendError(null);
    try {
      const lines = await api.getRecentBackendLogs(400);
      setBackendLogs(lines);
    } catch (err: unknown) {
      setBackendError(String(err));
    } finally {
      setIsLoadingBackend(false);
    }
  };

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Auto-scroll to bottom
  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs, backendLogs, filterLevel, autoScroll]);

  // Filtered frontend logs
  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      if (filterLevel !== 'all' && filterLevel !== 'backend' && log.level !== filterLevel) {
        return false;
      }
      if (!searchQuery.trim()) return true;

      const query = searchQuery.toLowerCase();
      const inMsg = log.message.toLowerCase().includes(query);
      const inSrc = log.source.toLowerCase().includes(query);
      let inDet = false;
      if (log.details) {
        try {
          inDet = JSON.stringify(log.details).toLowerCase().includes(query);
        } catch {
          inDet = false;
        }
      }
      return inMsg || inSrc || inDet;
    });
  }, [logs, filterLevel, searchQuery]);

  // Filtered backend logs
  const filteredBackendLogs = useMemo(() => {
    if (!searchQuery.trim()) return backendLogs;
    const query = searchQuery.toLowerCase();
    return backendLogs.filter((line) => line.toLowerCase().includes(query));
  }, [backendLogs, searchQuery]);

  const stats = useMemo(() => logger.getStats(), [logs]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleCopyEntry = async (entry: LogEntry) => {
    const text = logger.formatLogAsText(entry);
    const success = await writeTextToClipboard(text);
    if (success) {
      setCopiedId(entry.id);
      setTimeout(() => setCopiedId(null), 1800);
    }
  };

  const handleCopyAll = async () => {
    let textToCopy = '';
    if (filterLevel === 'backend') {
      textToCopy = filteredBackendLogs.join('\n');
    } else {
      textToCopy = logger.exportLogsAsText(filteredLogs);
    }

    const success = await writeTextToClipboard(textToCopy);
    if (success) {
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 2000);
    }
  };

  const handleExportToFile = () => {
    const text =
      filterLevel === 'backend'
        ? filteredBackendLogs.join('\n')
        : logger.exportLogsAsText(filteredLogs);
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `visiglot-logs-${new Date().toISOString().replace(/[:.]/g, '-')}.log`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleOpenLogFolder = async () => {
    try {
      await api.openLogsFolder();
    } catch (err) {
      logger.error('LogViewer', `Nie udało się otworzyć folderu logów: ${err}`);
    }
  };

  const handleCopyLogPath = async () => {
    if (!diagnostics?.log_dir) return;
    const success = await writeTextToClipboard(diagnostics.log_dir);
    if (success) {
      setCopiedPath(true);
      setTimeout(() => setCopiedPath(false), 2000);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-sm animate-fade-in">
      <div
        className="w-full max-w-5xl h-[88vh] max-h-[820px] bg-[var(--panel)] border border-[var(--border)] rounded-xl shadow-2xl flex flex-col overflow-hidden text-[var(--fg)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between bg-[var(--card-bg)] shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-[var(--accent)]/10 text-[var(--accent)] border border-[var(--accent)]/20">
              <ScrollText size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-[var(--fg-heading)]">
                  Dziennik Zdarzeń i Diagnostyka
                </h2>
                <span className="text-[11px] px-2 py-0.5 rounded-full font-mono font-medium bg-[var(--bg)] border border-[var(--border)] text-[var(--fg-dim)]">
                  v{diagnostics?.app_version || '3.1.0'}
                </span>
              </div>
              <p className="text-xs text-[var(--fg-dim)] mt-0.5">
                Podgląd logów aplikacji, błędów API, OCR, tłumaczeń i systemu
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleOpenLogFolder}
              className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--accent)] hover:text-[var(--accent)] text-[var(--fg-dim)] flex items-center gap-1.5 transition-colors"
              title="Otwórz folder logów w Eksploratorze"
            >
              <FolderOpen size={14} />
              <span className="hidden sm:inline">Folder logów</span>
            </button>
            <button
              type="button"
              onClick={handleExportToFile}
              className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--accent)] hover:text-[var(--accent)] text-[var(--fg-dim)] flex items-center gap-1.5 transition-colors"
              title="Eksportuj dziennik do pliku tekstowego .log"
            >
              <Download size={14} />
              <span className="hidden sm:inline">Eksportuj</span>
            </button>
            <button
              type="button"
              onClick={handleCopyAll}
              className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-[var(--accent)] text-white hover:brightness-110 flex items-center gap-1.5 shadow-sm transition-all"
              title="Kopiuj wszystkie widoczne logi do schowka"
            >
              {copiedAll ? <Check size={14} /> : <Copy size={14} />}
              <span>{copiedAll ? 'Skopiowano!' : 'Kopiuj wszystkie'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--bg)] transition-colors ml-1"
              title="Zamknij (Escape)"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Filters and Control Bar */}
        <div className="px-5 py-2.5 bg-[var(--bg)] border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-3 shrink-0">
          {/* Level Filter Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto text-xs py-0.5">
            <button
              type="button"
              onClick={() => setFilterLevel('all')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors flex items-center gap-1.5 ${
                filterLevel === 'all'
                  ? 'bg-[var(--panel)] border border-[var(--border-focus)] text-[var(--fg-heading)] shadow-sm'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
            >
              <span>Wszystkie</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-[var(--card-bg)] text-[var(--fg-dim)]">
                {stats.total}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setFilterLevel('error')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors flex items-center gap-1.5 ${
                filterLevel === 'error'
                  ? 'bg-red-500/15 border border-red-500/40 text-red-400 shadow-sm'
                  : 'text-red-400/80 hover:text-red-400'
              }`}
            >
              <AlertCircle size={13} />
              <span>Błędy</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-red-950/60 text-red-300 font-bold">
                {stats.error}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setFilterLevel('warn')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors flex items-center gap-1.5 ${
                filterLevel === 'warn'
                  ? 'bg-amber-500/15 border border-amber-500/40 text-amber-400 shadow-sm'
                  : 'text-amber-400/80 hover:text-amber-400'
              }`}
            >
              <AlertTriangle size={13} />
              <span>Ostrzeżenia</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-amber-950/60 text-amber-300 font-bold">
                {stats.warn}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setFilterLevel('info')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors flex items-center gap-1.5 ${
                filterLevel === 'info'
                  ? 'bg-sky-500/15 border border-sky-500/40 text-sky-400 shadow-sm'
                  : 'text-sky-400/80 hover:text-sky-400'
              }`}
            >
              <Info size={13} />
              <span>Informacje</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-sky-950/60 text-sky-300">
                {stats.info}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setFilterLevel('backend')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors flex items-center gap-1.5 ml-1 ${
                filterLevel === 'backend'
                  ? 'bg-purple-500/15 border border-purple-500/40 text-purple-400 shadow-sm'
                  : 'text-purple-400/80 hover:text-purple-400'
              }`}
              title="Plik logu z silnika Rust (Visiglot.log)"
            >
              <Server size={13} />
              <span>Plik Rust (Backend)</span>
              {backendLogs.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-purple-950/60 text-purple-300">
                  {backendLogs.length}
                </span>
              )}
            </button>
          </div>

          {/* Search and Controls */}
          <div className="flex items-center gap-2.5 flex-1 max-w-md justify-end">
            <div className="relative flex-1 max-w-xs">
              <Search
                size={13}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Szukaj w logach..."
                className="w-full pl-8 pr-7 py-1 text-xs rounded-md bg-[var(--panel)] border border-[var(--border)] focus:border-[var(--accent)] text-[var(--fg)] outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)]"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {filterLevel === 'backend' ? (
              <button
                type="button"
                onClick={loadBackendLogs}
                disabled={isLoadingBackend}
                className="p-1.5 rounded-md border border-[var(--border)] bg-[var(--panel)] text-[var(--fg-dim)] hover:text-[var(--fg)] disabled:opacity-50"
                title="Odśwież plik logów"
              >
                <RefreshCw size={13} className={isLoadingBackend ? 'animate-spin' : ''} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => logger.clear()}
                className="p-1.5 rounded-md border border-[var(--border)] bg-[var(--panel)] text-[var(--fg-dim)] hover:text-red-400 hover:border-red-400/40 transition-colors"
                title="Wyczyść dziennik zdarzeń"
              >
                <Trash2 size={13} />
              </button>
            )}

            <label className="flex items-center gap-1.5 text-xs text-[var(--fg-dim)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoScroll}
                onChange={(e) => setAutoScroll(e.target.checked)}
                className="rounded border-[var(--border)] accent-[var(--accent)] text-xs"
              />
              <span>Auto-scroll</span>
            </label>
          </div>
        </div>

        {/* Log Viewer Content Area */}
        <div
          ref={scrollRef}
          className="flex-1 p-3 overflow-y-auto font-mono text-[11.5px] bg-[var(--card-bg)] space-y-1 select-text"
        >
          {filterLevel === 'backend' ? (
            /* Backend Log File Content */
            isLoadingBackend ? (
              <div className="py-20 text-center text-[var(--fg-dim)]">
                <RefreshCw size={24} className="animate-spin mx-auto mb-2 opacity-50" />
                <p>Ładowanie pliku Visiglot.log...</p>
              </div>
            ) : backendError ? (
              <div className="p-4 rounded-lg bg-red-950/30 border border-red-500/30 text-red-400 text-xs">
                <p className="font-semibold mb-1">Błąd odczytu pliku logów backendu:</p>
                <p>{backendError}</p>
              </div>
            ) : filteredBackendLogs.length === 0 ? (
              <div className="py-20 text-center text-[var(--fg-dim)]">
                <Server size={28} className="mx-auto mb-2 opacity-40" />
                <p>Brak wpisów w pliku Visiglot.log spełniających kryteria.</p>
              </div>
            ) : (
              <div className="space-y-0.5">
                {filteredBackendLogs.map((line, idx) => {
                  const isErr = line.includes('[ERROR]') || line.includes('Error:');
                  const isWarn = line.includes('[WARN]');
                  const isInfo = line.includes('[INFO]');
                  return (
                    <div
                      key={`backend_${idx}`}
                      className={`px-2 py-0.5 rounded leading-relaxed whitespace-pre-wrap break-all hover:bg-[var(--bg)] transition-colors ${
                        isErr
                          ? 'text-red-400 bg-red-950/20'
                          : isWarn
                          ? 'text-amber-300 bg-amber-950/15'
                          : isInfo
                          ? 'text-[var(--fg)]'
                          : 'text-[var(--fg-dim)]'
                      }`}
                    >
                      {line}
                    </div>
                  );
                })}
              </div>
            )
          ) : /* Frontend Logs Content */
          filteredLogs.length === 0 ? (
            <div className="py-20 text-center text-[var(--fg-dim)]">
              <ScrollText size={32} className="mx-auto mb-2 opacity-40" />
              <p className="text-sm font-medium">Brak zdarzeń do wyświetlenia</p>
              <p className="text-xs text-[var(--fg-dim)] mt-1">
                {searchQuery
                  ? 'Żaden wpis nie odpowiada kryteriom wyszukiwania.'
                  : 'Wszystkie operacje i błędy będą rejestrowane tutaj na bieżąco.'}
              </p>
            </div>
          ) : (
            filteredLogs.map((log) => {
              const isExpanded = expandedIds.has(log.id);
              const hasDetails = log.details !== undefined && log.details !== null;

              return (
                <div
                  key={log.id}
                  className={`group px-2.5 py-1 rounded-md border border-transparent hover:border-[var(--border)] hover:bg-[var(--bg)] transition-colors flex flex-col gap-1 ${
                    log.level === 'error'
                      ? 'bg-red-950/20 text-red-200 border-red-500/20'
                      : log.level === 'warn'
                      ? 'bg-amber-950/15 text-amber-200 border-amber-500/20'
                      : 'text-[var(--fg)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 flex-1 min-w-0">
                      {/* Expand Button for details */}
                      {hasDetails ? (
                        <button
                          type="button"
                          onClick={() => toggleExpand(log.id)}
                          className="mt-0.5 text-[var(--fg-dim)] hover:text-[var(--fg)]"
                        >
                          {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        </button>
                      ) : (
                        <div className="w-3.5" />
                      )}

                      {/* Level Badge */}
                      <span
                        className={`text-[9.5px] px-1.5 py-0.2 rounded font-bold uppercase tracking-wider shrink-0 mt-0.5 ${
                          log.level === 'error'
                            ? 'bg-red-500/20 text-red-400 border border-red-500/30'
                            : log.level === 'warn'
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                            : log.level === 'info'
                            ? 'bg-sky-500/20 text-sky-400 border border-sky-500/30'
                            : 'bg-zinc-500/20 text-zinc-400 border border-zinc-500/30'
                        }`}
                      >
                        {log.level === 'error' ? 'ERR' : log.level.toUpperCase()}
                      </span>

                      {/* Timestamp */}
                      <span className="text-[10.5px] text-[var(--fg-dim)] shrink-0 mt-0.5">
                        {log.timestamp}
                      </span>

                      {/* Source Tag */}
                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-[var(--panel)] border border-[var(--border)] text-[var(--accent)] font-semibold shrink-0 mt-0.5">
                        [{log.source}]
                      </span>

                      {/* Message */}
                      <span className="leading-relaxed break-all select-text font-medium flex-1">
                        {log.message}
                      </span>
                    </div>

                    {/* Copy Entry Button */}
                    <button
                      type="button"
                      onClick={() => handleCopyEntry(log)}
                      className="opacity-0 group-hover:opacity-100 p-1 rounded text-[var(--fg-dim)] hover:text-[var(--accent)] hover:bg-[var(--panel)] transition-all shrink-0"
                      title="Kopiuj ten wpis do schowka"
                    >
                      {copiedId === log.id ? (
                        <Check size={12} className="text-emerald-400" />
                      ) : (
                        <Copy size={12} />
                      )}
                    </button>
                  </div>

                  {/* Expandable Details / Stack Trace */}
                  {hasDetails && isExpanded && (
                    <div className="ml-6 p-2 rounded bg-black/40 border border-[var(--border)] text-[10.5px] text-[var(--fg-dim)] whitespace-pre-wrap break-all overflow-x-auto">
                      {typeof log.details === 'string'
                        ? log.details
                        : JSON.stringify(log.details, null, 2)}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Modal Footer / Diagnostic Path Bar */}
        <div className="px-5 py-2.5 bg-[var(--panel)] border-t border-[var(--border)] flex flex-wrap items-center justify-between text-xs text-[var(--fg-dim)] gap-2 shrink-0">
          <div className="flex items-center gap-2 truncate max-w-xl">
            <span className="text-[var(--fg-heading)] font-semibold">Ścieżka logów:</span>
            <code
              onClick={handleCopyLogPath}
              className="px-1.5 py-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[10.5px] text-[var(--accent)] cursor-pointer hover:border-[var(--accent)] truncate max-w-md transition-colors"
              title="Kliknij, aby skopiować pełną ścieżkę do schowka"
            >
              {diagnostics?.log_dir || 'Ładowanie ścieżki...'}
            </code>
            {copiedPath && (
              <span className="text-emerald-400 text-[11px] font-medium flex items-center gap-1">
                <Check size={12} /> Skopiowano!
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span>
              OS:{' '}
              <strong className="text-[var(--fg)]">
                {diagnostics?.os || 'windows'} ({diagnostics?.arch || 'x64'})
              </strong>
            </span>
            <span>•</span>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1 rounded bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--accent)] text-[var(--fg)] transition-colors font-medium"
            >
              Zamknij
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
