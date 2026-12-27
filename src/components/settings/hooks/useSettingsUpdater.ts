import { useCallback, useState } from 'react';
import { api } from '../../../api/tauri';
import type { AppUpdateInfo } from '../../../types';

export interface SettingsUpdateCheckState {
  busy: boolean;
  installing: boolean;
  info: AppUpdateInfo | null;
  error: string | null;
}

export function useSettingsUpdater() {
  const [updateCheckState, setUpdateCheckState] = useState<SettingsUpdateCheckState>({
    busy: false,
    installing: false,
    info: null,
    error: null,
  });

  const handleCheckAppUpdate = useCallback(async () => {
    setUpdateCheckState({ busy: true, installing: false, info: null, error: null });
    try {
      const info = await api.checkAppUpdate();
      setUpdateCheckState({ busy: false, installing: false, info, error: null });
    } catch (err) {
      setUpdateCheckState({
        busy: false,
        installing: false,
        info: null,
        error: err instanceof Error ? err.message : String(err),
      });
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

  return {
    updateCheckState,
    handleCheckAppUpdate,
    handleInstallAppUpdate,
  };
}
