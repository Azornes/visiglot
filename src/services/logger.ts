import { api } from '../api/tauri.ts';
import { logger, type LogLevel } from '../shared-ui/services/logger.ts';

logger.configure({
  appName: 'Visiglot',
  storageKey: 'visiglot_recent_logs_cache',
  exportTitle: 'VISIGLOT - DZIENNIK ZDARZEŃ',
  initMessage: 'Zainicjalizowano podsystem diagnostyki i logów Visiglot.',
  onSyncLog: (level: LogLevel, source: string, message: string) =>
    api.logClientMessage(level, source, message),
});

export { logger };
export type { LogLevel, LogEntry, LoggerStats, LoggerConfigureOptions } from '../shared-ui/services/logger.ts';
