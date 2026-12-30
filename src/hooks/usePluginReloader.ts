import { useState, useEffect, useCallback, useRef } from 'react';
import { logger } from '../shared-ui/services/logger.ts';

export interface UsePluginReloaderOptions<T> {
  load: () => Promise<T[]>;
  reload: () => Promise<T[]>;
  formatSuccessMessage: (count: number) => string;
  formatErrorMessage?: (err: unknown) => string;
  subscribeUpdates?: (onUpdate: (items: T[]) => void) => () => void;
  successTimeoutMs?: number;
  errorTimeoutMs?: number;
}

export function formatPluginReloaderError(
  err: unknown,
  formatter?: (err: unknown) => string
): string {
  if (formatter) return formatter(err);
  const detail = err instanceof Error ? err.message : String(err);
  return `Error: ${detail}`;
}

export interface UsePluginReloaderResult<T> {
  plugins: T[];
  isReloading: boolean;
  reloadMsg: string | null;
  handleReload: () => Promise<void>;
  togglePlugin: (
    id: string,
    currentEnabled: boolean,
    toggleApi: (id: string, nextStatus: boolean) => Promise<boolean>,
    errorMessagePrefix?: string
  ) => Promise<void>;
}

/**
 * Pure transition logic for toggling an enabled item in an array immutably.
 */
export function togglePluginStatus<T extends { id: string; enabled?: boolean }>(
  items: T[],
  id: string,
  newStatus: boolean
): T[] {
  return items.map((item) => (item.id === id ? { ...item, enabled: newStatus } : item));
}

/**
 * Custom hook consolidating plugin loading, reloading in the background,
 * timed status feedback messages, and enabling/disabling plugin toggles.
 */
export function usePluginReloader<T extends { id: string; enabled?: boolean }>(
  options: UsePluginReloaderOptions<T>
): UsePluginReloaderResult<T> {
  const {
    load,
    reload,
    formatSuccessMessage,
    formatErrorMessage,
    subscribeUpdates,
    successTimeoutMs = 3500,
    errorTimeoutMs = 4000,
  } = options;

  const [plugins, setPlugins] = useState<T[]>([]);
  const [isReloading, setIsReloading] = useState(false);
  const [reloadMsg, setReloadMsg] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const showTransientMessage = useCallback(
    (msg: string, timeoutMs: number) => {
      clearTimer();
      setReloadMsg(msg);
      timerRef.current = window.setTimeout(() => {
        setReloadMsg(null);
        timerRef.current = null;
      }, timeoutMs);
    },
    [clearTimer]
  );

  useEffect(() => {
    let isMounted = true;
    load()
      .then((data) => {
        if (isMounted) {
          setPlugins(data);
        }
      })
      .catch((err) => {
        logger.error('Plugins', 'Failed to load plugins', err);
      });

    let unlisten: (() => void) | undefined;
    if (subscribeUpdates) {
      unlisten = subscribeUpdates((updated) => {
        if (isMounted) {
          setPlugins(updated);
        }
      });
    }

    return () => {
      isMounted = false;
      if (unlisten) unlisten();
      clearTimer();
    };
  }, [load, clearTimer, subscribeUpdates]);

  const handleReload = useCallback(async () => {
    setIsReloading(true);
    try {
      const list = await reload();
      setPlugins(list);
      showTransientMessage(formatSuccessMessage(list.length), successTimeoutMs);
    } catch (err) {
      logger.error('Plugins', 'Failed to reload plugins', err);
      showTransientMessage(formatPluginReloaderError(err, formatErrorMessage), errorTimeoutMs);
    } finally {
      setIsReloading(false);
    }
  }, [
    reload,
    formatSuccessMessage,
    formatErrorMessage,
    successTimeoutMs,
    errorTimeoutMs,
    showTransientMessage,
  ]);

  const togglePlugin = useCallback(
    async (
      id: string,
      currentEnabled: boolean,
      toggleApi: (id: string, nextStatus: boolean) => Promise<boolean>,
      errorMessagePrefix: string = 'Failed to toggle plugin state'
    ) => {
      try {
        const nextStatus = !currentEnabled;
        await toggleApi(id, nextStatus);
        setPlugins((prev) => togglePluginStatus(prev, id, nextStatus));
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        logger.error('Plugins', errorMessagePrefix, err);
        showTransientMessage(`${errorMessagePrefix}: ${detail}`, errorTimeoutMs);
      }
    },
    [errorTimeoutMs, showTransientMessage]
  );

  return {
    plugins,
    isReloading,
    reloadMsg,
    handleReload,
    togglePlugin,
  };
}
