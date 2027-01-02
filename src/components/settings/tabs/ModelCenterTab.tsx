import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from '../../../i18n';
import { api } from '../../../api/tauri';
import { logger } from '../../../services/logger';
import { soundEffects } from '../../../shared-ui';
import {
  buildCatalogFallbackItems,
  buildDefaultInventoryRequests,
  computeCatalogPicks,
  detectHardwareTier,
  filterInventoryItems,
  formatModelBytes,
  formatModelRowTitle,
  groupInventoryByBackend,
  isRedundantCatalogEntry,
  recommendQuantForHardware,
  summarizeModelInventory,
  type ModelCapabilityFilter,
  type ModelInventoryGroup,
} from '../../../utils/modelCenter';
import { ModelCenterStorageBar } from './modelCenter/ModelCenterStorageBar';
import type {
  AudioCppDownloadProgress,
  AudioCppStatusResponse,
  CudaGpuInfo,
  ModelStorageOverview,
  PythonBackendRuntimeStatus,
  PythonSetupStatus,
  RuntimeModelCacheSummary,
  RuntimeModelCatalogItem,
  RuntimeModelInventoryItem,
  TranscribeDeviceInfo,
} from '../../../types';
import {
  exportRedactedRuntimeDiagnostics,
  type ActiveDownloadState,
} from './modelCenter/modelCenterHelpers';
import { ModelCenterHeader } from './modelCenter/ModelCenterHeader';
import { ModelCenterRuntimeSection } from './modelCenter/ModelCenterRuntimeSection';
import { ModelCenterInventorySection } from './modelCenter/ModelCenterInventorySection';
import { ModelCenterModals, type ModelCenterDeleteTarget } from './modelCenter/ModelCenterModals';

export interface ModelCenterTabProps {
  globalModelsDir?: string;
  extraModelsDirs?: string[];
  huggingfaceCacheDir?: string;
  onUpdateStoragePaths?: (patch: {
    global_models_dir?: string;
    extra_models_dirs?: string[];
    huggingface_cache_dir?: string;
  }) => Promise<void> | void;
}

