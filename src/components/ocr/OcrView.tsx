import { useTranslation } from '../../i18n';
import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { listen } from '@tauri-apps/api/event';
import {
  Copy,
  Check,
  Trash2,
  Volume2,
  ArrowRightLeft,
  Sparkles,
  Plus,
  Gamepad2,
  Layers,
  Crop,
  Mic,
  MicOff,
  AlertCircle,
  ScrollText,
  ArrowRight,
  Download,
  RefreshCw,
} from 'lucide-react';
import { LocaleFlagIcon } from '../../shared-ui';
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
import { useModelDownloader } from '../../hooks/useModelDownloader';
import { AudioRecorder, isWebSpeechSupported, startWebSpeechRecognition } from '../../utils/audioRecorder';
import { soundEffects } from '../../shared-ui';
import { SearchableSelect, type SearchableSelectGroup } from '../common/SearchableSelect';
import { getLanguageDisplayName, loadLanguagePresets, type LanguagePreset } from '../../utils/languages';
import { getOcrDisplayName, buildTranslationSelectGroups, buildOcrSelectGroups, canonicalizeOcrId } from '../../utils/engineCategories';
import {
  getOcrModelConfig,
  setPluginFieldValue,
  getPluginDescriptor,
  resolvePluginModelId,
  type OcrModelConfig,
} from '../../utils/pluginSchemas';
import { ScreenSelectorModal } from './ScreenSelectorModal';
import { LanguagePresetsModal } from './LanguagePresetsModal';
import { MultiResultGrid } from '../common/MultiResultGrid';
import {
  mapMultiOcrToGridItems,
  mapMultiTranslationToGridItems,
} from '../../utils/multiResults';
import { TextHookerModal } from './TextHookerModal';
import { AntiCheatWarningModal } from './AntiCheatWarningModal';
import { CopyButton } from '../../shared-ui';
import {
  MiddleCardOcr,
  MiddleCardVoice,
  MiddleCardGameHook,
  MiddleCardClipboard,
  MiddleCardTextInput,
} from './middleCards';
import { useClipboard } from '../../shared-ui';
import { writeTextToClipboard, readTextFromClipboard } from '../../shared-ui';
import { speakText } from '../../utils/speech';
import { OcrSourceCard, type OcrInputMode } from './OcrSourceCard';
import { OcrProviderCard } from './OcrProviderCard';
import { isOcrStatusError } from './ocrTaskQueue';
import { useOcrTaskQueue } from './useOcrTaskQueue';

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

  const [prevInitialOcrText, setPrevInitialOcrText] = useState<string | null | undefined>(null);
  if (initialOcrText && initialOcrText !== prevInitialOcrText) {
    setPrevInitialOcrText(initialOcrText);
    setOcrText(initialOcrText);
  }

  // Clear consumed transfer text from parent
  useEffect(() => {
    if (initialOcrText) {
      onClearInitialOcrText?.();
    }
  }, [initialOcrText, onClearInitialOcrText]);

  const [isLoading, setIsLoading] = useState(false);
  const { pendingCount, enqueueTask } = useOcrTaskQueue();
  const [statusMessage, setStatusMessageState] = useState(() => t('ocr.statusReady'));

  const setStatusMessage = useCallback(
    (msg: string) => {
      setStatusMessageState(msg);
      if (isOcrStatusError(msg)) {
        logger.error('OCR', msg);
        onShowToast?.(msg, 'error');
      }
    },
    [onShowToast]
  );

  useEffect(() => {
    onStatusChange?.(statusMessage || t('ocr.statusReady'));
  }, [statusMessage, onStatusChange, t]);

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

  const setActiveSingleOcrEngine = useCallback(
    (engineId: string) => {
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
    },
    [settings, onUpdateSettings]
  );

  // OCR Model Selection and Downloader states
  const {
    modelStatuses,
    modelDownloading,
    modelProgresses,
    checkModelStatus,
    handleDownloadModel,
  } = useModelDownloader({
    checkStatus: api.checkModelStatus,
    download: api.downloadModel,
    subscribeProgress: api.onModelDownloadProgress,
    onCheckStatusError: (engine, modelId, err) => {
      logger.debug('OcrView', `Nie udało się sprawdzić statusu modelu ${engine}:${modelId}: ${err}`);
    },
    onSubscribeError: (err) => {
      logger.debug('OcrView', `Nie udało się podłączyć nasłuchiwacza postępu modeli: ${err}`);
    },
    onDownloadStart: (engine, modelId) => {
      logger.info('OcrView', `Rozpoczęto pobieranie modelu OCR ${engine}:${modelId}...`);
    },
    onDownloadSuccess: () => {
      soundEffects.playSuccessChime();
    },
    onDownloadError: (engine, modelId, err) => {
      logger.error('OcrView', `Błąd pobierania modelu ${engine}:${modelId}: ${err}`);
      soundEffects.playErrorTone();
    },
  });

  const ocrModelConfig = useMemo(() => {
    return getOcrModelConfig(activeSingleOcrEngine, settings);
  }, [activeSingleOcrEngine, settings]);

  const multiModelConfigs = useMemo(() => {
    if (!isMultiOcr) return [];
    return selectedMultiOcrEngines
      .map((id) => getOcrModelConfig(id, settings))
      .filter((c): c is OcrModelConfig => c !== null);
  }, [isMultiOcr, selectedMultiOcrEngines, settings]);

  const handleSelectModel = useCallback(
    (engineId: string, fieldId: string, value: string) => {
      const updated = setPluginFieldValue(engineId, fieldId, value, settings);
      onUpdateSettings(updated);
      const descriptor = getPluginDescriptor(engineId);
      const concreteModelId = descriptor.capabilities?.modelRequirement
        ? resolvePluginModelId(engineId, descriptor, updated)
        : value;
      checkModelStatus(engineId, concreteModelId);
    },
    [settings, onUpdateSettings, checkModelStatus]
  );

  const handleSelectDevice = useCallback(
    (engineId: string, fieldId: string, value: string) => {
      const updated = setPluginFieldValue(engineId, fieldId, value, settings);
      onUpdateSettings(updated);
    },
    [settings, onUpdateSettings]
  );

  // Check model status when active single engine model config changes
  useEffect(() => {
    if (!isMultiOcr && ocrModelConfig) {
      checkModelStatus(ocrModelConfig.engineId, ocrModelConfig.modelId);
    }
  }, [isMultiOcr, ocrModelConfig, checkModelStatus]);

  // Check model status when multi engine models change
  useEffect(() => {
    if (isMultiOcr && multiModelConfigs.length > 0) {
      multiModelConfigs.forEach((cfg) => {
        checkModelStatus(cfg.engineId, cfg.modelId);
      });
    }
  }, [isMultiOcr, multiModelConfigs, checkModelStatus]);

  const renderOcrModelSelector = (cfg: OcrModelConfig, isMulti: boolean) => {
    const statusKey = `${cfg.engineId}:${cfg.modelId}`;
    const status = modelStatuses[statusKey];
    const isDownloading = Boolean(modelDownloading[statusKey]);
    const progress = modelProgresses[statusKey];

    return (
      <div
        key={`ocr-model-${cfg.engineId}`}
        className="flex flex-col gap-1 w-full min-w-0"
      >
        <div className="h-[16px] min-h-[16px] flex items-center justify-between gap-1.5 text-xs min-w-0 leading-none">
          <label
            htmlFor={`ocr-model-select-${cfg.engineId}`}
            className="flex items-center gap-1.5 min-w-0 form-label text-[10.5px] font-medium text-[var(--fg-dim)] truncate cursor-pointer mb-0 leading-none"
          >
            <span className="truncate">
              {isMulti
                ? t('ocr.modelVariantForEngine', { engine: cfg.engineTitle, defaultValue: `Wariant modelu (${cfg.engineTitle})` })
                : t('ocr.modelVariant', { defaultValue: 'Wariant modelu' })}:
            </span>
          </label>

          {/* Status Badge & Download Action & In-Place Indicator */}
          <div className="flex items-center gap-1.5 shrink-0 leading-none">
            {isCurrentInPlaceSupported && (
              <span
                className="inline-flex items-center gap-1 text-[10.5px] text-purple-400 font-medium leading-none mr-1"
                title={t('tooltips.inPlaceOcrSupported', { defaultValue: 'Silnik wspiera nakładanie tekstu bezpośrednio na obraz (In-Place)' })}
              >
                <Gamepad2 size={11} />
                <span>Wspiera In-Place</span>
              </span>
            )}
            {isDownloading ? (
              <span className="inline-flex items-center gap-1 text-[10.5px] text-[var(--accent)] font-medium leading-none animate-pulse">
                <RefreshCw size={10} className="animate-spin" />
                <span>{progress ? `${progress.percent}%` : t('common.downloading', { defaultValue: 'Pobieranie...' })}</span>
              </span>
            ) : status ? (
              status.installed ? (
                <span className="inline-flex items-center gap-1 text-[10.5px] text-emerald-400 font-medium leading-none">
                  <Check size={11} />
                  <span>{t('ocr.modelReady', { defaultValue: 'Gotowy' })}</span>
                </span>
              ) : (
                <div className="flex items-center gap-1 leading-none">
                  <span className="inline-flex items-center gap-1 text-[10.5px] text-amber-400 font-medium leading-none">
                    <AlertCircle size={10} />
                    <span>{t('ocr.needsDownload', { defaultValue: 'Wymaga pobrania' })}</span>
                  </span>
                  {cfg.canDownload && (
                    <button
                      type="button"
                      onClick={() => handleDownloadModel(cfg.engineId, cfg.modelId)}
                      className="px-1.5 py-0.2 rounded text-[10px] font-medium bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white shadow-xs flex items-center gap-0.5 transition-all cursor-pointer leading-none"
                      title={t('ocr.downloadModelTooltip', { defaultValue: 'Pobierz wagi wybranego modelu' })}
                    >
                      <Download size={10} />
                      <span>{t('ocr.downloadModel', { defaultValue: 'Pobierz' })}</span>
                    </button>
                  )}
                </div>
              )
            ) : null}
          </div>
        </div>

        {/* Dropdown / Model Selector & Optional Hardware Toggle */}
        <div className="flex items-center gap-1.5 w-full min-w-0">
          <div className="flex-1 min-w-0">
            <SearchableSelect
              id={`ocr-model-select-${cfg.engineId}`}
              value={cfg.currentValue}
              onChange={(val) => handleSelectModel(cfg.engineId, cfg.fieldId, val)}
              options={cfg.options.map((opt) => ({
                value: opt.value,
                label: opt.label,
                description: opt.hint,
                badge: opt.badge || opt.value.toUpperCase(),
                badgeType: 'neural',
              }))}
              hideSearch={cfg.options.length <= 4}
              placeholder={t('ocr.selectModel', { defaultValue: 'Wybierz model OCR...' })}
              className="w-full"
              buttonClassName="!h-[36px] !py-1 text-xs"
            />
          </div>

          {/* Hardware Device Toggle (CPU / GPU) */}
          {cfg.deviceFieldId && (
            <div className="inline-flex h-[36px] p-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[10.5px] shrink-0 items-center">
              <button
                type="button"
                onClick={() => handleSelectDevice(cfg.engineId, cfg.deviceFieldId!, 'cpu')}
                className={`h-full px-2 rounded transition-all font-medium cursor-pointer flex items-center justify-center ${
                  cfg.currentDevice !== 'gpu'
                    ? 'bg-[var(--accent)] text-white shadow-xs'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
                title={t('ocr.hardwareCpuTooltip', { defaultValue: 'CPU (Wielowątkowy, bezpieczny dla gier — 0% obciążenia karty graficznej)' })}
              >
                CPU
              </button>
              <button
                type="button"
                onClick={() => handleSelectDevice(cfg.engineId, cfg.deviceFieldId!, 'gpu')}
                className={`h-full px-2 rounded transition-all font-medium cursor-pointer flex items-center justify-center ${
                  cfg.currentDevice === 'gpu'
                    ? 'bg-[var(--accent)] text-white shadow-xs'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
                title={t('ocr.hardwareGpuTooltip', { defaultValue: 'GPU (DirectML — Akceleracja DirectX 12)' })}
              >
                GPU
              </button>
            </div>
          )}
        </div>

        {/* Download progress bar if downloading */}
        {isDownloading && progress && (
          <div className="w-full flex flex-col gap-1 mt-0.5">
            <div className="w-full h-1.5 rounded-full bg-[var(--bg)] overflow-hidden border border-[var(--border)]">
              <div
                className="h-full bg-[var(--accent)] transition-all duration-200"
                style={{ width: `${Math.min(100, Math.max(0, progress.percent))}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[9.5px] text-[var(--fg-dim)] font-mono">
              <span className="truncate">{progress.file_name}</span>
              <span className="shrink-0">{progress.percent}%</span>
            </div>
          </div>
        )}
      </div>
    );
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

  const allOcrGroups = useMemo<SearchableSelectGroup[]>(
    () =>
      buildOcrSelectGroups({
        dynamicOcrEngines,
        nativePlugins,
        disabledPlugins: settings.disabled_plugins,
        tesseractExePath: settings.ocr.tesseract_exe_path,
        capture2textExePath: settings.ocr.capture2text_exe_path,
        baiduApiKey: settings.ocr.baidu_api_key,
        baiduSecretKey: settings.ocr.baidu_secret_key,
        googleVisionCredsPath: settings.ocr.google_vision_creds_path,
        ocrAvailability,
        hideUnready: false,
      }),
    [
      dynamicOcrEngines,
      nativePlugins,
      settings.disabled_plugins,
      settings.ocr.tesseract_exe_path,
      settings.ocr.capture2text_exe_path,
      settings.ocr.baidu_api_key,
      settings.ocr.baidu_secret_key,
      settings.ocr.google_vision_creds_path,
      ocrAvailability,
    ]
  );

  const ocrGroups = useMemo<SearchableSelectGroup[]>(
    () =>
      hideUnreadyOcr
        ? buildOcrSelectGroups({
            dynamicOcrEngines,
            nativePlugins,
            disabledPlugins: settings.disabled_plugins,
            tesseractExePath: settings.ocr.tesseract_exe_path,
            capture2textExePath: settings.ocr.capture2text_exe_path,
            baiduApiKey: settings.ocr.baidu_api_key,
            baiduSecretKey: settings.ocr.baidu_secret_key,
            googleVisionCredsPath: settings.ocr.google_vision_creds_path,
            ocrAvailability,
            hideUnready: true,
          })
        : allOcrGroups,
    [
      hideUnreadyOcr,
      allOcrGroups,
      dynamicOcrEngines,
      nativePlugins,
      settings.disabled_plugins,
      settings.ocr.tesseract_exe_path,
      settings.ocr.capture2text_exe_path,
      settings.ocr.baidu_api_key,
      settings.ocr.baidu_secret_key,
      settings.ocr.google_vision_creds_path,
      ocrAvailability,
    ]
  );

  const availableOcrEngines = useMemo(() => {
    return ocrGroups.flatMap((g) => g.options).map((opt) => ({
      id: opt.value,
      label: opt.label,
      tag: opt.badge || 'Lokalny',
    }));
  }, [ocrGroups]);

  const hiddenCount = useMemo(() => {
    const totalOptions = allOcrGroups.reduce((acc, g) => acc + g.options.length, 0);
    const visibleOptions = ocrGroups.reduce((acc, g) => acc + g.options.length, 0);
    return Math.max(0, totalOptions - visibleOptions);
  }, [allOcrGroups, ocrGroups]);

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

  const activeEngineHasCaptcha = useMemo(() => {
    if (isMultiOcr) {
      return selectedMultiOcrEngines.some((id) => canonicalizeOcrId(id) === 'google_free');
    }
    return canonicalizeOcrId(activeSingleOcrEngine) === 'google_free';
  }, [isMultiOcr, selectedMultiOcrEngines, activeSingleOcrEngine]);

  // Fallback if currently active single engine is hidden by filter or invalid/internal
  useEffect(() => {
    const allAvailableValues = new Set<string>();
    for (const g of ocrGroups) {
      for (const opt of g.options) {
        allAvailableValues.add(opt.value);
      }
    }
    if (allAvailableValues.size > 0 && !allAvailableValues.has(activeSingleOcrEngine)) {
      const fallback = allAvailableValues.has('windows_ocr')
        ? 'windows_ocr'
        : ocrGroups[0]?.options[0]?.value || 'windows_ocr';
      if (fallback !== activeSingleOcrEngine) {
        setActiveSingleOcrEngine(fallback);
      }
    }
  }, [hideUnreadyOcr, activeSingleOcrEngine, ocrGroups, setActiveSingleOcrEngine]);

  // Ensure multi-OCR only contains ready engines when filter is active
  useEffect(() => {
    if (!isMultiOcr || !hideUnreadyOcr) return;
    const allAvailableValues = new Set<string>();
    for (const g of ocrGroups) {
      for (const opt of g.options) {
        allAvailableValues.add(opt.value);
      }
    }
    const lifecycle = { cancelled: false };
    queueMicrotask(() => {
      if (lifecycle.cancelled) return;
      setSelectedMultiOcrEngines((prev) => {
        const readyOnly = prev.filter((id) => allAvailableValues.has(id));
        if (readyOnly.length === 0) {
          const fallback = allAvailableValues.has('windows_ocr')
            ? ['windows_ocr']
            : Array.from(allAvailableValues).slice(0, 2);
          return fallback.length > 0 ? fallback : ['windows_ocr'];
        }
        return readyOnly.length !== prev.length ? readyOnly : prev;
      });
    });
    return () => {
      lifecycle.cancelled = true;
    };
  }, [isMultiOcr, hideUnreadyOcr, ocrGroups]);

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
    if (!isMultiEngine || !hideUnreadyTranslation) return;
    const allAvailableValues = new Set<string>();
    for (const g of translationGroups) {
      for (const opt of g.options) {
        allAvailableValues.add(opt.value);
      }
    }
    const lifecycle = { cancelled: false };
    queueMicrotask(() => {
      if (lifecycle.cancelled) return;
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
    });
    return () => {
      lifecycle.cancelled = true;
    };
  }, [isMultiEngine, hideUnreadyTranslation, translationGroups]);

  useEffect(() => {
    api.getDynamicTranslators().then(setDynamicTranslators).catch(console.error);
    api.getDynamicOcrEngines().then(setDynamicOcrEngines).catch(console.error);
    api.getNativePlugins().then(setNativePlugins).catch(console.error);

    let unlisten: (() => void) | undefined;
    listen('google-captcha-solved', async () => {
      const msg = t('ocr.recaptchaSolvedStatus');
      setStatusMessage(msg);
      onShowToast?.(msg, 'success');
      logger.info('reCAPTCHA', 'Google reCAPTCHA solved. Session active.');
      try {
        await api.closeGoogleCaptchaResolver();
      } catch {}
    }).then((un) => {
      unlisten = un;
    });

    return () => {
      if (unlisten) unlisten();
    };
  }, [setStatusMessage, onShowToast, t]);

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
  const [inputMode, setInputMode] = useState<OcrInputMode>('screen');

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
      setStatusMessage(`Przechwycono z gry [${process_name}]`);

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
  }, [settings.translation, setStatusMessage]);

  const refreshHookableProcesses = async () => {
    try {
      setIsFetchingProcesses(true);
      const list = await api.getHookableProcesses();
      setHookableProcesses(list);
    } catch (err) {
      console.error('Failed to load hookable processes:', err);
      setStatusMessage(t('ocr.statusHookListError', { error: String(err) }));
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
      setStatusMessage(t('ocr.statusHookAttached', { name: proc.name, pid: proc.pid }));
    } catch (err) {
      console.error('Failed to attach process:', err);
      setStatusMessage(t('ocr.statusHookAttachError', { error: String(err) }));
    }
  };

  const handleDetachProcess = async () => {
    try {
      await api.detachTextHook();
      setHookStatus({ is_attached: false });
      setStatusMessage(t('ocr.statusHookDetached'));
    } catch (err) {
      console.error('Failed to detach process:', err);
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
      return t('ocr.voiceErrNetwork');
    }
    if (err === 'not-allowed' || err === 'permission-denied') {
      return t('ocr.voiceErrNotAllowed');
    }
    if (err === 'no-speech') {
      return t('ocr.voiceErrNoSpeech');
    }
    if (err === 'audio-capture') {
      return t('ocr.voiceErrAudioCapture');
    }
    if (err === 'language-not-supported') {
      return t('ocr.voiceErrLangUnsupported');
    }
    return t('ocr.voiceErrGeneric', { error: err });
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
      ? t('ocr.voiceStatusDictatingStart')
      : t('ocr.voiceStatusListeningStart');
    setStatusMessage(initialStatus);

    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
    }
    recordingTimerRef.current = window.setInterval(() => {
      setRecordingSeconds((prev) => {
        const next = prev + 1;
        setStatusMessage(
          isDictationMode
            ? t('ocr.voiceStatusDictatingActiveWindow', { seconds: next })
            : t('ocr.voiceStatusMicDictating', { seconds: next })
        );
        return next;
      });
    }, 1000);

    const provider = settings.speech?.active_provider || 'ChromeWebSpeech';

    if (provider === 'ChromeWebSpeech') {
      const lang = settings.speech?.language || settings.translation.source_language || 'pl-PL';
      setStatusMessage(t('ocr.voiceStatusStartingChrome'));

      try {
        const unlisten = await listen<{ type: string; text?: string; error?: string }>(
          'chrome-speech-event',
          async (event) => {
            const payload = event.payload;
            if (payload.type === 'started') {
              setStatusMessage(t('ocr.voiceStatusChromeListening'));
            } else if (payload.type === 'interim' && payload.text) {
              setStatusMessage(t('ocr.voiceStatusChromeLive', { text: payload.text }));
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
              setStatusMessage(
                t('ocr.voiceStatusChromeError', { error: payload.error || t('common.error') })
              );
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
        setStatusMessage(t('ocr.voiceStatusChromeLaunchError', { error: String(err) }));
      }
      return;
    }

    if ((provider === 'WebSpeech' || provider === 'EdgeSpeech') && isWebSpeechSupported()) {
      const isEdge = provider === 'EdgeSpeech' || (provider === 'WebSpeech' && settings.speech?.edge_process_locally);
      const stop = startWebSpeechRecognition(
        settings.speech?.language || settings.translation.source_language || 'pl-PL',
        (interim) => {
          setStatusMessage(t('ocr.voiceStatusLiveRecognition', { text: interim }));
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
      setStatusMessage(t('ocr.voiceStatusMicAccessError', { error: String(err) }));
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
      setStatusMessage(customMessage || t('ocr.voiceStatusChromeStopped'));
      return;
    }

    if (webSpeechStopRef.current) {
      webSpeechStopRef.current();
      webSpeechStopRef.current = null;
      setStatusMessage(customMessage || t('ocr.voiceStatusWebSpeechStopped'));
      return;
    }

    if (!recorderRef.current) return;
    const recorder = recorderRef.current;
    recorderRef.current = null;

    try {
      setIsLoading(true);
      setStatusMessage(t('ocr.voiceStatusTranscribing'));
      const vadOptions = {
        enabled: settings.speech?.vad_enabled ?? true,
        threshold: settings.speech?.vad_threshold ?? 0.015,
      };
      const { base64, durationSec, hasSpeech, rawDurationSec } = await recorder.stop(vadOptions);

      if (!hasSpeech) {
        soundEffects.playErrorTone();
        setStatusMessage(
          t('ocr.voiceStatusVadRejected', { seconds: rawDurationSec.toFixed(1) })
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
        setStatusMessage(t('ocr.voiceStatusNoText'));
        setIsLoading(false);
        isDictationHotKeyTriggered.current = false;
        return;
      }

      soundEffects.playSuccessChime();
      setOcrText((prev) => (prev.trim() ? `${prev.trim()}\n${trimmed}` : trimmed));
      setStatusMessage(
        t('ocr.voiceStatusRecognized', {
          seconds: durationSec.toFixed(1),
          preview: trimmed.substring(0, 35),
        })
      );

      if (settings.speech?.auto_translate) {
        await runTranslation(trimmed);
      }

      // If triggered by dictation hotkey or auto-paste is enabled, paste into the active window!
      const shouldPaste = isDictationHotKeyTriggered.current || settings.speech?.auto_paste_active_window;
      if (shouldPaste) {
        try {
          await api.pasteTextToActiveWindow(trimmed);
          setStatusMessage(
            t('ocr.voiceStatusPastedActiveWindow', { preview: trimmed.substring(0, 30) })
          );
        } catch (pasteErr) {
          console.warn('Auto-paste to active window failed:', pasteErr);
        }
      }
    } catch (err: unknown) {
      soundEffects.playErrorTone();
      setStatusMessage(t('ocr.voiceStatusTranscribeError', { error: String(err) }));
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

    await enqueueTask('ocr_capture', t('ocr.taskLabelCapture'), async () => {
      setIsLoading(true);

      try {
        if (inputMode === 'text') {
          setStatusMessage(t('ocr.statusTranslatingTextInput'));
          await executeTranslation(ocrText);
          return;
        }

        if (inputMode === 'clipboard') {
          setStatusMessage(t('ocr.statusReadingClipboard'));
          try {
            const clipText = await readTextFromClipboard();
            setOcrText(clipText);
            await executeTranslation(clipText);
          } catch {
            setStatusMessage(t('ocr.statusClipboardReadFailed'));
          }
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
              ? t('ocr.statusCapturingSavedMulti', { count: multiEnginesParam?.length ?? 0 })
              : t('ocr.statusCapturingSaved')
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
          return;
        }

        // Professional multi-monitor native snipping tool (like ShareX)
        setStatusMessage(
          isMultiOcr
            ? t('ocr.statusSelectAreaMulti', { count: multiEnginesParam?.length ?? 0 })
            : t('ocr.statusSelectArea')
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
          setStatusMessage(t('ocr.statusSelectionCancelled'));
        }
      } catch (err: unknown) {
        setStatusMessage(t('ocr.statusGenericError', { error: String(err) }));
      } finally {
        setIsLoading(false);
      }
    });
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
    setStatusMessage(t('ocr.statusSwappedTexts'));
  };

  const handleRegionSelected = async (x1: number, y1: number, x2: number, y2: number) => {
    setCaptureModalData(null);

    await enqueueTask('ocr_capture', t('ocr.taskLabelRegionOcr'), async () => {
      setIsLoading(true);
      setStatusMessage(t('ocr.statusRecognizingOcr'));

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
        setStatusMessage(t('ocr.statusOcrError', { error: String(err) }));
      } finally {
        setIsLoading(false);
      }
    });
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

    if (settings.tts?.auto_read_ocr && recognized.trim()) {
      speakText(recognized, settings.translation.source_language, settings.tts);
    }

    if (settings.translation.results_to_clipboard) {
      void copyToClipboard(recognized, 'ocr');
    }

    if (settings.translation.active_provider !== 'Disabled') {
      const ocrInfo =
        isMultiOcr && multiResults?.length
          ? t('ocr.statusMultiOcrTiming', { count: multiResults.length, ms: ocrMs ?? 0 })
          : `OCR: ${ocrMs ? `${ocrMs}ms` : ''}`;
      setStatusMessage(t('ocr.statusOcrThenTranslating', { ocrInfo }));
      await executeTranslation(recognized, bounds, lines, colorProfile);
    } else {
      soundEffects.playSuccessChime();
      setStatusMessage(
        isMultiOcr && multiResults?.length
          ? t('ocr.statusMultiOcrDone', { count: multiResults.length, ms: ocrMs ?? 0 })
          : t('ocr.statusOcrDone', { timing: ocrMs ? `(${ocrMs}ms)` : '' })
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

    await enqueueTask('ocr_rerun', t('ocr.taskLabelRerunOcr'), async () => {
      setIsLoading(true);
      const t0 = performance.now();

      if (isMultiOcr) {
        try {
          const activeList =
            selectedMultiOcrEngines.length > 0
              ? selectedMultiOcrEngines
              : ['windows_ocr', 'google_free', 'rapid_ocr'];
          setStatusMessage(t('ocr.statusRerunningMultiOcr', { count: activeList.length }));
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
            setStatusMessage(t('ocr.statusMultiOcrNoText', { ms: ocrMs }));
          }
        } catch (err: unknown) {
          setStatusMessage(t('ocr.statusRerunMultiOcrError', { error: String(err) }));
        } finally {
          setIsLoading(false);
        }
        return;
      }

      try {
        setStatusMessage(
          t('ocr.statusRerunningSingleOcr', { engine: getOcrDisplayName(activeSingleOcrEngine) })
        );
        const recognized = await api.ocrImageBase64(
          lastCapturedImage,
          settings.translation.source_language,
          activeSingleOcrEngine
        );
        const ocrMs = Math.round(performance.now() - t0);
        setPerfMetrics((prev) => ({ ...prev, ocrMs }));
        await handleOcrResult(recognized, lastCapturedImage, ocrMs);
      } catch (err: unknown) {
        setStatusMessage(t('ocr.statusRerunOcrError', { error: String(err) }));
      } finally {
        setIsLoading(false);
      }
    });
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

    if (settings.tts?.auto_read_translation && textToUse.trim()) {
      speakText(textToUse, settings.translation.target_language, settings.tts);
    }

    if (settings.translation.results_to_clipboard) {
      void copyToClipboard(textToUse, 'trans');
    }

    await dispatchGameHudUpdate(textToUse, coords, linesToUse, colorProfileToUse);

    setPerfMetrics((prev) => {
      const next = { ...prev, transMs };
      const ocrPart = next.ocrMs ? `OCR: ${next.ocrMs}ms, ` : '';
      setStatusMessage(
        t('ocr.statusDoneSummary', { ocrPart, detail: statusDetail, ms: transMs })
      );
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

  async function executeTranslation(
    text: string,
    overrideBounds?: ScreenBounds,
    overrideLines?: DetectedLine[],
    overrideColorProfile?: TextColorProfile
  ) {
    if (!text || !text.trim()) {
      setStatusMessage(t('ocr.statusNoTextToTranslate'));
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
        setStatusMessage(t('ocr.statusParallelTranslating', { count: activeList.length }));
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
          statusDetail: t('ocr.statusTranslationDetail'),
          coords,
          linesToUse,
          colorProfileToUse,
        });
      }
    } catch (err: unknown) {
      soundEffects.playErrorTone();
      setStatusMessage(t('ocr.statusTranslationError', { error: String(err) }));
    } finally {
      setIsLoading(false);
    }
  }

  async function runTranslation(
    text: string,
    overrideBounds?: ScreenBounds,
    overrideLines?: DetectedLine[],
    overrideColorProfile?: TextColorProfile
  ) {
    await enqueueTask('translate', t('ocr.taskLabelTranslate'), () =>
      executeTranslation(text, overrideBounds, overrideLines, overrideColorProfile)
    );
  }

  const executeTranslationRef = useRef(executeTranslation);
  const runTranslationRef = useRef(runTranslation);
  useEffect(() => {
    executeTranslationRef.current = executeTranslation;
    runTranslationRef.current = runTranslation;
  });

  // Quick translate current clipboard text
  const handleTranslateClipboardNow = useCallback(async () => {
    await enqueueTask('clipboard', t('ocr.taskLabelClipboard'), async () => {
      setStatusMessage(t('ocr.statusReadingClipboard'));
      try {
        const clipText = await readTextFromClipboard();
        if (!clipText || !clipText.trim()) {
          setStatusMessage(t('ocr.statusClipboardEmpty'));
          onShowToast?.(t('ocr.toastClipboardEmpty'), 'info');
          return;
        }
        setOcrText(clipText);
        await executeTranslationRef.current(clipText);
      } catch (err) {
        console.error('Failed to read clipboard:', err);
        setStatusMessage(t('ocr.statusClipboardError', { error: String(err) }));
      }
    });
  }, [enqueueTask, setStatusMessage, onShowToast, t]);

  // Debounced live translation in text mode when 'live' mode is selected
  useEffect(() => {
    if (inputMode !== 'text') return;
    if (settings.translation?.text_translation_mode !== 'live') return;
    if (!ocrText || !ocrText.trim()) return;

    const timer = setTimeout(() => {
      void runTranslationRef.current(ocrText);
    }, 600);

    return () => clearTimeout(timer);
  }, [ocrText, inputMode, settings.translation?.text_translation_mode]);

  // Listen for background clipboard capture events
  const lastClipboardTextRef = useRef<string>('');
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<ClipboardCapturedPayload>('clipboard-text-captured', (event) => {
      const { text, autoTranslate } = event.payload;
      if (!text || !text.trim()) return;

      const trimmed = text.trim();
      if (settings.translation?.clipboard_dedup !== false && lastClipboardTextRef.current === trimmed) {
        return;
      }
      lastClipboardTextRef.current = trimmed;

      if (settings.translation?.clipboard_ignore_code) {
        if (
          trimmed.startsWith('http://') ||
          trimmed.startsWith('https://') ||
          /^(?:\{[\s\S]*\}|\[[\s\S]*\]|<\?xml|<html)/.test(trimmed)
        ) {
          return;
        }
      }

      let processed = text;
      const cleanRule = settings.translation?.clipboard_clean_rule || 'join_broken_lines';
      if (cleanRule === 'join_broken_lines') {
        processed = processed
          .split(/\r?\n/)
          .reduce((acc, line) => {
            const l = line.trim();
            if (!l) return acc ? `${acc}\n\n` : '';
            if (!acc || acc.endsWith('\n\n')) return acc + l;
            if (acc.endsWith('-')) return acc.slice(0, -1) + l;
            return `${acc} ${l}`;
          }, '')
          .trim();
      } else if (cleanRule === 'clean_spaces') {
        processed = processed.replace(/[ \t]+/g, ' ').trim();
      }

      setOcrText(processed);
      const isAutoMode = (settings.translation?.clipboard_reaction_mode || 'auto') === 'auto';
      if (autoTranslate || isAutoMode) {
        void runTranslationRef.current(processed);
      } else {
        setStatusMessage(t('ocr.statusClipboardCaptured', { count: processed.length }));
      }
    }).then((un) => {
      unlisten = un;
    });

    return () => {
      if (unlisten) unlisten();
    };
  }, [settings.translation, setStatusMessage, t]);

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
        {/* Card 1: Input Mode & HUD Presentation */}
        <OcrSourceCard
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          inputMode={inputMode}
          onSelectInputMode={setInputMode}
          hookStatus={hookStatus}
          isRecording={isRecording}
          recordingSeconds={recordingSeconds}
          isCurrentInPlaceSupported={isCurrentInPlaceSupported}
        />

        {/* Card 2: Dynamic Middle Card depending on inputMode */}
        {inputMode === 'voice' ? (
          <MiddleCardVoice
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            nativePlugins={nativePlugins}
            isRecording={isRecording}
            recordingSeconds={recordingSeconds}
            audioVolume={audioVolume}
            setStatusMessage={setStatusMessage}
            onShowToast={onShowToast}
          />
        ) : inputMode === 'game_hook' ? (
          <MiddleCardGameHook
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            hookStatus={hookStatus}
            hookableProcesses={hookableProcesses}
            isFetchingProcesses={isFetchingProcesses}
            onRefreshProcesses={refreshHookableProcesses}
            onAttachProcess={handleAttachProcess}
            onDetachProcess={handleDetachProcess}
            onOpenFullModal={() => {
              setShowHookModal(true);
              refreshHookableProcesses();
            }}
            ocrText={ocrText}
            setStatusMessage={setStatusMessage}
            onShowToast={onShowToast}
          />
        ) : inputMode === 'clipboard' ? (
          <MiddleCardClipboard
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            onTranslateClipboardNow={handleTranslateClipboardNow}
            setStatusMessage={setStatusMessage}
            onShowToast={onShowToast}
          />
        ) : inputMode === 'text' ? (
          <MiddleCardTextInput
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            ocrText={ocrText}
            setOcrText={setOcrText}
            onTranslateNow={(textToTrans) => {
              if (textToTrans) {
                void runTranslation(textToTrans);
              } else {
                void handleStart();
              }
            }}
            setStatusMessage={setStatusMessage}
            onShowToast={onShowToast}
          />
        ) : (
          <MiddleCardOcr
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            activeSingleOcrEngine={activeSingleOcrEngine}
            setActiveSingleOcrEngine={setActiveSingleOcrEngine}
            isMultiOcr={isMultiOcr}
            handleToggleMultiOcr={handleToggleMultiOcr}
            selectedMultiOcrEngines={selectedMultiOcrEngines}
            setSelectedMultiOcrEngines={setSelectedMultiOcrEngines}
            ocrGroups={ocrGroups}
            hideUnreadyOcr={hideUnreadyOcr}
            toggleHideUnreadyOcr={toggleHideUnreadyOcr}
            hiddenCount={hiddenCount}
            ocrModelConfig={ocrModelConfig}
            multiModelConfigs={multiModelConfigs}
            renderOcrModelSelector={renderOcrModelSelector}
            activeEngineHasCaptcha={activeEngineHasCaptcha}
            setStatusMessage={setStatusMessage}
            onShowToast={onShowToast}
            toggleMultiOcrEngine={toggleMultiOcrEngine}
          />
        )}

        {/* Card 3: Translation Provider & Language Selection */}
        <OcrProviderCard
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          inputMode={inputMode}
          isLoading={isLoading}
          ocrText={ocrText}
          isRecording={isRecording}
          recordingSeconds={recordingSeconds}
          audioVolume={audioVolume}
          hookStatus={hookStatus}
          hideUnreadyTranslation={hideUnreadyTranslation}
          hiddenTranslationCount={hiddenTranslationCount}
          onToggleHideUnreadyTranslation={toggleHideUnreadyTranslation}
          isMultiEngine={isMultiEngine}
          onSetIsMultiEngine={setIsMultiEngine}
          selectedMultiProviders={selectedMultiProviders}
          onSetSelectedMultiProviders={setSelectedMultiProviders}
          translationGroups={translationGroups}
          languagePresets={languagePresets}
          onSwapLanguages={swapLanguages}
          onOpenPresetsModal={() => setShowPresetModal(true)}
          onToggleVoiceRecording={toggleVoiceRecording}
          onDetachProcess={handleDetachProcess}
          onOpenHookModal={() => {
            setShowHookModal(true);
            refreshHookableProcesses();
          }}
          onTranslateClipboardNow={handleTranslateClipboardNow}
          onStart={handleStart}
        />
      </div>

      

        {/* Main Dual Text Editors in High-Density Studio Layout */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 flex-1 min-h-[360px]">
        {/* Left Card: OCR Text */}
        <div className="dense-card flex flex-col h-full">
          <div className="dense-card-header">
            <div className="dense-card-title">
              <Layers size={14} color="var(--accent)" />
              <h3 className="text-xs font-semibold">{t('ocr.recognizedTextTitle')}</h3>
              <span className="text-[11px] text-[var(--fg-dim)] font-mono">
                {t('ocr.wordCharStats', { words: countWords(ocrText), chars: ocrText.length })}
              </span>
            </div>

            <div className="flex items-center gap-1">
              {/* Multi-Engine OCR Toggle Button */}
              <button
                type="button"
                data-testid="ocr-panel-mode-toggle"
                onClick={() => handleToggleMultiOcr(!isMultiOcr)}
                className={`font-toggle-btn flex items-center gap-1 px-1.5 py-0.5 text-xs ${isMultiOcr ? 'active' : ''}`}
                style={isMultiOcr ? { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' } : undefined}
                title={t('tooltips.toggleMultiEngine')}
              >
                <Layers size={12} />
                <span>{isMultiOcr ? t('ocr.modeMultiEngine') : t('ocr.modeSingle')}</span>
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
                  className="icon-btn icon-btn-sm icon-btn-accent"
                  title={t('tooltips.swapTexts')}
                >
                  <ArrowRightLeft size={12} color="var(--accent)" />
                </button>
              )}

              <button
                type="button"
                onClick={toggleVoiceRecording}
                className={`icon-btn icon-btn-sm ${isRecording ? 'icon-btn-danger active animate-pulse' : 'icon-btn-danger'}`}
                title={isRecording ? t('tooltips.stopRecording') : t('tooltips.startRecording')}
              >
                {isRecording ? <MicOff size={12} color="var(--c-errored)" /> : <Mic size={12} />}
              </button>

              <button
                type="button"
                onClick={() => speakText(ocrText, settings.translation.source_language, settings.tts)}
                disabled={!ocrText.trim()}
                className="icon-btn icon-btn-sm icon-btn-info"
                title={t('tooltips.readAloud')}
              >
                <Volume2 size={12} />
              </button>

              <CopyButton
                text={ocrText}
                disabled={!ocrText.trim()}
                size={12}
                className="icon-btn icon-btn-sm icon-btn-success"
                title={t('tooltips.copyToClipboard')}
              >
                {(copied) =>
                  copied ? (
                    <span className="copied-badge">
                      <Check size={10} /> {t('common.copied')}
                    </span>
                  ) : (
                    <Copy size={12} />
                  )
                }
              </CopyButton>

              <button
                type="button"
                onClick={async () => {
                  if (!ocrText) return;
                  try {
                    const cleaned = await api.cleanText(ocrText, settings.ocr.text_clean);
                    setOcrText(cleaned);
                    setStatusMessage(t('ocr.statusTextCleaned'));
                  } catch (err) {
                    console.error('Failed to clean text:', err);
                  }
                }}
                disabled={!ocrText}
                className="icon-btn icon-btn-sm icon-btn-accent"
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
                className="icon-btn icon-btn-sm icon-btn-danger"
                title={t('tooltips.clearOcrText')}
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>

          {/* Multi-Engine OCR Selector Bar */}
          {isMultiOcr && (
            <div
              data-testid="ocr-multi-selector-bar"
              className="px-3 py-1.5 bg-[var(--bg-card)] border-b border-[var(--border)] flex flex-wrap items-center gap-1 text-[11px]"
            >
              <span className="text-[var(--fg-dim)] font-medium mr-1 flex items-center gap-1">
                <Layers size={11} color="var(--accent)" />{' '}
                {t('ocr.multiOcrBarLabel', { count: selectedMultiOcrEngines.length })}
              </span>
              {availableOcrEngines.map((p) => {
                const isSelected = selectedMultiOcrEngines.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleMultiOcrEngine(p.id)}
                    className={`px-1.5 py-0.2 rounded text-[10.5px] font-medium transition-all inline-flex items-center gap-1 ${
                      isSelected
                        ? 'bg-[var(--accent)] text-white shadow-xs'
                        : 'bg-[var(--bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] border border-[var(--border)]'
                    }`}
                  >
                    {isSelected ? (
                      <Check size={11} className="shrink-0" />
                    ) : (
                      <Plus size={11} className="shrink-0" />
                    )}
                    <span>{p.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="relative p-3 flex-1 flex flex-col min-h-0 bg-[var(--bg)] overflow-auto">
            {isMultiOcr ? (
              <MultiResultGrid
                items={mapMultiOcrToGridItems(multiOcrResults, t, ocrText)}
                emptyState={
                  <div className="editor-empty-state">
                    <Layers size={32} opacity={0.3} color="var(--accent)" />
                    <span className="font-semibold text-xs text-[var(--fg-heading)]">
                      {t('ocr.multiOcrTitle')}
                    </span>
                    <span className="text-[11.5px] max-w-sm text-center leading-relaxed text-[var(--fg-dim)]">
                      {t('ocr.multiOcrEmptyDesc')}
                    </span>
                  </div>
                }
                isMonoFont={isMono}
                isCopied={isCopied}
                onCopy={copyToClipboard}
                onSpeak={(txt) => speakText(txt, settings.translation.source_language, settings.tts)}
                onSetAsMain={async (item) => {
                  setOcrText(item.text);
                  setStatusMessage(t('ocr.statusSetMainOcr', { title: item.title }));
                  if (settings.translation.active_provider !== 'Disabled') {
                    await runTranslation(item.text);
                  }
                }}
                copyIdPrefix="multi-ocr"
                emptyPlaceholder={t('ocr.multiOcrEmptyPlaceholder')}
                defaultErrorMessage={t('ocr.multiOcrDefaultError')}
              />
            ) : (
              <>
                {!ocrText && (
                  <div className="editor-empty-state">
                    <Crop size={32} opacity={0.3} color="var(--accent)" />
                    <span className="font-semibold text-xs text-[var(--fg-heading)]">
                      {t('ocr.emptyOcrTitle')}
                    </span>
                    <span className="text-[11.5px] max-w-xs leading-relaxed text-[var(--fg-dim)]">
                      {t('ocr.emptyOcrHint', {
                        hotkey: settings.ui?.global_hotkey || 'Ctrl+Alt+Q',
                      })}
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
            {statusMessage && isOcrStatusError(statusMessage) ? (
              <button
                type="button"
                onClick={() => {
                  void writeTextToClipboard(statusMessage);
                  onOpenLogViewer?.();
                }}
                className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-red-950/40 border border-red-500/40 text-red-300 text-[11px] hover:bg-red-900/50 transition-colors max-w-[280px] text-left"
                title={t('ocr.openLogsErrorTooltip')}
              >
                <AlertCircle size={12} className="text-red-400 shrink-0" />
                <span className="truncate flex-1 font-medium">{statusMessage}</span>
                <span className="text-[10px] font-semibold text-red-200 shrink-0 flex items-center gap-0.5 underline">
                  <ScrollText size={11} />
                  <span>{t('ocr.logsBadge')}</span>
                </span>
              </button>
            ) : (
              <span
                className="text-[11px] text-[var(--fg-dim)] truncate max-w-[280px]"
                title={statusMessage || undefined}
              >
                {isMultiOcr ? (
                  <>
                    {t('ocr.footerOcrEnginesLabel')}{' '}
                    <strong className="text-[var(--fg-heading)]">
                      {selectedMultiOcrEngines.length}
                    </strong>
                  </>
                ) : (
                  <>
                    {t('ocr.footerOcrEngineLabel')}{' '}
                    <strong className="text-[var(--fg-heading)]">
                      {getOcrDisplayName(activeSingleOcrEngine)}
                    </strong>
                  </>
                )}
                {perfMetrics?.ocrMs ? ` (${perfMetrics.ocrMs}ms)` : ''}
                {pendingCount > 0 ? ` · ${t('ocr.queuePendingBadge', { count: pendingCount })}` : ''}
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
                  {t('ocr.rerunOcrBtn')}
                </button>
              )}
              <button
                type="button"
                onClick={() => runTranslation(ocrText)}
                disabled={!ocrText.trim() || isLoading}
                className="btn-secondary"
                style={{ padding: '3px 10px', fontSize: '11px' }}
              >
                {t('ocr.translateThisTextBtn')}
              </button>
            </div>
          </div>
        </div>

        {/* Right Card: Translated Text */}
        <div className="dense-card flex flex-col h-full">
          <div className="dense-card-header">
            <div className="dense-card-title">
              <Sparkles size={14} color="var(--accent)" />
              <h3 className="text-xs font-semibold">{t('ocr.translatedTextTitle')}</h3>
              <span className="text-[11px] text-[var(--fg-dim)] font-mono">
                {t('ocr.wordCharStats', {
                  words: countWords(translatedText),
                  chars: translatedText.length,
                })}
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
                <span>{isMultiEngine ? t('ocr.modeMultiEngine') : t('ocr.modeSingle')}</span>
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
                onClick={() => speakText(translatedText, settings.translation.target_language, settings.tts)}
                disabled={!translatedText.trim()}
                className="icon-btn icon-btn-sm icon-btn-info"
                title={t('tooltips.readAloud')}
              >
                <Volume2 size={12} />
              </button>

              <CopyButton
                text={translatedText}
                disabled={!translatedText.trim()}
                size={12}
                className="icon-btn icon-btn-sm icon-btn-success"
                title={t('tooltips.copyToClipboard')}
              >
                {(copied) =>
                  copied ? (
                    <span className="copied-badge">
                      <Check size={10} /> {t('common.copied')}
                    </span>
                  ) : (
                    <Copy size={12} />
                  )
                }
              </CopyButton>

              <button
                type="button"
                onClick={() => {
                  setTranslatedText('');
                  setMultiResults([]);
                }}
                disabled={!translatedText && multiResults.length === 0}
                className="icon-btn icon-btn-sm icon-btn-danger"
                title={t('tooltips.clearTranslatedText')}
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>

          {/* Multi-Engine Selector Bar */}
          {isMultiEngine && (
            <div className="px-3 py-1.5 bg-[var(--bg-card)] border-b border-[var(--border)] flex flex-wrap items-center gap-1 text-[11px]">
              <span className="text-[var(--fg-dim)] font-medium mr-1 flex items-center gap-1">
                <Layers size={11} color="var(--accent)" />{' '}
                {t('ocr.multiTranslatorBarLabel', { count: selectedMultiProviders.length })}
              </span>
              {[
                { id: 'GoogleFree', label: 'Google Free' },
                { id: 'DeepL', label: 'DeepL' },
                { id: 'OpenAI', label: 'OpenAI' },
                ...dynamicTranslators
                  .filter((d) => d.enabled && !d.id.toLowerCase().includes('template'))
                  .map((d) => ({ id: `dynamic:${d.id}`, label: d.name })),
              ].map((p) => {
                const isSelected = selectedMultiProviders.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleMultiProvider(p.id)}
                    className={`px-1.5 py-0.2 rounded text-[10.5px] font-medium transition-all inline-flex items-center gap-1 ${
                      isSelected
                        ? 'bg-[var(--accent)] text-white shadow-xs'
                        : 'bg-[var(--bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] border border-[var(--border)]'
                    }`}
                  >
                    {isSelected ? (
                      <Check size={11} className="shrink-0" />
                    ) : (
                      <Plus size={11} className="shrink-0" />
                    )}
                    <span>{p.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="relative p-3 flex-1 flex flex-col min-h-0 bg-[var(--bg)] overflow-auto">
            {isMultiEngine ? (
              <MultiResultGrid
                items={mapMultiTranslationToGridItems(multiResults, translatedText)}
                emptyState={
                  <div className="editor-empty-state">
                    <Layers size={32} opacity={0.3} color="var(--accent)" />
                    <span className="font-semibold text-xs text-[var(--fg-heading)]">
                      {t('ocr.multiTransTitle')}
                    </span>
                    <span className="text-[11.5px] max-w-sm text-center leading-relaxed text-[var(--fg-dim)]">
                      {t('ocr.multiTransEmptyDesc')}
                    </span>
                  </div>
                }
                isMonoFont={isMono}
                isCopied={isCopied}
                onCopy={copyToClipboard}
                onSpeak={(txt) => speakText(txt, settings.translation.target_language, settings.tts)}
                onSetAsMain={(item) => {
                  setTranslatedText(item.text);
                  setStatusMessage(t('ocr.statusSetMainTranslation', { title: item.title }));
                }}
                copyIdPrefix="multi-trans"
                defaultErrorMessage={t('ocr.multiTransDefaultError')}
              />
            ) : (
              <>
                {!translatedText && (
                  <div className="editor-empty-state">
                    <Sparkles size={28} opacity={0.3} color="var(--accent)" />
                    <span className="font-semibold text-xs text-[var(--fg-heading)]">
                      {t('ocr.emptyTranslationTitle')}
                    </span>
                    <span className="text-[11px] max-w-xs leading-relaxed text-[var(--fg-dim)]">
                      {t('ocr.footerProviderLabel')}{' '}
                      <strong className="text-[var(--fg-heading)]">
                        {settings.translation.active_provider}
                      </strong>
                      <br />
                      {t('ocr.directionLabel')}{' '}
                      <strong className="text-[var(--accent)] inline-flex items-center gap-1.5 align-middle">
                        <LocaleFlagIcon code={settings.translation.source_language} size={14} variant="circle" />
                        <span>{getLanguageDisplayName(settings.translation.source_language)}</span>
                        <ArrowRight size={11} className="shrink-0" />
                        <LocaleFlagIcon code={settings.translation.target_language} size={14} variant="circle" />
                        <span>{getLanguageDisplayName(settings.translation.target_language)}</span>
                      </strong>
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
                <>
                  {t('ocr.footerActiveEnginesLabel')}{' '}
                  <strong className="text-[var(--fg-heading)]">
                    {selectedMultiProviders.length}
                  </strong>
                </>
              ) : (
                <>
                  {t('ocr.footerProviderLabel')}{' '}
                  <strong className="text-[var(--fg-heading)]">
                    {settings.translation.active_provider}
                  </strong>
                </>
              )}
              {perfMetrics?.transMs ? ` (${perfMetrics.transMs}ms)` : ''}
            </span>
            <span className="text-[11px] text-[var(--fg-dim)] inline-flex items-center gap-1.5">
              <LocaleFlagIcon code={settings.translation.source_language} size={13} variant="circle" />
              <span>{getLanguageDisplayName(settings.translation.source_language)}</span>
              <ArrowRight size={10} className="shrink-0" />
              <LocaleFlagIcon code={settings.translation.target_language} size={13} variant="circle" />
              <span>{getLanguageDisplayName(settings.translation.target_language)}</span>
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
          setStatusMessage(t('ocr.statusSafeSwitchScreenOcr', { name: proc.name }));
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
