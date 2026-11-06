import { api } from '../api/tauri';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  id: string;
  timestamp: string; // HH:mm:ss.SSS
  isoDate: string;
  level: LogLevel;
  source: string;
  message: string;
  details?: unknown;
}

export interface LoggerStats {
  total: number;
  error: number;
  warn: number;
  info: number;
  debug: number;
}

const MAX_LOGS = 1000;
const STORAGE_KEY = 'visiglot_recent_logs_cache';
const MAX_PERSISTED_LOGS = 100;

class LoggerService {
  private logs: LogEntry[] = [];
  private listeners: Set<() => void> = new Set();
  private isInitialized = false;

  constructor() {
    this.loadPersistedLogs();
  }

  private loadPersistedLogs() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          this.logs = parsed.slice(-MAX_PERSISTED_LOGS);
        }
      }
    } catch {
      // Ignore localStorage errors
    }
  }

  private savePersistedLogs() {
    try {
      const toSave = this.logs.slice(-MAX_PERSISTED_LOGS);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
    } catch {
      // Ignore quota errors
    }
  }

  public init() {
    if (this.isInitialized || typeof window === 'undefined') return;
    this.isInitialized = true;

    // Capture uncaught JavaScript errors
    window.addEventListener('error', (event) => {
      this.error(
        'WindowError',
        event.message || 'Nieobsługiwany błąd skryptu',
        {
          filename: event.filename,
          lineno: event.lineno,
          colno: event.colno,
          error: event.error?.stack || event.error,
        }
      );
    });

    // Capture unhandled Promise rejections
    window.addEventListener('unhandledrejection', (event) => {
      const reason = event.reason;
      const message =
        typeof reason === 'string'
          ? reason
          : reason?.message || JSON.stringify(reason);
      this.error('UnhandledPromise', `Odrzucona obietnica: ${message}`, {
        reason: reason?.stack || reason,
      });
    });

    // Add initial log
    this.info('App', 'Zainicjalizowano podsystem diagnostyki i logów Visiglot.');
  }

  private createTimestamp(): { display: string; iso: string } {
    const now = new Date();
    const pad = (n: number, z = 2) => String(n).padStart(z, '0');
    const hh = pad(now.getHours());
    const mm = pad(now.getMinutes());
    const ss = pad(now.getSeconds());
    const ms = pad(now.getMilliseconds(), 3);
    return {
      display: `${hh}:${mm}:${ss}.${ms}`,
      iso: now.toISOString(),
    };
  }

  private formatDetails(details?: unknown): unknown {
    if (!details) return undefined;
    if (details instanceof Error) {
      return {
        name: details.name,
        message: details.message,
        stack: details.stack,
      };
    }
    return details;
  }

  public addLog(
    level: LogLevel,
    source: string,
    message: string,
    details?: unknown
  ): LogEntry {
    const { display, iso } = this.createTimestamp();
    const formattedDetails = this.formatDetails(details);

    const entry: LogEntry = {
      id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: display,
      isoDate: iso,
      level,
      source: source || 'General',
      message: String(message || ''),
      details: formattedDetails,
    };

    this.logs.push(entry);
    if (this.logs.length > MAX_LOGS) {
      this.logs = this.logs.slice(-MAX_LOGS);
    }

    this.savePersistedLogs();
    this.notify();

    // Async sync to Rust backend log file
    try {
      api
        .logClientMessage(level, source, message)
        .catch(() => {
          // Ignore backend log sync failures to prevent infinite loops
        });
    } catch {
      // Ignore
    }

    return entry;
  }

  public info(source: string, message: string, details?: unknown): LogEntry {
    return this.addLog('info', source, message, details);
  }

  public warn(source: string, message: string, details?: unknown): LogEntry {
    return this.addLog('warn', source, message, details);
  }

  public error(source: string, message: string, details?: unknown): LogEntry {
    return this.addLog('error', source, message, details);
  }

  public debug(source: string, message: string, details?: unknown): LogEntry {
    return this.addLog('debug', source, message, details);
  }

  public getLogs(): LogEntry[] {
    return [...this.logs];
  }

  public getStats(): LoggerStats {
    const stats: LoggerStats = { total: 0, error: 0, warn: 0, info: 0, debug: 0 };
    for (const log of this.logs) {
      stats.total++;
      if (log.level in stats) {
        stats[log.level]++;
      }
    }
    return stats;
  }

  public getErrorCount(): number {
    return this.logs.filter((l) => l.level === 'error').length;
  }

  public clear(): void {
    this.logs = [];
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
    this.notify();
    this.info('Logger', 'Wyczyszczono pamięć podręczną dziennika zdarzeń.');
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch (err) {
        console.error('Błąd wywołania listenera loggera:', err);
      }
    }
  }

  public formatLogAsText(entry: LogEntry): string {
    let out = `[${entry.isoDate}] [${entry.level.toUpperCase().padEnd(5)}] [${entry.source}] ${entry.message}`;
    if (entry.details) {
      try {
        const detStr =
          typeof entry.details === 'string'
            ? entry.details
            : JSON.stringify(entry.details, null, 2);
        out += `\n    Details: ${detStr.replace(/\n/g, '\n    ')}`;
      } catch {
        out += `\n    Details: [Unserializable Object]`;
      }
    }
    return out;
  }

  public exportLogsAsText(filteredLogs?: LogEntry[]): string {
    const targetLogs = filteredLogs || this.logs;
    const stats = this.getStats();
    const header = [
      '======================================================================',
      '                     VISIGLOT - DZIENNIK ZDARZEŃ                      ',
      '======================================================================',
      `Data eksportu:   ${new Date().toLocaleString()}`,
      `Liczba wpisów:   ${targetLogs.length} (Błędy: ${stats.error}, Ostrzeżenia: ${stats.warn}, Info: ${stats.info})`,
      '======================================================================',
      '',
    ].join('\n');

    const body = targetLogs.map((l) => this.formatLogAsText(l)).join('\n');
    return `${header}${body}\n`;
  }

  public async copyToClipboard(text: string): Promise<boolean> {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
      return false;
    } catch (e) {
      console.error('Failed to copy to clipboard:', e);
      return false;
    }
  }
}

export const logger = new LoggerService();
