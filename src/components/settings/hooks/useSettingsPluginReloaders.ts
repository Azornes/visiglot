import { useCallback } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { listen } from '@tauri-apps/api/event';
import type { TFunction } from 'i18next';
import type { AppSettings, NativePluginInfo } from '../../../types';
import { api } from '../../../api/tauri';
import { usePluginReloader } from '../../../hooks/usePluginReloader';

interface UseSettingsPluginReloadersParams {
  disabledPlugins: string[] | undefined;
  setFormData: Dispatch<SetStateAction<AppSettings>>;
  onUpdateSettings: (settings: AppSettings) => void;
  t: TFunction;
}

export function useSettingsPluginReloaders({
  disabledPlugins,
  setFormData,
  onUpdateSettings,
  t,
}: UseSettingsPluginReloadersParams) {
  const {
    plugins: dynamicTranslators,
    isReloading: isReloadingPlugins,
    reloadMsg: pluginReloadMsg,
    handleReload: handleReloadPlugins,
    togglePlugin: toggleTranslatorEngine,
  } = usePluginReloader({
    load: api.getDynamicTranslators,
    reload: api.reloadDynamicTranslators,
    formatSuccessMessage: (count) => t('plugin.reloadedDynamic', { count }),
    formatErrorMessage: (err) => t('plugin.reloadFailed', { error: String(err) }),
  });

  const {
    plugins: dynamicOcrEngines,
    isReloading: isReloadingOcr,
    reloadMsg: ocrReloadMsg,
    handleReload: handleReloadOcr,
    togglePlugin: toggleOcrEngine,
  } = usePluginReloader({
    load: api.getDynamicOcrEngines,
    reload: api.reloadDynamicOcrEngines,
    formatSuccessMessage: (count) => t('plugin.reloadedOcr', { count }),
    formatErrorMessage: (err) => t('plugin.reloadFailed', { error: String(err) }),
  });

  const handleToggleOcrEngine = useCallback(
    (id: string, currentEnabled: boolean) => {
      toggleOcrEngine(id, currentEnabled, api.toggleDynamicOcrEngine, t('plugin.toggleOcrError'));
    },
    [toggleOcrEngine, t]
  );

  const handleToggleTranslatorEngine = useCallback(
    (id: string, currentEnabled: boolean) => {
      toggleTranslatorEngine(
        id,
        currentEnabled,
        api.toggleDynamicTranslator,
        t('plugin.toggleTranslatorError')
      );
    },
    [toggleTranslatorEngine, t]
  );

  const subscribeNativePluginUpdates = useCallback(
    (onUpdate: (items: NativePluginInfo[]) => void) => {
      let active = true;
      let unlisten: (() => void) | undefined;
      listen<NativePluginInfo[]>('native-plugins-updated', (event) => {
        if (active && Array.isArray(event.payload)) {
          onUpdate(event.payload);
        }
      })
        .then((un) => {
          if (active) {
            unlisten = un;
          } else {
            un();
          }
        })
        .catch(() => {});
      return () => {
        active = false;
        if (unlisten) unlisten();
      };
    },
    []
  );

  const {
    plugins: nativePlugins,
    isReloading: isReloadingNative,
    reloadMsg: nativeReloadMsg,
    handleReload: handleReloadNativePlugins,
  } = usePluginReloader({
    load: api.getNativePlugins,
    reload: api.reloadNativePlugins,
    subscribeUpdates: subscribeNativePluginUpdates,
    formatSuccessMessage: (count) => t('plugin.reloadedNative', { count }),
    formatErrorMessage: (err) => t('plugin.reloadFailed', { error: String(err) }),
  });

  const handleToggleNativePlugin = useCallback(
    (id: string, nextEnabled: boolean) => {
      const currentDisabled = disabledPlugins || [];
      const updatedDisabled = !nextEnabled
        ? currentDisabled.includes(id)
          ? currentDisabled
          : [...currentDisabled, id]
        : currentDisabled.filter((pId) => pId !== id);

      setFormData((prev) => {
        let next = { ...prev, disabled_plugins: updatedDisabled };
        if (!nextEnabled) {
          if (prev.ocr.active_engine === id) {
            next = { ...next, ocr: { ...next.ocr, active_engine: 'windows_ocr' } };
          }
          if (prev.translation.active_provider === id) {
            next = { ...next, translation: { ...next.translation, active_provider: 'google_free' } };
          }
          if (prev.tts.active_provider === id) {
            next = { ...next, tts: { ...next.tts, active_provider: 'web_speech' } };
          }
          if (prev.speech.active_provider === id) {
            next = { ...next, speech: { ...next.speech, active_provider: 'chrome_speech' } };
          }
        }
        onUpdateSettings(next);
        return next;
      });
    },
    [disabledPlugins, onUpdateSettings, setFormData]
  );

  return {
    dynamicTranslators,
    isReloadingPlugins,
    pluginReloadMsg,
    handleReloadPlugins,
    handleToggleTranslatorEngine,
    dynamicOcrEngines,
    isReloadingOcr,
    ocrReloadMsg,
    handleReloadOcr,
    handleToggleOcrEngine,
    nativePlugins,
    isReloadingNative,
    nativeReloadMsg,
    handleReloadNativePlugins,
    handleToggleNativePlugin,
  };
}
