import { useTranslation } from '../../i18n';
import { useState, useRef, useEffect, useMemo, useCallback, Fragment } from 'react';
import { listen } from '@tauri-apps/api/event';
import {
  Play,
  Copy,
  Check,
  Trash2,
  Volume2,
  ArrowRightLeft,
  Sparkles,
  Plus,
  Monitor,
  Gamepad2,
  Clipboard,
  Layers,
  Crop,
  Radio,
  Mic,
  MicOff,
  ShieldCheck,
  Eye,
  EyeOff,
  AlertCircle,
  AlertTriangle,
  Zap,
  Sliders,
  Unlink,
  ScrollText,
  MessageSquare,
} from 'lucide-react';
import { logger } from '../../services/logger';
import { translateLineSmart } from '../../services/smartLineFilter';
import type {
  AppSettings,
  ClipboardCapturedPayload,
  DynamicExtensionInfo,
  FullScreenCaptureResult,
  HookProcessInfo,
  HookStatus,
  MultiOcrResult,
  MultiTranslationResult,
  ScreenBounds,
  DetectedLine,
  TextColorProfile,
  TextHookEventPayload,
  NativePluginInfo,
} from '../../types';
import { api } from '../../api/tauri';
import { AudioRecorder, isWebSpeechSupported, startWebSpeechRecognition } from '../../utils/audioRecorder';
import { soundEffects } from '../../utils/soundEffects';
import { LanguageSelect } from '../common/LanguageSelect';
import { SearchableSelect, type SearchableSelectGroup } from '../common/SearchableSelect';
import { EngineIcon } from '../common/EngineIcons';
import { getLanguageDisplayName, loadLanguagePresets, type LanguagePreset } from '../../utils/languages';
import { getOcrDisplayName, getOcrMeta, getTranslatorMeta, buildTranslationSelectGroups, canonicalizeOcrId } from '../../utils/engineCategories';
import { ScreenSelectorModal } from './ScreenSelectorModal';
import { LanguagePresetsModal } from './LanguagePresetsModal';
import { MultiResultCard } from '../common/MultiResultCard';
import { TextHookerModal } from './TextHookerModal';
import { AntiCheatWarningModal } from './AntiCheatWarningModal';
import { useClipboard } from '../../hooks/useClipboard';
import { writeTextToClipboard, readTextFromClipboard } from '../../utils/clipboard';
import { speakText } from '../../utils/speech';
import { formatShortcutForDisplay } from '../../utils/shortcutHelper';

interface OcrViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  onAddHistory: (item: OcrItemHistory) => void;
  onStatusChange?: (status: string) => void;
  initialOcrText?: string | null;
  onClearInitialOcrText?: () => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info', details?: unknown) => void;
  onOpenLogViewer?: () => void;
}

export interface OcrItemHistory {
  type: 'ocr' | 'translation' | 'subtitles';
  source_text: string;
  translated_text?: string;
  provider: string;
  source_lang?: string;
  target_lang?: string;
}

