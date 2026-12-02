import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Cpu, Globe, KeyRound, ShieldCheck, Sparkles } from 'lucide-react';
import type {
  AppSettings,
  DynamicExtensionInfo,
  ModelStatus,
  NativePluginInfo,
  PluginConfigField,
  PluginTestResult,
  PluginUpdateInfo,
} from '../../../types';
import { api } from '../../../api/tauri';
import { soundEffects } from '../../../shared-ui';
import { EngineIcon } from '../../common/EngineIcons';
import { areOcrIdsEquivalent } from '../../../utils/engineCategories';
import {
  getPluginFieldValue,
  resolvePluginModelState,
} from '../../../utils/pluginSchemas';
import {
  buildAllUnifiedPluginItems,
  type PluginCategory,
  type UnifiedPluginItem,
} from '../settingsPluginMetadata';
import { downloadTextFile } from '../../../utils/download';
import { logger } from '../../../services/logger';
import type { SettingsSectionKey } from '../../../utils/settings';

export interface UseSettingsPluginCatalogOptions {
  formData: AppSettings;
  nativeOcrPlugins: NativePluginInfo[];
  nativeTranslatorPlugins: NativePluginInfo[];
  nativeSpeechPlugins: NativePluginInfo[];
  nativeTtsPlugins: NativePluginInfo[];
  dynamicTranslators: DynamicExtensionInfo[];
  dynamicOcrEngines: DynamicExtensionInfo[];
  normalizedTranslationProvider: string;
  normalizedSpeechProvider: string;
  modelStatuses: Record<string, ModelStatus | null>;
  updateSetting: <S extends SettingsSectionKey, K extends keyof AppSettings[S]>(
    section: S,
    key: K,
    value: AppSettings[S][K]
  ) => void;
  handleToggleNativePlugin: (id: string, nextEnabled: boolean) => void;
  handleToggleTranslatorEngine: (id: string, currentEnabled: boolean) => void;
  handleToggleOcrEngine: (id: string, currentEnabled: boolean) => void;
  handleReloadPlugins: () => void;
  handleReloadOcr: () => void;
  t: (key: string, params?: Record<string, unknown>) => string;
}

export function getSettingsMethodIcon(type: string) {
  switch (type) {
    case 'local':
      return <Cpu size={10.5} className="shrink-0 text-emerald-400" />;
    case 'api':
      return <KeyRound size={10.5} className="shrink-0 text-amber-400" />;
    case 'scraper':
      return <Globe size={10.5} className="shrink-0 text-sky-400" />;
    case 'llm':
      return <Bot size={10.5} className="shrink-0 text-purple-400" />;
    case 'neural':
      return <Sparkles size={10.5} className="shrink-0 text-indigo-400" />;
    default:
      return <ShieldCheck size={10.5} className="shrink-0 text-zinc-400" />;
  }
}

