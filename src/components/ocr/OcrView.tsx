import { useTranslation } from '../../i18n';
import { memo, Suspense, useState, useRef, useEffect, useMemo, useCallback } from 'react';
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
  BookOpen,
  Eye,
  EyeOff,
  Database,
  RotateCcw,
  Bot,
  Images,
  Upload,
} from 'lucide-react';
import { LocaleFlagIcon, lazyWithRetry } from '../../shared-ui';
import { logger } from '../../services/logger';
import type {
  AppSettings,
  DynamicExtensionInfo,
  FullScreenCaptureResult,
  GlossaryEntry,
  HookProcessInfo,
  HookStatus,
  MultiOcrResult,
  MultiTranslationResult,
  TextHookEventPayload,
  NativePluginInfo,
} from '../../types';
import { api } from '../../api/tauri';
import { useModelDownloader } from '../../hooks/useModelDownloader';
import { useOcrVoiceCapture } from './useOcrVoiceCapture';
import { useOcrCapturePipeline } from './useOcrCapturePipeline';
import { soundEffects } from '../../shared-ui';
import { SearchableSelect, type SearchableSelectGroup } from '../common/SearchableSelect';
import { getLanguageDisplayName, loadLanguagePresets, type LanguagePreset } from '../../utils/languages';
import { applyGlossaryPostProcess, type QuickGlossaryDraft } from '../../utils/glossary';
import { getOcrDisplayName, buildTranslationSelectGroups, buildOcrSelectGroups, canonicalizeOcrId } from '../../utils/engineCategories';
import {
  getOcrModelConfig,
  setPluginFieldValue,
  getPluginDescriptor,
  resolvePluginModelId,
  type OcrModelConfig,
} from '../../utils/pluginSchemas';
import { MultiResultGrid } from '../common/MultiResultGrid';
import {
  mapMultiOcrToGridItems,
  mapMultiTranslationToGridItems,
} from '../../utils/multiResults';
import { CopyButton } from '../../shared-ui';
import { MiddleCardOcr } from './middleCards/MiddleCardOcr';
import { useClipboard } from '../../shared-ui';
import { writeTextToClipboard } from '../../shared-ui';
import { speakText } from '../../utils/speech';
import { OcrSourceCard, type OcrInputMode } from './OcrSourceCard';
import { OcrProviderCard } from './OcrProviderCard';
import { GameProfilesBar } from './GameProfilesBar';
import { OcrSessionControlsBar } from './OcrSessionControlsBar';
import {
  loadGameProfiles,
  saveGameProfiles,
  loadActiveGameProfileId,
  saveActiveGameProfileId,
  loadAutoSwitchProfilesEnabled,
  saveAutoSwitchProfilesEnabled,
  applyProfileToSettings,
  applyRoiSlotToSettings,
  matchProfileForWindow,
  type GameProfileRoiSlot,
  type GameSceneProfile,
} from '../../utils/gameProfiles';
import { isOcrStatusError } from './ocrTaskQueue';
import { useOcrTaskQueue } from './useOcrTaskQueue';
import { TextSelectionToolbar } from '../common/TextSelectionToolbar';
import {
  extractImageFilesFromTransfer,
  readImageFileAsDataUrl,
  stripDataUrlPrefix,
} from '../../utils/imageClipboard';
import type { ExplainNuanceRequest } from '../../utils/chatSessions';

interface OcrViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  onAddHistory: (item: OcrItemHistory) => void;
  onQuickAddGlossary?: (draft: QuickGlossaryDraft) => GlossaryEntry[] | null | Promise<GlossaryEntry[] | null>;
  onAskAiExplain?: (req: Omit<ExplainNuanceRequest, 'id'>) => void;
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
  thumbnail_base64?: string;
}

const loadBatchImageOcrModal = () =>
  import('./BatchImageOcrModal').then((m) => ({ default: m.BatchImageOcrModal }));
const loadLanguagePresetsModal = () =>
  import('./LanguagePresetsModal').then((m) => ({ default: m.LanguagePresetsModal }));

const BatchImageOcrModal = lazyWithRetry(loadBatchImageOcrModal, {
  label: 'BatchImageOcrModal',
  reloadPath: '/src/components/ocr/BatchImageOcrModal.tsx',
});
const LanguagePresetsModal = lazyWithRetry(loadLanguagePresetsModal, {
  label: 'LanguagePresetsModal',
  reloadPath: '/src/components/ocr/LanguagePresetsModal.tsx',
});
const TextHookerModal = lazyWithRetry(
  () => import('./TextHookerModal').then((m) => ({ default: m.TextHookerModal })),
  { label: 'TextHookerModal', reloadPath: '/src/components/ocr/TextHookerModal.tsx' }
);
const AntiCheatWarningModal = lazyWithRetry(
  () => import('./AntiCheatWarningModal').then((m) => ({ default: m.AntiCheatWarningModal })),
  { label: 'AntiCheatWarningModal', reloadPath: '/src/components/ocr/AntiCheatWarningModal.tsx' }
);
const QuickGlossaryModal = lazyWithRetry(
  () => import('../common/QuickGlossaryModal').then((m) => ({ default: m.QuickGlossaryModal })),
  { label: 'QuickGlossaryModal', reloadPath: '/src/components/common/QuickGlossaryModal.tsx' }
);
const ScreenSelectorModal = lazyWithRetry(
  () => import('./ScreenSelectorModal').then((m) => ({ default: m.ScreenSelectorModal })),
  { label: 'ScreenSelectorModal', reloadPath: '/src/components/ocr/ScreenSelectorModal.tsx' }
);
const SpeechRecordingsModal = lazyWithRetry(
  () => import('./SpeechRecordingsModal').then((m) => ({ default: m.SpeechRecordingsModal })),
  { label: 'SpeechRecordingsModal', reloadPath: '/src/components/ocr/SpeechRecordingsModal.tsx' }
);

const loadMiddleCardVoice = () =>
  import('./middleCards/MiddleCardVoice').then((m) => ({ default: m.MiddleCardVoice }));
const loadMiddleCardGameHook = () =>
  import('./middleCards/MiddleCardGameHook').then((m) => ({ default: m.MiddleCardGameHook }));
const loadMiddleCardClipboard = () =>
  import('./middleCards/MiddleCardClipboard').then((m) => ({ default: m.MiddleCardClipboard }));
