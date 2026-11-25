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
import {
  cleanPluginName,
  areOcrIdsEquivalent,
  getPluginExecutionMethod,
} from '../../../utils/engineCategories';
import {
  getPluginDescriptor,
  getPluginFieldValue,
  normalizePluginId,
} from '../../../utils/pluginSchemas';
import {
  getPluginDeveloper,
  getPluginMethods,
  getMethodBadgeClass,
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

      const cleanId = normalizePluginId(pluginId);
      const desc = getPluginDescriptor(cleanId, configSchema);

      if (desc.capabilities?.modelRequirement) {
        const req = desc.capabilities.modelRequirement;
        let resolvedModelId = req.modelId;
        if (req.modelId === 'dynamic_tier') {
          resolvedModelId = String(getPluginFieldValue(cleanId, 'tier', formData) || 'small');
        } else if (req.modelId === 'dynamic_voice') {
          resolvedModelId = String(
            getPluginFieldValue(cleanId, 'voice', formData) || 'pl_PL-gosia-medium'
          );
        }
        const isInst = modelStatuses[`${req.engine}:${resolvedModelId}`]?.installed;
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

  const allPluginItems = useMemo<UnifiedPluginItem[]>(() => {
    const items: UnifiedPluginItem[] = [];
    const verifiedNative = t('plugin.verifiedStableAbi');
    const verifiedBuiltin = t('plugin.verifiedBuiltin');
    const verifiedOfficial = t('plugin.verifiedOfficial');
    const verifiedDynamic = t('plugin.verifiedDynamicSandbox');
    const builtinBadge = t('plugin.originBuiltin');

    // 1. Native OCR plugins
    const seenOcr = new Set<string>();
    nativeOcrPlugins.forEach((p) => {
      const cleanName = cleanPluginName(p.name).toLowerCase();
      if (seenOcr.has(cleanName) || seenOcr.has(p.id.toLowerCase())) return;
      seenOcr.add(cleanName);
      seenOcr.add(p.id.toLowerCase());

      const isSelected = isOcrPluginSelected(p);
      const isPluginDisabled = (formData.disabled_plugins || []).includes(p.id);
      const ocrDescMap: Record<string, string> = {
        windows_ocr: t('plugin.descWindowsOcr'),
        one_ocr: t('plugin.descOneOcr'),
        google_vision_ocr: t('plugin.descGoogleVisionOcr'),
        tesseract_ocr: t('plugin.descTesseractOcr'),
        rapid_ocr: t('plugin.descRapidOcr'),
        baidu_ocr: t('plugin.descBaiduOcr'),
        capture2text_ocr: t('plugin.descCapture2TextOcr'),
      };
      const friendlyDesc =
        ocrDescMap[p.id] || t('plugin.descNativeOcrFallback', { file: p.file_name });
      const methodMeta = getPluginExecutionMethod(p.id, 'ocr', 'native');

      items.push({
        uniqueKey: `native:ocr:${p.id}`,
        id: p.id,
        name: cleanPluginName(p.name),
        description: friendlyDesc,
        type: 'native',
        category: 'ocr',
        originBadge: '.DLL (C-ABI)',
        categoryBadge: 'OCR',
        methodBadge: { ...methodMeta, icon: getSettingsMethodIcon(methodMeta.type) },
        badges: methodMeta.badges.map((b) => ({
          ...b,
          badgeClass: b.badgeClass || getMethodBadgeClass(b.type),
          icon: getSettingsMethodIcon(b.type),
        })),
        isLocal: methodMeta.isLocal,
        isAi: methodMeta.isAi,
        isCloudApi: methodMeta.isCloudApi,
        isScraper: methodMeta.isScraper,
        enabled: !isPluginDisabled,
        isActiveMain: isSelected,
        icon: <EngineIcon id={p.id} name={p.name} category="ocr" size={22} />,
        developer: getPluginDeveloper(p.id),
        version: '1.0.0 (abi_stable)',
        fileName: p.file_name || `${p.id}.dll`,
        filePath: p.path || `plugins/${p.file_name || p.id + '.dll'}`,
        verificationStatus: verifiedNative,
        supportedMethods: getPluginMethods('native', 'ocr', p.id, undefined, t),
        onSelectMain: () => updateSetting('ocr', 'active_engine', p.id),
        onToggle: (enabled: boolean) => handleToggleNativePlugin(p.id, enabled),
      });
    });

    // 2. Native Translator plugins
    const seenTrans = new Set<string>();
    nativeTranslatorPlugins.forEach((p) => {
      const cleanName = cleanPluginName(p.name).toLowerCase();
      if (seenTrans.has(cleanName) || seenTrans.has(p.id.toLowerCase())) return;
      seenTrans.add(cleanName);
      seenTrans.add(p.id.toLowerCase());

      const isSelected = isTranslatorPluginSelected(p);
      const isPluginDisabled = (formData.disabled_plugins || []).includes(p.id);
      const transDescMap: Record<string, string> = {
        google_free_translator: t('plugin.descGoogleFreeTrans'),
        deepl_translator: t('plugin.descDeepLTrans'),
        custom_llm_translator: t('plugin.descCustomLlmTrans'),
        grok_translator: t('plugin.descGrokTrans'),
        grok_translator_plugin: t('plugin.descGrokTrans'),
      };
      const friendlyDesc =
        transDescMap[p.id] || t('plugin.descNativeTransFallback', { file: p.file_name });
      const methodMeta = getPluginExecutionMethod(p.id, 'translator', 'native');

      items.push({
        uniqueKey: `native:trans:${p.id}`,
        id: p.id,
        name: cleanPluginName(p.name),
        description: friendlyDesc,
        type: 'native',
        category: 'translator',
        originBadge: '.DLL (C-ABI)',
        categoryBadge: t('plugin.categoryTranslator'),
        methodBadge: { ...methodMeta, icon: getSettingsMethodIcon(methodMeta.type) },
        badges: methodMeta.badges.map((b) => ({
          ...b,
          badgeClass: b.badgeClass || getMethodBadgeClass(b.type),
          icon: getSettingsMethodIcon(b.type),
        })),
        isLocal: methodMeta.isLocal,
        isAi: methodMeta.isAi,
        isCloudApi: methodMeta.isCloudApi,
        isScraper: methodMeta.isScraper,
        enabled: !isPluginDisabled,
        isActiveMain: isSelected,
        icon: <EngineIcon id={p.id} name={p.name} category="translator" size={22} />,
        developer: getPluginDeveloper(p.id),
        version: '1.0.0 (abi_stable)',
        fileName: p.file_name || `${p.id}.dll`,
        filePath: p.path || `plugins/${p.file_name || p.id + '.dll'}`,
        verificationStatus: verifiedNative,
        supportedMethods: getPluginMethods('native', 'translator', p.id, undefined, t),
        onSelectMain: () => updateSetting('translation', 'active_provider', p.id),
        onToggle: (enabled: boolean) => handleToggleNativePlugin(p.id, enabled),
      });
    });

    // 3. Native Speech plugins
    const seenSpeech = new Set<string>();
    nativeSpeechPlugins.forEach((p) => {
      const cleanName = cleanPluginName(p.name).toLowerCase();
      if (seenSpeech.has(cleanName) || seenSpeech.has(p.id.toLowerCase())) return;
      seenSpeech.add(cleanName);
      seenSpeech.add(p.id.toLowerCase());

      const isSelected = isSpeechPluginSelected(p);
      const isPluginDisabled = (formData.disabled_plugins || []).includes(p.id);
      const speechDescMap: Record<string, string> = {
        groq_whisper: t('plugin.descGroqWhisper'),
        openai_whisper: t('plugin.descOpenaiWhisper'),
        custom_whisper: t('plugin.descCustomWhisper'),
      };
      const friendlyDesc =
        speechDescMap[p.id] || t('plugin.descNativeSpeechFallback', { file: p.file_name });
      const methodMeta = getPluginExecutionMethod(p.id, 'speech', 'native');

      items.push({
        uniqueKey: `native:speech:${p.id}`,
        id: p.id,
        name: cleanPluginName(p.name),
        description: friendlyDesc,
        type: 'native',
        category: 'speech',
        originBadge: '.DLL (C-ABI)',
        categoryBadge: t('plugin.categorySpeech'),
        methodBadge: { ...methodMeta, icon: getSettingsMethodIcon(methodMeta.type) },
        badges: methodMeta.badges.map((b) => ({
          ...b,
          badgeClass: b.badgeClass || getMethodBadgeClass(b.type),
          icon: getSettingsMethodIcon(b.type),
        })),
        isLocal: methodMeta.isLocal,
        isAi: methodMeta.isAi,
        isCloudApi: methodMeta.isCloudApi,
        isScraper: methodMeta.isScraper,
        enabled: !isPluginDisabled,
        isActiveMain: isSelected,
        icon: <EngineIcon id={p.id} name={p.name} category="speech" size={22} />,
        developer: getPluginDeveloper(p.id),
        version: '1.0.0 (abi_stable)',
        fileName: p.file_name || `${p.id}.dll`,
        filePath: p.path || `plugins/${p.file_name || p.id + '.dll'}`,
        verificationStatus: verifiedNative,
        supportedMethods: getPluginMethods('native', 'speech', p.id, undefined, t),
        onSelectMain: () => updateSetting('speech', 'active_provider', p.id),
        onToggle: (enabled: boolean) => handleToggleNativePlugin(p.id, enabled),
      });
    });

    // 3a. Built-in Speech STT engines
    const builtinSpeechEngines = [
      {
        id: 'WebSpeech',
        name: 'Web Speech API (WebView2)',
        description: t('plugin.descWebSpeechStt'),
        originBadge: builtinBadge,
        developer: 'Microsoft / Chromium',
        version: 'System Web API',
        filePath: 'webkitSpeechRecognition',
        supportedMethods: t('plugin.methodsWebSpeechStt'),
      },
      {
        id: 'Edge',
        name: 'Microsoft Edge On-Device',
        description: t('plugin.descEdgeOnDeviceStt'),
        originBadge: builtinBadge,
        developer: 'Microsoft',
        version: 'Edge On-Device AI',
        filePath: 'Edge Chromium Speech Engine',
        supportedMethods: t('plugin.methodsEdgeOnDeviceStt'),
      },
    ];

    builtinSpeechEngines.forEach((b) => {
      if (seenSpeech.has(b.id.toLowerCase())) return;
      seenSpeech.add(b.id.toLowerCase());
      const isSelected = formData.speech.active_provider === b.id;
      const isPluginDisabled = (formData.disabled_plugins || []).includes(b.id);
      const methodMeta = getPluginExecutionMethod(b.id, 'speech', 'native');

      items.push({
        uniqueKey: `builtin:speech:${b.id}`,
        id: b.id,
        name: b.name,
        description: b.description,
        type: 'builtin',
        category: 'speech',
        originBadge: b.originBadge,
        categoryBadge: t('plugin.categorySpeech'),
        methodBadge: { ...methodMeta, icon: getSettingsMethodIcon(methodMeta.type) },
        badges: methodMeta.badges.map((m) => ({
          ...m,
          badgeClass: m.badgeClass || getMethodBadgeClass(m.type),
          icon: getSettingsMethodIcon(m.type),
        })),
        isLocal: methodMeta.isLocal,
        isAi: methodMeta.isAi,
        isCloudApi: methodMeta.isCloudApi,
        isScraper: methodMeta.isScraper,
        enabled: !isPluginDisabled,
        isActiveMain: isSelected,
        icon: <EngineIcon id={b.id} name={b.name} category="speech" size={22} />,
        developer: b.developer,
        version: b.version,
        fileName: b.originBadge,
        filePath: b.filePath,
        verificationStatus: verifiedBuiltin,
        supportedMethods: b.supportedMethods,
        onSelectMain: () => updateSetting('speech', 'active_provider', b.id),
        onToggle: (enabled: boolean) => handleToggleNativePlugin(b.id, enabled),
      });
    });

    // 3b. Native TTS plugins
    const seenTts = new Set<string>();
    nativeTtsPlugins.forEach((p) => {
      const cleanName = cleanPluginName(p.name).toLowerCase();
      if (seenTts.has(cleanName) || seenTts.has(p.id.toLowerCase())) return;
      seenTts.add(cleanName);
      seenTts.add(p.id.toLowerCase());
      if (p.id === 'openai_tts') seenTts.add('openai');
      if (p.id === 'custom_http_tts') seenTts.add('custom_http');

      const isSelected = isTtsPluginSelected(p);
      const isPluginDisabled = (formData.disabled_plugins || []).includes(p.id);
      const displayName =
        p.id === 'openai_tts'
          ? 'OpenAI TTS Cloud'
          : p.id === 'custom_http_tts'
          ? t('plugin.nameCustomHttpTts')
          : cleanPluginName(p.name);

      const ttsDescMap: Record<string, string> = {
        piper_tts: t('plugin.descPiperTts'),
        pocket_tts: t('plugin.descPocketTts'),
        openai_tts: t('plugin.descOpenaiTts'),
        custom_http_tts: t('plugin.descCustomHttpTts'),
      };
      const friendlyDesc =
        ttsDescMap[p.id] || t('plugin.descNativeTtsFallback', { file: p.file_name });
      const methodMeta = getPluginExecutionMethod(p.id, 'tts', 'native');

      items.push({
        uniqueKey: `native:tts:${p.id}`,
        id: p.id,
        name: displayName,
        description: friendlyDesc,
        type: 'native',
        category: 'tts',
        originBadge: '.DLL (C-ABI)',
        categoryBadge: t('plugin.categoryTts'),
        methodBadge: { ...methodMeta, icon: getSettingsMethodIcon(methodMeta.type) },
        badges: methodMeta.badges.map((b) => ({
          ...b,
          badgeClass: b.badgeClass || getMethodBadgeClass(b.type),
          icon: getSettingsMethodIcon(b.type),
        })),
        isLocal: methodMeta.isLocal,
        isAi: methodMeta.isAi,
        isCloudApi: methodMeta.isCloudApi,
        isScraper: methodMeta.isScraper,
        enabled: !isPluginDisabled,
        isActiveMain: isSelected,
        icon: <EngineIcon id={p.id} name={p.name} category="tts" size={22} />,
        developer: getPluginDeveloper(p.id),
        version: '1.0.0 (abi_stable)',
        fileName: p.file_name || `${p.id}.dll`,
        filePath: p.path || `plugins/${p.file_name || p.id + '.dll'}`,
        verificationStatus: verifiedNative,
        supportedMethods: getPluginMethods('native', 'tts', p.id, undefined, t),
        onSelectMain: () => updateSetting('tts', 'active_provider', p.id),
        onToggle: (enabled: boolean) => handleToggleNativePlugin(p.id, enabled),
      });
    });

    // 3c. Built-in TTS Engines
    const builtinTtsEngines = [
      {
        id: 'web_speech',
        name: 'Web Speech API',
        description: t('plugin.descWebSpeechTts'),
        originBadge: builtinBadge,
        developer: 'Microsoft / Chromium',
        version: 'System Web API',
        filePath: 'window.speechSynthesis',
        supportedMethods: t('plugin.methodsWebSpeechTts'),
        permanent: true,
      },
      {
        id: 'openai',
        name: 'OpenAI TTS Cloud',
        description: t('plugin.descOpenaiTts'),
        originBadge: t('plugin.originCloudApi'),
        developer: 'OpenAI',
        version: 'v1 / Audio Speech',
        filePath: 'https://api.openai.com/v1/audio/speech',
        supportedMethods: 'tts-1, tts-1-hd (alloy, echo, fable, onyx, nova, shimmer)',
      },
      {
        id: 'custom_http',
        name: t('plugin.nameCustomHttpTts'),
        description: t('plugin.descCustomHttpTts'),
        originBadge: t('plugin.originHttpServer'),
        developer: 'Open-Source Community',
        version: 'REST Audio Speech',
        filePath: 'http://localhost:8880/v1/audio/speech',
        supportedMethods: 'Kokoro TTS, ElevenLabs-compatible, Ollama, LocalAI',
      },
    ];

    builtinTtsEngines.forEach((b) => {
      if (seenTts.has(b.id.toLowerCase())) return;
      seenTts.add(b.id.toLowerCase());
      const isSelected =
        (formData.tts.active_provider || 'web_speech') === b.id ||
        (b.id === 'web_speech' && !formData.tts.active_provider);
      const isPluginDisabled = (formData.disabled_plugins || []).includes(b.id);
      const methodMeta = getPluginExecutionMethod(b.id, 'tts', 'native');

      items.push({
        uniqueKey: `builtin:tts:${b.id}`,
        id: b.id,
        name: b.name,
        description: b.description,
        type: 'builtin',
        category: 'tts',
        originBadge: b.originBadge,
        categoryBadge: t('plugin.categoryTts'),
        methodBadge: { ...methodMeta, icon: getSettingsMethodIcon(methodMeta.type) },
        badges: methodMeta.badges.map((m) => ({
          ...m,
          badgeClass: m.badgeClass || getMethodBadgeClass(m.type),
          icon: getSettingsMethodIcon(m.type),
        })),
        isLocal: methodMeta.isLocal,
        isAi: methodMeta.isAi,
        isCloudApi: methodMeta.isCloudApi,
        isScraper: methodMeta.isScraper,
        enabled: b.permanent ? true : !isPluginDisabled,
        isActiveMain: isSelected,
        icon: (
          <EngineIcon
            id={b.id === 'web_speech' ? 'web_speech_tts' : b.id}
            name={b.name}
            category="tts"
            size={22}
          />
        ),
        developer: b.developer,
        version: b.version,
        fileName: b.originBadge,
        filePath: b.filePath,
        verificationStatus: b.permanent ? verifiedBuiltin : verifiedOfficial,
        supportedMethods: b.supportedMethods,
        onSelectMain: () => updateSetting('tts', 'active_provider', b.id),
        onToggle: b.permanent
          ? undefined
          : (enabled: boolean) => handleToggleNativePlugin(b.id, enabled),
      });
    });

    // 4. Dynamic Translators (QuickJS)
    dynamicTranslators.forEach((p) => {
      const isSelected =
        formData.translation.active_provider === `dynamic:${p.id}` ||
        formData.translation.active_provider === p.id;
      const methodMeta = getPluginExecutionMethod(p.id, 'translator', 'dynamic', p);

      items.push({
        uniqueKey: `dynamic:trans:${p.id}`,
        id: p.id,
        name: p.name,
        description: p.description || t('plugin.descDynamicTransFallback', { id: p.id }),
        type: 'dynamic',
        category: 'translator',
        originBadge: `QuickJS v${p.version || '1.0'}`,
        categoryBadge: t('plugin.categoryTranslator'),
        methodBadge: { ...methodMeta, icon: getSettingsMethodIcon(methodMeta.type) },
        badges: methodMeta.badges.map((b) => ({
          ...b,
          badgeClass: b.badgeClass || getMethodBadgeClass(b.type),
          icon: getSettingsMethodIcon(b.type),
        })),
        isLocal: methodMeta.isLocal,
        isAi: methodMeta.isAi,
        isCloudApi: methodMeta.isCloudApi,
        isScraper: methodMeta.isScraper,
        enabled: p.enabled ?? true,
        isActiveMain: isSelected,
        icon: <EngineIcon id={p.id} name={p.name} category="translator" size={22} />,
        developer: getPluginDeveloper(p.id, p.author),
        version: `v${p.version || '1.0'}`,
        fileName: `${p.id}.js`,
        filePath: p.path || `extensions/translators/${p.id}.js`,
        verificationStatus: verifiedDynamic,
        supportedMethods: getPluginMethods('dynamic', 'translator', p.id, p, t),
        configSchema: p.configSchema,
        onSelectMain: () => updateSetting('translation', 'active_provider', `dynamic:${p.id}`),
        onToggle: () => handleToggleTranslatorEngine(p.id, p.enabled ?? true),
      });
    });

    // 5. Dynamic OCR Engines (QuickJS)
    dynamicOcrEngines.forEach((p) => {
      const isSelected = formData.ocr.active_engine === `dynamic:${p.id}`;
      const methodMeta = getPluginExecutionMethod(p.id, 'ocr', 'dynamic', p);

      items.push({
        uniqueKey: `dynamic:ocr:${p.id}`,
        id: p.id,
        name: p.name,
        description: p.description || t('plugin.descDynamicOcrFallback', { id: p.id }),
        type: 'dynamic',
        category: 'ocr',
        originBadge: `QuickJS v${p.version || '1.0'}`,
        categoryBadge: 'OCR',
        methodBadge: { ...methodMeta, icon: getSettingsMethodIcon(methodMeta.type) },
        badges: methodMeta.badges.map((b) => ({
          ...b,
          badgeClass: b.badgeClass || getMethodBadgeClass(b.type),
          icon: getSettingsMethodIcon(b.type),
        })),
        isLocal: methodMeta.isLocal,
        isAi: methodMeta.isAi,
        isCloudApi: methodMeta.isCloudApi,
        isScraper: methodMeta.isScraper,
        enabled: p.enabled,
        isActiveMain: isSelected,
        icon: <EngineIcon id={p.id} name={p.name} category="ocr" size={22} />,
        developer: getPluginDeveloper(p.id, p.author),
        version: `v${p.version || '1.0'}`,
        fileName: `${p.id}.js`,
        filePath: p.path || `extensions/ocr/${p.id}.js`,
        verificationStatus: verifiedDynamic,
        supportedMethods: getPluginMethods('dynamic', 'ocr', p.id, p, t),
        configSchema: p.configSchema,
        onSelectMain: () => updateSetting('ocr', 'active_engine', `dynamic:${p.id}`),
        onToggle: () => handleToggleOcrEngine(p.id, p.enabled),
      });
    });

    return items;
  }, [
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
  ]);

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
