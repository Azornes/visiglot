import type { AppSettings } from '../types';

/**
 * Immutably updates a field within a top-level section of AppSettings.
 */
export function setSettingField<S extends keyof AppSettings, K extends keyof AppSettings[S]>(
  prev: AppSettings,
  section: S,
  key: K,
  value: AppSettings[S][K]
): AppSettings {
  return {
    ...prev,
    [section]: {
      ...prev[section],
      [key]: value,
    },
  };
}
