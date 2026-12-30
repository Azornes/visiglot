import { useCallback, useEffect, useState } from 'react';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { api } from '../../../api/tauri';
import { APP_UPDATE_EVENT } from '../../../hooks/useAppUpdater';
import type { AppUpdateInfo, AppUpdateState } from '../../../types';

export interface SettingsUpdateCheckState {
  busy: boolean;
  installing: boolean;
  info: AppUpdateInfo | null;
  liveState: AppUpdateState | null;
  error: string | null;
}

export function useSettingsUpdater() {
  const [updateCheckState, setUpdateCheckState] = useState<SettingsUpdateCheckState>({
    busy: false,
    installing: false,
    info: null,
    liveState: null,
    error: null,
  });

  useEffect(() => {
    let active = true;
    let unlisten: UnlistenFn | null = null;

    api
      .getAppUpdateState()
      .then((snap) => {
        if (active && snap && typeof snap.phase === 'string') {
          setUpdateCheckState((prev) => ({ ...prev, liveState: snap }));
        }
      })
      .catch(() => {});

    const canListen =
      typeof window !== 'undefined' &&
      Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

    if (canListen) {
      listen<AppUpdateState>(APP_UPDATE_EVENT, (event) => {
        if (!active || !event.payload || typeof event.payload.phase !== 'string') return;
        const next = event.payload;
        setUpdateCheckState((prev) => ({
          ...prev,
          liveState: next,
          installing: next.phase === 'downloading' || next.phase === 'preparing',
          error: next.phase === 'failed' ? (next.error ?? prev.error) : prev.error,
        }));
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

  const handleCheckAppUpdate = useCallback(async () => {
    setUpdateCheckState((prev) => ({ ...prev, busy: true, installing: false, error: null }));
    try {
      const info = await api.checkAppUpdate();
      setUpdateCheckState((prev) => ({
        ...prev,
        busy: false,
        installing: info.phase === 'downloading' || info.phase === 'preparing',
        info,
        liveState: prev.liveState
          ? {
              ...prev.liveState,
              current_version: info.current_version || prev.liveState.current_version,
              latest_version: info.latest_version ?? null,
              release_notes: info.release_notes ?? null,
              date: info.date ?? null,
              endpoint: info.endpoint || prev.liveState.endpoint,
              engine: info.engine ?? prev.liveState.engine,
              installed: info.installed ?? prev.liveState.installed,
              is_portable: info.is_portable ?? prev.liveState.is_portable,
              channel: info.channel ?? prev.liveState.channel,
              phase:
                info.phase ??
                (info.status === 'available'
                  ? 'available'
                  : info.status === 'up_to_date'
                    ? 'up_to_date'
                    : 'not_installed'),
              progress: info.progress ?? null,
              error: null,
              important: info.important ?? prev.liveState.important ?? false,
            }
          : null,
        error: null,
      }));
    } catch (err) {
      setUpdateCheckState((prev) => ({
        ...prev,
        busy: false,
        installing: false,
        info: null,
        error: err instanceof Error ? err.message : String(err),
      }));
    }
  }, []);

  const handleInstallAppUpdate = useCallback(async () => {
    setUpdateCheckState((prev) => ({ ...prev, installing: true, error: null }));
    try {
      await api.installAppUpdate();
    } catch (err) {
      setUpdateCheckState((prev) => ({
        ...prev,
        installing: false,
        error: err instanceof Error ? err.message : String(err),
      }));
    }
  }, []);

  const handleDownloadAppUpdate = useCallback(async () => {
    setUpdateCheckState((prev) => ({ ...prev, installing: true, error: null }));
    try {
      const next = await api.downloadAppUpdate();
      setUpdateCheckState((prev) => ({
        ...prev,
        installing: next.phase === 'downloading' || next.phase === 'preparing',
        liveState: next,
      }));
    } catch (err) {
      setUpdateCheckState((prev) => ({
        ...prev,
        installing: false,
        error: err instanceof Error ? err.message : String(err),
      }));
    }
  }, []);

  const handleRestartToApplyUpdate = useCallback(async () => {
    setUpdateCheckState((prev) => ({ ...prev, installing: true, error: null }));
    try {
      await api.restartToApplyUpdate();
    } catch (err) {
      setUpdateCheckState((prev) => ({
        ...prev,
        installing: false,
        error: err instanceof Error ? err.message : String(err),
      }));
    }
  }, []);

  return {
    updateCheckState,
    handleCheckAppUpdate,
    handleInstallAppUpdate,
    handleDownloadAppUpdate,
    handleRestartToApplyUpdate,
  };
}