export const OcrView = ({
  settings,
  onUpdateSettings,
  onAddHistory,
  onStatusChange,
  initialOcrText,
  onClearInitialOcrText,
  onShowToast,
  onOpenLogViewer,
}: OcrViewProps) => {
  const { t } = useTranslation();

  const [ocrText, setOcrText] = useState('');
  const [translatedText, setTranslatedText] = useState('');

  // Preload text transferred from History or external action
  useEffect(() => {
    if (initialOcrText) {
      setOcrText(initialOcrText);
      onClearInitialOcrText?.();
    }
  }, [initialOcrText, onClearInitialOcrText]);

  const [isLoading, setIsLoading] = useState(false);
  const [statusMessage, setStatusMessageState] = useState('Gotowy do pracy');

  const setStatusMessage = (msg: string) => {
    setStatusMessageState(msg);
    if (msg.startsWith('Błąd') || msg.includes('Błąd:') || msg.includes('Error:')) {
      logger.error('OCR', msg);
      onShowToast?.(msg, 'error');
    }
  };

  useEffect(() => {
    onStatusChange?.(statusMessage || 'Gotowy do pracy');
  }, [statusMessage, onStatusChange]);

  const { copy: copyToClipboard, isCopied } = useClipboard({ timeout: 2000 });

  // Language presets state and real-time synchronization
  const [languagePresets, setLanguagePresets] = useState<LanguagePreset[]>(() => loadLanguagePresets());
  const [showPresetModal, setShowPresetModal] = useState(false);

  useEffect(() => {
    const handler = (e: Event) => {
      const customEvent = e as CustomEvent<LanguagePreset[]>;
      if (customEvent.detail) {
        setLanguagePresets(customEvent.detail);
      }
    };
    window.addEventListener('language-presets-updated', handler);
    return () => window.removeEventListener('language-presets-updated', handler);
  }, []);

  // Multi-Engine comparison mode
  const [isMultiEngine, setIsMultiEngine] = useState(false);
  const [selectedMultiProviders, setSelectedMultiProviders] = useState<string[]>([
    'GoogleFree',
    'DeepL',
    'dynamic:bing',
  ]);
  const [multiResults, setMultiResults] = useState<MultiTranslationResult[]>([]);

  // Multi-Engine OCR comparison mode
  const [isMultiOcr, setIsMultiOcr] = useState(settings.ocr.is_multi_engine ?? false);
  const [selectedMultiOcrEngines, setSelectedMultiOcrEngines] = useState<string[]>(
    settings.ocr.selected_multi_engines && settings.ocr.selected_multi_engines.length > 0
      ? settings.ocr.selected_multi_engines
      : ['windows_ocr', 'google_free', 'rapid_ocr']
  );
  const [multiOcrResults, setMultiOcrResults] = useState<MultiOcrResult[]>([]);
  const [lastCapturedImage, setLastCapturedImage] = useState<string | null>(null);

  const activeSingleOcrEngine = canonicalizeOcrId(settings.ocr.active_engine || 'windows_ocr');

  const toggleMultiOcrEngine = (id: string) => {
    setSelectedMultiOcrEngines((prev) => {
      const updated = prev.includes(id)
        ? prev.length <= 1
          ? prev
          : prev.filter((p) => p !== id)
        : prev.length >= 6
        ? prev
        : [...prev, id];

      onUpdateSettings({
        ...settings,
        ocr: {
          ...settings.ocr,
          selected_multi_engines: updated,
          windows_local: updated.includes('windows_ocr'),
          google_free: updated.includes('google_free'),
          tesseract: updated.includes('tesseract'),
          rapid_ocr: updated.includes('rapid_ocr'),
          mirage_ocr: updated.includes('mirage_ocr'),
          baidu: updated.includes('baidu'),
          capture2text: updated.includes('capture2text'),
        },
      });
      return updated;
    });
  };

  const handleToggleMultiOcr = (enabled: boolean) => {
    setIsMultiOcr(enabled);
    onUpdateSettings({
      ...settings,
      ocr: {
        ...settings.ocr,
        is_multi_engine: enabled,
      },
    });
  };

  const setActiveSingleOcrEngine = (engineId: string) => {
    const canonical = canonicalizeOcrId(engineId);
    onUpdateSettings({
      ...settings,
      ocr: {
        ...settings.ocr,
        active_engine: canonical,
        windows_local: canonical === 'windows_ocr',
        google_free: canonical === 'google_free',
        tesseract: canonical === 'tesseract',
        rapid_ocr: canonical === 'rapid_ocr',
        mirage_ocr: canonical === 'mirage_ocr',
        pp_ocrv6: canonical === 'pp_ocrv6',
        pp_doclayout: canonical === 'pp_doclayout',
        baidu: canonical === 'baidu',
        capture2text: canonical === 'capture2text',
      },
    });
  };

  const toggleMultiProvider = (id: string) => {
    setSelectedMultiProviders((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 1) return prev;
        return prev.filter((p) => p !== id);
      } else {
        if (prev.length >= 6) return prev;
        return [...prev, id];
      }
    });
  };

  // Typography & Readability state
  const [fontSize, setFontSize] = useState<'sm' | 'base' | 'lg'>('base');
  const [isMono, setIsMono] = useState(false);

  // Performance metrics (OCR ms & Translation ms)
  const [perfMetrics, setPerfMetrics] = useState<{ ocrMs?: number; transMs?: number } | null>(null);

  // Screen selection state
  const [captureModalData, setCaptureModalData] = useState<FullScreenCaptureResult | null>(null);
  const [dynamicTranslators, setDynamicTranslators] = useState<DynamicExtensionInfo[]>([]);
  const [dynamicOcrEngines, setDynamicOcrEngines] = useState<DynamicExtensionInfo[]>([]);
  const [nativePlugins, setNativePlugins] = useState<NativePluginInfo[]>([]);

  const ocrEnginesList = useMemo(() => [
    {
      id: 'windows_ocr',
      label: 'Windows OCR',
      desc: t('ocr.engineDesc.windowsOcr'),
      unreadyReason: t('ocr.unreadyReason.unavailable'),
      tag: t('ocr.tags.local'),
      badgeStyle: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
      hasCaptcha: false,
      supportsInPlace: true,
    },
    {
      id: 'google_free',
      label: 'Google Free',
      desc: t('ocr.engineDesc.googleFree'),
      unreadyReason: t('ocr.unreadyReason.networkRequired'),
      tag: t('ocr.tags.webFree'),
      badgeStyle: 'bg-sky-500/15 text-sky-400 border-sky-500/25',
      hasCaptcha: true,
      supportsInPlace: true,
    },
    {
      id: 'tesseract',
      label: 'Tesseract',
      desc: t('ocr.engineDesc.tesseract'),
      unreadyReason: t('ocr.unreadyReason.tesseractExeMissing'),
      tag: t('ocr.tags.local'),
      badgeStyle: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
      hasCaptcha: false,
      supportsInPlace: false,
    },
    {
      id: 'rapid_ocr',
      label: 'RapidOCR',
      desc: 'Natywny silnik ONNX (PP-OCRv6, 100% Rust), szybki lokalny OCR z detekcją bounding boxów',
      unreadyReason: 'Wymaga modeli ONNX w folderze models/rapid_ocr',
      tag: t('ocr.tags.local'),
      badgeStyle: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
      hasCaptcha: false,
      supportsInPlace: true,
    },
    {
      id: 'pp_ocrv6',
      label: 'PP-OCRv6',
      desc: 'PaddlePaddle 2026 (PPLCNetV4, 50 języków z PL), 100% lokalny z detekcją ramek',
      unreadyReason: 'Wymaga wag w models/pp_ocrv6',
      tag: t('ocr.tags.local'),
      badgeStyle: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
      hasCaptcha: false,
      supportsInPlace: true,
    },
    {
      id: 'pp_doclayout',
      label: 'PP-DocLayout-S',
      desc: 'Analiza układu 4.8 MB (23 klasy struktury: akapity, dymki dialogowe, tabele)',
      unreadyReason: 'Wymaga modelu w models/pp_doclayout',
      tag: t('ocr.tags.local'),
      badgeStyle: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
      hasCaptcha: false,
      supportsInPlace: true,
    },
    {
      id: 'mirage_ocr',
      label: 'Mirage OCR',
      desc: 'Kompaktowy model VLM Cactus (~22 MB), 100% lokalny, szybki OCR z detekcją bounding boxów',
      unreadyReason: 'Wymaga pliku mirage.cact w folderze models/mirage lub plugins',
      tag: t('ocr.tags.local'),
      badgeStyle: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
      hasCaptcha: false,
      supportsInPlace: true,
    },
    {
      id: 'baidu',
      label: 'Baidu AIP',
      desc: t('ocr.engineDesc.baidu'),
      unreadyReason: t('ocr.unreadyReason.baiduApiKeyMissing'),
      tag: t('ocr.tags.apiKey'),
      badgeStyle: 'bg-amber-500/15 text-amber-400 border-amber-500/25',
      hasCaptcha: false,
      supportsInPlace: false,
    },
    {
      id: 'capture2text',
      label: 'Capture2Text',
      desc: t('ocr.engineDesc.capture2text'),
      unreadyReason: t('ocr.unreadyReason.capture2textExeMissing'),
      tag: t('ocr.tags.local'),
      badgeStyle: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
      hasCaptcha: false,
      supportsInPlace: false,
    },
    ...dynamicOcrEngines
      .filter(
        (d) =>
          d.enabled &&
          !d.id.toLowerCase().includes('template') &&
          !d.id.toLowerCase().includes('example') &&
          d.id !== 'google_vision_free'
      )
      .map((d) => ({
        id: d.id,
        label: d.name,
        desc: d.description || t('ocr.engineDesc.pluginDefault'),
        unreadyReason: t('ocr.unreadyReason.pluginDisabled'),
        tag: t('ocr.tags.plugin'),
        badgeStyle: 'bg-violet-500/15 text-violet-400 border-violet-500/25',
        hasCaptcha: false,
        supportsInPlace: d.id === 'google_vision_free',
      })),
    ...nativePlugins
      .filter(
        (p) =>
          p.has_ocr &&
          !['windows_ocr', 'google_free', 'tesseract', 'tesseract_ocr', 'rapid_ocr', 'mirage_ocr', 'baidu', 'baidu_ocr', 'capture2text', 'capture2text_ocr', 'google_vision_ocr', 'pp_ocrv6', 'pp_doclayout'].includes(p.id) &&
          !(settings.disabled_plugins || []).includes(p.id)
      )
      .map((p) => ({
        id: p.id,
        label: p.name,
        desc: `Natywna wtyczka .DLL: ${p.file_name}`,
        unreadyReason: 'Wtyczka wyłączona',
        tag: 'Lokalny (.DLL)',
        badgeStyle: 'bg-blue-500/15 text-blue-400 border-blue-500/25',
        hasCaptcha: false,
        supportsInPlace: true,
      })),
  ], [dynamicOcrEngines, nativePlugins, settings.disabled_plugins, t]);

  const isCurrentInPlaceSupported = useMemo(() => {
    const supported = [
      'windows_ocr',
      'google_free',
      'google_vision_ocr',
      'mirage_ocr',
      'rapid_ocr',
      'pp_ocrv6',
      'pp_doclayout',
    ];
    if (isMultiOcr) {
      return selectedMultiOcrEngines.some((id) => supported.includes(canonicalizeOcrId(id)));
    }
    return supported.includes(canonicalizeOcrId(activeSingleOcrEngine));
  }, [isMultiOcr, selectedMultiOcrEngines, activeSingleOcrEngine]);

  // OCR Engines Availability State (checks actual EXE presence and API credentials)
  const [ocrAvailability, setOcrAvailability] = useState<Record<string, boolean>>(() => {
    const disabledList = settings.disabled_plugins || [];
    const isTessPathValid = Boolean(settings.ocr.tesseract_exe_path?.trim());
    const isC2TPathValid = Boolean(settings.ocr.capture2text_exe_path?.trim());
    const isBaiduKeyValid = Boolean(settings.ocr.baidu_api_key?.trim() && settings.ocr.baidu_secret_key?.trim());
    const isGVisKeyValid = Boolean(settings.ocr.google_vision_creds_path?.trim());

    return {
      windows_ocr: !disabledList.includes('windows_ocr'),
      google_free: !disabledList.includes('google_free') && !disabledList.includes('google_vision_free'),
      rapid_ocr: !disabledList.includes('rapid_ocr'),
      mirage_ocr: !disabledList.includes('mirage_ocr'),
      tesseract: !disabledList.includes('tesseract_ocr') && isTessPathValid,
      capture2text: !disabledList.includes('capture2text_ocr') && isC2TPathValid,
      baidu: !disabledList.includes('baidu_ocr') && isBaiduKeyValid,
      google_vision: !disabledList.includes('google_vision_ocr') && isGVisKeyValid,
    };
  });

  const [hideUnreadyOcr, setHideUnreadyOcr] = useState<boolean>(() => {
    const stored = localStorage.getItem('ocr_hide_unready');
    return stored === null ? true : stored === 'true';
  });

  const toggleHideUnreadyOcr = () => {
    setHideUnreadyOcr((prev) => {
      const next = !prev;
      localStorage.setItem('ocr_hide_unready', String(next));
      return next;
    });
  };

  useEffect(() => {
    api.checkOcrEnginesAvailability()
      .then(setOcrAvailability)
      .catch((err) => {
        console.warn('Backend OCR availability check fallback:', err);
      });
  }, [settings.ocr, settings.disabled_plugins]);

  const isEngineReady = useCallback(
    (id: string): boolean => {
      const disabledList = settings.disabled_plugins || [];
      if (disabledList.includes(id) || disabledList.includes(`${id}_ocr`)) {
        return false;
      }
      // Check credentials & executable paths directly from settings
      if (id === 'baidu' || id === 'baidu_ocr') {
        if (!settings.ocr.baidu_api_key?.trim() || !settings.ocr.baidu_secret_key?.trim()) {
          return false;
        }
      }
      if (id === 'tesseract' || id === 'tesseract_ocr') {
        if (!settings.ocr.tesseract_exe_path?.trim()) {
          return false;
        }
      }
      if (id === 'capture2text' || id === 'capture2text_ocr') {
        if (!settings.ocr.capture2text_exe_path?.trim()) {
          return false;
        }
      }
      if (id === 'google_vision' || id === 'google_vision_ocr') {
        if (!settings.ocr.google_vision_creds_path?.trim()) {
          return false;
        }
      }
      // Check backend file / API presence probe result
      if (ocrAvailability[id] === false || ocrAvailability[`${id}_ocr`] === false) {
        return false;
      }
      return true;
    },
    [settings.disabled_plugins, settings.ocr, ocrAvailability]
  );

  const visibleOcrEngines = useMemo(() => {
    const disabledList = settings.disabled_plugins || [];
    const enabledEngines = ocrEnginesList.filter(
      (engine) => !disabledList.includes(engine.id) && !disabledList.includes(`${engine.id}_ocr`)
    );
    if (!hideUnreadyOcr) return enabledEngines;
    return enabledEngines.filter((engine) => isEngineReady(engine.id));
  }, [ocrEnginesList, hideUnreadyOcr, isEngineReady, settings.disabled_plugins]);

  const availableOcrEngines = useMemo(() => {
    return visibleOcrEngines.map((engine) => ({
      id: engine.id,
      label: engine.label,
      tag: engine.tag,
    }));
  }, [visibleOcrEngines]);

  const hiddenCount = useMemo(() => {
    const disabledList = settings.disabled_plugins || [];
    const enabledTotal = ocrEnginesList.filter(
      (e) => !disabledList.includes(e.id) && !disabledList.includes(`${e.id}_ocr`)
    ).length;
    return enabledTotal - visibleOcrEngines.length;
  }, [ocrEnginesList, visibleOcrEngines, settings.disabled_plugins]);

  // Fallback if currently active single engine is hidden by filter
  useEffect(() => {
    if (hideUnreadyOcr && !isEngineReady(activeSingleOcrEngine)) {
      const firstReady = visibleOcrEngines.find((e) => isEngineReady(e.id));
      if (firstReady && firstReady.id !== activeSingleOcrEngine) {
        setActiveSingleOcrEngine(firstReady.id);
      }
    }
  }, [hideUnreadyOcr, isEngineReady, activeSingleOcrEngine, visibleOcrEngines]);

  // Ensure multi-OCR only contains ready engines when filter is active
  useEffect(() => {
    if (isMultiOcr && hideUnreadyOcr) {
      setSelectedMultiOcrEngines((prev) => {
        const readyOnly = prev.filter((id) => isEngineReady(id));
        if (readyOnly.length === 0) {
          const fallback = visibleOcrEngines[0]?.id || 'windows_ocr';
          return [fallback];
        }
        return readyOnly.length !== prev.length ? readyOnly : prev;
      });
    }
  }, [isMultiOcr, hideUnreadyOcr, isEngineReady, visibleOcrEngines]);

  const nativeTranslatorPlugins = useMemo(
    () => nativePlugins.filter((p) => p.has_translator && !(settings.disabled_plugins || []).includes(p.id)),
    [nativePlugins, settings.disabled_plugins]
  );

  const [hideUnreadyTranslation, setHideUnreadyTranslation] = useState<boolean>(() => {
    const stored = localStorage.getItem('translation_hide_unready');
    return stored === null ? true : stored === 'true';
  });

  const toggleHideUnreadyTranslation = () => {
    setHideUnreadyTranslation((prev) => {
      const next = !prev;
      localStorage.setItem('translation_hide_unready', String(next));
      return next;
    });
  };

  const allTranslationGroups = useMemo<SearchableSelectGroup[]>(
    () =>
      buildTranslationSelectGroups({
        dynamicTranslators,
        nativePlugins: nativeTranslatorPlugins,
        disabledPlugins: settings.disabled_plugins,
        deeplApiKey: settings.translation.deepl_api_key,
        openaiApiKey: settings.translation.openai_api_key || settings.llm?.api_key,
        openaiApiUrl: settings.translation.openai_api_url,
        hideUnready: false,
      }),
    [
      dynamicTranslators,
      nativeTranslatorPlugins,
      settings.disabled_plugins,
      settings.translation.deepl_api_key,
      settings.translation.openai_api_key,
      settings.translation.openai_api_url,
      settings.llm?.api_key,
    ]
  );

  const translationGroups = useMemo<SearchableSelectGroup[]>(
    () =>
      hideUnreadyTranslation
        ? buildTranslationSelectGroups({
            dynamicTranslators,
            nativePlugins: nativeTranslatorPlugins,
            disabledPlugins: settings.disabled_plugins,
            deeplApiKey: settings.translation.deepl_api_key,
            openaiApiKey: settings.translation.openai_api_key || settings.llm?.api_key,
            openaiApiUrl: settings.translation.openai_api_url,
            hideUnready: true,
          })
        : allTranslationGroups,
    [
      hideUnreadyTranslation,
      allTranslationGroups,
      dynamicTranslators,
      nativeTranslatorPlugins,
      settings.disabled_plugins,
      settings.translation.deepl_api_key,
      settings.translation.openai_api_key,
      settings.translation.openai_api_url,
      settings.llm?.api_key,
    ]
  );

  const hiddenTranslationCount = useMemo(() => {
    const totalOptions = allTranslationGroups.reduce((acc, g) => acc + g.options.length, 0);
    const visibleOptions = translationGroups.reduce((acc, g) => acc + g.options.length, 0);
    return Math.max(0, totalOptions - visibleOptions);
  }, [allTranslationGroups, translationGroups]);

  // Fallback if currently active translation provider is unready / hidden
  useEffect(() => {
    if (!hideUnreadyTranslation) return;
    const active = settings.translation.active_provider;
    const isDeeplSelected =
      active === 'DeepL' || active === 'deepl_translator' || active === 'plugin:deepl_translator';
    const isCustomLlmSelected =
      active === 'CustomLLM' ||
      active === 'custom_llm_translator' ||
      active === 'plugin:custom_llm_translator';
    const isDeeplMissingKey = isDeeplSelected && !settings.translation.deepl_api_key?.trim();
    const isLocalLlm = Boolean(
      settings.translation.openai_api_url &&
        (settings.translation.openai_api_url.includes('localhost') ||
          settings.translation.openai_api_url.includes('127.0.0.1') ||
          settings.translation.openai_api_url.includes('11434') ||
          settings.translation.openai_api_url.includes('1234'))
    );
    const isLlmMissingKey =
      isCustomLlmSelected &&
      !isLocalLlm &&
      !(settings.translation.openai_api_key?.trim() || settings.llm?.api_key?.trim());
    const isPluginDisabled = (settings.disabled_plugins || []).some(
      (p) => active === p || active === `plugin:${p}` || active === `dynamic:${p}`
    );

    if (isDeeplMissingKey || isLlmMissingKey || isPluginDisabled) {
      onUpdateSettings({
        ...settings,
        translation: {
          ...settings.translation,
          active_provider: 'GoogleFree',
        },
      });
    }
  }, [
    hideUnreadyTranslation,
    settings,
    settings.translation.active_provider,
    settings.translation.deepl_api_key,
    settings.translation.openai_api_key,
    settings.translation.openai_api_url,
    settings.llm?.api_key,
    settings.disabled_plugins,
    onUpdateSettings,
  ]);

  // Ensure multi-translation only contains ready providers when filter is active
  useEffect(() => {
    if (isMultiEngine && hideUnreadyTranslation) {
      const allAvailableValues = new Set<string>();
      for (const g of translationGroups) {
        for (const opt of g.options) {
          allAvailableValues.add(opt.value);
        }
      }
      setSelectedMultiProviders((prev) => {
        const readyOnly = prev.filter((id) => allAvailableValues.has(id));
        if (readyOnly.length === 0) {
          const fallback = allAvailableValues.has('GoogleFree')
            ? ['GoogleFree']
            : Array.from(allAvailableValues).slice(0, 2);
          return fallback.length > 0 ? fallback : ['GoogleFree'];
        }
        return readyOnly.length !== prev.length ? readyOnly : prev;
      });
    }
  }, [isMultiEngine, hideUnreadyTranslation, translationGroups]);

  useEffect(() => {
    api.getDynamicTranslators().then(setDynamicTranslators).catch(console.error);
    api.getDynamicOcrEngines().then(setDynamicOcrEngines).catch(console.error);
    api.getNativePlugins().then(setNativePlugins).catch(console.error);

    let unlisten: (() => void) | undefined;
    listen('google-captcha-solved', async () => {
      setStatusMessage('Pomyślnie rozwiązano reCAPTCHA! Sesja Google Vision aktywna.');
      onShowToast?.('Pomyślnie rozwiązano reCAPTCHA! Sesja Google Vision aktywna.', 'success');
      logger.info('reCAPTCHA', 'Pomyślnie rozwiązano Google reCAPTCHA. Sesja aktywna.');
      try {
        await api.closeGoogleCaptchaResolver();
      } catch {}
    }).then((un) => {
      unlisten = un;
    });

    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  // Game Mode HUD state
  const [hudCoords, setHudCoords] = useState<{ x: number; y: number; width: number; height: number }>({
    x: 200,
    y: 200,
    width: 450,
    height: 120,
  });
  const [detectedLines, setDetectedLines] = useState<DetectedLine[]>([]);
  const [detectedColorProfile, setDetectedColorProfile] = useState<TextColorProfile | undefined>();

  // Input source mode
  const [inputMode, setInputMode] = useState<'screen' | 'text' | 'clipboard' | 'voice' | 'game_hook'>('screen');

  // Game Text Hooker state
  const [hookStatus, setHookStatus] = useState<HookStatus>({ is_attached: false });
  const [showHookModal, setShowHookModal] = useState(false);
  const [hookableProcesses, setHookableProcesses] = useState<HookProcessInfo[]>([]);
  const [isFetchingProcesses, setIsFetchingProcesses] = useState(false);
  const [antiCheatWarningProc, setAntiCheatWarningProc] = useState<HookProcessInfo | null>(null);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<TextHookEventPayload>('text_hook_received', async (event) => {
      const { text, process_name } = event.payload;
      if (!text) return;
      setOcrText(text);
      setStatusMessage(`🎮 Przechwycono z gry [${process_name}]`);

      if (settings.translation.active_provider !== 'Disabled') {
        try {
          const trans = await api.translateText(
            text,
            settings.translation.source_language,
            settings.translation.target_language,
            settings.translation.active_provider
          );
          setTranslatedText(trans);
          if (settings.translation.game_mode) {
            await api.showGameHud(trans);
          }
        } catch (err) {
          console.error('Błąd automatycznego tłumaczenia tekstu z gry:', err);
        }
      }
    }).then((unsub) => {
      unlisten = unsub;
    });

    api.getTextHookStatus().then(setHookStatus).catch(() => {});

    return () => {
      if (unlisten) unlisten();
    };
  }, [settings.translation]);

  const refreshHookableProcesses = async () => {
    try {
      setIsFetchingProcesses(true);
      const list = await api.getHookableProcesses();
      setHookableProcesses(list);
    } catch (err) {
      console.error('Błąd pobierania procesów:', err);
      setStatusMessage(`Błąd pobierania procesów gier: ${err}`);
    } finally {
      setIsFetchingProcesses(false);
    }
  };

  const handleAttachProcess = async (proc: HookProcessInfo) => {
    try {
      await api.attachTextHook(proc.pid, proc.name);
      const status = await api.getTextHookStatus();
      setHookStatus(status);
      setShowHookModal(false);
      setStatusMessage(`🟢 Podłączono do gry: ${proc.name} (PID: ${proc.pid})`);
    } catch (err) {
      console.error('Błąd podłączania pod proces:', err);
      setStatusMessage(`Błąd podłączania: ${err}`);
    }
  };

  const handleDetachProcess = async () => {
    try {
      await api.detachTextHook();
      setHookStatus({ is_attached: false });
      setStatusMessage('⚪ Odłączono od procesu gry.');
    } catch (err) {
      console.error('Błąd odłączania:', err);
    }
  };

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const isRecordingRef = useRef(isRecording);
  useEffect(() => {
    isRecordingRef.current = isRecording;
  }, [isRecording]);

  const [audioVolume, setAudioVolume] = useState(0);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const isDictationHotKeyTriggered = useRef(false);
  const recorderRef = useRef<AudioRecorder | null>(null);
  const webSpeechStopRef = useRef<(() => void) | null>(null);
  const chromeSpeechUnlistenRef = useRef<(() => void) | null>(null);
  const recordingTimerRef = useRef<number | null>(null);

  const getWebSpeechErrorMessage = (err: string): string => {
    if (err === 'network') {
      return 'Błąd sieci (network): Web Speech API nie działa w aplikacji desktopowej (WebView2 nie posiada kluczy Google). W Ustawieniach przełącz na Groq Whisper (darmowy).';
    }
    if (err === 'not-allowed' || err === 'permission-denied') {
      return 'Brak uprawnień do mikrofonu. Zezwól na dostęp do mikrofonu w Ustawieniach Prywatności Windows.';
    }
    if (err === 'no-speech') {
      return 'Nie wykryto mowy z mikrofonu.';
    }
    if (err === 'audio-capture') {
      return 'Nie wykryto mikrofonu lub urządzenie jest zajęte przez inną aplikację.';
    }
    if (err === 'language-not-supported') {
      return 'Brak obsługi języka w silniku Windows. W Ustawieniach przełącz dostawcę mowy na Groq Whisper (działa od ręki z wykrywaniem auto).';
    }
    return `Błąd rozpoznawania mowy (${err}).`;
  };

  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
      }
      if (recorderRef.current) {
        recorderRef.current.cancel();
      }
      if (webSpeechStopRef.current) {
        webSpeechStopRef.current();
      }
      if (chromeSpeechUnlistenRef.current) {
        chromeSpeechUnlistenRef.current();
        api.stopChromeSpeech().catch(() => {});
      }
    };
  }, []);

  const startVoiceRecording = async (isDictationMode: boolean = false) => {
    isDictationHotKeyTriggered.current = isDictationMode;
    setIsRecording(true);
    setRecordingSeconds(0);
    soundEffects.playRecordStart();

    const initialStatus = isDictationMode
      ? '🎤 Dyktowanie w toku... Mów do mikrofonu (naciśnij skrót ponownie, aby wkleić).'
      : 'Nasłuchiwanie mikrofonu... Mów teraz.';
    setStatusMessage(initialStatus);

    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
    }
    recordingTimerRef.current = window.setInterval(() => {
      setRecordingSeconds((prev) => {
        const next = prev + 1;
        setStatusMessage(
          isDictationMode
            ? `🎤 Dyktowanie do aktywnego okna (${next}s)... Mów teraz`
            : `Dyktowanie z mikrofonu (${next}s)...`
        );
        return next;
      });
    }, 1000);

    const provider = settings.speech?.active_provider || 'ChromeWebSpeech';

    if (provider === 'ChromeWebSpeech') {
      const lang = settings.speech?.language || settings.translation.source_language || 'pl-PL';
      setStatusMessage('Uruchamianie silnika Google Chrome w tle...');

      try {
        const unlisten = await listen<{ type: string; text?: string; error?: string }>(
          'chrome-speech-event',
          async (event) => {
            const payload = event.payload;
            if (payload.type === 'started') {
              setStatusMessage('Google Chrome nasłuchuje (mów do mikrofonu)...');
            } else if (payload.type === 'interim' && payload.text) {
              setStatusMessage(`Google Speech (na żywo): ${payload.text}`);
            } else if (payload.type === 'final' && payload.text) {
              soundEffects.playSuccessChime();
              setOcrText((prev) => (prev ? `${prev} ${payload.text}` : payload.text!));
              if (settings.speech?.auto_translate) {
                await runTranslation(payload.text!);
              }
              if (isDictationHotKeyTriggered.current || settings.speech?.auto_paste_active_window) {
                api.pasteTextToActiveWindow(payload.text!).catch(console.warn);
              }
            } else if (payload.type === 'error') {
              soundEffects.playErrorTone();
              setStatusMessage(`Błąd Google Chrome Speech: ${payload.error || 'Błąd'}`);
              stopVoiceRecording();
            }
          }
        );
        chromeSpeechUnlistenRef.current = unlisten;
        await api.startChromeSpeech(lang);
      } catch (err: unknown) {
        setIsRecording(false);
        setAudioVolume(0);
        soundEffects.playErrorTone();
        if (recordingTimerRef.current) {
          clearInterval(recordingTimerRef.current);
        }
        setStatusMessage(`Błąd uruchamiania Google Chrome: ${err}`);
      }
      return;
    }

    if ((provider === 'WebSpeech' || provider === 'EdgeSpeech') && isWebSpeechSupported()) {
      const isEdge = provider === 'EdgeSpeech' || (provider === 'WebSpeech' && settings.speech?.edge_process_locally);
      const stop = startWebSpeechRecognition(
        settings.speech?.language || settings.translation.source_language || 'pl-PL',
        (interim) => {
          setStatusMessage(`Rozpoznawanie na żywo: ${interim}`);
        },
        async (final) => {
          soundEffects.playSuccessChime();
          setOcrText((prev) => (prev ? `${prev} ${final}` : final));
          if (settings.speech?.auto_translate) {
            await runTranslation(final);
          }
          if (isDictationHotKeyTriggered.current || settings.speech?.auto_paste_active_window) {
            api.pasteTextToActiveWindow(final).catch(console.warn);
          }
        },
        (err) => {
          soundEffects.playErrorTone();
          const friendly = getWebSpeechErrorMessage(err);
          stopVoiceRecording(friendly);
        },
        {
          processLocally: isEdge ? (settings.speech?.edge_process_locally ?? true) : false,
          quality: settings.speech?.edge_quality || 'dictation',
        }
      );
      webSpeechStopRef.current = stop;
      return;
    }

    try {
      const recorder = new AudioRecorder();
      recorderRef.current = recorder;
      await recorder.start(
        (vol) => setAudioVolume(vol),
        settings.speech?.microphone_device_id
      );
    } catch (err: unknown) {
      setIsRecording(false);
      setAudioVolume(0);
      soundEffects.playErrorTone();
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
      }
      setStatusMessage(`Błąd dostępu do mikrofonu: ${err}`);
    }
  };

  const stopVoiceRecording = async (customMessage?: string) => {
    soundEffects.playRecordStop();
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    setIsRecording(false);
    setAudioVolume(0);

    if (chromeSpeechUnlistenRef.current) {
      chromeSpeechUnlistenRef.current();
      chromeSpeechUnlistenRef.current = null;
      api.stopChromeSpeech().catch(() => {});
      setStatusMessage(customMessage || 'Zakończono dyktowanie Google Chrome.');
      return;
    }

    if (webSpeechStopRef.current) {
      webSpeechStopRef.current();
      webSpeechStopRef.current = null;
      setStatusMessage(customMessage || 'Zakończono dyktowanie Web Speech.');
      return;
    }

    if (!recorderRef.current) return;
    const recorder = recorderRef.current;
    recorderRef.current = null;

    try {
      setIsLoading(true);
      setStatusMessage('Przetwarzanie nagrania i transkrypcja AI (Whisper)...');
      const vadOptions = {
        enabled: settings.speech?.vad_enabled ?? true,
        threshold: settings.speech?.vad_threshold ?? 0.015,
      };
      const { base64, durationSec, hasSpeech, rawDurationSec } = await recorder.stop(vadOptions);

      if (!hasSpeech) {
        soundEffects.playErrorTone();
        setStatusMessage(
          `Nie wykryto mowy w nagraniu (${rawDurationSec.toFixed(1)}s ciszy/szumu - VAD odrzucił puste audio).`
        );
        setIsLoading(false);
        isDictationHotKeyTriggered.current = false;
        return;
      }

      const lang = settings.speech?.language || settings.translation.source_language || 'auto';
      const provider = settings.speech?.active_provider || 'GroqWhisper';

      const transcript = await api.transcribeAudio(base64, 'wav', lang, provider);
      const trimmed = transcript.trim();

      if (!trimmed) {
        soundEffects.playErrorTone();
        setStatusMessage('Nie wykryto tekstu mowy w nagraniu.');
        setIsLoading(false);
        isDictationHotKeyTriggered.current = false;
        return;
      }

      soundEffects.playSuccessChime();
      setOcrText((prev) => (prev.trim() ? `${prev.trim()}\n${trimmed}` : trimmed));
      setStatusMessage(`Rozpoznano mowę (${durationSec.toFixed(1)}s): ${trimmed.substring(0, 35)}...`);

      if (settings.speech?.auto_translate) {
        await runTranslation(trimmed);
      }

      // If triggered by dictation hotkey or auto-paste is enabled, paste into the active window!
      const shouldPaste = isDictationHotKeyTriggered.current || settings.speech?.auto_paste_active_window;
      if (shouldPaste) {
        try {
          await api.pasteTextToActiveWindow(trimmed);
          setStatusMessage(`Wklejono tekst pod kursor w aktywnym oknie! (${trimmed.substring(0, 30)}...)`);
        } catch (pasteErr) {
          console.warn('Błąd automatycznego wklejania do aktywnego okna:', pasteErr);
        }
      }
    } catch (err: unknown) {
      soundEffects.playErrorTone();
      setStatusMessage(`Błąd transkrypcji mowy: ${err}`);
    } finally {
      setIsLoading(false);
      isDictationHotKeyTriggered.current = false;
    }
  };

  const toggleVoiceRecording = () => {
    if (isRecording) {
      stopVoiceRecording();
    } else {
      startVoiceRecording(false);
    }
  };

  // Sync ref functions for global listeners
  const startVoiceRecordingRef = useRef(startVoiceRecording);
  const stopVoiceRecordingRef = useRef(stopVoiceRecording);
  useEffect(() => {
    startVoiceRecordingRef.current = startVoiceRecording;
    stopVoiceRecordingRef.current = stopVoiceRecording;
  });

  // Global dictation hotkey listener (Dictate & Paste to active window)
  useEffect(() => {
    let unlistenFn: (() => void) | null = null;
    listen('trigger-dictation-toggle', () => {
      if (isRecordingRef.current) {
        stopVoiceRecordingRef.current();
      } else {
        startVoiceRecordingRef.current(true);
      }
    }).then((unlisten) => {
      unlistenFn = unlisten;
    });

    return () => {
      if (unlistenFn) {
        unlistenFn();
      }
    };
  }, []);

  const handleStart = async () => {
    if (inputMode === 'voice') {
      toggleVoiceRecording();
      return;
    }

    setIsLoading(true);

    try {
      if (inputMode === 'text') {
        setStatusMessage('Tłumaczenie z pola tekstowego...');
        await runTranslation(ocrText);
        setIsLoading(false);
        return;
      }

      if (inputMode === 'clipboard') {
        setStatusMessage('Pobieranie ze schowka...');
        try {
          const clipText = await readTextFromClipboard();
          setOcrText(clipText);
          await runTranslation(clipText);
        } catch {
          setStatusMessage('Nie udało się odczytać schowka');
        }
        setIsLoading(false);
        return;
      }

      const engineParam = isMultiOcr ? undefined : activeSingleOcrEngine;
      const multiEnginesParam = isMultiOcr
        ? selectedMultiOcrEngines.length > 0
          ? selectedMultiOcrEngines
          : ['windows_ocr', 'google_free', 'rapid_ocr']
        : undefined;

      // Screen mode: check if Saved last area
      if (settings.ocr.last_ocr_area_mode === 'saved') {
        setStatusMessage(
          isMultiOcr
            ? `Przechwytywanie zapisanego obszaru (Multi-OCR ${multiEnginesParam?.length} silników)...`
            : 'Przechwytywanie zapisanego obszaru...'
        );
        const t0 = performance.now();
        const res = await api.ocrLastSavedArea(
          settings.translation.source_language,
          engineParam,
          multiEnginesParam
        );
        soundEffects.playShutterSound();
        const ocrMs = Math.round(performance.now() - t0);
        setPerfMetrics((prev) => ({ ...prev, ocrMs }));
        await handleOcrResult(
          res.recognized_text,
          res.image_base64,
          ocrMs,
          res.multi_results,
          res.bounds,
          res.lines,
          res.color_profile
        );
        setIsLoading(false);
        return;
      }

      // Professional multi-monitor native snipping tool (like ShareX)
      setStatusMessage(
        isMultiOcr
          ? `Zaznacz obszar (Multi-OCR ${multiEnginesParam?.length} silników, ESC / PPM anuluje)...`
          : 'Tryb zaznaczania na pełnym ekranie (ESC / PPM anuluje)...'
      );
      const t0 = performance.now();
      const res = await api.startInteractiveSnipping(
        settings.translation.source_language,
        engineParam,
        multiEnginesParam
      );
      if (res) {
        soundEffects.playShutterSound();
        const ocrMs = Math.round(performance.now() - t0);
        setPerfMetrics((prev) => ({ ...prev, ocrMs }));
        await handleOcrResult(
          res.recognized_text,
          res.image_base64,
          ocrMs,
          res.multi_results,
          res.bounds,
          res.lines,
          res.color_profile
        );
      } else {
        setStatusMessage('Anulowano zaznaczanie obszaru');
      }
      setIsLoading(false);
    } catch (err: unknown) {
      setStatusMessage(`Błąd: ${err}`);
      setIsLoading(false);
    }
  };

  const handleStartRef = useRef(handleStart);
  useEffect(() => {
    handleStartRef.current = handleStart;
  });

  useEffect(() => {
    let unlistenFn: (() => void) | null = null;
    listen('trigger-global-capture', () => {
      handleStartRef.current();
    }).then((unlisten) => {
      unlistenFn = unlisten;
    });

    return () => {
      if (unlistenFn) {
        unlistenFn();
      }
    };
  }, []);

  const countWords = (text: string) => {
    const trimmed = text.trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  };

  const handleSwapTexts = () => {
    const prevOcr = ocrText;
    const prevTrans = translatedText;
    setOcrText(prevTrans);
    setTranslatedText(prevOcr);
    swapLanguages();
    setStatusMessage('Zamieniono teksty i parę językową');
  };

  const handleRegionSelected = async (x1: number, y1: number, x2: number, y2: number) => {
    setCaptureModalData(null);
    setIsLoading(true);
    setStatusMessage('Rozpoznawanie tekstu (OCR)...');

    setHudCoords({
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      width: Math.abs(x2 - x1),
      height: Math.abs(y2 - y1),
    });

    const engineParam = isMultiOcr ? undefined : activeSingleOcrEngine;
    const multiEnginesParam = isMultiOcr
      ? selectedMultiOcrEngines.length > 0
        ? selectedMultiOcrEngines
        : ['windows_ocr', 'google_free', 'rapid_ocr']
      : undefined;

    const t0 = performance.now();
    try {
      const res = await api.captureAndOcr(
        x1,
        y1,
        x2,
        y2,
        settings.translation.source_language,
        engineParam,
        multiEnginesParam
      );
      soundEffects.playShutterSound();
      const ocrMs = Math.round(performance.now() - t0);
      setPerfMetrics((prev) => ({ ...prev, ocrMs }));
      await handleOcrResult(
        res.recognized_text,
        res.image_base64,
        ocrMs,
        res.multi_results,
        res.bounds,
        res.lines,
        res.color_profile
      );
    } catch (err: unknown) {
      setStatusMessage(`Błąd OCR: ${err}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleOcrResult = async (
    recognized: string,
    imgBase64?: string,
    ocrMs?: number,
    multiResults?: MultiOcrResult[],
    bounds?: ScreenBounds,
    lines?: DetectedLine[],
    colorProfile?: TextColorProfile
  ) => {
    if (bounds) {
      setHudCoords(bounds);
    }
    if (lines) {
      setDetectedLines(lines);
    }
    if (colorProfile) {
      setDetectedColorProfile(colorProfile);
    }
    if (imgBase64) {
      setLastCapturedImage(imgBase64);
    }
    if (multiResults && multiResults.length > 0) {
      setMultiOcrResults(multiResults);
    }
    setOcrText(recognized);

    if (settings.translation.results_to_clipboard) {
      void copyToClipboard(recognized, 'ocr');
    }

    if (settings.translation.active_provider !== 'Disabled') {
      const ocrInfo =
        isMultiOcr && multiResults?.length
          ? `Multi-OCR (${multiResults.length} silników: ${ocrMs}ms)`
          : `OCR: ${ocrMs ? `${ocrMs}ms` : ''}`;
      setStatusMessage(`${ocrInfo}. Tłumaczenie...`);
      await runTranslation(recognized, bounds, lines, colorProfile);
    } else {
      soundEffects.playSuccessChime();
      setStatusMessage(
        isMultiOcr && multiResults?.length
          ? `Multi-OCR zakończone (${multiResults.length} silników, ${ocrMs}ms)`
          : `OCR zakończony sukcesem ${ocrMs ? `(${ocrMs}ms)` : ''}`
      );
      if (settings.translation.game_mode) {
        api.showGameHud(
          recognized,
          hudCoords.x,
          hudCoords.y,
          hudCoords.width,
          hudCoords.height,
          settings.translation.game_hud_mode || 'inplace',
          lines || detectedLines,
          colorProfile || detectedColorProfile
        ).catch(console.error);
      }
    }
  };

  const handleReRunOcr = async () => {
    if (!lastCapturedImage) {
      await handleStart();
      return;
    }

    setIsLoading(true);
    const t0 = performance.now();

    if (isMultiOcr) {
      try {
        const activeList =
          selectedMultiOcrEngines.length > 0
            ? selectedMultiOcrEngines
            : ['windows_ocr', 'google_free', 'rapid_ocr'];
        setStatusMessage(`Ponowne rozpoznawanie Multi-OCR (${activeList.length} silników)...`);
        const results = await api.ocrImageMulti(
          lastCapturedImage,
          settings.translation.source_language,
          activeList
        );
        const ocrMs = Math.round(performance.now() - t0);
        setMultiOcrResults(results);

        const firstSuccess = results.find((r) => r.success && r.text.trim());
        if (firstSuccess) {
          await handleOcrResult(firstSuccess.text, lastCapturedImage, ocrMs, results);
        } else {
          setPerfMetrics((prev) => ({ ...prev, ocrMs }));
          setStatusMessage(`Multi-OCR zakończone bez wykrytego tekstu (${ocrMs}ms)`);
        }
      } catch (err: unknown) {
        setStatusMessage(`Błąd ponownego Multi-OCR: ${err}`);
      } finally {
        setIsLoading(false);
      }
      return;
    }

    try {
      setStatusMessage(`Ponowne rozpoznawanie (${getOcrDisplayName(activeSingleOcrEngine)})...`);
      const recognized = await api.ocrImageBase64(
        lastCapturedImage,
        settings.translation.source_language,
        activeSingleOcrEngine
      );
      const ocrMs = Math.round(performance.now() - t0);
      setPerfMetrics((prev) => ({ ...prev, ocrMs }));
      await handleOcrResult(recognized, lastCapturedImage, ocrMs);
    } catch (err: unknown) {
      setStatusMessage(`Błąd ponownego OCR: ${err}`);
    } finally {
      setIsLoading(false);
    }
  };

  const dispatchGameHudUpdate = async (
    translatedText: string,
    coords: ScreenBounds,
    linesToUse?: DetectedLine[],
    colorProfileToUse?: TextColorProfile
  ) => {
    if (!settings.translation.game_mode) return;

    const transLines = translatedText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let enrichedLines = linesToUse;
    if (linesToUse && linesToUse.length > 1) {
      if (transLines.length === linesToUse.length) {
        // Direct 1:1 mapping from the already translated text - 0 extra network calls!
        enrichedLines = linesToUse.map((l, idx) => ({
          ...l,
          translated_text: transLines[idx] || l.text,
        }));
      } else {
        try {
          enrichedLines = await Promise.all(
            linesToUse.map(async (l, idx) => {
              const trimmed = l.text.trim();
              if (!trimmed) return l;
              try {
                const lTrans = await translateLineSmart(
                  trimmed,
                  settings.translation.source_language,
                  settings.translation.target_language,
                  api.translateText
                );
                return { ...l, translated_text: lTrans.trim() || transLines[idx] || l.text };
              } catch {
                return { ...l, translated_text: transLines[idx] || l.text };
              }
            })
          );
        } catch {
          enrichedLines = linesToUse;
        }
      }
    } else if (linesToUse && linesToUse.length === 1) {
      enrichedLines = [{ ...linesToUse[0], translated_text: translatedText }];
    }

    api.showGameHud(
      translatedText,
      coords.x,
      coords.y,
      coords.width,
      coords.height,
      settings.translation.game_hud_mode || 'inplace',
      enrichedLines,
      colorProfileToUse
    ).catch(console.error);
  };

  const finalizeTranslationResult = async ({
    translatedText: textToUse,
    sourceText,
    providerLabel,
    transMs,
    statusDetail,
    coords,
    linesToUse,
    colorProfileToUse,
  }: {
    translatedText: string;
    sourceText: string;
    providerLabel: string;
    transMs: number;
    statusDetail: string;
    coords: ScreenBounds;
    linesToUse?: DetectedLine[];
    colorProfileToUse?: TextColorProfile;
  }) => {
    setTranslatedText(textToUse);

    if (settings.translation.results_to_clipboard) {
      void copyToClipboard(textToUse, 'trans');
    }

    await dispatchGameHudUpdate(textToUse, coords, linesToUse, colorProfileToUse);

    setPerfMetrics((prev) => {
      const next = { ...prev, transMs };
      const ocrPart = next.ocrMs ? `OCR: ${next.ocrMs}ms • ` : '';
      setStatusMessage(`Gotowe (${ocrPart}${statusDetail}: ${transMs}ms)`);
      return next;
    });

    soundEffects.playSuccessChime();

    onAddHistory({
      type: 'ocr',
      source_text: sourceText,
      translated_text: textToUse,
      provider: providerLabel,
      source_lang: settings.translation.source_language,
      target_lang: settings.translation.target_language,
    });
  };

  async function runTranslation(
    text: string,
    overrideBounds?: ScreenBounds,
    overrideLines?: DetectedLine[],
    overrideColorProfile?: TextColorProfile
  ) {
    if (!text || !text.trim()) {
      setStatusMessage('Brak tekstu do przetłumaczenia');
      return;
    }

    const coords = overrideBounds || hudCoords;
    const linesToUse = overrideLines || detectedLines;
    const colorProfileToUse = overrideColorProfile || detectedColorProfile;
    setIsLoading(true);
    const t0 = performance.now();

    try {
      if (isMultiEngine) {
        const activeList = selectedMultiProviders.length > 0 ? selectedMultiProviders : ['GoogleFree'];
        setStatusMessage(`Tłumaczenie równoległe (${activeList.length} silników)...`);
        const results = await api.translateTextMulti(
          text,
          settings.translation.source_language,
          settings.translation.target_language,
          activeList
        );
        const transMs = Math.round(performance.now() - t0);
        setMultiResults(results);

        const firstSuccess = results.find((r) => r.success && r.text.trim());
        const resultText = firstSuccess ? firstSuccess.text : 'Multi-Engine';
        const providerLabel = `Multi (${results.map((r) => r.provider).join(', ')})`;

        await finalizeTranslationResult({
          translatedText: resultText,
          sourceText: text,
          providerLabel,
          transMs,
          statusDetail: `Multi-Engine ${results.length}`,
          coords,
          linesToUse,
          colorProfileToUse,
        });
      } else {
        const trans = await api.translateText(
          text,
          settings.translation.source_language,
          settings.translation.target_language
        );
        const transMs = Math.round(performance.now() - t0);

        await finalizeTranslationResult({
          translatedText: trans,
          sourceText: text,
          providerLabel: `${settings.translation.active_provider}`,
          transMs,
          statusDetail: 'Tłumaczenie',
          coords,
          linesToUse,
          colorProfileToUse,
        });
      }
    } catch (err: unknown) {
      soundEffects.playErrorTone();
      setStatusMessage(`Błąd tłumaczenia: ${err}`);
    } finally {
      setIsLoading(false);
    }
  }

  // Listen for background clipboard capture events
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<ClipboardCapturedPayload>('clipboard-text-captured', (event) => {
      const { text, autoTranslate } = event.payload;
      if (text && text.trim()) {
        setOcrText(text);
        if (autoTranslate) {
          runTranslation(text);
        } else {
          setStatusMessage(`Przechwycono ze schowka (${text.length} zn.)`);
        }
      }
    }).then((un) => {
      unlisten = un;
    });

    return () => {
      if (unlisten) unlisten();
    };
  }, [runTranslation]);

  const swapLanguages = () => {
    const from = settings.translation.source_language;
    const to = settings.translation.target_language;
    onUpdateSettings({
      ...settings,
      translation: {
        ...settings.translation,
        source_language: to,
        target_language: from === 'auto' ? 'en' : from,
      },
    });
  };

  return (
    <div className="flex flex-col h-full overflow-y-auto p-3 gap-2.5">
      {/* Interactive Selection Canvas Modal */}
      {captureModalData && (
        <ScreenSelectorModal
          captureData={captureModalData}
          onSelect={handleRegionSelected}
          onCancel={() => setCaptureModalData(null)}
        />
      )}

      {/* Top 3 Cards in High-Density Studio Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 items-stretch">
        {/* Card 1: OCR Engines */}
        <div className="dense-card flex flex-col h-full min-w-0">
          <div className="dense-card-header">
            <div className="dense-card-title">
              <Layers size={15} color="var(--accent)" />
              <div className="flex items-center gap-1.5">
                <h3>Silniki OCR</h3>
                <span className="text-[10px] text-[var(--fg-dim)] hidden sm:inline" title="Wybór w tym miejscu natychmiast steruje operacjami OCR, skrótami klawiszowymi i nakładką HUD">
                  (Główny silnik aplikacji)
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Filter Button: Only Configured / All */}
              <button
                type="button"
                onClick={toggleHideUnreadyOcr}
                className={`px-1.5 py-0.5 rounded text-[11px] font-medium border flex items-center gap-1 transition-all cursor-pointer ${
                  hideUnreadyOcr
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35 shadow-xs'
                    : 'bg-[var(--bg)] text-[var(--fg-dim)] border-[var(--border)] hover:text-[var(--fg)] hover:border-[var(--border-strong)]'
                }`}
                title={
                  hideUnreadyOcr
                    ? `Ukryto ${hiddenCount} nieskonfigurowanych silników. Kliknij, aby pokazać wszystkie.`
                    : 'Ukryj silniki OCR wymagające konfiguracji (brak pliku exe lub klucza API)'
                }
              >
                {hideUnreadyOcr ? <EyeOff size={11} /> : <Eye size={11} />}
                <span>{hideUnreadyOcr ? 'Gotowe' : 'Wszystkie'}</span>
                {hideUnreadyOcr && hiddenCount > 0 && (
                  <span className="px-1 py-0 rounded-full bg-emerald-500/25 text-emerald-300 text-[9px] font-bold">
                    -{hiddenCount}
                  </span>
                )}
              </button>

              {/* Segmented Mode Switch: Single vs Multi-Engine */}
              <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[11px]">
                <button
                  type="button"
                  onClick={() => handleToggleMultiOcr(false)}
                  className={`px-2 py-0.5 rounded transition-all flex items-center gap-1 font-medium ${
                    !isMultiOcr
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                  title={t('tooltips.singleOcrMode')}
                >
                  <span>Single</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleMultiOcr(true)}
                  className={`px-2 py-0.5 rounded transition-all flex items-center gap-1 font-medium ${
                    isMultiOcr
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                  title={t('tooltips.multiOcrMode')}
                >
                  <span>Multi</span>
                  {isMultiOcr && (
                    <span className="px-1 py-0 rounded-full bg-white/20 text-[9px]">
                      {selectedMultiOcrEngines.length}
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="dense-card-body flex-1 flex flex-col gap-1.5 min-w-0">
            {/* OCR Engines 2-Column Grid */}
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              {visibleOcrEngines.map((engine) => {
                const isSelected = isMultiOcr
                  ? selectedMultiOcrEngines.includes(engine.id)
                  : activeSingleOcrEngine === engine.id;
                const isReady = isEngineReady(engine.id);

                return (
                  <div
                    key={engine.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (isMultiOcr) {
                        toggleMultiOcrEngine(engine.id);
                      } else {
                        setActiveSingleOcrEngine(engine.id);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        if (isMultiOcr) {
                          toggleMultiOcrEngine(engine.id);
                        } else {
                          setActiveSingleOcrEngine(engine.id);
                        }
                      }
                    }}
                    title={`${engine.label} (${engine.tag}) • ${isReady ? t('ocr.engineReady') : t('ocr.engineNeedsConfig', { reason: engine.unreadyReason })}\n${engine.desc}\n${t('ocr.presentation')}: ${engine.supportsInPlace ? t('ocr.presentationInPlaceOrBubble') : t('ocr.presentationBubbleOnly')}`}
                    className={`group relative flex items-center gap-2 px-2 py-1.5 rounded-lg border transition-all cursor-pointer select-none text-left ${
                      isSelected
                        ? 'bg-[var(--accent)]/10 border-[var(--accent)] shadow-xs ring-1 ring-[var(--accent)]/40'
                        : isReady
                        ? 'bg-[var(--control-bg)]/40 border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-hover)]/70'
                        : 'bg-[var(--control-bg)]/20 border-dashed border-[var(--border)]/70 opacity-75 hover:opacity-100 hover:border-amber-500/40'
                    }`}
                  >
                    {/* Compact Brand Icon Container */}
                    <div className="w-6 h-6 rounded flex items-center justify-center shrink-0 bg-[var(--bg)] border border-[var(--border)]/60 shadow-xs">
                      <EngineIcon id={engine.id} size={13} />
                    </div>

                    {/* Engine Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1 leading-tight">
                        <span className="font-semibold text-[11.5px] text-[var(--fg-heading)] truncate">
                          {engine.label}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {engine.supportsInPlace ? (
                            <span
                              className="text-[7.5px] font-mono px-1 py-0.2 rounded border bg-purple-500/15 text-purple-300 border-purple-500/30 flex items-center gap-0.5 leading-none shrink-0"
                              title={t('tooltips.inPlaceOcrView')}
                            >
                              <Gamepad2 size={7.5} /> In-Place
                            </span>
                          ) : (
                            <span
                              className="text-[7.5px] font-mono px-1 py-0.2 rounded border bg-zinc-500/15 text-zinc-400 border-zinc-500/20 flex items-center gap-0.5 leading-none shrink-0"
                              title={t('tooltips.floatingHudBubble')}
                            >
                              <MessageSquare size={7.5} /> Dymek
                            </span>
                          )}
                          {engine.hasCaptcha && (
                            <button
                              type="button"
                              onClick={async (e) => {
                                e.stopPropagation();
                                try {
                                  logger.info('reCAPTCHA', 'Otwieranie okna mini-resolvera Google reCAPTCHA...');
                                  await api.openGoogleCaptchaResolver('online');
                                  setStatusMessage('Otwarto lekki Mini-Resolver reCAPTCHA.');
                                  onShowToast?.('Otwarto lekki Mini-Resolver reCAPTCHA. Rozwiąż captcha w oknie.', 'info');
                                } catch (err: unknown) {
                                  const msg = err instanceof Error ? err.message : String(err);
                                  logger.error('reCAPTCHA', `Błąd otwierania resolvera reCAPTCHA: ${msg}`, err);
                                  setStatusMessage(`Błąd reCAPTCHA: ${msg}`);
                                  onShowToast?.(`Błąd resolvera reCAPTCHA: ${msg}`, 'error', err);
                                }
                              }}
                              className="p-0.5 rounded text-[var(--fg-dim)] hover:text-[var(--accent)]"
                              title="Rozwiąż reCAPTCHA w osobnym oknie"
                            >
                              <ShieldCheck size={11} color="var(--accent)" />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5 leading-none">
                        {isReady ? (
                          <span className={`text-[8.5px] font-mono px-1 py-0.2 rounded border leading-none ${engine.badgeStyle}`}>
                            {engine.tag}
                          </span>
                        ) : (
                          <span
                            className="text-[8.5px] font-mono px-1 py-0.2 rounded border bg-amber-500/15 text-amber-400 border-amber-500/25 flex items-center gap-0.5 leading-none"
                            title={engine.unreadyReason}
                          >
                            <AlertCircle size={8} /> {t('ocr.missingBadge')}
                          </span>
                        )}
                        <span
                          className={`text-[9.5px] truncate ${
                            isReady ? 'text-[var(--fg-dim)] opacity-80' : 'text-amber-400/80 font-medium'
                          }`}
                        >
                          {!isReady ? engine.unreadyReason : engine.desc}
                        </span>
                      </div>
                    </div>

                    {/* Custom Selection Indicator */}
                    <div className="shrink-0 pl-0.5">
                      {isMultiOcr ? (
                        <div
                          className={`w-3.5 h-3.5 rounded border flex items-center justify-center transition-all ${
                            isSelected
                              ? 'bg-[var(--accent)] border-[var(--accent)] text-white shadow-xs'
                              : 'border-[var(--border-strong)] bg-transparent opacity-40 group-hover:opacity-70'
                          }`}
                        >
                          {isSelected && <Check size={10} strokeWidth={3} />}
                        </div>
                      ) : (
                        <div
                          className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center transition-all ${
                            isSelected
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-white shadow-xs'
                              : 'border-[var(--border-strong)] bg-transparent opacity-40 group-hover:opacity-70'
                          }`}
                        >
                          {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Card 1 Footer */}
          <div className="dense-card-footer">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg)] shrink-0">
              <Crop size={13} color="var(--accent)" />
              <span>Obszar ROI:</span>
            </div>
            <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[10.5px]">
              {(
                [
                  { mode: 'off', label: 'Zaznacz', title: 'Zaznacz celownikiem nowy obszar za każdym razem' },
                  { mode: 'on', label: 'Zapisz nowy', title: 'Zaznacz celownikiem i zapamiętaj jako domyślny obszar' },
                  { mode: 'saved', label: 'Użyj zapisany', title: 'Błyskawiczny OCR z ostatnio zapisanego obszaru ekranu' },
                ] as const
              ).map((item) => (
                <button
                  key={item.mode}
                  type="button"
                  title={item.title}
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      ocr: { ...settings.ocr, last_ocr_area_mode: item.mode },
                    })
                  }
                  className={`px-2 py-0.5 rounded text-[10.5px] transition-all font-medium ${
                    settings.ocr.last_ocr_area_mode === item.mode
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Card 2: Input Mode & HUD Presentation */}
        <div className="dense-card flex flex-col h-full min-w-0">
          <div className="dense-card-header">
            <div className="dense-card-title">
              <Monitor size={15} color="var(--accent)" />
              <h3>Źródło i Prezentacja</h3>
            </div>
            <span className="pill calm text-[10px] flex items-center gap-1 font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              <span>
                {inputMode === 'screen'
                  ? 'Ekran (ROI)'
                  : inputMode === 'text'
                  ? 'Pole tekstu'
                  : inputMode === 'clipboard'
                  ? 'Schowek'
                  : inputMode === 'game_hook'
                  ? (hookStatus.is_attached ? `Gra: ${hookStatus.process_name || 'Połączono'}` : 'Gra (Hook)')
                  : 'Głos / STT'}
              </span>
            </span>
          </div>

          <div className="dense-card-body flex-1 flex flex-col gap-1.5 min-w-0">
            {/* Input Mode Grid */}
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              {[
                {
                  id: 'screen' as const,
                  label: 'Ekran (ROI)',
                  desc: 'Zrzut celownikiem',
                  icon: <Monitor size={13} />,
                  title: 'Ekran (ROI)\nZaznacz myszą obszar na ekranie lub użyj zapisanego profilu współrzędnych.',
                },
                {
                  id: 'game_hook' as const,
                  label: 'Gra / Text Hooker',
                  desc: hookStatus.is_attached
                    ? (hookStatus.process_name || 'Podłączono')
                    : 'Zamiast OCR',
                  icon: <Gamepad2 size={13} color={hookStatus.is_attached ? '#10b981' : undefined} />,
                  title: hookStatus.is_attached
                    ? `Gra / Text Hooker (Połączono)\nPodłączono do procesu: ${hookStatus.process_name || `PID ${hookStatus.pid}`}`
                    : 'Gra / Text Hooker\nPrzechwytywanie tekstu bezpośrednio z silnika gry przez wstrzyknięcie DLL / Named Pipe (bez potrzeby OCR).',
                },
                {
                  id: 'clipboard' as const,
                  label: 'Schowek',
                  desc: 'Ze schowka Windows',
                  icon: <Clipboard size={13} />,
                  title: 'Schowek Windows\nAutomatyczne pobranie tekstu lub obrazu ze schowka systemowego i natychmiastowe przetłumaczenie.',
                },
                {
                  id: 'voice' as const,
                  label: 'Głos / Mikrofon',
                  desc: isRecording ? `Nagrywa: ${recordingSeconds}s` : 'Speech-to-Text',
                  icon: <Mic size={13} color={isRecording ? '#ef4444' : undefined} />,
                  title: 'Głos / Mikrofon (Speech-to-Text)\nMów do mikrofonu – zamiana mowy na tekst przez silnik Whisper AI oraz tłumaczenie na żywo.',
                },
                {
                  id: 'text' as const,
                  label: 'Pole tekstu',
                  desc: 'Wpisz lub wklej',
                  icon: <Radio size={13} />,
                  title: 'Pole tekstu\nRęczne wpisywanie lub wklejanie tekstu bezpośrednio do tłumaczenia (bez robienia zrzutu ekranu).',
                },
              ].map((mode) => {
                const isSelected = inputMode === mode.id;
                const isVoiceActive = mode.id === 'voice' && isRecording;

                return (
                  <div
                    key={mode.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setInputMode(mode.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setInputMode(mode.id);
                      }
                    }}
                    title={mode.title}
                    className={`group relative flex items-center gap-2 p-1.5 min-h-[44px] rounded-lg border transition-all cursor-pointer select-none text-left ${
                      mode.id === 'text' ? 'col-span-2' : ''
                    } ${
                      isVoiceActive
                        ? 'bg-red-500/15 border-red-500/60 ring-1 ring-red-500/40'
                        : isSelected
                        ? 'bg-[var(--accent)]/10 border-[var(--accent)] shadow-xs ring-1 ring-[var(--accent)]/40'
                        : 'bg-[var(--control-bg)]/40 border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-hover)]/70'
                    }`}
                  >
                    <div
                      className={`w-6 h-6 rounded flex items-center justify-center shrink-0 border shadow-xs transition-colors ${
                        isVoiceActive
                          ? 'bg-red-500 border-red-400 text-white animate-pulse'
                          : isSelected
                          ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                          : 'bg-[var(--bg)] border-[var(--border)]/60 text-[var(--accent)]'
                      }`}
                    >
                      {mode.icon}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1 leading-tight">
                        <span className="font-semibold text-[11.5px] text-[var(--fg-heading)] truncate">
                          {mode.label}
                        </span>
                        {isVoiceActive && <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping shrink-0" />}
                      </div>
                      <span
                        className={`text-[9.5px] block truncate mt-0.5 ${
                          isVoiceActive ? 'text-red-400 font-mono font-medium' : 'text-[var(--fg-dim)] opacity-80'
                        }`}
                      >
                        {mode.desc}
                      </span>
                    </div>

                    <div className="shrink-0 pl-0.5">
                      <div
                        className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center transition-all ${
                          isSelected
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white shadow-xs'
                            : 'border-[var(--border-strong)] bg-transparent opacity-40 group-hover:opacity-70'
                        }`}
                      >
                        {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Card 2 Footer */}
          <div className="dense-card-footer">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg-dim)] shrink-0">
              <Sliders size={12} color="var(--accent)" />
              <span>Opcje wyjścia:</span>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Schowek toggle */}
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    translation: {
                      ...settings.translation,
                      results_to_clipboard: !settings.translation.results_to_clipboard,
                    },
                  })
                }
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[10.5px] font-medium transition-all cursor-pointer ${
                  settings.translation.results_to_clipboard
                    ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--fg-heading)] shadow-2xs'
                    : 'bg-[var(--bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
                title={t('tooltips.autoCopyTranslation')}
              >
                <Clipboard size={11} className={settings.translation.results_to_clipboard ? 'text-[var(--accent)]' : 'opacity-60'} />
                <span>Schowek</span>
                <span
                  className={`w-1.5 h-1.5 rounded-full transition-colors ${
                    settings.translation.results_to_clipboard ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
                  }`}
                />
              </button>

              {/* Game HUD toggle */}
              <div
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[10.5px] font-medium transition-all ${
                  settings.translation.game_mode
                    ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--fg-heading)] shadow-2xs'
                    : 'bg-[var(--bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
                title={t('tooltips.floatingHudOcrView')}
              >
                <button
                  type="button"
                  onClick={() => {
                    const nextState = !settings.translation.game_mode;
                    if (!nextState) {
                      api.hideGameHud().catch(() => {});
                    }
                    onUpdateSettings({
                      ...settings,
                      translation: {
                        ...settings.translation,
                        game_mode: nextState,
                      },
                    });
                  }}
                  className="flex items-center gap-1.5 cursor-pointer"
                >
                  <Gamepad2 size={11} className={settings.translation.game_mode ? 'text-[var(--accent)]' : 'opacity-60'} />
                  <span>Game HUD</span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full transition-colors ${
                      settings.translation.game_mode ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
                    }`}
                  />
                </button>

                {settings.translation.game_mode && (
                  <div className="inline-flex p-0.2 rounded bg-[var(--panel)] border border-[var(--border)] text-[9px] ml-0.5">
                    <button
                      type="button"
                      title={t('tooltips.inPlaceOcrRequires')}
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateSettings({
                          ...settings,
                          translation: {
                            ...settings.translation,
                            game_hud_mode: 'inplace',
                          },
                        });
                      }}
                      className={`px-1.5 py-0.2 rounded font-medium transition flex items-center gap-1 ${
                        (settings.translation.game_hud_mode || 'inplace') === 'inplace'
                          ? 'bg-[var(--accent)] text-white shadow-2xs'
                          : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                      }`}
                    >
                      <Gamepad2 size={9} />
                      <span>Wklej</span>
                    </button>
                    <button
                      type="button"
                      title={t('tooltips.floatingHudBubble')}
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateSettings({
                          ...settings,
                          translation: {
                            ...settings.translation,
                            game_hud_mode: 'floating',
                          },
                        });
                      }}
                      className={`px-1.5 py-0.2 rounded font-medium transition flex items-center gap-1 ${
                        settings.translation.game_hud_mode === 'floating'
                          ? 'bg-[var(--accent)] text-white shadow-2xs'
                          : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                      }`}
                    >
                      <MessageSquare size={9} />
                      <span>Dymek</span>
                    </button>
                  </div>
                )}

                {/* Warning / indicator if In-Place mode selected but active OCR engine does not support it */}
                {settings.translation.game_mode && (settings.translation.game_hud_mode || 'inplace') === 'inplace' && !isCurrentInPlaceSupported && (
                  <span
                    className="inline-flex items-center gap-0.5 text-[8.5px] text-amber-300 bg-amber-500/10 border border-amber-500/25 px-1.5 py-0.2 rounded cursor-help font-mono"
                    title={t('tooltips.ocrNoCoordsWarning')}
                  >
                    <AlertTriangle size={8.5} className="text-amber-400 shrink-0" />
                    <span>Dymek (brak koord.)</span>
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Card 3: Translation Provider & Language Selection */}
        {(() => {
          const transMeta = getTranslatorMeta(settings.translation.active_provider);

          return (
            <div className="dense-card flex flex-col h-full min-w-0">
              <div className="dense-card-header">
                <div className="dense-card-title">
                  <Sparkles size={15} color="var(--accent)" />
                  <div className="flex items-center gap-1.5">
                    <h3>Dostawca & Języki</h3>
                    <span className="text-[10px] text-[var(--fg-dim)] hidden sm:inline" title="Wybór w tym miejscu natychmiast steruje tłumaczeniami w aplikacji, skrótami i nakładką HUD">
                      (Główny tłumacz)
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {/* Filter Button: Only Configured / All */}
                  <button
                    type="button"
                    onClick={toggleHideUnreadyTranslation}
                    className={`px-1.5 py-0.5 rounded text-[11px] font-medium border flex items-center gap-1 transition-all cursor-pointer ${
                      hideUnreadyTranslation
                        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35 shadow-xs'
                        : 'bg-[var(--bg)] text-[var(--fg-dim)] border-[var(--border)] hover:text-[var(--fg)] hover:border-[var(--border-strong)]'
                    }`}
                    title={
                      hideUnreadyTranslation
                        ? `Ukryto ${hiddenTranslationCount} nieskonfigurowanych silników tłumaczeń. Kliknij, aby pokazać wszystkie.`
                        : 'Ukryj silniki tłumaczeń wymagające konfiguracji (brak klucza API)'
                    }
                  >
                    {hideUnreadyTranslation ? <EyeOff size={11} /> : <Eye size={11} />}
                    <span>{hideUnreadyTranslation ? 'Gotowe' : 'Wszystkie'}</span>
                    {hideUnreadyTranslation && hiddenTranslationCount > 0 && (
                      <span className="px-1 py-0 rounded-full bg-emerald-500/25 text-emerald-300 text-[9px] font-bold">
                        -{hiddenTranslationCount}
                      </span>
                    )}
                  </button>

                  {/* Segmented Mode Switch: Single vs Multi-Engine */}
                  <div className="inline-flex p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[11px]">
                    <button
                      type="button"
                      onClick={() => setIsMultiEngine(false)}
                      className={`px-2 py-0.5 rounded transition-all flex items-center gap-1 font-medium ${
                        !isMultiEngine
                          ? 'bg-[var(--accent)] text-white shadow-xs'
                          : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                      }`}
                      title="Tryb pojedynczego tłumacza"
                    >
                      <span>Single</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsMultiEngine(true)}
                      className={`px-2 py-0.5 rounded transition-all flex items-center gap-1 font-medium ${
                        isMultiEngine
                          ? 'bg-[var(--accent)] text-white shadow-xs'
                          : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                      }`}
                      title="Tryb Multi-Engine (równoległe tłumaczenie wieloma silnikami)"
                    >
                      <span>Multi</span>
                      {isMultiEngine && (
                        <span className="px-1 py-0 rounded-full bg-white/20 text-[9px]">
                          {selectedMultiProviders.length}
                        </span>
                      )}
                    </button>
                  </div>

                  <span className="pill calm text-[10px] flex items-center gap-1 font-medium" title={transMeta.description}>
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    <span>{transMeta.badgeLabel}</span>
                  </span>
                </div>
              </div>

              <div className="dense-card-body flex-1 flex flex-col gap-1.5 min-w-0">
                <div className="flex flex-col gap-2 min-w-0">
                  <div className="flex flex-col min-w-0">
                    <SearchableSelect
                      id="ocr-translation-provider"
                      value={settings.translation.active_provider}
                      onChange={(val) =>
                        onUpdateSettings({
                          ...settings,
                          translation: {
                            ...settings.translation,
                            active_provider: val,
                          },
                        })
                      }
                      isMulti={isMultiEngine}
                      selectedValues={selectedMultiProviders}
                      onMultiChange={(vals) => setSelectedMultiProviders(vals)}
                      groups={translationGroups}
                      placeholder={isMultiEngine ? 'Wybierz silniki do równoległego tłumaczenia...' : 'Wybierz silnik tłumaczenia...'}
                      searchPlaceholder="Szukaj tłumacza (Google, DeepL, Grok, LLM)..."
                      variant="card-tile"
                    />

                    {/* Multi-Engine Selected Quick Pills */}
                    {isMultiEngine && selectedMultiProviders.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 mt-1.5">
                        <span className="text-[10px] text-[var(--fg-dim)] font-medium mr-0.5">Aktywne:</span>
                        {selectedMultiProviders.map((pid) => {
                          const allOpts = translationGroups.flatMap((g) => g.options);
                          const opt = allOpts.find((o) => o.value === pid);
                          const name = opt?.label || pid.replace(/^dynamic:/, '');
                          return (
                            <span
                              key={pid}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--accent)]/15 border border-[var(--accent)]/30 text-[10.5px] font-medium text-[var(--fg-heading)]"
                            >
                              <EngineIcon id={opt?.iconId || pid} size={11} />
                              <span className="truncate max-w-[120px]">{name}</span>
                              {selectedMultiProviders.length > 1 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedMultiProviders((prev) => prev.filter((p) => p !== pid));
                                  }}
                                  className="text-[var(--fg-dim)] hover:text-red-400 cursor-pointer ml-0.5 text-xs leading-none font-bold"
                                  title="Usuń z puli tłumaczeń"
                                >
                                  ×
                                </button>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Language Pair Selectors */}
                  <div className="flex flex-col gap-1 w-full min-w-0">
                    <div className="flex items-center justify-between gap-1.5 text-xs">
                      <label htmlFor="ocr-source-lang" className="flex-1 min-w-0 form-label text-[10.5px] font-medium text-[var(--fg-dim)] truncate cursor-pointer mb-0">
                        Z języka (Źródłowy):
                      </label>
                      <span className="w-8 shrink-0" aria-hidden="true" />
                      <label htmlFor="ocr-target-lang" className="flex-1 min-w-0 form-label text-[10.5px] font-medium text-[var(--fg-dim)] truncate cursor-pointer mb-0">
                        Na język (Docelowy):
                      </label>
                    </div>

                    <div className="flex items-center gap-1.5 w-full min-w-0">
                      <div className="flex-1 min-w-0">
                        <LanguageSelect
                          id="ocr-source-lang"
                          includeAuto={true}
                          value={settings.translation.source_language}
                          onChange={(code) =>
                            onUpdateSettings({
                              ...settings,
                              translation: {
                                ...settings.translation,
                                source_language: code,
                              },
                            })
                          }
                          className="w-full"
                          selectClassName="!h-[36px]"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={swapLanguages}
                        className="w-8 h-[36px] rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/40 hover:bg-[var(--accent)]/15 hover:border-[var(--accent)] text-[var(--fg-dim)] hover:text-[var(--accent)] flex items-center justify-center transition-all cursor-pointer shrink-0 shadow-xs active:scale-95"
                        title={t('tooltips.swapLanguages')}
                      >
                        <ArrowRightLeft size={13} />
                      </button>

                      <div className="flex-1 min-w-0">
                        <LanguageSelect
                          id="ocr-target-lang"
                          includeAuto={false}
                          value={settings.translation.target_language}
                          onChange={(code) =>
                            onUpdateSettings({
                              ...settings,
                              translation: {
                                ...settings.translation,
                                target_language: code,
                              },
                            })
                          }
                          className="w-full"
                          selectClassName="!h-[36px]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Quick Language Presets */}
                  <div className="flex items-center gap-1 flex-wrap min-w-0 pt-0.5">
                    <span className="text-[10px] text-[var(--fg-dim)] font-medium shrink-0 flex items-center gap-1">
                      <Sparkles size={10} className="text-[var(--accent)]" />
                      Presety:
                    </span>
                    {languagePresets.map((preset) => {
                      const isActive =
                        settings.translation.source_language === preset.from &&
                        settings.translation.target_language === preset.to;

                      return (
                        <button
                          key={preset.id || `${preset.from}-${preset.to}-${preset.label}`}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({
                              ...settings,
                              translation: {
                                ...settings.translation,
                                source_language: preset.from,
                                target_language: preset.to,
                              },
                            })
                          }
                          title={`${preset.from.toUpperCase()} ➔ ${preset.to.toUpperCase()}`}
                          className={`px-2 py-0.5 rounded text-[10.5px] font-medium border transition-all cursor-pointer ${
                            isActive
                              ? 'bg-[var(--accent)] text-white border-[var(--accent)] shadow-xs'
                              : 'bg-[var(--control-bg)]/40 border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg-heading)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-hover)]/70'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => setShowPresetModal(true)}
                      className="px-1.5 py-0.5 rounded text-[10px] font-medium border border-dashed border-[var(--border)] hover:border-[var(--accent)] bg-[var(--control-bg)]/20 hover:bg-[var(--accent)]/10 text-[var(--fg-dim)] hover:text-[var(--accent)] flex items-center gap-1 transition-all cursor-pointer"
                      title={t('tooltips.managePresets')}
                    >
                      <Plus size={10} />
                      <span>Dodaj</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Card 3 Footer */}
              <div className="dense-card-footer">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg-dim)] shrink-0">
                  <Zap size={12} color="var(--accent)" />
                  <span>Szybki skrót:</span>
                  <div className="flex items-center gap-0.5 font-mono text-[10px] text-[var(--fg)]">
                    {formatShortcutForDisplay(settings.ui?.global_hotkey || 'Control+Alt+Q').map((key, idx, arr) => (
                      <Fragment key={idx}>
                        <kbd className="px-1 py-0.2 bg-[var(--bg)] rounded border border-[var(--border)] font-semibold shadow-2xs">
                          {key}
                        </kbd>
                        {idx < arr.length - 1 && <span className="opacity-60">+</span>}
                      </Fragment>
                    ))}
                  </div>
                </div>

                {inputMode === 'voice' ? (
                  <button
                    type="button"
                    onClick={toggleVoiceRecording}
                    disabled={isLoading}
                    className={`h-[28px] px-3 text-[11.5px] font-semibold rounded-md flex items-center gap-1.5 shadow-sm transition-all cursor-pointer ${
                      isRecording
                        ? 'bg-red-600 hover:bg-red-700 text-white animate-pulse'
                        : 'btn-primary hover:brightness-110 active:scale-95'
                    }`}
                    title={t('tooltips.voiceDictation')}
                  >
                    {isRecording ? (
                      <>
                        <MicOff size={11} />
                        <span>Zatrzymaj ({recordingSeconds}s{audioVolume > 0 ? `, ${audioVolume}%` : ''})</span>
                      </>
                    ) : (
                      <>
                        <Mic size={11} />
                        <span>Dyktuj głosowo</span>
                      </>
                    )}
                  </button>
                ) : inputMode === 'game_hook' ? (
                  hookStatus.is_attached ? (
                    <button
                      type="button"
                      onClick={handleDetachProcess}
                      className="h-[28px] px-3 text-[11.5px] font-semibold rounded-md flex items-center gap-1.5 bg-red-600/85 hover:bg-red-600 text-white shadow-sm transition-all cursor-pointer"
                      title={t('tooltips.detachGameHook')}
                    >
                      <Unlink size={11} />
                      <span>Odłącz ({hookStatus.process_name || `PID ${hookStatus.pid}`})</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setShowHookModal(true);
                        refreshHookableProcesses();
                      }}
                      className="btn-primary h-[28px] px-3 text-[11.5px] font-semibold rounded-md flex items-center gap-1.5 shadow-sm transition-all hover:brightness-110 active:scale-95 cursor-pointer"
                      title={t('tooltips.selectGameProcess')}
                    >
                      <Gamepad2 size={12} />
                      <span>Podłącz do gry...</span>
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={handleStart}
                    disabled={isLoading}
                    className="btn-primary h-[28px] px-3 text-[11.5px] font-semibold rounded-md flex items-center gap-1.5 shadow-sm transition-all hover:brightness-110 active:scale-95 cursor-pointer"
                    title={t('tooltips.runOcrTranslate')}
                  >
                    {isLoading ? (
                      <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <Play size={11} fill="currentColor" />
                    )}
                    <span>Uruchom rozpoznawanie</span>
                  </button>
                )}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Main Dual Text Editors in High-Density Studio Layout */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 flex-1 min-h-[360px]">
        {/* Left Card: OCR Text */}
        <div className="dense-card flex flex-col h-full">
          <div className="dense-card-header">
            <div className="dense-card-title">
              <Layers size={14} color="var(--accent)" />
              <h3 className="text-xs font-semibold">Rozpoznany Tekst</h3>
              <span className="text-[11px] text-[var(--fg-dim)] font-mono">
                ({countWords(ocrText)} słów • {ocrText.length} zn.)
              </span>
            </div>

            <div className="flex items-center gap-1">
              {/* Multi-Engine OCR Toggle Button */}
              <button
                type="button"
                onClick={() => handleToggleMultiOcr(!isMultiOcr)}
                className={`font-toggle-btn flex items-center gap-1 px-1.5 py-0.5 text-xs ${isMultiOcr ? 'active' : ''}`}
                style={isMultiOcr ? { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' } : undefined}
                title={t('tooltips.toggleMultiEngine')}
              >
                <Layers size={12} />
                <span>{isMultiOcr ? 'Multi-Engine' : 'Single'}</span>
              </button>

              <div className="w-px h-3.5 bg-[var(--border)] mx-0.5" />

              {/* Typography controls */}
              <button
                type="button"
                onClick={() => setFontSize((f) => (f === 'lg' ? 'base' : 'sm'))}
                disabled={fontSize === 'sm'}
                className="font-toggle-btn px-1.5 py-0.5 text-xs"
                title={t('tooltips.decreaseFontSize')}
              >
                A⁻
              </button>
              <button
                type="button"
                onClick={() => setFontSize((f) => (f === 'sm' ? 'base' : 'lg'))}
                disabled={fontSize === 'lg'}
                className="font-toggle-btn px-1.5 py-0.5 text-xs"
                title={t('tooltips.increaseFontSize')}
              >
                A⁺
              </button>
              <button
                type="button"
                onClick={() => setIsMono((m) => !m)}
                className={`font-toggle-btn px-1.5 py-0.5 text-xs ${isMono ? 'active' : ''}`}
                title={isMono ? t('tooltips.fontSans') : t('tooltips.fontMono')}
              >
                {isMono ? 'Mono' : 'Sans'}
              </button>

              <div className="w-px h-3.5 bg-[var(--border)] mx-0.5" />

              {/* Swap texts button */}
              {(ocrText || translatedText) && (
                <button
                  type="button"
                  onClick={handleSwapTexts}
                  className="icon-btn"
                  style={{ width: '26px', height: '26px' }}
                  title={t('tooltips.swapTexts')}
                >
                  <ArrowRightLeft size={12} color="var(--accent)" />
                </button>
              )}

              <button
                type="button"
                onClick={toggleVoiceRecording}
                className={`icon-btn ${isRecording ? 'text-red-500 bg-red-500/15 border border-red-500/40 animate-pulse' : ''}`}
                style={{ width: '26px', height: '26px' }}
                title={isRecording ? t('tooltips.stopRecording') : t('tooltips.startRecording')}
              >
                {isRecording ? <MicOff size={12} color="#ef4444" /> : <Mic size={12} />}
              </button>

              <button
                type="button"
                onClick={() => speakText(ocrText, settings.translation.source_language)}
                disabled={!ocrText.trim()}
                className="icon-btn"
                style={{ width: '26px', height: '26px' }}
                title={t('tooltips.readAloud')}
              >
                <Volume2 size={12} />
              </button>

              <button
                type="button"
                onClick={() => copyToClipboard(ocrText, 'ocr')}
                disabled={!ocrText.trim()}
                className="icon-btn"
                style={{ width: 'auto', minWidth: '26px', height: '26px', padding: isCopied('ocr') ? '0 5px' : undefined }}
                title={t('tooltips.copyToClipboard')}
              >
                {isCopied('ocr') ? (
                  <span className="copied-badge text-[10px]">
                    <Check size={10} /> Skopiowano
                  </span>
                ) : (
                  <Copy size={12} />
                )}
              </button>

              <button
                type="button"
                onClick={async () => {
                  if (!ocrText) return;
                  try {
                    const cleaned = await api.cleanText(ocrText, settings.ocr.text_clean);
                    setOcrText(cleaned);
                    setStatusMessage('Oczyszczono tekst regułami RegEx i filtrami OCR');
                  } catch (err) {
                    console.error('Błąd czyszczenia tekstu:', err);
                  }
                }}
                disabled={!ocrText}
                className="icon-btn"
                style={{ width: '26px', height: '26px' }}
                title={t('tooltips.cleanTextFilters')}
              >
                <Sparkles size={12} color="var(--accent)" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setOcrText('');
                  setMultiOcrResults([]);
                }}
                disabled={!ocrText && multiOcrResults.length === 0}
                className="icon-btn"
                style={{ width: '26px', height: '26px' }}
                title={t('tooltips.clearOcrText')}
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>

          {/* Multi-Engine OCR Selector Bar */}
          {isMultiOcr && (
            <div className="px-3 py-1.5 bg-[var(--bg-card)] border-b border-[var(--border)] flex flex-wrap items-center gap-1 text-[11px]">
              <span className="text-[var(--fg-dim)] font-medium mr-1 flex items-center gap-1">
                <Layers size={11} color="var(--accent)" /> Silniki OCR ({selectedMultiOcrEngines.length}/6):
              </span>
              {availableOcrEngines.map((p) => {
                const isSelected = selectedMultiOcrEngines.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleMultiOcrEngine(p.id)}
                    className={`px-1.5 py-0.2 rounded text-[10.5px] font-medium transition-all ${
                      isSelected
                        ? 'bg-[var(--accent)] text-white shadow-xs'
                        : 'bg-[var(--bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] border border-[var(--border)]'
                    }`}
                  >
                    {isSelected ? '✓ ' : '+ '}
                    {p.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="relative p-3 flex-1 flex flex-col min-h-0 bg-[var(--bg)] overflow-auto">
            {isMultiOcr ? (
              multiOcrResults.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 h-full">
                  {multiOcrResults.map((res) => {
                    const cleanEngine = getOcrDisplayName(res.engine);
                    const meta = getOcrMeta(res.engine);
                    const isEngineCopied = isCopied(`multi-ocr-${res.engine}`);
                    const isMain = ocrText === res.text;
                    return (
                      <MultiResultCard
                        key={res.engine}
                        id={res.engine}
                        title={cleanEngine}
                        badgeLabel={
                          meta.category === 'offline'
                            ? t('ocr.tags.local')
                            : meta.category === 'api_key'
                            ? t('ocr.tags.apiKey')
                            : meta.category === 'web_free'
                            ? t('ocr.tags.webFree')
                            : meta.badgeLabel
                        }
                        badgeClass={meta.badgeClass}
                        success={res.success}
                        durationMs={res.duration_ms}
                        text={res.text}
                        error={res.error}
                        isMain={isMain}
                        isMonoFont={isMono}
                        isCopied={isEngineCopied}
                        onCopy={() => copyToClipboard(res.text, `multi-ocr-${res.engine}`)}
                        onSpeak={() => speakText(res.text, settings.translation.source_language)}
                        onSetAsMain={async () => {
                          setOcrText(res.text);
                          setStatusMessage(`Ustawiono ${cleanEngine} jako główny tekst OCR`);
                          if (settings.translation.active_provider !== 'Disabled') {
                            await runTranslation(res.text);
                          }
                        }}
                        emptyPlaceholder="(pusty wynik OCR)"
                        defaultErrorMessage="Wystąpił błąd podczas rozpoznawania tekstu."
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="editor-empty-state">
                  <Layers size={32} opacity={0.3} color="var(--accent)" />
                  <span className="font-semibold text-xs text-[var(--fg-heading)]">
                    Tryb porównywania silników OCR (Multi-Engine)
                  </span>
                  <span className="text-[11.5px] max-w-sm text-center leading-relaxed text-[var(--fg-dim)]">
                    Wybierz silniki z paska powyżej i wykonaj zrzut ekranu (lub kliknij <strong>URUCHOM</strong>), aby zobaczyć i porównać wyniki obok siebie w czasie rzeczywistym.
                  </span>
                </div>
              )
            ) : (
              <>
                {!ocrText && (
                  <div className="editor-empty-state">
                    <Crop size={32} opacity={0.3} color="var(--accent)" />
                    <span className="font-semibold text-xs text-[var(--fg-heading)]">Pole rozpoznanego tekstu jest puste</span>
                    <span className="text-[11.5px] max-w-xs leading-relaxed text-[var(--fg-dim)]">
                      Kliknij przycisk <strong className="text-[var(--accent)]">URUCHOM</strong>, naciśnij <kbd>{settings.ui?.global_hotkey || 'Ctrl+Alt+Q'}</kbd> lub zacznij pisać tutaj ręcznie.
                    </span>
                  </div>
                )}
                <textarea
                  value={ocrText}
                  onChange={(e) => setOcrText(e.target.value)}
                  className={`w-full flex-1 bg-transparent resize-none border-none outline-none ${
                    fontSize === 'sm' ? 'text-xs' : fontSize === 'lg' ? 'text-base' : 'text-sm'
                  } ${isMono ? 'font-mono' : 'content-font'} text-[var(--fg)] placeholder:text-transparent leading-relaxed relative z-1`}
                />
              </>
            )}
          </div>

          <div className="dense-card-footer">
            {statusMessage && (statusMessage.startsWith('Błąd') || statusMessage.includes('Błąd:')) ? (
              <button
                type="button"
                onClick={() => {
                  void writeTextToClipboard(statusMessage);
                  onOpenLogViewer?.();
                }}
                className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-red-950/40 border border-red-500/40 text-red-300 text-[11px] hover:bg-red-900/50 transition-colors max-w-[280px] text-left"
                title="Kliknij, aby otworzyć dziennik zdarzeń i skopiować treść błędu"
              >
                <AlertCircle size={12} className="text-red-400 shrink-0" />
                <span className="truncate flex-1 font-medium">{statusMessage}</span>
                <span className="text-[10px] font-semibold text-red-200 shrink-0 flex items-center gap-0.5 underline">
                  <ScrollText size={11} />
                  <span>Logi</span>
                </span>
              </button>
            ) : (
              <span
                className="text-[11px] text-[var(--fg-dim)] truncate max-w-[280px]"
                title={statusMessage || undefined}
              >
                {isMultiOcr ? (
                  <>Silniki OCR: <strong className="text-[var(--fg-heading)]">{selectedMultiOcrEngines.length}</strong></>
                ) : (
                  <>Silnik OCR: <strong className="text-[var(--fg-heading)]">{getOcrDisplayName(activeSingleOcrEngine)}</strong></>
                )}
                {perfMetrics?.ocrMs ? ` (${perfMetrics.ocrMs}ms)` : ''}
              </span>
            )}
            <div className="flex items-center gap-1.5">
              {lastCapturedImage && (
                <button
                  type="button"
                  onClick={handleReRunOcr}
                  disabled={isLoading}
                  className="btn-secondary"
                  style={{ padding: '3px 8px', fontSize: '11px' }}
                  title={t('tooltips.repeatOcrLastImage')}
                >
                  Ponów OCR
                </button>
              )}
              <button
                type="button"
                onClick={() => runTranslation(ocrText)}
                disabled={!ocrText.trim() || isLoading}
                className="btn-secondary"
                style={{ padding: '3px 10px', fontSize: '11px' }}
              >
                Przetłumacz ten tekst
              </button>
            </div>
          </div>
        </div>

        {/* Right Card: Translated Text */}
        <div className="dense-card flex flex-col h-full">
          <div className="dense-card-header">
            <div className="dense-card-title">
              <Sparkles size={14} color="var(--accent)" />
              <h3 className="text-xs font-semibold">Przetłumaczony Tekst</h3>
              <span className="text-[11px] text-[var(--fg-dim)] font-mono">
                ({countWords(translatedText)} słów • {translatedText.length} zn.)
              </span>
            </div>

            <div className="flex items-center gap-1">
              {/* Multi-Engine Toggle Button */}
              <button
                type="button"
                onClick={() => setIsMultiEngine(!isMultiEngine)}
                className={`font-toggle-btn flex items-center gap-1 px-1.5 py-0.5 text-xs ${isMultiEngine ? 'active' : ''}`}
                style={isMultiEngine ? { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' } : undefined}
                title={t('tooltips.toggleMultiEngine')}
              >
                <Layers size={12} />
                <span>{isMultiEngine ? 'Multi-Engine' : 'Single'}</span>
              </button>

              <div className="w-px h-3.5 bg-[var(--border)] mx-0.5" />

              {/* Typography controls */}
              <button
                type="button"
                onClick={() => setFontSize((f) => (f === 'lg' ? 'base' : 'sm'))}
                disabled={fontSize === 'sm'}
                className="font-toggle-btn px-1.5 py-0.5 text-xs"
                title={t('tooltips.decreaseFontSize')}
              >
                A⁻
              </button>
              <button
                type="button"
                onClick={() => setFontSize((f) => (f === 'sm' ? 'base' : 'lg'))}
                disabled={fontSize === 'lg'}
                className="font-toggle-btn px-1.5 py-0.5 text-xs"
                title={t('tooltips.increaseFontSize')}
              >
                A⁺
              </button>
              <button
                type="button"
                onClick={() => setIsMono((m) => !m)}
                className={`font-toggle-btn px-1.5 py-0.5 text-xs ${isMono ? 'active' : ''}`}
                title={isMono ? t('tooltips.fontSans') : t('tooltips.fontMono')}
              >
                {isMono ? 'Mono' : 'Sans'}
              </button>

              <div className="w-px h-3.5 bg-[var(--border)] mx-0.5" />

              <button
                type="button"
                onClick={() => speakText(translatedText, settings.translation.target_language)}
                disabled={!translatedText.trim()}
                className="icon-btn"
                style={{ width: '26px', height: '26px' }}
                title={t('tooltips.readAloud')}
              >
                <Volume2 size={12} />
              </button>

              <button
                type="button"
                onClick={() => copyToClipboard(translatedText, 'trans')}
                disabled={!translatedText.trim()}
                className="icon-btn"
                style={{ width: 'auto', minWidth: '26px', height: '26px', padding: isCopied('trans') ? '0 5px' : undefined }}
                title={t('tooltips.copyToClipboard')}
              >
                {isCopied('trans') ? (
                  <span className="copied-badge text-[10px]">
                    <Check size={10} /> Skopiowano
                  </span>
                ) : (
                  <Copy size={12} />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setTranslatedText('');
                  setMultiResults([]);
                }}
                disabled={!translatedText && multiResults.length === 0}
                className="icon-btn"
                style={{ width: '26px', height: '26px' }}
                title="Wyczyść tłumaczenie"
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>

          {/* Multi-Engine Selector Bar */}
          {isMultiEngine && (
            <div className="px-3 py-1.5 bg-[var(--bg-card)] border-b border-[var(--border)] flex flex-wrap items-center gap-1 text-[11px]">
              <span className="text-[var(--fg-dim)] font-medium mr-1 flex items-center gap-1">
                <Layers size={11} color="var(--accent)" /> Silniki ({selectedMultiProviders.length}/6):
              </span>
              {[
                { id: 'GoogleFree', label: 'Google Free' },
                { id: 'DeepL', label: 'DeepL' },
                { id: 'OpenAI', label: 'OpenAI' },
                { id: 'dynamic:bing', label: 'Bing' },
                { id: 'dynamic:reverso', label: 'Reverso' },
                { id: 'dynamic:cambridge', label: 'Cambridge' },
                { id: 'dynamic:duckduckgo', label: 'DuckDuckGo' },
                { id: 'dynamic:lingva', label: 'Lingva' },
                { id: 'dynamic:mymemory', label: 'MyMemory' },
              ].map((p) => {
                const isSelected = selectedMultiProviders.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleMultiProvider(p.id)}
                    className={`px-1.5 py-0.2 rounded text-[10.5px] font-medium transition-all ${
                      isSelected
                        ? 'bg-[var(--accent)] text-white shadow-xs'
                        : 'bg-[var(--bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] border border-[var(--border)]'
                    }`}
                  >
                    {isSelected ? '✓ ' : '+ '}
                    {p.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="relative p-3 flex-1 flex flex-col min-h-0 bg-[var(--bg)] overflow-auto">
            {isMultiEngine ? (
              multiResults.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 h-full">
                  {multiResults.map((res) => {
                    const cleanProvider = res.provider.replace(/^dynamic:/, '');
                    const isProviderCopied = isCopied(`multi-trans-${res.provider}`);
                    return (
                      <MultiResultCard
                        key={res.provider}
                        id={res.provider}
                        title={cleanProvider}
                        success={res.success}
                        durationMs={res.duration_ms}
                        text={res.text}
                        error={res.error}
                        isMonoFont={isMono}
                        isCopied={isProviderCopied}
                        onCopy={() => copyToClipboard(res.text, `multi-trans-${res.provider}`)}
                        onSpeak={() => speakText(res.text, settings.translation.target_language)}
                        onSetAsMain={() => {
                          setTranslatedText(res.text);
                          setStatusMessage(`Ustawiono ${cleanProvider} jako główne tłumaczenie`);
                        }}
                        defaultErrorMessage="Wystąpił błąd podczas tłumaczenia."
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="editor-empty-state">
                  <Layers size={32} opacity={0.3} color="var(--accent)" />
                  <span className="font-semibold text-xs text-[var(--fg-heading)]">
                    Tryb porównywania silników (Multi-Engine)
                  </span>
                  <span className="text-[11.5px] max-w-sm text-center leading-relaxed text-[var(--fg-dim)]">
                    Wybierz silniki z paska powyżej i kliknij <strong>Przetłumacz ten tekst</strong>, aby zobaczyć i porównać wyniki obok siebie w czasie rzeczywistym.
                  </span>
                </div>
              )
            ) : (
              <>
                {!translatedText && (
                  <div className="editor-empty-state">
                    <Sparkles size={28} opacity={0.3} color="var(--accent)" />
                    <span className="font-semibold text-xs text-[var(--fg-heading)]">Tłumaczenie pojawi się tutaj natychmiast</span>
                    <span className="text-[11px] max-w-xs leading-relaxed text-[var(--fg-dim)]">
                      Dostawca: <strong className="text-[var(--fg-heading)]">{settings.translation.active_provider}</strong>
                      <br />
                      Kierunek: <strong className="text-[var(--accent)]">{getLanguageDisplayName(settings.translation.source_language)} &rarr; {getLanguageDisplayName(settings.translation.target_language)}</strong>
                    </span>
                  </div>
                )}
                <textarea
                  value={translatedText}
                  onChange={(e) => setTranslatedText(e.target.value)}
                  className={`w-full flex-1 bg-transparent resize-none border-none outline-none ${
                    fontSize === 'sm' ? 'text-xs' : fontSize === 'lg' ? 'text-base' : 'text-sm'
                  } ${isMono ? 'font-mono' : 'content-font'} text-[var(--fg)] placeholder:text-transparent leading-relaxed relative z-1`}
                />
              </>
            )}
          </div>

          <div className="dense-card-footer">
            <span className="text-[11px] text-[var(--fg-dim)]">
              {isMultiEngine ? (
                <>Aktywne silniki: <strong className="text-[var(--fg-heading)]">{selectedMultiProviders.length}</strong></>
              ) : (
                <>Dostawca: <strong className="text-[var(--fg-heading)]">{settings.translation.active_provider}</strong></>
              )}
              {perfMetrics?.transMs ? ` (${perfMetrics.transMs}ms)` : ''}
            </span>
            <span className="text-[11px] text-[var(--fg-dim)]">
              {getLanguageDisplayName(settings.translation.source_language)} &rarr; {getLanguageDisplayName(settings.translation.target_language)}
            </span>
          </div>
        </div>
      </div>

      {/* Game Text Hooker Process Selection Modal */}
      <TextHookerModal
        isOpen={showHookModal}
        onClose={() => setShowHookModal(false)}
        hookableProcesses={hookableProcesses}
        hookStatus={hookStatus}
        isFetchingProcesses={isFetchingProcesses}
        onRefresh={refreshHookableProcesses}
        onAttachProcess={handleAttachProcess}
        onAntiCheatWarning={(proc) => setAntiCheatWarningProc(proc)}
      />

      {/* Anti-Cheat Safety Warning Modal */}
      <AntiCheatWarningModal
        proc={antiCheatWarningProc}
        onClose={() => setAntiCheatWarningProc(null)}
        onSwitchToScreenOcr={(proc) => {
          setAntiCheatWarningProc(null);
          setShowHookModal(false);
          setInputMode('screen');
          setStatusMessage(`🛡️ Bezpieczny wybór: Przełączono na tryb Ekran (OCR) dla gry ${proc.name}`);
        }}
        onProceedAttach={(proc) => {
          setAntiCheatWarningProc(null);
          handleAttachProcess(proc);
        }}
      />
      {/* Language Presets Management Modal */}
      <LanguagePresetsModal
        isOpen={showPresetModal}
        onClose={() => setShowPresetModal(false)}
        currentFrom={settings.translation.source_language}
        currentTo={settings.translation.target_language}
        presets={languagePresets}
        onSelectPreset={(preset) => {
          onUpdateSettings({
            ...settings,
            translation: {
              ...settings.translation,
              source_language: preset.from,
              target_language: preset.to,
            },
          });
        }}
      />
    </div>
  );
};