const loadMiddleCardTextInput = () =>
  import('./middleCards/MiddleCardTextInput').then((m) => ({ default: m.MiddleCardTextInput }));

const MiddleCardVoice = lazyWithRetry(loadMiddleCardVoice, {
  label: 'MiddleCardVoice',
  reloadPath: '/src/components/ocr/middleCards/MiddleCardVoice.tsx',
});
const MiddleCardGameHook = lazyWithRetry(loadMiddleCardGameHook, {
  label: 'MiddleCardGameHook',
  reloadPath: '/src/components/ocr/middleCards/MiddleCardGameHook.tsx',
});
const MiddleCardClipboard = lazyWithRetry(loadMiddleCardClipboard, {
  label: 'MiddleCardClipboard',
  reloadPath: '/src/components/ocr/middleCards/MiddleCardClipboard.tsx',
});
const MiddleCardTextInput = lazyWithRetry(loadMiddleCardTextInput, {
  label: 'MiddleCardTextInput',
  reloadPath: '/src/components/ocr/middleCards/MiddleCardTextInput.tsx',
});

const prefetchedInputModes = new Set<OcrInputMode>();
function prefetchMiddleCard(mode: OcrInputMode) {
  if (mode === 'screen' || prefetchedInputModes.has(mode)) return;
  prefetchedInputModes.add(mode);
  if (mode === 'voice') void loadMiddleCardVoice().catch(() => {});
  else if (mode === 'game_hook') void loadMiddleCardGameHook().catch(() => {});
  else if (mode === 'clipboard') void loadMiddleCardClipboard().catch(() => {});
  else if (mode === 'text') void loadMiddleCardTextInput().catch(() => {});
}