export function useSettingsPluginCatalog({
  formData,
  nativeOcrPlugins,
  nativeTranslatorPlugins,
  nativeSpeechPlugins,
  nativeTtsPlugins,
  dynamicTranslators,
  dynamicOcrEngines,
  normalizedTranslationProvider,
  normalizedSpeechProvider,
  modelStatuses,
  updateSetting,
  handleToggleNativePlugin,
  handleToggleTranslatorEngine,
  handleToggleOcrEngine,
  handleReloadPlugins,
  handleReloadOcr,
  t,
}: UseSettingsPluginCatalogOptions) {
  const [testingPluginId, setTestingPluginId] = useState<string | null>(null);
  const [pluginTestResults, setPluginTestResults] = useState<Record<string, PluginTestResult>>({});
  const [isTestingAll, setIsTestingAll] = useState(false);
  const [testAuditMsg, setTestAuditMsg] = useState<string | null>(null);
  const [pluginUpdates, setPluginUpdates] = useState<PluginUpdateInfo[]>([]);
  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const [updatingPluginId, setUpdatingPluginId] = useState<string | null>(null);

  const allPluginItemsRef = useRef<UnifiedPluginItem[]>([]);

  const handleExportBundle = useCallback(async (pluginId: string, category?: string) => {
    try {
      const jsonStr = await api.exportPluginBundle(pluginId, category);
      downloadTextFile(jsonStr, `${pluginId}.plugin.json`, 'application/json');
      soundEffects.playSuccessChime();
      logger.info('Settings', `Exported plugin bundle ${pluginId}`);
    } catch (err) {
      logger.error('Settings', `Failed to export plugin bundle ${pluginId}`, err);
      soundEffects.playErrorTone();
    }
  }, []);

  const handleTestPluginHealth = useCallback(
    async (plugin: { id: string; category: 'ocr' | 'translator' | 'speech' | 'tts' }) => {
      setTestingPluginId(plugin.id);
      try {
        const res = await api.testPluginHealth(plugin.category, plugin.id);
        setPluginTestResults((prev) => ({ ...prev, [plugin.id]: res }));
        if (res.ok) {
          soundEffects.playSuccessChime();
        } else {
          soundEffects.playErrorTone();
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err || t('plugin.testErrorFallback'));
        setPluginTestResults((prev) => ({
          ...prev,
          [plugin.id]: { ok: false, duration_ms: 0, message: msg },
        }));
        soundEffects.playErrorTone();
      } finally {
        setTestingPluginId(null);
      }
    },
    [t]
  );

  const handleTestAllPlugins = useCallback(async () => {
    if (isTestingAll) return;
    setIsTestingAll(true);
    setTestAuditMsg(null);

    const itemsToTest = allPluginItemsRef.current.filter(
      (p) =>
        p.category === 'ocr' ||
        p.category === 'translator' ||
        p.category === 'speech' ||
        p.category === 'tts'
    );
    let okCount = 0;

    for (const item of itemsToTest) {
      try {
        const res = await api.testPluginHealth(
          item.category as 'ocr' | 'translator' | 'speech' | 'tts',
          item.id
        );
        setPluginTestResults((prev) => ({ ...prev, [item.id]: res }));
        if (res.ok) okCount++;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err || t('plugin.testErrorFallback'));
        setPluginTestResults((prev) => ({
          ...prev,
          [item.id]: { ok: false, duration_ms: 0, message: msg },
        }));
      }
    }

    setIsTestingAll(false);
    if (okCount > 0) {
      soundEffects.playSuccessChime();
    } else {
      soundEffects.playErrorTone();
    }
    setTestAuditMsg(t('plugin.testAuditComplete', { ok: okCount, total: itemsToTest.length }));
  }, [isTestingAll, t]);

  const handleCheckPluginUpdates = useCallback(async () => {
    setIsCheckingUpdates(true);
    try {
      const updates = await api.checkPluginUpdates();
      setPluginUpdates(updates);
      if (updates.length > 0) {
        soundEffects.playSuccessChime();
        setTestAuditMsg(t('plugin.updatesAvailable', { count: updates.length }));
      } else {
        setTestAuditMsg(t('plugin.noUpdatesFound'));
      }
    } catch (err) {
      logger.error('Settings', 'Failed to check plugin updates', err);
    } finally {
      setIsCheckingUpdates(false);
    }
  }, [t]);

  const handleUpdateSinglePlugin = useCallback(
    async (manifestUri: string, id: string) => {
      setUpdatingPluginId(id);
      try {
        await api.updatePluginFromManifest(manifestUri);
        soundEffects.playSuccessChime();
        setPluginUpdates((prev) => prev.filter((u) => u.id !== id));
        handleReloadPlugins();
        handleReloadOcr();
      } catch (err) {
        soundEffects.playErrorTone();
        logger.error('Settings', `Failed to update plugin ${id}`, err);
      } finally {
        setUpdatingPluginId(null);
      }
    },
    [handleReloadPlugins, handleReloadOcr]
  );

  const isTtsPluginSelected = useCallback(
    (plugin: NativePluginInfo) =>
      formData.tts.active_provider === plugin.id ||
      formData.tts.active_provider === `plugin:${plugin.id}` ||
      (plugin.id === 'openai_tts' &&
        (formData.tts.active_provider === 'openai' ||
          formData.tts.active_provider === 'openai_tts')) ||
      (plugin.id === 'custom_http_tts' &&
        (formData.tts.active_provider === 'custom_http' ||
          formData.tts.active_provider === 'custom_http_tts')),
    [formData.tts.active_provider]
  );

  const isTranslatorPluginSelected = useCallback(
    (plugin: NativePluginInfo) =>
      formData.translation.active_provider === `plugin:${plugin.id}` ||
      formData.translation.active_provider === plugin.id ||
      (plugin.id === 'google_free_translator' && normalizedTranslationProvider === 'GoogleFree') ||
      (plugin.id === 'deepl_translator' && normalizedTranslationProvider === 'DeepL') ||
      (plugin.id === 'custom_llm_translator' && normalizedTranslationProvider === 'CustomLLM') ||
      ((plugin.id === 'grok_translator' || plugin.id === 'grok_translator_plugin') &&
        normalizedTranslationProvider === 'Grok'),
    [formData.translation.active_provider, normalizedTranslationProvider]
  );

  const isOcrPluginSelected = useCallback(
    (plugin: NativePluginInfo) => {
      const active = formData.ocr.active_engine || 'windows_ocr';
      return areOcrIdsEquivalent(active, plugin.id);
    },
    [formData.ocr.active_engine]
  );

  const isSpeechPluginSelected = useCallback(
    (plugin: NativePluginInfo) =>
      (plugin.id === 'groq_whisper' && normalizedSpeechProvider === 'GroqWhisper') ||
      (plugin.id === 'openai_whisper' && normalizedSpeechProvider === 'OpenAIWhisper') ||
      (plugin.id === 'custom_whisper' && normalizedSpeechProvider === 'CustomWhisper') ||
      formData.speech.active_provider === `plugin:${plugin.id}` ||
      formData.speech.active_provider === plugin.id,
    [formData.speech.active_provider, normalizedSpeechProvider]
  );

  const getPluginReadiness = useCallback(
    (
      pluginId: string,
      _category: 'ocr' | 'translator' | 'speech' | 'tts',
      enabled: boolean,
      configSchema?: PluginConfigField[]
    ): {
      status: 'ready' | 'needs_config' | 'needs_model' | 'disabled';
      label: string;
      badgeClass: string;
      dotColor: string;
      hint?: string;
    } => {
      if (!enabled) {
        return {
          status: 'disabled',
          label: t('plugin.statusDisabled'),
          badgeClass: 'bg-zinc-500/10 text-zinc-400 border-zinc-500/25',
          dotColor: 'bg-zinc-400',
          hint: t('plugin.readinessHintDisabled'),
        };
      }

      const {
        cleanId,
        descriptor: desc,
        requirement: req,
        modelId: resolvedModelId,
        status,
      } = resolvePluginModelState({
        pluginId,
        formData,
        dynamicSchema: configSchema,
        modelStatuses,
      });

      if (req) {
        const isInst = status?.installed;
        const customModelPath = getPluginFieldValue(cleanId, 'model_path', formData);
        if (isInst === false && !customModelPath) {
          if (req.isBinaryTool) {
            return {
              status: 'needs_config',
              label: t('plugin.statusNeedsConfig'),
              badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
              dotColor: 'bg-amber-400',
              hint: t('plugin.readinessHintBinary', { target: req.title || resolvedModelId }),
            };
          }
          return {
            status: 'needs_model',
            label: t('plugin.statusNeedsModel'),
            badgeClass: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
            dotColor: 'bg-sky-400',
            hint: t('plugin.readinessHintModel', { target: req.title || resolvedModelId }),
          };
        }
      }

      for (const field of desc.schema) {
        if (field.required) {
          const val = getPluginFieldValue(cleanId, field.id, formData);
          if (
            (cleanId === 'openai_whisper' || cleanId === 'openai_tts' || cleanId === 'openai') &&
            formData.llm?.api_key?.trim()
          ) {
            continue;
          }
          if (val === undefined || val === null || (typeof val === 'string' && !val.trim())) {
            return {
              status: 'needs_config',
              label: t('plugin.statusNeedsConfig'),
              badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
              dotColor: 'bg-amber-400',
              hint: t('plugin.readinessHintField', { field: field.label }),
            };
          }
        }
      }

      return {
        status: 'ready',
        label: t('plugin.statusReady'),
        badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
        dotColor: 'bg-emerald-400',
        hint: t('plugin.readinessHintReady'),
      };
    },
    [formData, modelStatuses, t]
  );

  const allPluginItems = useMemo<UnifiedPluginItem[]>(
    () =>
      buildAllUnifiedPluginItems({
        nativeOcrPlugins,
        nativeTranslatorPlugins,
        nativeSpeechPlugins,
        nativeTtsPlugins,
        dynamicTranslators,
        dynamicOcrEngines,
        disabledPlugins: formData.disabled_plugins || [],
        activeTranslationProvider: formData.translation.active_provider,
        activeOcrEngine: formData.ocr.active_engine,
        activeSpeechProvider: formData.speech.active_provider,
        activeTtsProvider: formData.tts.active_provider,
        isOcrPluginSelected,
        isTranslatorPluginSelected,
        isSpeechPluginSelected,
        isTtsPluginSelected,
        onSelectMain: (category: PluginCategory, value: string) => {
          if (category === 'ocr') updateSetting('ocr', 'active_engine', value);
          else if (category === 'translator') updateSetting('translation', 'active_provider', value);
          else if (category === 'speech') updateSetting('speech', 'active_provider', value);
          else updateSetting('tts', 'active_provider', value);
        },
        onToggleNative: handleToggleNativePlugin,
        onToggleTranslator: handleToggleTranslatorEngine,
        onToggleOcr: handleToggleOcrEngine,
        renderEngineIcon: (id, name, category) => (
          <EngineIcon id={id} name={name} category={category} size={22} />
        ),
        renderMethodIcon: getSettingsMethodIcon,
        t,
      }),
    [
      nativeOcrPlugins,
      nativeTranslatorPlugins,
      nativeSpeechPlugins,
      nativeTtsPlugins,
      dynamicTranslators,
      dynamicOcrEngines,
      formData.ocr.active_engine,
      formData.translation.active_provider,
      formData.speech.active_provider,
      formData.tts.active_provider,
      formData.disabled_plugins,
      isOcrPluginSelected,
      isTranslatorPluginSelected,
      isSpeechPluginSelected,
      isTtsPluginSelected,
      handleToggleNativePlugin,
      handleToggleTranslatorEngine,
      handleToggleOcrEngine,
      updateSetting,
      t,
    ]
  );

  useEffect(() => {
    allPluginItemsRef.current = allPluginItems;
  }, [allPluginItems]);

  return {
    allPluginItems,
    getPluginReadiness,
    getMethodIcon: getSettingsMethodIcon,
    testingPluginId,
    pluginTestResults,
    setPluginTestResults,
    isTestingAll,
    testAuditMsg,
    pluginUpdates,
    isCheckingUpdates,
    updatingPluginId,
    handleExportBundle,
    handleTestPluginHealth,
    handleTestAllPlugins,
    handleCheckPluginUpdates,
    handleUpdateSinglePlugin,
  };
}