export const ModelCenterTab: React.FC<ModelCenterTabProps> = ({
  globalModelsDir = '',
  extraModelsDirs = [],
  huggingfaceCacheDir = '',
  onUpdateStoragePaths,
}) => {
  const { t } = useTranslation();

  const [isLoading, setIsLoading] = useState(true);
  const [ffmpegOk, setFfmpegOk] = useState<boolean | null>(null);
  const [cudaGpus, setCudaGpus] = useState<CudaGpuInfo[]>([]);
  const [localAsrDevices, setLocalAsrDevices] = useState<TranscribeDeviceInfo[]>([]);
  const [selectedQuants, setSelectedQuants] = useState<Record<string, string>>({});
  const [forcedCpuMode, setForcedCpuMode] = useState(false);
  const [runtimeStatus, setRuntimeStatus] = useState<PythonBackendRuntimeStatus | null>(null);
  const [audiocppStatus, setAudiocppStatus] = useState<AudioCppStatusResponse | null>(null);
  const [audiocppSetup, setAudiocppSetup] = useState<PythonSetupStatus | null>(null);
  const [audiocppBackendChoice, setAudiocppBackendChoice] = useState<'cuda' | 'vulkan' | 'cpu'>('cuda');

  const [catalog, setCatalog] = useState<RuntimeModelCatalogItem[]>(() => buildCatalogFallbackItems());
  const [inventory, setInventory] = useState<RuntimeModelInventoryItem[]>([]);
  const [cacheSummary, setCacheSummary] = useState<RuntimeModelCacheSummary | null>(null);
  const [storageOverview, setStorageOverview] = useState<ModelStorageOverview | null>(null);

  const [filter, setFilter] = useState<ModelCapabilityFilter>('all');
  const [commercialSafeOnly, setCommercialSafeOnly] = useState(false);
  const [preferFullPrecisionPref, setPreferFullPrecisionPref] = useState<boolean | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeDownloads, setActiveDownloads] = useState<Record<string, ActiveDownloadState>>({});
  const [dramaProgress, setDramaProgress] = useState<AudioCppDownloadProgress | null>(null);
  const [isDownloadingDrama, setIsDownloadingDrama] = useState(false);

  const [actionBusyKey, setActionBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ModelCenterDeleteTarget | null>(null);
  const [confirmPruneCache, setConfirmPruneCache] = useState(false);
  const [setupLogsCollapsed, setSetupLogsCollapsed] = useState(false);
  const [showRequirementsReport, setShowRequirementsReport] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [expandedVariants, setExpandedVariants] = useState<Record<string, boolean>>({});

  const pollTimersRef = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    for (const id of pollTimersRef.current) {
      window.clearInterval(id);
    }
    pollTimersRef.current = [];
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const refreshAll = useCallback(async (withSpinner = true) => {
    await Promise.resolve();
    if (withSpinner) {
      setIsLoading(true);
    }
    try {
      const [ff, gpus, asrDevs, acStatus, acSet, rtStatus] = await Promise.all([
        api.checkFfmpeg().catch(() => false),
        api.listCudaGpus().catch(() => []),
        api.listLocalAsrDevices().catch(() => []),
        api.getAudioCppStatus().catch(() => null),
        api.getAudioCppSetupStatus().catch(() => null),
        api.getRuntimeModelBackendStatus().catch(() => null),
      ]);

      setFfmpegOk(ff);
      setCudaGpus(gpus);
      setLocalAsrDevices(Array.isArray(asrDevs) ? asrDevs : []);
      setAudiocppStatus(acStatus);
      setAudiocppSetup(acSet);
      setRuntimeStatus(rtStatus);

      let resolvedCatalog = buildCatalogFallbackItems();
      try {
        const remoteCatalog = await api.getRuntimeModelCatalog();
        if (Array.isArray(remoteCatalog) && remoteCatalog.length > 0) {
          resolvedCatalog = remoteCatalog;
        }
      } catch {
        // Offline fallback: catalog.json local fallback remains intact
      }
      setCatalog(resolvedCatalog);

      const reqs = buildDefaultInventoryRequests(resolvedCatalog);
      try {
        const [inv, cache, storage] = await Promise.all([
          api.getRuntimeModelInventory(reqs),
          api.getRuntimeModelCacheSummary(reqs).catch(() => null),
          api.getRuntimeStorageOverview().catch(() => null),
        ]);
        setInventory(inv);
        setCacheSummary(cache);
        setStorageOverview(storage);
      } catch {
        // Build static fallback view from catalog when runtime status is unavailable
        setInventory(
          resolvedCatalog.map((item) => ({
            backend: item.backend,
            displayName: item.label || item.modelId,
            package: item.package,
            capabilities: item.capabilities,
            runtimeAvailable: item.runtimeAvailable,
            cuda: item.cuda,
            estimatedSizeBytes: item.estimatedSizeBytes ?? null,
            estimatedVramGb: item.estimatedVramGb ?? null,
            cudaRecommended: item.cudaRecommended,
            configuredReference: item.value,
            resolvedReference: null,
            modelRevision: null,
            downloaded: false,
            location: null,
            sizeBytes: null,
            loaded: false,
            loadedCount: 0,
            canDownload: true,
            canDelete: false,
            freeDiskBytes: null,
            downloadWarning: null,
            status: item.runtimeAvailable ? 'not-downloaded' : 'runtime-missing',
            message: null,
          }))
        );
      }
    } catch (err) {
      logger.error('ModelCenter', 'Failed to refresh Model Center state', err);
      setFeedback({ type: 'error', message: String(err) });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const id = window.setTimeout(() => {
      if (!cancelled) {
        void refreshAll(false);
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [refreshAll]);

  // Listen for streaming Drama-3 GGUF downloads
  useEffect(() => {
    let unlistenFn: (() => void) | null = null;
    void api.onAudioCppDownloadProgress((evt) => {
      setDramaProgress(evt);
      if (evt.status === 'completed' || evt.status === 'failed') {
        setIsDownloadingDrama(false);
        void refreshAll();
      }
    }).then((unlisten) => {
      unlistenFn = unlisten;
    });
    return () => {
      if (unlistenFn) unlistenFn();
    };
  }, [refreshAll]);

  // Poll setup logs while audio.cpp setup runs
  useEffect(() => {
    const setupRunning = Boolean(audiocppSetup?.running);
    if (!setupRunning) return;
    const timer = window.setInterval(() => {
      if (audiocppSetup?.running) {
        void api.getAudioCppSetupStatus().then((st) => {
          setAudiocppSetup(st);
          if (!st.running) void refreshAll();
        }).catch(() => {});
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [audiocppSetup?.running, refreshAll]);

  // Poll active HuggingFace / model download jobs
  const activeJobEntries = Object.entries(activeDownloads);
  useEffect(() => {
    if (activeJobEntries.length === 0) return;
    const timer = window.setInterval(() => {
      for (const [key, entry] of Object.entries(activeDownloads)) {
        void api.getRuntimeModelDownloadStatus(entry.jobId).then((jobStatus) => {
          setActiveDownloads((prev) => {
            if (!prev[key]) return prev;
            if (jobStatus.status === 'completed' || jobStatus.status === 'failed' || jobStatus.status === 'cancelled') {
              const next = { ...prev };
              delete next[key];
              return next;
            }
            return { ...prev, [key]: { ...prev[key], job: jobStatus } };
          });
          if (jobStatus.status === 'completed') {
            soundEffects.playSuccessChime();
            setFeedback({
              type: 'success',
              message: t('modelCenter.downloadComplete', { name: entry.displayName }),
            });
            void refreshAll();
          } else if (jobStatus.status === 'failed') {
            soundEffects.playErrorTone();
            setFeedback({
              type: 'error',
              message: jobStatus.error || t('modelCenter.downloadFailed'),
            });
          } else if (jobStatus.status === 'cancelled') {
            setFeedback({
              type: 'success',
              message: t('modelCenter.downloadCancelled', { name: entry.displayName }),
            });
          }
        }).catch(() => {});
      }
    }, 900);
    return () => window.clearInterval(timer);
  }, [activeDownloads, activeJobEntries.length, refreshAll, t]);

  const [preferredLanguages, setPreferredLanguages] = useState<string[]>(['en', 'pl']);

  useEffect(() => {
    let active = true;
    const applyPrefs = (s: {
      speech?: { preferred_languages?: string[]; language?: string; local_asr_device?: string };
      ui?: { commercial_safe_mode?: boolean; prefer_full_precision_quants?: boolean | null };
    }) => {
      const prefs = s.speech?.preferred_languages;
      if (Array.isArray(prefs) && prefs.length > 0) {
        setPreferredLanguages(prefs);
      } else if (s.speech?.language && s.speech.language !== 'auto') {
        setPreferredLanguages([s.speech.language]);
      }
      setForcedCpuMode((s.speech?.local_asr_device || '').toLowerCase() === 'cpu');
      setCommercialSafeOnly(Boolean(s.ui?.commercial_safe_mode));
      setPreferFullPrecisionPref(
        typeof s.ui?.prefer_full_precision_quants === 'boolean'
          ? s.ui.prefer_full_precision_quants
          : null
      );
    };
    api
      .getSettings()
      .then((s) => {
        if (active) applyPrefs(s);
      })
      .catch(() => {});

    let unlisten: (() => void) | null = null;
    api
      .onSettingsUpdatedFromBackend((next) => {
        if (active) applyPrefs(next);
      })
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      })
      .catch(() => {});

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, []);

  const catalogByRef = useMemo(() => {
    const map = new Map<string, RuntimeModelCatalogItem>();
    for (const c of catalog) {
      map.set(`${c.backend}::${c.value}`, c);
    }
    return map;
  }, [catalog]);

  const detectedGpuVramGb = useMemo(() => {
    const cudaTotalBytes = runtimeStatus?.cudaMemory?.totalBytes;
    if (typeof cudaTotalBytes === 'number' && cudaTotalBytes > 0) {
      return cudaTotalBytes / 1024 ** 3;
    }
    const maxLocalMb = localAsrDevices
      .filter((d) => d.kind.toLowerCase() !== 'cpu' && d.memory_total_mb > 0)
      .reduce((acc, d) => Math.max(acc, d.memory_total_mb), 0);
    return maxLocalMb > 0 ? maxLocalMb / 1024 : null;
  }, [runtimeStatus?.cudaMemory?.totalBytes, localAsrDevices]);

  const hasSelectableGpu = useMemo(
    () =>
      cudaGpus.some((g) => g.selectable) ||
      localAsrDevices.some((d) => d.kind.toLowerCase() !== 'cpu'),
    [cudaGpus, localAsrDevices]
  );

  const hardwareTier = useMemo(
    () =>
      detectHardwareTier({
        hasSelectableGpu,
        vramGb: detectedGpuVramGb,
        forcedCpu: forcedCpuMode,
      }),
    [hasSelectableGpu, detectedGpuVramGb, forcedCpuMode]
  );

  const catalogPicks = useMemo(
    () => computeCatalogPicks(catalog, preferredLanguages, hardwareTier),
    [catalog, preferredLanguages, hardwareTier]
  );

  const pickSummaryLabels = useMemo(() => {
    const entries: Array<{ key: string; label: string; role: 'recommended' | 'fastest' | 'accurate' }> = [];
    for (const [key, role] of catalogPicks.entries()) {
      const meta = catalogByRef.get(key);
      if (meta) {
        entries.push({ key, label: formatModelRowTitle(meta.label || meta.value), role });
      }
    }
    return entries;
  }, [catalogPicks, catalogByRef]);

  const effectiveInventory = useMemo(
    () =>
      inventory.filter(
        (item) =>
          !isRedundantCatalogEntry(
            item,
            catalogByRef.get(`${item.backend}::${item.configuredReference}`)
          )
      ),
    [inventory, catalogByRef]
  );

  const stats = useMemo(() => summarizeModelInventory(effectiveInventory), [effectiveInventory]);

  const filteredInventory = useMemo(
    () =>
      filterInventoryItems(inventory, filter, searchQuery, {
        commercialOnly: commercialSafeOnly,
        catalogByRef,
      }),
    [inventory, filter, searchQuery, commercialSafeOnly, catalogByRef]
  );

  const effectivePreferFullPrecision =
    preferFullPrecisionPref ??
    (hardwareTier === 'gpu-high' && detectedGpuVramGb != null && detectedGpuVramGb >= 15.5);

  const quantOptions = useMemo(
    () => ({
      vramGb: detectedGpuVramGb,
      preferFullPrecision: effectivePreferFullPrecision,
    }),
    [detectedGpuVramGb, effectivePreferFullPrecision]
  );

  const handleTogglePreferFullPrecision = useCallback(() => {
    const next = !effectivePreferFullPrecision;
    setPreferFullPrecisionPref(next);
    void api
      .getSettings()
      .then((current) =>
        api.saveSettings({
          ...current,
          ui: { ...current.ui, prefer_full_precision_quants: next },
        })
      )
      .catch((err) =>
        logger.warn('ModelCenter', 'Failed persisting prefer_full_precision_quants', err)
      );
  }, [effectivePreferFullPrecision]);

  const handleToggleCommercialSafe = useCallback(() => {
    setCommercialSafeOnly((prev) => {
      const next = !prev;
      void api
        .getSettings()
        .then((current) =>
          api.saveSettings({
            ...current,
            ui: { ...current.ui, commercial_safe_mode: next },
          })
        )
        .catch((err) =>
          logger.warn('ModelCenter', 'Failed persisting commercial_safe_mode', err)
        );
      return next;
    });
  }, []);

  const activeDownloadKeySet = useMemo(
    () => new Set(Object.keys(activeDownloads)),
    [activeDownloads]
  );

  const groupedInventory = useMemo(
    () =>
      groupInventoryByBackend(filteredInventory, catalogByRef, {
        activeDownloadKeys: activeDownloadKeySet,
        preferredLanguages,
      }),
    [filteredInventory, catalogByRef, activeDownloadKeySet, preferredLanguages]
  );

  const handleStartAudiocppSetup = async (force = false) => {
    setActionBusyKey('ac-setup');
    setFeedback(null);
    try {
      const st = await api.startAudioCppSetup(audiocppBackendChoice, force);
      setAudiocppSetup(st);
      logger.info('ModelCenter', `Started audio.cpp setup (${audiocppBackendChoice})`);
    } catch (err) {
      logger.error('ModelCenter', 'audio.cpp setup failed to start', err);
      setFeedback({ type: 'error', message: String(err) });
    } finally {
      setActionBusyKey(null);
    }
  };

  const handleRestartNativeBackend = async () => {
    setActionBusyKey('rt-restart');
    try {
      const st = await api.restartModelBackend();
      setRuntimeStatus(st);
      setFeedback({ type: 'success', message: t('modelCenter.backendRestarted') });
      await refreshAll();
    } catch (err) {
      setFeedback({ type: 'error', message: String(err) });
    } finally {
      setActionBusyKey(null);
    }
  };

  const handleStopNativeBackend = async () => {
    setActionBusyKey('rt-stop');
    try {
      await api.stopModelBackend();
      setFeedback({ type: 'success', message: t('modelCenter.backendStopped') });
      await refreshAll();
    } catch (err) {
      setFeedback({ type: 'error', message: String(err) });
    } finally {
      setActionBusyKey(null);
    }
  };

  const handleInstallTranscribeRuntime = async () => {
    setActionBusyKey('rt-install');
    setFeedback(null);
    try {
      await api.installTranscribeRuntime();
      soundEffects.playSuccessChime();
      await refreshAll();
    } catch (err) {
      soundEffects.playErrorTone();
      setFeedback({ type: 'error', message: String(err) });
    } finally {
      setActionBusyKey(null);
    }
  };

  const handleStopAudiocpp = async () => {
    setActionBusyKey('ac-stop');
    try {
      await api.stopAudioCppServer();
      await refreshAll();
    } catch (err) {
      setFeedback({ type: 'error', message: String(err) });
    } finally {
      setActionBusyKey(null);
    }
  };

  const handleUnloadAllVram = async () => {
    setActionBusyKey('unload-all');
    try {
      const count = await api.unloadRuntimeModel(null);
      await api.stopAudioCppServer().catch(() => false);
      setFeedback({
        type: 'success',
        message: t('modelCenter.unloadedModelsCount', { count }),
      });
      await refreshAll();
    } catch (err) {
      setFeedback({ type: 'error', message: String(err) });
    } finally {
      setActionBusyKey(null);
    }
  };

  const handleStartModelDownload = async (item: RuntimeModelInventoryItem, quant?: string | null) => {
    const key = `${item.backend}::${item.configuredReference}`;
    setActionBusyKey(`dl-${key}`);
    setFeedback(null);
    try {
      const job = await api.startRuntimeModelDownload({
        backend: item.backend,
        modelPath: item.configuredReference,
        quant: quant || null,
      });
      setActiveDownloads((prev) => ({
        ...prev,
        [key]: {
          jobId: job.jobId,
          backend: item.backend,
          modelPath: item.configuredReference,
          displayName: item.displayName,
          job: {
            jobId: job.jobId,
            operation: job.operation,
            status: job.status,
            progress: job.progress,
            progressPayload: null,
            result: null,
            error: null,
          },
        },
      }));
    } catch (err) {
      soundEffects.playErrorTone();
      setFeedback({ type: 'error', message: String(err) });
    } finally {
      setActionBusyKey(null);
    }
  };

  const handleStartHfDownload = async (item: RuntimeModelInventoryItem) => {
    const key = `${item.backend}::${item.configuredReference}::hf`;
    setActionBusyKey(`dl-${key}`);
    setFeedback(null);
    try {
      const job = await api.startRuntimeModelDownload({
        backend: item.backend,
        modelPath: item.configuredReference,
        format: 'hf',
      });
      setActiveDownloads((prev) => ({
        ...prev,
        [key]: {
          jobId: job.jobId,
          backend: item.backend,
          modelPath: item.configuredReference,
          displayName: `${item.hfCacheRepoId || item.displayName} (HF)`,
          format: 'hf',
          job: {
            jobId: job.jobId,
            operation: job.operation,
            status: job.status,
            progress: job.progress,
            progressPayload: null,
            result: null,
            error: null,
          },
        },
      }));
    } catch (err) {
      soundEffects.playErrorTone();
      setFeedback({ type: 'error', message: String(err) });
    } finally {
      setActionBusyKey(null);
    }
  };

  const handleCancelModelDownload = async (key: string, jobId: string) => {
    try {
      await api.cancelRuntimeModelDownload(jobId);
      setActiveDownloads((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    } catch (err) {
      setFeedback({ type: 'error', message: String(err) });
    }
  };

  const handleLoadOrUnloadModel = async (item: RuntimeModelInventoryItem) => {
    const key = `${item.backend}::${item.configuredReference}`;
    setActionBusyKey(`vram-${key}`);
    setFeedback(null);
    try {
      if (item.loaded) {
        await api.unloadRuntimeModel(item.backend);
      } else {
        await api.loadRuntimeModel({
          backend: item.backend,
          modelPath: item.configuredReference,
          useGpu: item.cuda && item.cudaRecommended,
          gpuDevice: 0,
          autoReleaseModels: true,
        });
      }
      soundEffects.playSuccessChime();
      await refreshAll();
    } catch (err) {
      soundEffects.playErrorTone();
      setFeedback({ type: 'error', message: String(err) });
    } finally {
      setActionBusyKey(null);
    }
  };

  const handleConfirmDeleteModel = async () => {
    if (!deleteTarget) return;
    const { item: target, format } = deleteTarget;
    setDeleteTarget(null);
    setActionBusyKey(`del-${format}-${target.backend}::${target.configuredReference}`);
    try {
      const res = await api.deleteRuntimeModel({
        backend: target.backend,
        modelPath: target.configuredReference,
        quant: format === 'hf' ? null : target.installedQuant || null,
        format: format === 'hf' ? 'hf' : null,
      });
      setFeedback({ type: 'success', message: res.message });
      await refreshAll();
    } catch (err) {
      setFeedback({ type: 'error', message: String(err) });
    } finally {
      setActionBusyKey(null);
    }
  };

  const handleConfirmPruneCache = async () => {
    setConfirmPruneCache(false);
    setActionBusyKey('prune-cache');
    try {
      const reqs = buildDefaultInventoryRequests(catalog);
      const summary = await api.pruneRuntimeModelCache(reqs);
      setCacheSummary(summary);
      setFeedback({
        type: 'success',
        message: t('modelCenter.cachePruned', {
          count: summary.deletedCount ?? 0,
          size: formatModelBytes(summary.deletedBytes ?? 0),
        }),
      });
      await refreshAll();
    } catch (err) {
      setFeedback({ type: 'error', message: String(err) });
    } finally {
      setActionBusyKey(null);
    }
  };

  const handleDownloadDrama3 = async () => {
    setIsDownloadingDrama(true);
    setFeedback(null);
    try {
      const entry = await api.downloadDrama3Gguf();
      soundEffects.playSuccessChime();
      setFeedback({
        type: 'success',
        message: t('modelCenter.dramaDownloaded', {
          file: entry.fileName,
          size: formatModelBytes(entry.sizeBytes),
        }),
      });
      await refreshAll();
    } catch (err) {
      soundEffects.playErrorTone();
      setFeedback({ type: 'error', message: String(err) });
    } finally {
      setIsDownloadingDrama(false);
    }
  };

  const handleDownloadMissingModels = async () => {
    const missing = effectiveInventory.filter(
      (item) =>
        !item.downloaded &&
        item.canDownload &&
        item.runtimeAvailable &&
        !activeDownloads[`${item.backend}::${item.configuredReference}`]
    );
    if (missing.length === 0) {
      setFeedback({ type: 'success', message: t('modelCenter.allModelsInstalled') });
      return;
    }
    setFeedback(null);
    for (const item of missing) {
      const itemKey = `${item.backend}::${item.configuredReference}`;
      const catalogMeta = catalogByRef.get(itemKey);
      const quants = item.availableQuants?.length ? item.availableQuants : (catalogMeta?.quants ?? []);
      const q =
        selectedQuants[itemKey] ||
        recommendQuantForHardware(quants, hardwareTier, catalogMeta?.defaultQuant, quantOptions) ||
        undefined;
      await handleStartModelDownload(item, q);
    }
  };

  const handleExportRedactedDiagnostics = () => {
    exportRedactedRuntimeDiagnostics({
      ffmpegOk,
      cudaGpus,
      runtimeStatus,
      audiocppStatus,
      cacheSummary,
      inventory,
    });
    soundEffects.playSuccessChime();
    setFeedback({ type: 'success', message: t('modelCenter.diagnosticsExported') });
  };

  const handleStoragePatch = async (patch: {
    global_models_dir?: string;
    extra_models_dirs?: string[];
    huggingface_cache_dir?: string;
  }) => {
    if (!onUpdateStoragePaths) return;
    await onUpdateStoragePaths(patch);
    await refreshAll(true);
  };

  const cudaFreeGb =
    runtimeStatus?.cudaMemory?.freeBytes != null
      ? (runtimeStatus.cudaMemory.freeBytes / 1024 ** 3).toFixed(1)
      : null;
  const cudaTotalGb =
    runtimeStatus?.cudaMemory?.totalBytes != null
      ? (runtimeStatus.cudaMemory.totalBytes / 1024 ** 3).toFixed(1)
      : null;

  const missingDownloadCount = effectiveInventory.filter(
    (item) => !item.downloaded && item.canDownload && item.runtimeAvailable
  ).length;

  const hasSearchQuery = searchQuery.trim().length > 0;

  const hasAnyInstalledGroup = useMemo(
    () => groupedInventory.some((g) => g.installedCount > 0 || g.loadedCount > 0),
    [groupedInventory]
  );

  const isGroupCollapsed = (group: ModelInventoryGroup): boolean => {
    if (hasSearchQuery) return false;
    if (Object.prototype.hasOwnProperty.call(collapsedGroups, group.groupKey)) {
      return Boolean(collapsedGroups[group.groupKey]);
    }
    if (group.installedCount > 0 || group.loadedCount > 0) return false;
    if (hasAnyInstalledGroup) return true;
    return group.groupKey !== 'whisper';
  };

  const allGroupsCollapsed =
    groupedInventory.length > 0 && groupedInventory.every((group) => isGroupCollapsed(group));

  const handleToggleAllGroups = () => {
    const nextCollapsed = !allGroupsCollapsed;
    const next: Record<string, boolean> = {};
    for (const group of groupedInventory) {
      next[group.groupKey] = nextCollapsed;
    }
    setCollapsedGroups(next);
  };

  const handleSelectQuant = (itemKey: string, quant: string) => {
    setSelectedQuants((prev) => ({
      ...prev,
      [itemKey]: quant,
    }));
  };

  return (
    <div className="space-y-6">
      <ModelCenterHeader
        t={t}
        isLoading={isLoading}
        actionBusyKey={actionBusyKey}
        feedback={feedback}
        onDismissFeedback={() => setFeedback(null)}
        onExportDiagnostics={handleExportRedactedDiagnostics}
        onOpenModelsFolder={() => api.openModelsFolder()}
        onUnloadAllVram={handleUnloadAllVram}
        onRefreshAll={() => void refreshAll()}
        stats={stats}
        runtimeStatus={runtimeStatus}
        cacheSummary={cacheSummary}
        cudaGpus={cudaGpus}
        cudaFreeGb={cudaFreeGb}
        cudaTotalGb={cudaTotalGb}
      />

      <ModelCenterRuntimeSection
        t={t}
        ffmpegOk={ffmpegOk}
        cudaGpus={cudaGpus}
        runtimeStatus={runtimeStatus}
        audiocppStatus={audiocppStatus}
        audiocppSetup={audiocppSetup}
        audiocppBackendChoice={audiocppBackendChoice}
        onAudiocppBackendChoiceChange={setAudiocppBackendChoice}
        actionBusyKey={actionBusyKey}
        stats={stats}
        showRequirementsReport={showRequirementsReport}
        onShowRequirementsReportChange={setShowRequirementsReport}
        setupLogsCollapsed={setupLogsCollapsed}
        onToggleSetupLogsCollapsed={() => setSetupLogsCollapsed((c) => !c)}
        onRefreshAll={refreshAll}
        onInstallTranscribeRuntime={handleInstallTranscribeRuntime}
        onRestartNativeBackend={handleRestartNativeBackend}
        onStopNativeBackend={handleStopNativeBackend}
        onStartAudiocppSetup={handleStartAudiocppSetup}
        onStopAudiocpp={handleStopAudiocpp}
      />

      <ModelCenterStorageBar
        t={t}
        overview={storageOverview}
        cacheSummary={cacheSummary}
        globalModelsDir={globalModelsDir}
        extraModelsDirs={extraModelsDirs}
        huggingfaceCacheDir={huggingfaceCacheDir}
        onUpdateStoragePaths={onUpdateStoragePaths ? handleStoragePatch : undefined}
        onScanNow={() => void refreshAll(true)}
        isScanning={isLoading}
        onRequestPruneCache={() => setConfirmPruneCache(true)}
        pruneBusy={actionBusyKey === 'prune-cache'}
        onStorageChanged={() => void refreshAll(true)}
        onFeedback={setFeedback}
      />

      <ModelCenterInventorySection
        t={t}
        hardwareTier={hardwareTier}
        detectedGpuVramGb={detectedGpuVramGb}
        preferFullPrecision={effectivePreferFullPrecision}
        onTogglePreferFullPrecision={handleTogglePreferFullPrecision}
        quantOptions={quantOptions}
        preferredLanguages={preferredLanguages}
        pickSummaryLabels={pickSummaryLabels}
        filter={filter}
        onFilterChange={setFilter}
        commercialSafeOnly={commercialSafeOnly}
        onToggleCommercialSafe={handleToggleCommercialSafe}
        groupedInventory={groupedInventory}
        hasSearchQuery={hasSearchQuery}
        allGroupsCollapsed={allGroupsCollapsed}
        onToggleAllGroups={handleToggleAllGroups}
        missingDownloadCount={missingDownloadCount}
        onDownloadMissingModels={handleDownloadMissingModels}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        isGroupCollapsed={isGroupCollapsed}
        onToggleGroupCollapse={(groupKey, collapsed) =>
          setCollapsedGroups((prev) => ({
            ...prev,
            [groupKey]: !collapsed,
          }))
        }
        expandedVariants={expandedVariants}
        onToggleExpandedVariants={(groupKey) =>
          setExpandedVariants((prev) => ({
            ...prev,
            [groupKey]: !prev[groupKey],
          }))
        }
        catalogByRef={catalogByRef}
        activeDownloads={activeDownloads}
        catalogPicks={catalogPicks}
        selectedQuants={selectedQuants}
        onSelectQuant={handleSelectQuant}
        actionBusyKey={actionBusyKey}
        isDownloadingDrama={isDownloadingDrama}
        dramaProgress={dramaProgress}
        onCancelDownload={(itemKey, jobId) => void handleCancelModelDownload(itemKey, jobId)}
        onDownloadDrama3={() => void handleDownloadDrama3()}
        onStartModelDownload={(item, quant) => void handleStartModelDownload(item, quant)}
        onStartHfDownload={(item) => void handleStartHfDownload(item)}
        onLoadOrUnloadModel={(item) => void handleLoadOrUnloadModel(item)}
        onRequestDelete={(item) => setDeleteTarget({ item, format: 'gguf' })}
        onRequestDeleteHf={(item) => setDeleteTarget({ item, format: 'hf' })}
      />

      <ModelCenterModals
        t={t}
        deleteTarget={deleteTarget}
        onCloseDelete={() => setDeleteTarget(null)}
        onConfirmDelete={() => void handleConfirmDeleteModel()}
        confirmPruneCache={confirmPruneCache}
        onClosePruneCache={() => setConfirmPruneCache(false)}
        onConfirmPruneCache={() => void handleConfirmPruneCache()}
        cacheSummary={cacheSummary}
      />
    </div>
  );
};