export const OcrView = memo(({
  settings,
  onUpdateSettings,
  onAddHistory,
  onQuickAddGlossary,
  onAskAiExplain,
  onStatusChange,
  initialOcrText,
  onClearInitialOcrText,
  onShowToast,
  onOpenLogViewer,
}: OcrViewProps) => {
  const { t, i18n } = useTranslation();

  const [ocrText, setOcrText] = useState('');
  const [translatedText, setTranslatedText] = useState('');
  const [glossaryDraft, setGlossaryDraft] = useState<QuickGlossaryDraft | null>(null);
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [hasOpenedBatchModal, setHasOpenedBatchModal] = useState(false);
  const [showRecordingsModal, setShowRecordingsModal] = useState(false);
  const [hasOpenedRecordingsModal, setHasOpenedRecordingsModal] = useState(false);
  const [batchPreloadFiles, setBatchPreloadFiles] = useState<File[]>([]);
  const [isImageDragOver, setIsImageDragOver] = useState(false);
  const dragDepthRef = useRef(0);
  const editorsContainerRef = useRef<HTMLDivElement | null>(null);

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

  // Game / Scene Profiles state
  const [gameProfiles, setGameProfiles] = useState<GameSceneProfile[]>(() => loadGameProfiles());
  const [activeGameProfileId, setActiveGameProfileId] = useState<string | null>(() =>
    loadActiveGameProfileId()
  );
  const [autoSwitchProfiles, setAutoSwitchProfiles] = useState<boolean>(() =>
    loadAutoSwitchProfilesEnabled()
  );
  const [detectedWindowLabel, setDetectedWindowLabel] = useState<string | null>(null);
  const syncProfilePipelineRef = useRef<(profile: GameSceneProfile) => void>(() => {});

  const handleSelectGameProfile = useCallback(
    (profile: GameSceneProfile) => {
      const updated = applyProfileToSettings(settings, profile);
      onUpdateSettings(updated);
      setActiveGameProfileId(profile.id);
      saveActiveGameProfileId(profile.id);
      syncProfilePipelineRef.current(profile);
      setStatusMessage(t('ocr.gameProfileAppliedStatus', { name: profile.name }));
    },
    [settings, onUpdateSettings, setStatusMessage, t]
  );

  const handleSaveGameProfiles = useCallback(
    (nextProfiles: GameSceneProfile[], newActiveId: string | null) => {
      setGameProfiles(nextProfiles);
      saveGameProfiles(nextProfiles);
      setActiveGameProfileId(newActiveId);
      saveActiveGameProfileId(newActiveId);
    },
    []
  );

  const handleSelectRoiSlot = useCallback(
    (slot: GameProfileRoiSlot) => {
      const updatedSettings = applyRoiSlotToSettings(settings, slot);
      onUpdateSettings(updatedSettings);
      if (activeGameProfileId) {
        const nextProfiles = gameProfiles.map((p) =>
          p.id === activeGameProfileId
            ? { ...p, activeRoiSlotId: slot.id, roiBounds: slot.bounds, roiMode: 'saved' as const }
            : p
        );
        setGameProfiles(nextProfiles);
        saveGameProfiles(nextProfiles);
      }
      setStatusMessage(t('ocr.roiSlotActivatedStatus', { name: slot.name }));
    },
    [settings, onUpdateSettings, activeGameProfileId, gameProfiles, setStatusMessage, t]
  );

  const handleToggleAutoSwitch = useCallback(() => {
    setAutoSwitchProfiles((prev) => {
      const next = !prev;
      saveAutoSwitchProfilesEnabled(next);
      if (!next) setDetectedWindowLabel(null);
      return next;
    });
  }, []);

  // Sync profiles created from other views (e.g. Benchmark Advisor "Save as Profile")
  useEffect(() => {
    const onProfilesUpdated = (e: Event) => {
      const custom = e as CustomEvent<GameSceneProfile[]>;
      if (Array.isArray(custom.detail)) {
        setGameProfiles(custom.detail);
      } else {
        setGameProfiles(loadGameProfiles());
      }
    };
    window.addEventListener('visiglot-game-profiles-updated', onProfilesUpdated);
    return () => window.removeEventListener('visiglot-game-profiles-updated', onProfilesUpdated);
  }, []);

  // Multi-ROI slot hotkeys (Alt+1..6)
  const handleSelectRoiSlotRef = useRef(handleSelectRoiSlot);
  useEffect(() => {
    handleSelectRoiSlotRef.current = handleSelectRoiSlot;
  }, [handleSelectRoiSlot]);

  useEffect(() => {
    const activeProfile = gameProfiles.find((p) => p.id === activeGameProfileId);
    const slots = activeProfile?.roiSlots;
    if (!slots || slots.length === 0) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const num = Number(e.key);
      if (!Number.isInteger(num) || num < 1 || num > 6) return;
      const targetSlot = slots.find((s, idx) => (s.shortcutIndex ?? idx + 1) === num);
      if (targetSlot) {
        e.preventDefault();
        handleSelectRoiSlotRef.current(targetSlot);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gameProfiles, activeGameProfileId]);

  // Auto-Switch Game Profiles based on active foreground OS window/process
  const handleSelectGameProfileRef = useRef(handleSelectGameProfile);
  useEffect(() => {
    handleSelectGameProfileRef.current = handleSelectGameProfile;
  }, [handleSelectGameProfile]);

  useEffect(() => {
    if (!autoSwitchProfiles) return;

    const controller = new AbortController();
    const pollWindow = async () => {
      try {
        const info = await api.getForegroundWindowInfo();
        if (controller.signal.aborted || !info) return;
        const label = info.process_name || info.title || '';
        setDetectedWindowLabel(label || null);
        const matched = matchProfileForWindow(gameProfiles, info.process_name, info.title);
        if (matched && matched.id !== activeGameProfileId) {
          handleSelectGameProfileRef.current(matched);
          onShowToast?.(
            t('ocr.gameProfileAutoSwitchedToast', {
              profile: matched.name,
              window: label,
            }),
            'info'
          );
        }
      } catch {
        // Ignore transient OS window query errors
      }
    };

    const timer = setInterval(() => {
      void pollWindow();
    }, 2500);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [autoSwitchProfiles, gameProfiles, activeGameProfileId, onShowToast, t]);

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

  const toggleMultiOcrEngine = useCallback(
    (id: string) => {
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
            one_ocr: updated.includes('one_ocr'),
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
    },
    [settings, onUpdateSettings]
  );

  const handleToggleMultiOcr = useCallback(
    (enabled: boolean) => {
      setIsMultiOcr(enabled);
      onUpdateSettings({
        ...settings,
        ocr: {
          ...settings.ocr,
          is_multi_engine: enabled,
        },
      });
    },
    [settings, onUpdateSettings]
  );

  const setActiveSingleOcrEngine = useCallback(
    (engineId: string) => {
      const canonical = canonicalizeOcrId(engineId);
      onUpdateSettings({
        ...settings,
        ocr: {
          ...settings.ocr,
          active_engine: canonical,
          windows_local: canonical === 'windows_ocr',
          one_ocr: canonical === 'one_ocr',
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
      logger.debug('OcrView', `Failed to check model status ${engine}:${modelId}: ${err}`);
    },
    onSubscribeError: (err) => {
      logger.debug('OcrView', `Failed to attach model progress listener: ${err}`);
    },
    onDownloadStart: (engine, modelId) => {
      logger.info('OcrView', `Started downloading OCR model ${engine}:${modelId}...`);
    },
    onDownloadSuccess: () => {
      soundEffects.playSuccessChime();
    },
    onDownloadError: (engine, modelId, err) => {
      logger.error('OcrView', `Model download error ${engine}:${modelId}: ${err}`);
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

  const inPlaceSupportedOcrIds = [
    'windows_ocr',
    'one_ocr',
    'google_free',
    'google_vision_ocr',
    'mirage_ocr',
    'rapid_ocr',
    'pp_ocrv6',
    'pp_doclayout',
  ];
  const isCurrentInPlaceSupported = isMultiOcr
    ? selectedMultiOcrEngines.some((id) => inPlaceSupportedOcrIds.includes(canonicalizeOcrId(id)))
    : inPlaceSupportedOcrIds.includes(canonicalizeOcrId(activeSingleOcrEngine));

  const renderOcrModelSelector = useCallback(
    (cfg: OcrModelConfig, isMulti: boolean) => {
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
                  ? t('ocr.modelVariantForEngine', { engine: cfg.engineTitle, defaultValue: 'Model variant ({{engine}})' })
                  : t('ocr.modelVariant', { defaultValue: 'Model variant' })}:
              </span>
            </label>

            {/* Status Badge & Download Action & In-Place Indicator */}
            <div className="flex items-center gap-1.5 shrink-0 leading-none">
              {isCurrentInPlaceSupported && (
                <span
                  className="inline-flex items-center gap-1 text-[10.5px] text-purple-400 font-medium leading-none mr-1"
                  title={t('tooltips.inPlaceOcrSupported', { defaultValue: 'Engine supports rendering translated text directly on the image (In-Place)' })}
                >
                  <Gamepad2 size={11} />
                  <span>{t('ocr.supportsInPlace', { defaultValue: 'Supports In-Place' })}</span>
                </span>
              )}
              {isDownloading ? (
                <span className="inline-flex items-center gap-1 text-[10.5px] text-[var(--accent)] font-medium leading-none animate-pulse">
                  <RefreshCw size={10} className="animate-spin" />
                  <span>{progress ? `${progress.percent}%` : t('common.downloading', { defaultValue: 'Downloading...' })}</span>
                </span>
              ) : status ? (
                status.installed ? (
                  <span className="inline-flex items-center gap-1 text-[10.5px] text-emerald-400 font-medium leading-none">
                    <Check size={11} />
                    <span>{t('ocr.modelReady', { defaultValue: 'Ready' })}</span>
                  </span>
                ) : (
                  <div className="flex items-center gap-1 leading-none">
                    <span className="inline-flex items-center gap-1 text-[10.5px] text-amber-400 font-medium leading-none">
                      <AlertCircle size={10} />
                      <span>{t('ocr.needsDownload', { defaultValue: 'Download required' })}</span>
                    </span>
                    {cfg.canDownload && (
                      <button
                        type="button"
                        onClick={() => handleDownloadModel(cfg.engineId, cfg.modelId)}
                        className="px-1.5 py-0.2 rounded text-[10px] font-medium bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white shadow-xs flex items-center gap-0.5 transition-all cursor-pointer leading-none"
                        title={t('ocr.downloadModelTooltip', { defaultValue: 'Download weights for selected model' })}
                      >
                        <Download size={10} />
                        <span>{t('ocr.downloadModel', { defaultValue: 'Download' })}</span>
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
                placeholder={t('ocr.selectModel', { defaultValue: 'Select OCR model...' })}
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
                  title={t('ocr.hardwareCpuTooltip', { defaultValue: 'CPU (Multi-threaded, safe for games — 0% GPU load)' })}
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
                  title={t('ocr.hardwareGpuTooltip', { defaultValue: 'GPU (DirectML — DirectX 12 acceleration)' })}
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
    },
    [
      modelStatuses,
      modelDownloading,
      modelProgresses,
      isCurrentInPlaceSupported,
      handleDownloadModel,
      handleSelectModel,
      handleSelectDevice,
      t,
    ]
  );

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

  const toggleHideUnreadyOcr = useCallback(() => {
    setHideUnreadyOcr((prev) => {
      const next = !prev;
      localStorage.setItem('ocr_hide_unready', String(next));
      return next;
    });
  }, []);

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
        locale: i18n.language,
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
      i18n.language,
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
            locale: i18n.language,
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
      i18n.language,
    ]
  );

  const availableOcrEngines = useMemo(() => {
    return ocrGroups.flatMap((g) => g.options).map((opt) => ({
      id: opt.value,
      label: opt.label,
      tag: opt.badge || t('engineMeta.badges.local'),
    }));
  }, [ocrGroups, t]);

  const hiddenCount = useMemo(() => {
    const totalOptions = allOcrGroups.reduce((acc, g) => acc + g.options.length, 0);
    const visibleOptions = ocrGroups.reduce((acc, g) => acc + g.options.length, 0);
    return Math.max(0, totalOptions - visibleOptions);
  }, [allOcrGroups, ocrGroups]);

  // isCurrentInPlaceSupported computed earlier for renderOcrModelSelector memoization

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

  const toggleHideUnreadyTranslation = useCallback(() => {
    setHideUnreadyTranslation((prev) => {
      const next = !prev;
      localStorage.setItem('translation_hide_unready', String(next));
      return next;
    });
  }, []);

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
        locale: i18n.language,
      }),
    [
      dynamicTranslators,
      nativeTranslatorPlugins,
      settings.disabled_plugins,
      settings.translation.deepl_api_key,
      settings.translation.openai_api_key,
      settings.translation.openai_api_url,
      settings.llm?.api_key,
      i18n.language,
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
            locale: i18n.language,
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
      i18n.language,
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

  // Input source mode
  const [inputMode, setInputMode] = useState<OcrInputMode>('screen');

  // Game Text Hooker state
  const [hookStatus, setHookStatus] = useState<HookStatus>({ is_attached: false });
  const [showHookModal, setShowHookModal] = useState(false);
  const [hookableProcesses, setHookableProcesses] = useState<HookProcessInfo[]>([]);
  const [isFetchingProcesses, setIsFetchingProcesses] = useState(false);
  const [antiCheatWarningProc, setAntiCheatWarningProc] = useState<HookProcessInfo | null>(null);

  const runTranslationForHookRef = useRef<(text: string) => Promise<void>>(async () => {});

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<TextHookEventPayload>('text_hook_received', async (event) => {
      const { text, process_name } = event.payload;
      if (!text || !text.trim()) return;
      setOcrText(text);
      setStatusMessage(t('ocr.statusGameHookCaptured', { process: process_name }));

      if (settings.translation.active_provider !== 'Disabled') {
        try {
          // Route Game Text Hooker through the full pipeline (TM, Glossary, Failover, Rolling Context, History, Auto-TTS, HUD)
          await runTranslationForHookRef.current(text);
        } catch (err) {
          console.error('Failed to auto-translate game hook text:', err);
        }
      }
    }).then((unsub) => {
      unlisten = unsub;
    });

    api.getTextHookStatus().then(setHookStatus).catch(() => {});

    return () => {
      if (unlisten) unlisten();
    };
  }, [settings.translation.active_provider, setStatusMessage, t]);

  const refreshHookableProcesses = useCallback(async () => {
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
  }, [setStatusMessage, t]);

  const handleAttachProcess = useCallback(
    async (proc: HookProcessInfo) => {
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
    },
    [setStatusMessage, t]
  );

  const handleDetachProcess = useCallback(async () => {
    try {
      await api.detachTextHook();
      setHookStatus({ is_attached: false });
      setStatusMessage(t('ocr.statusHookDetached'));
    } catch (err) {
      console.error('Failed to detach process:', err);
    }
  }, [setStatusMessage, t]);

  const toggleVoiceRecordingRef = useRef<() => void>(() => {});

  const {
    handleStart,
    handleRegionSelected,
    handleReRunOcr,
    runTranslation,
    handleTranslateClipboardNow,
    tmEnabled,
    toggleTmEnabled,
    clearTmCache,
    tmStats,
    lastTmHit,
    isWatchingRoi,
    watchStatus,
    toggleWatchRoi,
    rollingContextEnabled,
    rollingContextCount,
    setRollingContextEnabled,
    toggleRollingContextEnabled,
    clearRollingContext,
    fallbackProviders,
    updateFallbackProviders,
    lastFailoverNotice,
  } = useOcrCapturePipeline({
    settings,
    inputMode,
    ocrText,
    setOcrText,
    setTranslatedText,
    setIsLoading,
    setStatusMessage,
    setPerfMetrics,
    setCaptureModalData,
    isMultiOcr,
    activeSingleOcrEngine,
    selectedMultiOcrEngines,
    setMultiOcrResults,
    lastCapturedImage,
    setLastCapturedImage,
    isMultiEngine,
    selectedMultiProviders,
    setMultiResults,
    enqueueTask,
    copyToClipboard,
    onAddHistory,
    onShowToast,
    onToggleVoiceRecording: () => toggleVoiceRecordingRef.current(),
    t,
  });

  useEffect(() => {
    runTranslationForHookRef.current = (text: string) => runTranslation(text);
  });

  useEffect(() => {
    syncProfilePipelineRef.current = (profile: GameSceneProfile) => {
      if (profile.rollingContextEnabled !== undefined) {
        setRollingContextEnabled(profile.rollingContextEnabled);
      }
      if (profile.fallbackProviders && profile.fallbackProviders.length > 0) {
        updateFallbackProviders(profile.fallbackProviders);
      }
    };
  }, [setRollingContextEnabled, updateFallbackProviders]);

  const {
    isRecording,
    audioVolume,
    recordingSeconds,
    transcribeAudioFile,
    toggleVoiceRecording,
  } = useOcrVoiceCapture({
    settings,
    setOcrText,
    setIsLoading,
    setStatusMessage,
    runTranslation,
    t,
  });

  const handleStartRef = useRef(handleStart);
  const handleTranslateClipboardNowRef = useRef(handleTranslateClipboardNow);
  const transcribeAudioFileRef = useRef(transcribeAudioFile);
  useEffect(() => {
    toggleVoiceRecordingRef.current = toggleVoiceRecording;
    handleStartRef.current = handleStart;
    handleTranslateClipboardNowRef.current = handleTranslateClipboardNow;
    transcribeAudioFileRef.current = transcribeAudioFile;
  }, [toggleVoiceRecording, handleStart, handleTranslateClipboardNow, transcribeAudioFile]);

  // Accept dragged-and-dropped audio files via Tauri native drag-drop paths when OCR tab is visible
  useEffect(() => {
    const AUDIO_EXT_RE = /\.(mp3|m4a|aac|wav|flac|ogg|oga|opus|aif|aiff|webm)$/i;
    const lifecycle = { mounted: true, unlisten: null as (() => void) | null };

    const bindAudioDrop = async () => {
      try {
        const { getCurrentWebview } = await import('@tauri-apps/api/webview');
        const webview = getCurrentWebview();
        if (!webview || typeof webview.onDragDropEvent !== 'function') return;
        const unlisten = await webview.onDragDropEvent((event) => {
          if (!lifecycle.mounted || showBatchModal) return;
          if (!editorsContainerRef.current || editorsContainerRef.current.offsetParent === null) {
            return;
          }
          const payload = event.payload;
          if (payload.type === 'drop' && Array.isArray(payload.paths) && payload.paths.length > 0) {
            const audioPaths = payload.paths.filter((p) => AUDIO_EXT_RE.test(p));
            if (audioPaths.length === 0) return;
            for (const audioPath of audioPaths) {
              const name = audioPath.split(/[\\/]/).pop() || audioPath;
              void enqueueTask('ocr_rerun', name, () => transcribeAudioFileRef.current(audioPath));
            }
          }
        });
        if (lifecycle.mounted) {
          lifecycle.unlisten = unlisten;
        } else {
          unlisten();
        }
      } catch {
        // Non-Tauri browser preview ignores native path drop
      }
    };

    void bindAudioDrop();
    return () => {
      lifecycle.mounted = false;
      lifecycle.unlisten?.();
    };
  }, [enqueueTask, showBatchModal]);

  const handleToggleVoiceRecordingStable = useCallback(() => {
    toggleVoiceRecordingRef.current();
  }, []);

  const handleStartStable = useCallback(() => {
    void handleStartRef.current();
  }, []);

  const handleTranslateClipboardNowStable = useCallback(() => {
    void handleTranslateClipboardNowRef.current();
  }, []);

  const handleOpenPresetsModal = useCallback(() => {
    void loadLanguagePresetsModal().catch(() => {});
    setShowPresetModal(true);
  }, []);

  const handleOpenHookModal = useCallback(() => {
    setShowHookModal(true);
    void refreshHookableProcesses();
  }, [refreshHookableProcesses]);

  const handleOpenBatchModal = useCallback(() => {
    setHasOpenedBatchModal(true);
    setShowBatchModal(true);
  }, []);

  const hasOcrText = ocrText.trim().length > 0;

  const gameProfilesHeaderSlot = useMemo(
    () => (
      <GameProfilesBar
        variant="header"
        settings={settings}
        profiles={gameProfiles}
        activeProfileId={activeGameProfileId}
        onSelectProfile={handleSelectGameProfile}
        onSaveProfiles={handleSaveGameProfiles}
        onSelectRoiSlot={handleSelectRoiSlot}
        autoSwitchEnabled={autoSwitchProfiles}
        onToggleAutoSwitch={handleToggleAutoSwitch}
        detectedWindowLabel={detectedWindowLabel}
      />
    ),
    [
      settings,
      gameProfiles,
      activeGameProfileId,
      handleSelectGameProfile,
      handleSaveGameProfiles,
      handleSelectRoiSlot,
      autoSwitchProfiles,
      handleToggleAutoSwitch,
      detectedWindowLabel,
    ]
  );

  const countWords = (text: string) => {
    const trimmed = text.trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  };

  const swapLanguages = useCallback(() => {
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
  }, [settings, onUpdateSettings]);

  const handleSwapTexts = () => {
    const prevOcr = ocrText;
    const prevTrans = translatedText;
    setOcrText(prevTrans);
    setTranslatedText(prevOcr);
    swapLanguages();
    setStatusMessage(t('ocr.statusSwappedTexts'));
  };

  const handleConsumeBatchPreload = useCallback(() => {
    setBatchPreloadFiles([]);
  }, []);

  const handleProcessPastedOrDroppedImages = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;

      if (files.length > 1) {
        setBatchPreloadFiles(files);
        setHasOpenedBatchModal(true);
        setShowBatchModal(true);
        return;
      }

      const file = files[0];
      setIsLoading(true);
      setStatusMessage(
        t('ocr.pastedImageProcessing', { name: file.name || 'clipboard.png' })
      );
      soundEffects.playShutterSound();
      const t0 = performance.now();

      try {
        const dataUrl = await readImageFileAsDataUrl(file);
        const base64Payload = stripDataUrlPrefix(dataUrl);
        setLastCapturedImage(base64Payload);

        const ocrRes = await api.ocrImageStructured(
          base64Payload,
          settings.translation.source_language,
          activeSingleOcrEngine
        );
        const ocrMs = Math.round(performance.now() - t0);
        const recognized = (ocrRes.recognized_text || '').trim();
        setOcrText(recognized);
        setPerfMetrics({ ocrMs });

        if (recognized) {
          soundEffects.playSuccessChime();
          setStatusMessage(t('ocr.pastedImageDone'));
          if (settings.translation.active_provider !== 'Disabled') {
            await runTranslation(recognized, undefined, ocrRes.lines, ocrRes.color_profile);
          }
        } else {
          setStatusMessage(t('ocr.pastedImageDone'));
        }
      } catch (err) {
        logger.error('OCR', 'Failed to run OCR on pasted/dropped image', err);
        soundEffects.playErrorTone();
        setStatusMessage(t('ocr.pastedImageError', { error: String(err) }));
      } finally {
        setIsLoading(false);
      }
    },
    [
      activeSingleOcrEngine,
      runTranslation,
      setLastCapturedImage,
      setPerfMetrics,
      settings.translation.active_provider,
      settings.translation.source_language,
      setStatusMessage,
      t,
    ]
  );

  // Global Ctrl+V image paste handler while OCR view is visible (and Batch modal is closed)
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (showBatchModal) return;
      if (!editorsContainerRef.current || editorsContainerRef.current.offsetParent === null) {
        return;
      }
      const files = extractImageFilesFromTransfer(e.clipboardData);
      if (files.length === 0) return;
      e.preventDefault();
      void handleProcessPastedOrDroppedImages(files);
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [showBatchModal, handleProcessPastedOrDroppedImages]);

  return (
    <div
      data-testid="ocr-view-root"
      onDragEnter={(e) => {
        if (showBatchModal) return;
        const hasFiles = Array.from(e.dataTransfer?.types || []).includes('Files');
        if (!hasFiles) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setIsImageDragOver(true);
      }}
      onDragOver={(e) => {
        if (showBatchModal) return;
        const hasFiles = Array.from(e.dataTransfer?.types || []).includes('Files');
        if (!hasFiles) return;
        e.preventDefault();
      }}
      onDragLeave={(e) => {
        if (showBatchModal) return;
        const hasFiles = Array.from(e.dataTransfer?.types || []).includes('Files');
        if (!hasFiles) return;
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) {
          setIsImageDragOver(false);
        }
      }}
      onDrop={(e) => {
        if (showBatchModal) return;
        dragDepthRef.current = 0;
        setIsImageDragOver(false);
        const files = extractImageFilesFromTransfer(e.dataTransfer);
        if (files.length === 0) return;
        e.preventDefault();
        void handleProcessPastedOrDroppedImages(files);
      }}
      className="relative flex flex-col h-full overflow-y-auto p-3 gap-2.5"
    >
      {/* Drag & Drop Image Overlay */}
      {isImageDragOver && (
        <div
          data-testid="ocr-image-drop-overlay"
          className="fixed inset-0 z-40 pointer-events-none flex items-center justify-center bg-[var(--bg)]/80 backdrop-blur-xs p-6"
        >
          <div className="rounded-2xl border-2 border-dashed border-[var(--accent)] bg-[var(--panel)]/95 px-10 py-8 shadow-2xl flex flex-col items-center gap-3 text-center max-w-md">
            <div className="w-12 h-12 rounded-xl bg-[var(--accent)]/15 border border-[var(--accent)]/40 flex items-center justify-center text-[var(--accent)]">
              <Upload size={24} />
            </div>
            <div className="text-sm font-semibold text-[var(--fg-heading)]">
              {t('ocr.dropImageOverlayTitle')}
            </div>
            <div className="text-xs text-[var(--fg-dim)] leading-relaxed">
              {t('ocr.dropImageOverlayDesc')}
            </div>
          </div>
        </div>
      )}

      {/* Interactive Selection Canvas Modal */}
      {captureModalData && (
        <Suspense fallback={null}>
          <ScreenSelectorModal
            captureData={captureModalData}
            onSelect={handleRegionSelected}
            onCancel={() => setCaptureModalData(null)}
          />
        </Suspense>
      )}

      {/* Top 3 Cards in High-Density Studio Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 items-stretch">
        {/* Card 1: Input Mode & HUD Presentation (with compact Game Profiles in header) */}
        <OcrSourceCard
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          inputMode={inputMode}
          onSelectInputMode={setInputMode}
          onPrefetchInputMode={prefetchMiddleCard}
          hookStatus={hookStatus}
          isRecording={isRecording}
          recordingSeconds={recordingSeconds}
          isCurrentInPlaceSupported={isCurrentInPlaceSupported}
          headerSlot={gameProfilesHeaderSlot}
        />

        {/* Card 2: Dynamic Middle Card depending on inputMode */}
        {inputMode === 'screen' ? (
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
        ) : (
          <Suspense fallback={<div className="dense-card flex flex-col h-full min-w-0" />}>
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
                onTranscribeAudioFile={transcribeAudioFile}
                onOpenRecordingsHistory={() => {
                  setHasOpenedRecordingsModal(true);
                  setShowRecordingsModal(true);
                }}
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
            ) : (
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
            )}
          </Suspense>
        )}

        {/* Card 3: Translation Provider & Language Selection */}
        <OcrProviderCard
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          inputMode={inputMode}
          isLoading={isLoading}
          hasOcrText={hasOcrText}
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
          onOpenPresetsModal={handleOpenPresetsModal}
          onToggleVoiceRecording={handleToggleVoiceRecordingStable}
          onDetachProcess={handleDetachProcess}
          onOpenHookModal={handleOpenHookModal}
          onTranslateClipboardNow={handleTranslateClipboardNowStable}
          onStart={handleStartStable}
        />
      </div>

      

      {/* Main Dual Text Editors in High-Density Studio Layout */}
      <div
        ref={editorsContainerRef}
        className="grid grid-cols-1 md:grid-cols-2 gap-2.5 flex-1 min-h-[360px]"
      >
        {/* Left Card: OCR Text */}
        <div className="dense-card flex flex-col h-full">
          <div className="dense-card-header flex-wrap gap-y-1.5">
            <div className="dense-card-title flex-wrap">
              <Layers size={14} color="var(--accent)" className="shrink-0" />
              <h3 className="text-xs font-semibold whitespace-nowrap">{t('ocr.recognizedTextTitle')}</h3>
              <span className="text-[11px] text-[var(--fg-dim)] font-mono whitespace-nowrap">
                {t('ocr.wordCharStats', { words: countWords(ocrText), chars: ocrText.length })}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1">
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
                  data-testid="ocr-source-textarea"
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
              {inputMode === 'screen' && (
                <button
                  type="button"
                  data-testid="ocr-watch-roi-toggle"
                  aria-pressed={isWatchingRoi}
                  onClick={toggleWatchRoi}
                  className={`btn-secondary inline-flex items-center gap-1 ${
                    isWatchingRoi ? '!border-[var(--accent)] !text-[var(--accent)]' : ''
                  }`}
                  style={{ padding: '3px 8px', fontSize: '11px' }}
                  title={t('ocr.watchRoiTooltip')}
                >
                  {isWatchingRoi ? (
                    <EyeOff size={11} className="animate-pulse shrink-0" />
                  ) : (
                    <Eye size={11} className="shrink-0" />
                  )}
                  <span>
                    {isWatchingRoi
                      ? t('ocr.watchRoiActiveBtn', { status: watchStatus })
                      : t('ocr.watchRoiBtn')}
                  </span>
                </button>
              )}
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
                data-testid="ocr-open-batch-btn"
                onMouseEnter={() => {
                  void loadBatchImageOcrModal().catch(() => {});
                }}
                onClick={handleOpenBatchModal}
                className="btn-secondary flex items-center gap-1"
                style={{ padding: '3px 8px', fontSize: '11px' }}
                title={t('ocr.batchOpenBtnTooltip')}
              >
                <Images size={11} className="text-[var(--accent)] shrink-0" />
                <span>{t('ocr.batchOpenBtn')}</span>
              </button>
              <button
                type="button"
                data-testid="ocr-translate-now-btn"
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
        <div className="dense-card !overflow-visible flex flex-col h-full">
          <div className="dense-card-header flex-wrap gap-y-1.5">
            <div className="dense-card-title flex-wrap">
              <Sparkles size={14} color="var(--accent)" className="shrink-0" />
              <h3 className="text-xs font-semibold whitespace-nowrap">{t('ocr.translatedTextTitle')}</h3>
              <span className="text-[11px] text-[var(--fg-dim)] font-mono whitespace-nowrap">
                {t('ocr.wordCharStats', {
                  words: countWords(translatedText),
                  chars: translatedText.length,
                })}
              </span>
              {lastTmHit && (
                <span
                  data-testid="ocr-tm-hit-badge"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 text-[10px] font-mono font-medium whitespace-nowrap shrink-0"
                  title={t('ocr.tmHitBadgeTooltip')}
                >
                  <Database size={10} className="shrink-0" />
                  <span>
                    {lastTmHit.matchType === 'exact'
                      ? t('ocr.tmHitExactBadge')
                      : t('ocr.tmHitFuzzyBadge', { pct: lastTmHit.similarityPct })}
                  </span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {lastTmHit && ocrText.trim() && (
                <button
                  type="button"
                  data-testid="ocr-force-retranslate-btn"
                  onClick={() => runTranslation(ocrText, undefined, undefined, undefined, undefined, true)}
                  disabled={isLoading}
                  className="font-toggle-btn flex items-center gap-1 px-1.5 py-0.5 text-xs whitespace-nowrap shrink-0 disabled:opacity-40"
                  title={t('ocr.tmForceRetranslateTooltip')}
                >
                  <RotateCcw size={11} className="text-[var(--accent)] shrink-0" />
                  <span>{t('ocr.tmForceRetranslateBtn')}</span>
                </button>
              )}
              {/* Explain Nuances in AI Assistant */}
              {onAskAiExplain && (
                <button
                  type="button"
                  data-testid="ocr-explain-ai-btn"
                  onClick={() =>
                    onAskAiExplain({
                      sourceText: ocrText.trim(),
                      translatedText: translatedText.trim(),
                      sourceLang: settings.translation.source_language,
                      targetLang: settings.translation.target_language,
                      origin: 'ocr',
                    })
                  }
                  disabled={!ocrText.trim()}
                  className="font-toggle-btn flex items-center gap-1 px-1.5 py-0.5 text-xs whitespace-nowrap shrink-0 disabled:opacity-40"
                  title={t('chat.explainInAiTooltip')}
                >
                  <Bot size={11} className="text-[var(--accent)] shrink-0" />
                  <span>{t('chat.explainInAiBtn')}</span>
                </button>
              )}

              {/* Quick Add to RPG Glossary */}
              {onQuickAddGlossary && (
                <button
                  type="button"
                  data-testid="ocr-add-glossary-btn"
                  onClick={() => {
                    const selected =
                      typeof window !== 'undefined'
                        ? window.getSelection()?.toString().trim() || ''
                        : '';
                    setGlossaryDraft({
                      source: selected || ocrText.trim(),
                      target: translatedText.trim(),
                      source_lang: settings.translation.source_language,
                      target_lang: settings.translation.target_language,
                    });
                  }}
                  disabled={!ocrText.trim() && !translatedText.trim()}
                  className="font-toggle-btn flex items-center gap-1 px-1.5 py-0.5 text-xs whitespace-nowrap shrink-0 disabled:opacity-40"
                  title={t('quickGlossary.buttonTooltip')}
                >
                  <BookOpen size={11} className="text-[var(--accent)] shrink-0" />
                  <span>{t('quickGlossary.buttonLabel')}</span>
                </button>
              )}

              {/* Multi-Engine Toggle Button */}
              <button
                type="button"
                data-testid="trans-mode-multi"
                onClick={() => setIsMultiEngine(!isMultiEngine)}
                className={`font-toggle-btn flex items-center gap-1 px-1.5 py-0.5 text-xs whitespace-nowrap shrink-0 ${isMultiEngine ? 'active' : ''}`}
                style={isMultiEngine ? { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' } : undefined}
                title={t('tooltips.toggleMultiEngine')}
              >
                <Layers size={12} className="shrink-0" />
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
            <div
              data-testid="multi-translator-selector-bar"
              className="px-3 py-1.5 bg-[var(--bg-card)] border-b border-[var(--border)] flex flex-wrap items-center gap-1 text-[11px]"
            >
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
                    data-testid={`multi-trans-chip-${p.id}`}
                    aria-pressed={isSelected}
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
                onAddToGlossary={
                  onQuickAddGlossary
                    ? (item) => {
                        setGlossaryDraft({
                          source: ocrText.trim(),
                          target: item.text.trim(),
                          source_lang: settings.translation.source_language,
                          target_lang: settings.translation.target_language,
                        });
                      }
                    : undefined
                }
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

          <div className="dense-card-footer !h-auto min-h-[40px] py-1 flex-wrap gap-x-2 gap-y-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--fg-dim)]">
              <span className="whitespace-nowrap">
                {isMultiEngine ? (
                  <>
                    <span className="hidden 2xl:inline">{t('ocr.footerActiveEnginesLabel')} </span>
                    <strong className="text-[var(--fg-heading)]">
                      {selectedMultiProviders.length}
                    </strong>
                  </>
                ) : (
                  <>
                    <span className="hidden 2xl:inline">{t('ocr.footerProviderLabel')} </span>
                    <strong className="text-[var(--fg-heading)]">
                      {settings.translation.active_provider}
                    </strong>
                  </>
                )}
                {perfMetrics?.transMs !== undefined ? ` (${perfMetrics.transMs}ms)` : ''}
              </span>

              <button
                type="button"
                data-testid="ocr-tm-toggle-btn"
                aria-pressed={tmEnabled}
                onClick={toggleTmEnabled}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono transition cursor-pointer whitespace-nowrap ${
                  tmEnabled
                    ? 'bg-[var(--accent)]/12 border-[var(--accent)]/35 text-[var(--accent)]'
                    : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)]'
                }`}
                title={t('ocr.tmToggleTooltip')}
              >
                <Database size={10} />
                <span>
                  {tmEnabled
                    ? t('ocr.tmOnBadge', { count: tmStats.entryCount })
                    : t('ocr.tmOffBadge')}
                </span>
              </button>

              {tmStats.entryCount > 0 && (
                <button
                  type="button"
                  data-testid="ocr-tm-clear-btn"
                  onClick={clearTmCache}
                  className="text-[10px] text-[var(--fg-dim)] hover:text-rose-400 underline cursor-pointer whitespace-nowrap"
                  title={t('ocr.tmClearTooltip')}
                >
                  {t('ocr.tmClearBtn')}
                </button>
              )}

              {/* Compact Rolling Dialogue Context & Failover Controls */}
              <OcrSessionControlsBar
                variant="footer"
                activeProvider={settings.translation.active_provider}
                rollingContextEnabled={rollingContextEnabled}
                rollingContextCount={rollingContextCount}
                onToggleRollingContext={toggleRollingContextEnabled}
                onClearRollingContext={clearRollingContext}
                fallbackProviders={fallbackProviders}
                onUpdateFallbackProviders={updateFallbackProviders}
                lastFailoverNotice={lastFailoverNotice}
              />
            </div>
            <span
              className="text-[10.5px] text-[var(--fg-dim)] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              title={`${getLanguageDisplayName(settings.translation.source_language)} → ${getLanguageDisplayName(settings.translation.target_language)}`}
            >
              <LocaleFlagIcon code={settings.translation.source_language} size={12} variant="circle" />
              <span className="hidden 2xl:inline">
                {getLanguageDisplayName(settings.translation.source_language)}
              </span>
              <span className="2xl:hidden font-mono uppercase text-[10px]">
                {settings.translation.source_language}
              </span>
              <ArrowRight size={10} className="shrink-0" />
              <LocaleFlagIcon code={settings.translation.target_language} size={12} variant="circle" />
              <span className="hidden 2xl:inline">
                {getLanguageDisplayName(settings.translation.target_language)}
              </span>
              <span className="2xl:hidden font-mono uppercase text-[10px]">
                {settings.translation.target_language}
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* Game Text Hooker Process Selection Modal */}
      {showHookModal && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}

      {/* Anti-Cheat Safety Warning Modal */}
      {antiCheatWarningProc !== null && (
        <Suspense fallback={null}>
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
              void handleAttachProcess(proc);
            }}
          />
        </Suspense>
      )}

      {/* Language Presets Management Modal */}
      {showPresetModal && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}

      {/* Quick Add RPG Glossary Modal */}
      {onQuickAddGlossary && glossaryDraft !== null && (
        <Suspense fallback={null}>
          <QuickGlossaryModal
            isOpen={true}
            initialDraft={glossaryDraft}
            showRefreshLabel={hasOcrText}
            onClose={() => setGlossaryDraft(null)}
            onSave={async (draft) => {
              const updatedEntries = await onQuickAddGlossary(draft);
              if (!updatedEntries) return;
              const glossaryOpts = {
                sourceLang: settings.translation.source_language,
                targetLang: settings.translation.target_language,
              };
              if (translatedText.trim()) {
                setTranslatedText(
                  applyGlossaryPostProcess(translatedText, updatedEntries, glossaryOpts).text
                );
              }
              if (multiResults.length > 0) {
                setMultiResults((prev) =>
                  prev.map((r) =>
                    r.success && r.text
                      ? {
                          ...r,
                          text: applyGlossaryPostProcess(r.text, updatedEntries, glossaryOpts).text,
                        }
                      : r
                  )
                );
              }
              if (ocrText.trim()) {
                void runTranslation(ocrText, undefined, undefined, undefined, updatedEntries);
              }
            }}
          />
        </Suspense>
      )}

      {/* Floating Selection Action Toolbar for highlighted words/phrases in OCR editors */}
      <TextSelectionToolbar
        containerRef={editorsContainerRef}
        sourceLang={settings.translation.source_language}
        targetLang={settings.translation.target_language}
        ttsSettings={settings.tts}
        onQuickAddGlossary={
          onQuickAddGlossary
            ? (selectedText) => {
                setGlossaryDraft({
                  source: selectedText,
                  target: '',
                  source_lang: settings.translation.source_language,
                  target_lang: settings.translation.target_language,
                });
              }
            : undefined
        }
        onAskAiExplain={
          onAskAiExplain
            ? (selectedText) => {
                onAskAiExplain({
                  sourceText: selectedText,
                  translatedText: translatedText.trim() || undefined,
                  sourceLang: settings.translation.source_language,
                  targetLang: settings.translation.target_language,
                  origin: 'ocr',
                });
              }
            : undefined
        }
      />

      {/* Batch Image / Manga / Comics OCR Modal */}
      {(showBatchModal || hasOpenedBatchModal) && (
        <Suspense fallback={null}>
          <BatchImageOcrModal
            isOpen={showBatchModal}
            onClose={() => setShowBatchModal(false)}
            settings={settings}
            ocrEngine={activeSingleOcrEngine}
            initialFiles={batchPreloadFiles}
            onConsumeInitialFiles={handleConsumeBatchPreload}
            onShowToast={onShowToast}
          />
        </Suspense>
      )}

      {/* Persistent Dictation & Audio File Recordings History Modal */}
      {(showRecordingsModal || hasOpenedRecordingsModal) && (
        <Suspense fallback={null}>
          <SpeechRecordingsModal
            open={showRecordingsModal}
            onClose={() => setShowRecordingsModal(false)}
            settings={settings}
            nativePlugins={nativePlugins}
            onUseTranscript={(text) => {
              setOcrText((prev) => (prev.trim() ? `${prev.trim()}\n${text}` : text));
            }}
            onShowToast={onShowToast}
          />
        </Suspense>
      )}
    </div>
  );
});
