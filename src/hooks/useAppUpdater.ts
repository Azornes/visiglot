import { useCallback, useEffect, useState } from 'react';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { api } from '../api/tauri';
import { logger } from '../services/logger';
import type { AppUpdateState } from '../types';

export const APP_UPDATE_EVENT = 'app-update-state';

const DEFAULT_UPDATE_STATE: AppUpdateState = {
  phase: 'idle',
  engine: 'none',
  installed: false,
  is_portable: false,
  current_version: '',
  latest_version: null,
  release_notes: null,
  date: null,
  progress: null,
  channel: 'stable',
  endpoint: 'https://github.com/Azornes/visiglot',
  error: null,
  dismissed_version: null,
  important: false,
};

export interface UseAppUpdaterResult {
  updateState: AppUpdateState;
  checking: boolean;
  downloading: boolean;
  preparing: boolean;
  applying: boolean;
  error: string | null;
  checkForUpdates: () => Promise<void>;
  downloadUpdate: () => Promise<void>;
  restartToApply: () => Promise<void>;
  dismissUpdate: (version: string) => Promise<void>;
}

/**
 * Subscribes to backend Velopack/fallback updater events (`app-update-state`) and
 * hydrates the initial snapshot on mount. Safe in browser preview mode.
 */
export function useAppUpdater(): UseAppUpdaterResult {
  const [updateState, setUpdateState] = useState<AppUpdateState>(DEFAULT_UPDATE_STATE);
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let unlisten: UnlistenFn | null = null;

    api
      .getAppUpdateState()
      .then((snap) => {
        if (active && snap && typeof snap.phase === 'string') {
          setUpdateState(snap);
        }
      })
      .catch(() => {});

    const canListen =
      typeof window !== 'undefined' &&
      Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

    if (canListen) {
      listen<AppUpdateState>(APP_UPDATE_EVENT, (event) => {
        if (active && event.payload && typeof event.payload.phase === 'string') {
          setUpdateState(event.payload);
          if (event.payload.phase === 'failed' && event.payload.error) {
            setLocalError(event.payload.error);
          } else if (event.payload.phase !== 'failed') {
            setLocalError(null);
          }
        }
      })
        .then((fn) => {
          if (active) {
            unlisten = fn;
          } else {
            fn();
          }
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      if (unlisten) {
        unlisten();
      }
    };
  }, []);

  const checkForUpdates = useCallback(async () => {
    setChecking(true);
    setLocalError(null);
    try {
      const info = await api.checkAppUpdate();
      setUpdateState((prev) => ({
        ...prev,
        current_version: info.current_version || prev.current_version,
        latest_version: info.latest_version ?? prev.latest_version,
        release_notes: info.release_notes ?? null,
        date: info.date ?? null,
        endpoint: info.endpoint || prev.endpoint,
        engine: info.engine ?? prev.engine,
        installed: info.installed ?? prev.installed,
        is_portable: info.is_portable ?? prev.is_portable,
        channel: info.channel ?? prev.channel,
        phase:
          info.phase ??
          (info.status === 'available'
            ? 'available'
            : info.status === 'up_to_date'
              ? 'up_to_date'
              : 'not_installed'),
        progress: info.progress ?? null,
        dismissed_version: null,
        error: null,
        important: info.important ?? false,
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn('Updater', 'Failed to check for updates', err);
      setLocalError(msg);
    } finally {
      setChecking(false);
    }
  }, []);

  const downloadUpdate = useCallback(async () => {
    setLocalError(null);
    try {
      const next = await api.downloadAppUpdate();
      setUpdateState(next);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn('Updater', 'Failed to download update', err);
      setLocalError(msg);
    }
  }, []);

  const restartToApply = useCallback(async () => {
    setApplying(true);
    setLocalError(null);
    try {
      await api.restartToApplyUpdate();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('Updater', 'Failed to apply update and restart', err);
      setLocalError(msg);
      setApplying(false);
    }
  }, []);

  const dismissUpdate = useCallback(async (version: string) => {
    try {
      await api.dismissAppUpdate(version);
      setUpdateState((prev) => ({
        ...prev,
        dismissed_version: version.trim() || null,
      }));
    } catch (err) {
      logger.warn('Updater', 'Failed to persist dismissed update version', err);
    }
  }, []);

  return {
    updateState,
    checking: checking || updateState.phase === 'checking',
    downloading: updateState.phase === 'downloading',
    preparing: updateState.phase === 'preparing',
    applying,
    error: localError ?? updateState.error ?? null,
    checkForUpdates,
    downloadUpdate,
    restartToApply,
    dismissUpdate,
  };
}
