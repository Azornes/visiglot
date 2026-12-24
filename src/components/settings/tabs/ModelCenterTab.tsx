import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlignLeft,
  CheckCircle2,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Cpu,
  Download,
  FileDown,
  FolderOpen,
  HardDrive,
  Loader2,
  Mic,
  Play,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Square,
  Star,
  Terminal,
  Trash2,
  Volume2,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { useTranslation } from '../../../i18n';
import { api } from '../../../api/tauri';
import { logger } from '../../../services/logger';
import {
  CollapsibleCard,
  ConfirmModal,
  downloadTextFile,
  EmptyState,
  ProgressBar,
  SettingSection,
  soundEffects,
} from '../../../shared-ui';
import {
  buildCatalogFallbackItems,
  buildDefaultInventoryRequests,
  classifyModelLicense,
  computeCatalogPicks,
  computeDownloadFraction,
  computeModelGrade,
  computeModelSpeedLevel,
  detectHardwareTier,
  estimateVramGbFromSize,
  filterInventoryItems,
  formatDownloadEta,
  formatModelBytes,
  formatModelRowTitle,
  getBackendRuntimeRequirement,
  groupInventoryByBackend,
  isRedundantCatalogEntry,
  recommendQuantForHardware,
  summarizeModelInventory,
  type ModelCapabilityFilter,
  type ModelInventoryGroup,
  type ModelRuntimeRequirement,
} from '../../../utils/modelCenter';
import { ModelFoldersControl } from '../ModelFoldersControl';
import type {
  AudioCppDownloadProgress,
  AudioCppStatusResponse,
  CudaGpuInfo,
  PythonBackendRuntimeStatus,
  PythonSetupStatus,
  RuntimeBackendJobStatus,
  RuntimeModelCacheSummary,
  RuntimeModelCatalogItem,
  RuntimeModelInventoryItem,
  TranscribeDeviceInfo,
} from '../../../types';

interface ActiveDownloadState {
  jobId: string;
  backend: string;
  modelPath: string;
  displayName: string;
  job: RuntimeBackendJobStatus | null;
}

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

  const [filter, setFilter] = useState<ModelCapabilityFilter>('all');
  const [commercialSafeOnly, setCommercialSafeOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeDownloads, setActiveDownloads] = useState<Record<string, ActiveDownloadState>>({});
  const [dramaProgress, setDramaProgress] = useState<AudioCppDownloadProgress | null>(null);
  const [isDownloadingDrama, setIsDownloadingDrama] = useState(false);

  const [actionBusyKey, setActionBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RuntimeModelInventoryItem | null>(null);
  const [confirmPruneCache, setConfirmPruneCache] = useState(false);
  const [setupLogsCollapsed, setSetupLogsCollapsed] = useState(false);
  const [cacheEntriesCollapsed, setCacheEntriesCollapsed] = useState(true);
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
        const [inv, cache] = await Promise.all([
          api.getRuntimeModelInventory(reqs),
          api.getRuntimeModelCacheSummary(reqs).catch(() => null),
        ]);
        setInventory(inv);
        setCacheSummary(cache);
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
      ui?: { commercial_safe_mode?: boolean };
    }) => {
      const prefs = s.speech?.preferred_languages;
      if (Array.isArray(prefs) && prefs.length > 0) {
        setPreferredLanguages(prefs);
      } else if (s.speech?.language && s.speech.language !== 'auto') {
        setPreferredLanguages([s.speech.language]);
      }
      setForcedCpuMode((s.speech?.local_asr_device || '').toLowerCase() === 'cpu');
      setCommercialSafeOnly(Boolean(s.ui?.commercial_safe_mode));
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
      }),
    [filteredInventory, catalogByRef, activeDownloadKeySet]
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
    const target = deleteTarget;
    setDeleteTarget(null);
    setActionBusyKey(`del-${target.backend}::${target.configuredReference}`);
    try {
      const res = await api.deleteRuntimeModel({
        backend: target.backend,
        modelPath: target.configuredReference,
        quant: target.installedQuant || null,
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
        recommendQuantForHardware(quants, hardwareTier, catalogMeta?.defaultQuant) ||
        undefined;
      await handleStartModelDownload(item, q);
    }
  };

  const handleExportRedactedDiagnostics = () => {
    const report = {
      schemaVersion: 1,
      app: 'Visiglot',
      generatedAt: new Date().toISOString(),
      privacy: {
        includesApiKey: false,
        includesSubtitleText: false,
      },
      runtime: {
        ffmpegAvailable: ffmpegOk,
        cudaGpus: cudaGpus.map((g) => ({
          cudaIndex: g.cudaIndex ?? null,
          name: g.name,
          selectable: g.selectable,
        })),
        nativeRuntime: runtimeStatus
          ? {
              running: runtimeStatus.running,
              pid: runtimeStatus.pid,
              loadedModels: runtimeStatus.loadedModels,
              protocolVersion: runtimeStatus.protocolVersion,
              cudaMemory: runtimeStatus.cudaMemory ?? null,
              adapters: runtimeStatus.adapters.map((a) => ({
                backend: a.backend,
                package: a.package,
                capabilities: a.capabilities,
                available: a.available,
                cuda: a.cuda,
              })),
            }
          : null,
        audiocppStatus: audiocppStatus
          ? {
              installed: audiocppStatus.installed,
              running: audiocppStatus.running,
              drama3ModelsCount: audiocppStatus.drama3Models.length,
              asrReadyCount: audiocppStatus.asrModels.filter((m) => m.localReady).length,
            }
          : null,
        modelCache: cacheSummary ?? null,
        modelInventory: inventory.map((item) => ({
          backend: item.backend,
          displayName: item.displayName,
          configuredReference: item.configuredReference,
          status: item.status,
          downloaded: item.downloaded,
          loaded: item.loaded,
          sizeBytes: item.sizeBytes,
          runtimeAvailable: item.runtimeAvailable,
        })),
      },
    };
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    downloadTextFile(
      JSON.stringify(report, null, 2),
      `visiglot-runtime-diagnostics-${stamp}.json`,
      'application/json'
    );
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

  const isGroupCollapsed = (group: ModelInventoryGroup): boolean => {
    if (hasSearchQuery) return false;
    return Boolean(collapsedGroups[group.backend]);
  };

  const allGroupsCollapsed =
    groupedInventory.length > 0 && groupedInventory.every((group) => isGroupCollapsed(group));

  const handleToggleAllGroups = () => {
    const nextCollapsed = !allGroupsCollapsed;
    const next: Record<string, boolean> = {};
    for (const group of groupedInventory) {
      next[group.backend] = nextCollapsed;
    }
    setCollapsedGroups(next);
  };

  const renderGroupIcon = (capabilities: string[]) => {
    if (capabilities.includes('synthesize') && capabilities.includes('transcribe')) {
      return <Cpu size={15} className="text-[var(--accent)] shrink-0" />;
    }
    if (capabilities.includes('synthesize')) {
      return <Volume2 size={15} className="text-[var(--accent)] shrink-0" />;
    }
    if (capabilities.includes('transcribe')) {
      return <Mic size={15} className="text-[var(--accent)] shrink-0" />;
    }
    if (capabilities.includes('align')) {
      return <AlignLeft size={15} className="text-[var(--accent)] shrink-0" />;
    }
    return <Cpu size={15} className="text-[var(--accent)] shrink-0" />;
  };

  const renderCapabilityLabel = (cap: string) =>
    t(`modelCenter.capabilities.${cap}`, { defaultValue: cap.toUpperCase() });

  const renderRuntimeBadgeLabel = (kind: ModelRuntimeRequirement) => {
    if (kind === 'audiocpp') return t('modelCenter.engineBadge.audiocpp');
    return t('modelCenter.engineBadge.transcribeCpp');
  };

  const getRequiredRuntimeShortName = (kind: ModelRuntimeRequirement) => {
    if (kind === 'audiocpp') return 'audio.cpp (GGUF)';
    return 'transcribe.cpp (GGUF)';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
            {t('modelCenter.title')}
          </h2>
          <p className="text-xs text-[var(--fg-dim)] mt-1">
            {t('modelCenter.desc')}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleExportRedactedDiagnostics}
            className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5"
          >
            <FileDown size={14} />
            {t('modelCenter.exportDiagnostics')}
          </button>
          <button
            type="button"
            onClick={() => api.openModelsFolder()}
            className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5"
          >
            <FolderOpen size={14} />
            {t('modelCenter.openModelsFolder')}
          </button>
          <button
            type="button"
            onClick={handleUnloadAllVram}
            disabled={actionBusyKey === 'unload-all'}
            className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5"
          >
            <Cpu size={14} />
            {t('modelCenter.unloadAllVram')}
          </button>
          <button
            type="button"
            onClick={() => void refreshAll()}
            disabled={isLoading}
            className="btn-primary inline-flex items-center gap-1.5 text-xs px-3 py-1.5"
          >
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
            {t('modelCenter.refresh')}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'border-[var(--c-working)]/40 bg-[var(--c-working)]/10 text-[var(--c-working)]'
              : 'border-[var(--c-errored)]/40 bg-[var(--c-errored)]/10 text-[var(--c-errored)]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {feedback.type === 'success' ? (
              <CheckCircle2 size={14} className="shrink-0" />
            ) : (
              <XCircle size={14} className="shrink-0" />
            )}
            <span className="break-words">{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label={t('modelCenter.close')}
            className="p-0.5 rounded hover:bg-[var(--panel-hover)] cursor-pointer shrink-0"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Summary KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-card)]">
          <div className="text-[10px] uppercase tracking-wider text-[var(--fg-dim)]">
            {t('modelCenter.kpiInstalled')}
          </div>
          <div className="text-lg font-semibold text-[var(--fg-heading)] mt-0.5 tabular-nums">
            {stats.installedCount} / {stats.totalCount}
          </div>
        </div>
        <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-card)]">
          <div className="text-[10px] uppercase tracking-wider text-[var(--fg-dim)]">
            {t('modelCenter.kpiLoadedVram')}
          </div>
          <div className="text-lg font-semibold text-[var(--fg-heading)] mt-0.5 tabular-nums">
            {runtimeStatus?.loadedModels ?? stats.loadedCount}
            {stats.estimatedVramGb > 0 ? ` (~${stats.estimatedVramGb.toFixed(1)} GB)` : ''}
          </div>
        </div>
        <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-card)]">
          <div className="text-[10px] uppercase tracking-wider text-[var(--fg-dim)]">
            {t('modelCenter.kpiDiskUsed')}
          </div>
          <div className="text-lg font-semibold text-[var(--fg-heading)] mt-0.5 tabular-nums">
            {formatModelBytes(cacheSummary?.totalBytes ?? stats.totalDiskBytes)}
          </div>
        </div>
        {(() => {
          const selectableGpuName = cudaGpus.find((g) => g.selectable)?.name;
          const vramText =
            cudaFreeGb && cudaTotalGb
              ? `${cudaFreeGb} / ${cudaTotalGb} GB`
              : selectableGpuName || t('modelCenter.cpuOnly');
          return (
            <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] flex flex-col justify-between">
              <div className="text-[10px] uppercase tracking-wider text-[var(--fg-dim)]">
                {t('modelCenter.kpiCudaVram')}
              </div>
              <div
                title={selectableGpuName || vramText}
                className={`font-semibold text-[var(--fg-heading)] mt-0.5 truncate tabular-nums ${
                  cudaFreeGb && cudaTotalGb ? 'text-lg' : 'text-sm leading-7'
                }`}
              >
                {vramText}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Environment & Runtime Diagnostics */}
      <SettingSection
        title={t('modelCenter.runtimeSectionTitle')}
        description={t('modelCenter.runtimeSectionDesc')}
      >
        <div className="p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border)]/50">
            <span className="text-xs text-[var(--fg-dim)]">
              {t('modelCenter.checkAllHint')}
            </span>
            <button
              type="button"
              onClick={async () => {
                await refreshAll(true);
                setShowRequirementsReport(true);
              }}
              className="btn-secondary inline-flex items-center gap-1.5 text-xs px-2.5 py-1"
            >
              <ShieldCheck size={13} className="text-[var(--accent)]" />
              <span>{t('modelCenter.checkAllBtn')}</span>
            </button>
          </div>

          {showRequirementsReport && (
            <div className="p-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <strong className="text-[var(--fg-heading)]">
                  {t('modelCenter.checkAllSummaryTitle')}
                </strong>
                <button
                  type="button"
                  onClick={() => setShowRequirementsReport(false)}
                  className="icon-btn icon-btn-sm"
                  aria-label={t('common.close')}
                >
                  <X size={12} />
                </button>
              </div>
              <ul className="space-y-1 text-[11px]">
                <li className="flex items-center gap-2">
                  {ffmpegOk ? (
                    <CheckCircle2 size={13} className="text-[var(--c-working)]" />
                  ) : (
                    <XCircle size={13} className="text-[var(--c-errored)]" />
                  )}
                  <span>
                    FFmpeg / FFprobe:{' '}
                    <strong>{ffmpegOk ? 'OK' : t('modelCenter.missing')}</strong>
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  {cudaGpus.some((g) => g.selectable) ? (
                    <CheckCircle2 size={13} className="text-[var(--c-working)]" />
                  ) : (
                    <XCircle size={13} className="text-[var(--c-awaiting_permission)]" />
                  )}
                  <span>
                    CUDA / GPU:{' '}
                    <strong>
                      {cudaGpus.find((g) => g.selectable)?.name || t('modelCenter.cpuOnly')}
                    </strong>
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  {runtimeStatus?.adapters.some((a) => a.backend === 'whisper' && a.available) ? (
                    <CheckCircle2 size={13} className="text-[var(--c-working)]" />
                  ) : (
                    <XCircle size={13} className="text-[var(--c-awaiting_permission)]" />
                  )}
                  <span>
                    transcribe.cpp (GGUF):{' '}
                    <strong>
                      {runtimeStatus?.adapters.some((a) => a.backend === 'whisper' && a.available)
                        ? t('modelCenter.statusInstalled')
                        : t('modelCenter.statusNotInstalled')}
                    </strong>{' '}
                    ({runtimeStatus?.adapters.filter((a) => a.available).length ?? 0}/
                    {runtimeStatus?.adapters.length ?? 0})
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  {audiocppStatus?.installed ? (
                    <CheckCircle2 size={13} className="text-[var(--c-working)]" />
                  ) : (
                    <XCircle size={13} className="text-[var(--c-awaiting_permission)]" />
                  )}
                  <span>
                    audio.cpp (GGUF):{' '}
                    <strong>
                      {audiocppStatus?.installed
                        ? t('modelCenter.statusInstalled')
                        : t('modelCenter.statusNotInstalled')}
                    </strong>
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  {stats.installedCount > 0 ? (
                    <CheckCircle2 size={13} className="text-[var(--c-working)]" />
                  ) : (
                    <XCircle size={13} className="text-[var(--c-awaiting_permission)]" />
                  )}
                  <span>
                    {t('modelCenter.inventoryTitle')}:{' '}
                    <strong>
                      {stats.installedCount}/{stats.totalCount}
                    </strong>
                  </span>
                </li>
              </ul>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* transcribe.cpp Native GGUF Worker Status */}
            <div className="p-3.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] flex flex-col justify-between gap-3">
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Server size={15} className="text-[var(--accent)] shrink-0" />
                    <span className="text-sm font-medium text-[var(--fg-heading)] leading-snug">
                      {t('modelCenter.transcribeRuntimeTitle')}
                    </span>
                  </div>
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-full font-medium shrink-0 whitespace-nowrap ${
                      runtimeStatus?.loadedModels
                        ? 'bg-[var(--c-working)]/15 text-[var(--c-working)]'
                        : runtimeStatus?.adapters.some((a) => a.backend === 'whisper' && a.available)
                          ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                          : 'bg-[var(--c-errored)]/15 text-[var(--c-errored)]'
                    }`}
                  >
                    {runtimeStatus?.loadedModels
                      ? `${t('modelCenter.statusRunning')} (${runtimeStatus.pid ? `PID ${runtimeStatus.pid}` : 'GGUF'})`
                      : runtimeStatus?.adapters.some((a) => a.backend === 'whisper' && a.available)
                        ? t('modelCenter.statusStandby')
                        : t('modelCenter.statusNotInstalled')}
                  </span>
                </div>

                <div className="text-xs text-[var(--fg-dim)] space-y-1">
                  <div>{t('modelCenter.transcribeRuntimeDesc')}</div>
                  <div className="text-[11px] text-[var(--fg-dim)]">
                    {t('modelCenter.transcribeRequiredFor')}
                  </div>
                  <div className="flex flex-wrap gap-3 text-[11px]">
                    <span>
                      transcribe.dll:{' '}
                      <strong>
                        {runtimeStatus?.adapters.some((a) => a.backend === 'whisper' && a.available)
                          ? 'OK'
                          : t('modelCenter.missing')}
                      </strong>
                    </span>
                    <span>
                      FFmpeg/FFprobe:{' '}
                      <strong>{ffmpegOk ? 'OK' : t('modelCenter.missing')}</strong>
                    </span>
                    <span>
                      CUDA:{' '}
                      <strong>
                        {cudaGpus.some((g) => g.selectable) ? 'OK' : t('modelCenter.cpuOnly')}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!runtimeStatus?.adapters.some(
                  (a) => (a.package === 'transcribe.cpp' || a.backend === 'whisper') && a.available
                ) && (
                  <button
                    type="button"
                    onClick={handleInstallTranscribeRuntime}
                    disabled={actionBusyKey === 'rt-install'}
                    className="btn-primary inline-flex items-center gap-1.5 text-xs h-[32px] !py-0 !px-3"
                  >
                    {actionBusyKey === 'rt-install' ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Download size={12} />
                    )}
                    {actionBusyKey === 'rt-install'
                      ? t('modelCenter.setupRunning')
                      : t('modelCenter.installTranscribe')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRestartNativeBackend}
                  disabled={actionBusyKey === 'rt-restart'}
                  className="btn-secondary inline-flex items-center gap-1.5 text-xs h-[32px] !py-0 !px-3"
                >
                  <RefreshCw size={12} />
                  {t('modelCenter.restartWorker')}
                </button>
                {runtimeStatus?.running && (
                  <button
                    type="button"
                    onClick={handleStopNativeBackend}
                    disabled={actionBusyKey === 'rt-stop'}
                    className="btn-secondary inline-flex items-center gap-1.5 text-xs h-[32px] !py-0 !px-3"
                  >
                    <Square size={12} />
                    {t('modelCenter.stopWorker')}
                  </button>
                )}
              </div>
            </div>

            {/* audio.cpp Native GGUF Server */}
            <div className="p-3.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] flex flex-col justify-between gap-3">
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Activity size={15} className="text-[var(--accent)] shrink-0" />
                    <span className="text-sm font-medium text-[var(--fg-heading)] leading-snug">
                      {t('modelCenter.audiocppTitle')}
                    </span>
                  </div>
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-full font-medium shrink-0 whitespace-nowrap ${
                      audiocppStatus?.running
                        ? 'bg-[var(--c-working)]/15 text-[var(--c-working)]'
                        : audiocppStatus?.installed
                          ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                          : 'bg-[var(--control-bg)] text-[var(--fg-dim)]'
                    }`}
                  >
                    {audiocppStatus?.running
                      ? t('modelCenter.statusRunning')
                      : audiocppStatus?.installed
                        ? t('modelCenter.statusInstalled')
                        : t('modelCenter.statusNotInstalled')}
                  </span>
                </div>

                <div className="text-xs text-[var(--fg-dim)] space-y-1">
                  <div>{t('modelCenter.audiocppDesc')}</div>
                  <div className="text-[11px] text-[var(--fg-dim)]">
                    {t('modelCenter.audiocppRequiredFor')}
                  </div>
                  <div className="flex flex-wrap gap-3 text-[11px]">
                    <span>
                      Drama 3 GGUF: <strong>{audiocppStatus?.drama3Models.length ?? 0}</strong>
                    </span>
                    <span>
                      ASR/Align:{' '}
                      <strong>
                        {audiocppStatus?.asrModels.filter((m) => m.localReady).length ?? 0}/
                        {audiocppStatus?.asrModels.length ?? 0}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={audiocppBackendChoice}
                  onChange={(e) => setAudiocppBackendChoice(e.target.value as 'cuda' | 'vulkan' | 'cpu')}
                  aria-label={t('modelCenter.audiocppBackendLabel')}
                  className="form-input text-xs h-[32px] !py-0 !px-2.5 w-24 cursor-pointer"
                >
                  <option value="cuda">CUDA</option>
                  <option value="vulkan">Vulkan</option>
                  <option value="cpu">CPU</option>
                </select>
                <button
                  type="button"
                  onClick={() => handleStartAudiocppSetup(false)}
                  disabled={Boolean(audiocppSetup?.running) || actionBusyKey === 'ac-setup'}
                  className="btn-primary inline-flex items-center gap-1.5 text-xs h-[32px] !py-0 !px-3"
                >
                  {audiocppSetup?.running ? <Loader2 size={12} className="animate-spin" /> : <Wrench size={12} />}
                  {audiocppStatus?.installed ? t('modelCenter.updateAudiocpp') : t('modelCenter.installAudiocpp')}
                </button>
                {audiocppStatus?.running && (
                  <button
                    type="button"
                    onClick={handleStopAudiocpp}
                    disabled={actionBusyKey === 'ac-stop'}
                    className="btn-secondary inline-flex items-center gap-1.5 text-xs h-[32px] !py-0 !px-3"
                  >
                    <Square size={12} />
                    {t('modelCenter.stopWorker')}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="px-3 py-2 rounded-lg border border-[var(--border)]/70 bg-[var(--bg)] text-[11px] text-[var(--fg-dim)]">
            {t('modelCenter.otherEnginesHint')}
          </div>

          {audiocppSetup?.log && (
            <CollapsibleCard
              title={t('modelCenter.setupLogsTitle')}
              icon={<Terminal size={14} />}
              isCollapsed={setupLogsCollapsed}
              onToggleCollapse={() => setSetupLogsCollapsed((c) => !c)}
            >
              <pre className="text-[11px] font-mono bg-[var(--bg)] border border-[var(--border)] rounded-lg p-3 max-h-56 overflow-auto whitespace-pre-wrap text-[var(--fg-dim)]">
                {audiocppSetup.log}
              </pre>
            </CollapsibleCard>
          )}
        </div>
      </SettingSection>

      {/* Model Folders & Hugging Face Cache Configuration */}
      {onUpdateStoragePaths && (
        <SettingSection
          title={t('modelCenter.storageLocationsTitle')}
          description={t('modelCenter.storageLocationsDesc')}
        >
          <ModelFoldersControl
            globalModelsDir={globalModelsDir}
            extraModelsDirs={extraModelsDirs}
            huggingfaceCacheDir={huggingfaceCacheDir}
            detectedHfCacheRoot={cacheSummary?.cacheRoot ?? null}
            onGlobalModelsDirChange={(dir) => {
              void handleStoragePatch({ global_models_dir: dir });
            }}
            onExtraModelsDirsChange={(dirs) => {
              void handleStoragePatch({ extra_models_dirs: dirs });
            }}
            onHuggingfaceCacheDirChange={(dir) => {
              void handleStoragePatch({ huggingface_cache_dir: dir });
            }}
            onScanNow={() => void refreshAll(true)}
            isScanning={isLoading}
          />
        </SettingSection>
      )}

      {/* Cache Management & Loaded VRAM */}
      {(cacheSummary || (runtimeStatus?.loadedModelDetails?.length ?? 0) > 0) && (
        <SettingSection
          title={t('modelCenter.cacheVramTitle')}
          description={t('modelCenter.cacheVramDesc')}
        >
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-[var(--fg-dim)] space-y-0.5">
                {cacheSummary?.cacheRoot && (
                  <div className="truncate max-w-xl">
                    {t('modelCenter.cacheRoot')}: <code>{cacheSummary.cacheRoot}</code>
                  </div>
                )}
                <div>
                  {t('modelCenter.cacheStats', {
                    total: formatModelBytes(cacheSummary?.totalBytes ?? 0),
                    reclaimable: formatModelBytes(cacheSummary?.reclaimableBytes ?? 0),
                  })}
                </div>
              </div>
              <button
                type="button"
                disabled={!cacheSummary || cacheSummary.reclaimableBytes === 0 || actionBusyKey === 'prune-cache'}
                onClick={() => setConfirmPruneCache(true)}
                className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5 disabled:opacity-50"
              >
                <HardDrive size={13} />
                {t('modelCenter.pruneCache')}
              </button>
            </div>

            {cacheSummary && cacheSummary.entries.length > 0 && (
              <CollapsibleCard
                title={t('modelCenter.cacheEntriesCount', { count: cacheSummary.entries.length })}
                icon={<HardDrive size={14} />}
                isCollapsed={cacheEntriesCollapsed}
                onToggleCollapse={() => setCacheEntriesCollapsed((prev) => !prev)}
                bodyClassName="!p-0"
              >
                <div className="divide-y divide-[var(--border)]/60 max-h-60 overflow-auto">
                  {cacheSummary.entries.map((entry) => (
                    <div
                      key={entry.folderName}
                      className="flex items-center justify-between gap-3 px-3 py-1.5 text-[11px]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-mono font-medium text-[var(--fg-heading)] truncate">
                          {entry.repoId}
                        </div>
                        <div className="text-[10px] text-[var(--fg-dim)] truncate" title={entry.location}>
                          {entry.location}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="tabular-nums text-[var(--fg-dim)]">
                          {formatModelBytes(entry.sizeBytes)}
                        </span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
                            entry.protected
                              ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                              : 'bg-[var(--control-bg)] text-[var(--fg-dim)]'
                          }`}
                        >
                          {entry.protected
                            ? t('modelCenter.cacheEntryProtected')
                            : t('modelCenter.cacheEntryUnused')}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </CollapsibleCard>
            )}
          </div>
        </SettingSection>
      )}

      {/* Unified Model Catalog & Inventory */}
      <SettingSection
        title={t('modelCenter.inventoryTitle')}
        description={t('modelCenter.inventoryDesc')}
      >
        <div className="p-4 space-y-4">
          <div
            data-testid="model-center-hardware-advisor"
            className="px-3.5 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <Cpu size={14} className="text-[var(--accent)] shrink-0" />
              <span className="font-medium text-[var(--fg-heading)]">
                {t('modelCenter.hardwareAdvisorTitle')}:
              </span>
              <span
                className="text-[11px] px-2 py-0.5 rounded-full font-medium"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--accent) 14%, transparent)',
                  color: 'var(--accent)',
                }}
              >
                {t(`modelCenter.hardwareTier.${hardwareTier}`)}
                {detectedGpuVramGb != null && hardwareTier !== 'cpu'
                  ? ` · ${detectedGpuVramGb.toFixed(1)} GB VRAM`
                  : ''}
              </span>
              <span className="text-[11px] text-[var(--fg-dim)]">
                ({preferredLanguages.join(', ')})
              </span>
            </div>
            {pickSummaryLabels.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {pickSummaryLabels.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => setSearchQuery(p.key.split('::')[1] || '')}
                    className="text-[10px] px-2 py-0.5 rounded-full border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent)] text-[var(--fg)] transition-colors cursor-pointer"
                    title={t('modelCenter.hardwareAdvisorFilterHint')}
                  >
                    <strong className="text-[var(--accent)]">
                      {p.role === 'accurate'
                        ? t('modelCenter.pickAccurate')
                        : p.role === 'fastest'
                          ? t('modelCenter.pickFastest')
                          : t('modelCenter.pickBestFit')}
                      :
                    </strong>{' '}
                    {p.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'tts', 'asr', 'align', 'diarize', 'installed'] as const).map((chip) => (
                <button
                  key={chip}
                  type="button"
                  data-testid={`model-center-filter-${chip}`}
                  onClick={() => setFilter(chip)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                    filter === chip
                      ? 'bg-[var(--accent)] text-[var(--accent-fg,white)]'
                      : 'bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                >
                  {t(`modelCenter.filters.${chip}`)}
                </button>
              ))}
              <button
                type="button"
                data-testid="model-center-filter-commercial-safe"
                aria-pressed={commercialSafeOnly}
                onClick={handleToggleCommercialSafe}
                title={t('modelCenter.commercialSafeTooltip', {
                  defaultValue: 'Show only MIT / Apache-2.0 / BSD / CC-BY-4.0 models',
                })}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                  commercialSafeOnly
                    ? 'border-[var(--c-working)] bg-[var(--c-working)]/15 text-[var(--c-working)]'
                    : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                <ShieldCheck size={12} />
                {t('modelCenter.commercialSafeOnly', { defaultValue: 'Commercial-Safe' })}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              {groupedInventory.length > 1 && !hasSearchQuery && (
                <button
                  type="button"
                  onClick={handleToggleAllGroups}
                  className="btn-secondary inline-flex items-center gap-1.5 text-xs h-[34px] !py-0 !px-2.5 shrink-0"
                >
                  {allGroupsCollapsed ? <ChevronsUpDown size={13} /> : <ChevronsDownUp size={13} />}
                  {allGroupsCollapsed ? t('modelCenter.expandAll') : t('modelCenter.collapseAll')}
                </button>
              )}
              {missingDownloadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleDownloadMissingModels()}
                  className="btn-secondary inline-flex items-center gap-1.5 text-xs h-[34px] !py-0 !px-2.5 shrink-0"
                >
                  <Download size={12} />
                  {t('modelCenter.downloadMissing', { count: missingDownloadCount })}
                </button>
              )}
              <div className="relative flex-1 sm:w-64">
                <Search size={14} className="absolute start-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('modelCenter.searchPlaceholder')}
                  className="form-input w-full h-[34px] !ps-8 !pe-7 text-xs"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label={t('common.clear', { defaultValue: 'Clear' })}
                    className="absolute end-2 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>
          </div>

          {groupedInventory.length === 0 ? (
            <EmptyState
              icon={<Cpu size={24} />}
              title={t('modelCenter.emptyTitle')}
              description={t('modelCenter.emptyDesc')}
            />
          ) : (
            <div className="space-y-3 @container">
              {groupedInventory.map((group) => {
                const collapsed = isGroupCollapsed(group);
                const showSecondary =
                  hasSearchQuery ||
                  group.primaryItems.length === 0 ||
                  Boolean(expandedVariants[group.backend]);
                const visibleItems = showSecondary
                  ? [...group.primaryItems, ...group.secondaryItems]
                  : group.primaryItems;
                const normalizedPkg = group.package.trim().toLowerCase();
                const showDistinctPackageBadge =
                  Boolean(normalizedPkg) &&
                  normalizedPkg !== 'native' &&
                  normalizedPkg !== 'audio.cpp' &&
                  normalizedPkg !== 'audiocpp' &&
                  normalizedPkg !== 'transcribe.cpp' &&
                  normalizedPkg !== 'transcribe_cpp';

                const toggleGroupCollapse = () =>
                  setCollapsedGroups((prev) => ({
                    ...prev,
                    [group.backend]: !collapsed,
                  }));
                const toggleText = collapsed
                  ? t('collapsible.expand')
                  : t('collapsible.collapse');

                return (
                  <div key={group.backend} className="settings-card full-width">
                    <div
                      className={`settings-card-header cursor-pointer select-none hover:bg-[var(--panel-hover)] transition-colors gap-2 ${
                        collapsed ? '!border-b-0' : ''
                      }`}
                      onClick={toggleGroupCollapse}
                    >
                      <div className="settings-card-title flex-1 min-w-0 flex-wrap @[660px]:flex-nowrap">
                        {renderGroupIcon(group.capabilities)}
                        <h3 className="truncate min-w-0">{group.displayName}</h3>
                        <div className="w-full @[660px]:w-auto @[660px]:ms-auto flex flex-wrap @[660px]:flex-nowrap items-center @[660px]:justify-end gap-1.5 @[660px]:gap-2.5 shrink-0">
                          <div className="flex items-center @[660px]:justify-end gap-1 @[660px]:w-28 shrink-0">
                            {group.capabilities.map((cap) => (
                              <span
                                key={cap}
                                className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--fg-dim)] font-medium whitespace-nowrap"
                              >
                                {renderCapabilityLabel(cap)}
                              </span>
                            ))}
                          </div>
                          <div className="flex items-center @[660px]:justify-center @[660px]:w-44 shrink-0 gap-1">
                            {group.runtimeAvailable ? (
                              <span className="text-[10px] px-2 py-0.5 rounded bg-[var(--accent)]/10 border border-[var(--accent)]/25 text-[var(--accent)] font-medium whitespace-nowrap">
                                {renderRuntimeBadgeLabel(group.runtimeKind)}
                              </span>
                            ) : (
                              <span
                                title={t('modelCenter.runtimeMissingHintNamed', {
                                  runtime: getRequiredRuntimeShortName(group.runtimeKind),
                                })}
                                className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--c-awaiting_permission)]/15 border border-[var(--c-awaiting_permission)]/30 text-[var(--c-awaiting_permission)] font-medium whitespace-nowrap"
                              >
                                {t('modelCenter.runtimeMissingNamed', {
                                  runtime: getRequiredRuntimeShortName(group.runtimeKind),
                                })}
                              </span>
                            )}
                            {showDistinctPackageBadge && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] font-mono whitespace-nowrap">
                                {group.package}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center @[660px]:justify-end @[660px]:w-24 shrink-0">
                            <span
                              className={`text-[10px] px-2 py-0.5 rounded-full font-medium whitespace-nowrap tabular-nums ${
                                group.installedCount > 0
                                  ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                                  : 'bg-[var(--control-bg)] text-[var(--fg-dim)]'
                              }`}
                            >
                              {t('modelCenter.groupInstalledCount', {
                                installed: group.installedCount,
                                total: group.allItems.length,
                              })}
                            </span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleGroupCollapse();
                        }}
                        className="p-1 rounded hover:bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)] transition-colors cursor-pointer flex items-center shrink-0"
                        title={toggleText}
                        aria-label={toggleText}
                        aria-expanded={!collapsed}
                      >
                        <ChevronDown
                          size={15}
                          className={`transition-transform duration-200 ${
                            collapsed ? '' : 'rotate-180 text-[var(--accent)]'
                          }`}
                        />
                      </button>
                    </div>
                    {!collapsed && (
                      <div className="settings-card-body !p-0 !gap-0">
                    <div className="hidden sm:flex items-center justify-between gap-3 px-3.5 py-1.5 border-b border-[var(--border)]/60 bg-[var(--panel)]/60 text-[10px] uppercase tracking-wider text-[var(--fg-dim)] font-medium">
                      <span className="flex-1 min-w-0">{t('modelCenter.colModel')}</span>
                      <div className="flex items-center gap-4 shrink-0">
                        <span className="w-16 text-center">{t('modelCenter.colDisk')}</span>
                        <span className="w-16 text-center">{t('modelCenter.colVram')}</span>
                        <span className="w-28 text-center">{t('modelCenter.colStatus')}</span>
                        <span className="w-16 text-center">{t('modelCenter.colActions')}</span>
                      </div>
                    </div>

                    <div className="divide-y divide-[var(--border)]/60">
                      {visibleItems.map((item) => {
                        const itemKey = `${item.backend}::${item.configuredReference}`;
                        const catalogMeta = catalogByRef.get(itemKey);
                        const activeJob = activeDownloads[itemKey];
                        const prog = activeJob?.job?.progressPayload;
                        const fraction = prog ? computeDownloadFraction(prog) : null;
                        const rowTitle = formatModelRowTitle(item.displayName);
                        const isDramaRow = item.backend === 'audiocpp';
                        const missingRuntimeHint = t('modelCenter.runtimeMissingHintNamed', {
                          runtime: getRequiredRuntimeShortName(getBackendRuntimeRequirement(item.backend)),
                        });
                        const rowQuants = item.availableQuants?.length
                          ? item.availableQuants
                          : (catalogMeta?.quants ?? []);
                        const recQuant = recommendQuantForHardware(
                          rowQuants,
                          hardwareTier,
                          catalogMeta?.defaultQuant
                        );
                        const chosenQuant =
                          selectedQuants[itemKey] || item.installedQuant || recQuant || '';
                        const chosenQuantObj = rowQuants.find(
                          (q) => q.quant.toUpperCase() === chosenQuant.toUpperCase()
                        );
                        const displayDiskBytes = item.downloaded
                          ? (item.sizeBytes ?? item.estimatedSizeBytes)
                          : (chosenQuantObj?.sizeBytes ?? item.sizeBytes ?? item.estimatedSizeBytes);
                        const displayVramGb = item.downloaded
                          ? item.estimatedVramGb
                          : estimateVramGbFromSize(chosenQuantObj?.sizeBytes, item.estimatedVramGb);
                        const displaySpeed =
                          hardwareTier === 'cpu'
                            ? (catalogMeta?.perfCpu ?? catalogMeta?.perfAccel)
                            : catalogMeta?.perfAccel;

                        return (
                          <div
                            key={itemKey}
                            className={`px-3.5 py-2.5 transition-colors hover:bg-[var(--panel-hover)]/45 ${
                              item.loaded
                                ? 'bg-[var(--c-working)]/5'
                                : item.downloaded
                                  ? 'bg-[var(--accent)]/5'
                                  : ''
                            }`}
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs font-semibold text-[var(--fg-heading)]">
                                    {rowTitle}
                                  </span>
                                  {catalogMeta?.recommended && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)] font-medium">
                                      <Star size={10} />
                                      {t('modelCenter.recommended')}
                                    </span>
                                  )}
                                  {(() => {
                                    const pick = catalogPicks.get(itemKey);
                                    if (!pick) return null;
                                    const pickColor =
                                      pick === 'accurate'
                                        ? 'var(--c-working)'
                                        : pick === 'fastest'
                                          ? 'var(--c-new)'
                                          : 'var(--accent)';
                                    return (
                                      <span
                                        className="text-[10px] px-1.5 py-0.5 rounded font-medium"
                                        style={{
                                          backgroundColor: `color-mix(in srgb, ${pickColor} 16%, transparent)`,
                                          color: pickColor,
                                        }}
                                      >
                                        {pick === 'accurate'
                                          ? t('modelCenter.pickAccurate')
                                          : pick === 'fastest'
                                            ? t('modelCenter.pickFastest')
                                            : t('modelCenter.pickBestFit')}
                                      </span>
                                    );
                                  })()}
                                  {catalogMeta?.streaming && (
                                    <span
                                      className="text-[10px] px-1.5 py-0.5 rounded font-medium"
                                      style={{
                                        backgroundColor:
                                          'color-mix(in srgb, var(--c-processing) 15%, transparent)',
                                        color: 'var(--c-processing)',
                                      }}
                                    >
                                      {t('modelCenter.streamingBadge')}
                                    </span>
                                  )}
                                  {(() => {
                                    const grade = computeModelGrade(catalogMeta, preferredLanguages);
                                    if (!grade) return null;
                                    const gradeColor =
                                      grade.letter === 'A' || grade.letter === 'B'
                                        ? 'var(--c-working)'
                                        : grade.letter === 'C'
                                          ? 'var(--c-processing)'
                                          : 'var(--c-errored)';
                                    return (
                                      <span
                                        className="text-[10px] px-1.5 py-0.5 rounded font-semibold tabular-nums"
                                        style={{
                                          backgroundColor: `color-mix(in srgb, ${gradeColor} 16%, transparent)`,
                                          color: gradeColor,
                                        }}
                                        title={`WER/CER: ${grade.error.toFixed(1)}% (${preferredLanguages.join(', ')})`}
                                      >
                                        {grade.letter} · {grade.error.toFixed(1)}%
                                      </span>
                                    );
                                  })()}
                                  {(() => {
                                    const lvl = computeModelSpeedLevel(displaySpeed);
                                    if (!lvl || !displaySpeed) return null;
                                    return (
                                      <span
                                        className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] tabular-nums"
                                        title={`${displaySpeed.toFixed(1)}× RT (${hardwareTier === 'cpu' ? 'CPU' : 'GPU'})`}
                                      >
                                        {Array.from({ length: 4 }).map((_, barIdx) => (
                                          <span
                                            key={barIdx}
                                            className="w-[2px] rounded-full"
                                            style={{
                                              height: `${5 + barIdx * 2}px`,
                                              backgroundColor:
                                                barIdx < lvl ? 'var(--accent)' : 'var(--border-strong)',
                                            }}
                                          />
                                        ))}
                                        <span className="ms-0.5">{Math.round(displaySpeed)}×</span>
                                      </span>
                                    );
                                  })()}
                                  {item.installedQuant && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent)]/12 text-[var(--accent)] font-mono">
                                      {item.installedQuant}
                                    </span>
                                  )}
                                  {catalogMeta?.license && (() => {
                                    const tier = classifyModelLicense(catalogMeta.license);
                                    const tierStyle =
                                      tier === 'commercial-safe'
                                        ? {
                                            backgroundColor:
                                              'color-mix(in srgb, var(--c-working) 14%, transparent)',
                                            color: 'var(--c-working)',
                                          }
                                        : tier === 'non-commercial'
                                          ? {
                                              backgroundColor:
                                                'color-mix(in srgb, var(--c-errored) 15%, transparent)',
                                              color: 'var(--c-errored)',
                                            }
                                          : tier === 'conditional'
                                            ? {
                                                backgroundColor:
                                                  'color-mix(in srgb, var(--c-new) 15%, transparent)',
                                                color: 'var(--c-new)',
                                              }
                                            : undefined;
                                    const tierTitle =
                                      tier === 'commercial-safe'
                                        ? t('modelCenter.licenseSafe', {
                                            defaultValue: 'Commercial-safe license',
                                          })
                                        : tier === 'non-commercial'
                                          ? t('modelCenter.licenseNonCommercial', {
                                              defaultValue:
                                                'Non-commercial / research weights only',
                                            })
                                          : tier === 'conditional'
                                            ? t('modelCenter.licenseConditional', {
                                                defaultValue:
                                                  'Conditional / review license terms',
                                              })
                                            : undefined;
                                    return (
                                      <span
                                        className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] font-medium"
                                        style={tierStyle}
                                        title={tierTitle}
                                      >
                                        {catalogMeta.license}
                                      </span>
                                    );
                                  })()}
                                </div>
                                {catalogMeta?.description && (
                                  <p
                                    className="text-[11px] text-[var(--fg-dim)] truncate"
                                    title={catalogMeta.description}
                                  >
                                    {catalogMeta.description}
                                  </p>
                                )}
                                {isDramaRow && !item.downloaded && (
                                  <p className="text-[11px] text-[var(--fg-dim)]">
                                    {t('modelCenter.dramaDownloadNote')}
                                  </p>
                                )}
                              </div>

                              <div className="flex flex-wrap sm:flex-nowrap items-center justify-between sm:justify-end gap-3 sm:gap-4 shrink-0">
                                {!item.downloaded && rowQuants.length > 1 && (
                                  <select
                                    value={chosenQuant}
                                    onChange={(e) =>
                                      setSelectedQuants((prev) => ({
                                        ...prev,
                                        [itemKey]: e.target.value,
                                      }))
                                    }
                                    aria-label={t('modelCenter.quantSelectLabel')}
                                    data-testid="model-center-quant-select"
                                    className="form-input text-[10px] font-mono !py-0.5 !px-1.5 h-[26px] cursor-pointer shrink-0"
                                  >
                                    {rowQuants.map((q) => (
                                      <option key={q.quant} value={q.quant}>
                                        {q.quant} · {formatModelBytes(q.sizeBytes)}
                                        {q.quant === recQuant ? ' ★' : ''}
                                      </option>
                                    ))}
                                  </select>
                                )}
                                <div className="flex items-center gap-3 sm:gap-4 text-[11px] text-[var(--fg-dim)] tabular-nums">
                                  <span className="sm:w-16 sm:text-center" title={t('modelCenter.sizeLabel')}>
                                    <span className="sm:hidden">{t('modelCenter.colDisk')}: </span>
                                    {formatModelBytes(displayDiskBytes)}
                                  </span>
                                  <span className="sm:w-16 sm:text-center" title="VRAM">
                                    <span className="sm:hidden">VRAM: </span>
                                    {displayVramGb != null ? `~${displayVramGb} GB` : '—'}
                                  </span>
                                </div>

                                <div className="sm:w-28 flex sm:justify-center shrink-0">
                                  <span
                                    className={`text-[10px] px-2 py-0.5 rounded-full font-medium whitespace-nowrap ${
                                      item.loaded
                                        ? 'bg-[var(--c-working)]/15 text-[var(--c-working)]'
                                        : item.downloaded
                                          ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                                          : 'bg-[var(--control-bg)] text-[var(--fg-dim)]'
                                    }`}
                                  >
                                    {item.loaded
                                      ? t('modelCenter.statusLoaded')
                                      : item.downloaded
                                        ? t('modelCenter.statusDownloaded')
                                        : t('modelCenter.statusNotDownloaded')}
                                  </span>
                                </div>

                                <div className="sm:w-16 flex items-center justify-end sm:justify-center gap-1.5 shrink-0">

                                {activeJob ? (
                                  <button
                                    type="button"
                                    onClick={() => handleCancelModelDownload(itemKey, activeJob.jobId)}
                                    title={t('modelCenter.cancel')}
                                    aria-label={t('modelCenter.cancel')}
                                    className="btn-secondary inline-flex items-center justify-center w-7 h-7 !p-0 text-[var(--c-errored)]"
                                  >
                                    <X size={14} className="shrink-0" />
                                  </button>
                                ) : isDramaRow ? (
                                  !item.downloaded && (
                                    <button
                                      type="button"
                                      onClick={handleDownloadDrama3}
                                      disabled={isDownloadingDrama}
                                      title={
                                        !item.runtimeAvailable
                                          ? `${t('modelCenter.downloadDrama3')} — ${missingRuntimeHint}`
                                          : t('modelCenter.downloadDrama3')
                                      }
                                      aria-label={t('modelCenter.downloadDrama3')}
                                      className={`${
                                        item.runtimeAvailable ? 'btn-primary' : 'btn-secondary'
                                      } inline-flex items-center justify-center w-7 h-7 !p-0`}
                                    >
                                      {isDownloadingDrama ? (
                                        <Loader2 size={14} className="shrink-0 animate-spin" />
                                      ) : (
                                        <Download size={14} className="shrink-0" />
                                      )}
                                    </button>
                                  )
                                ) : (
                                  <>
                                    {!item.downloaded && item.canDownload && (
                                      <button
                                        type="button"
                                        onClick={() => handleStartModelDownload(item, chosenQuant || undefined)}
                                        disabled={actionBusyKey === `dl-${itemKey}`}
                                        title={
                                          !item.runtimeAvailable
                                            ? `${t('modelCenter.downloadAction')} — ${missingRuntimeHint}`
                                            : t('modelCenter.downloadAction')
                                        }
                                        aria-label={t('modelCenter.downloadAction')}
                                        className={`${
                                          item.runtimeAvailable ? 'btn-primary' : 'btn-secondary'
                                        } inline-flex items-center justify-center w-7 h-7 !p-0`}
                                      >
                                        {actionBusyKey === `dl-${itemKey}` ? (
                                          <Loader2 size={14} className="shrink-0 animate-spin" />
                                        ) : (
                                          <Download size={14} className="shrink-0" />
                                        )}
                                      </button>
                                    )}
                                    {item.runtimeAvailable && (item.downloaded || item.loaded) && (
                                      <button
                                        type="button"
                                        onClick={() => handleLoadOrUnloadModel(item)}
                                        disabled={actionBusyKey === `vram-${itemKey}`}
                                        title={item.loaded ? t('modelCenter.unloadAction') : t('modelCenter.loadAction')}
                                        aria-label={item.loaded ? t('modelCenter.unloadAction') : t('modelCenter.loadAction')}
                                        className="btn-secondary inline-flex items-center justify-center w-7 h-7 !p-0"
                                      >
                                        {actionBusyKey === `vram-${itemKey}` ? (
                                          <Loader2 size={14} className="shrink-0 animate-spin" />
                                        ) : item.loaded ? (
                                          <Square size={12} className="shrink-0" />
                                        ) : (
                                          <Play size={14} className="shrink-0" />
                                        )}
                                      </button>
                                    )}
                                    {item.canDelete && (
                                      <button
                                        type="button"
                                        onClick={() => setDeleteTarget(item)}
                                        disabled={actionBusyKey === `del-${itemKey}`}
                                        title={t('modelCenter.deleteAction')}
                                        aria-label={t('modelCenter.deleteAction')}
                                        className="btn-secondary inline-flex items-center justify-center w-7 h-7 !p-0 text-[var(--c-errored)]"
                                      >
                                        <Trash2 size={14} className="shrink-0" />
                                      </button>
                                    )}
                                  </>
                                )}
                                </div>
                              </div>
                            </div>

                            {isDramaRow && isDownloadingDrama && dramaProgress && (
                              <div className="mt-2 space-y-1">
                                <div className="flex justify-between text-[11px] text-[var(--fg-dim)]">
                                  <span className="truncate">{dramaProgress.fileName}</span>
                                  <span>
                                    {formatModelBytes(dramaProgress.downloadedBytes)}
                                    {dramaProgress.totalBytes
                                      ? ` / ${formatModelBytes(dramaProgress.totalBytes)}`
                                      : ''}
                                  </span>
                                </div>
                                <ProgressBar
                                  variant="bar"
                                  percent={
                                    dramaProgress.totalBytes && dramaProgress.totalBytes > 0
                                      ? (dramaProgress.downloadedBytes / dramaProgress.totalBytes) * 100
                                      : 15
                                  }
                                />
                              </div>
                            )}

                            {activeJob && (
                              <div className="mt-2 space-y-1">
                                <div className="flex flex-wrap justify-between gap-2 text-[11px] text-[var(--fg-dim)]">
                                  <span>{prog?.currentFile || item.configuredReference}</span>
                                  <span>
                                    {fraction !== null ? `${Math.round(fraction * 100)}%` : t('modelCenter.preparing')}
                                    {prog ? ` · ${formatModelBytes(prog.downloadedBytes)}` : ''}
                                    {prog?.totalBytes ? ` / ${formatModelBytes(prog.totalBytes)}` : ''}
                                    {prog?.etaSeconds ? ` · ETA ${formatDownloadEta(prog.etaSeconds)}` : ''}
                                  </span>
                                </div>
                                <ProgressBar variant="bar" percent={fraction !== null ? fraction * 100 : 12} />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {group.secondaryItems.length > 0 && !hasSearchQuery && group.primaryItems.length > 0 && (
                      <div className="px-3.5 py-2 border-t border-[var(--border)]/60 bg-[var(--panel)]/40">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedVariants((prev) => ({
                              ...prev,
                              [group.backend]: !prev[group.backend],
                            }))
                          }
                          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          <ChevronDown
                            size={13}
                            className={`transition-transform ${showSecondary ? 'rotate-180' : ''}`}
                          />
                          {showSecondary
                            ? t('modelCenter.hideMoreVariants')
                            : t('modelCenter.showMoreVariants', { count: group.secondaryItems.length })}
                        </button>
                      </div>
                    )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </SettingSection>

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteModel}
        title={t('modelCenter.deleteConfirmTitle')}
        description={t('modelCenter.deleteConfirmMessage', {
          name: deleteTarget?.displayName ?? '',
        })}
        confirmLabel={t('modelCenter.deleteConfirmBtn')}
        variant="danger"
      />

      <ConfirmModal
        isOpen={confirmPruneCache}
        onClose={() => setConfirmPruneCache(false)}
        onConfirm={handleConfirmPruneCache}
        title={t('modelCenter.pruneConfirmTitle')}
        description={t('modelCenter.pruneConfirmMessage', {
          size: formatModelBytes(cacheSummary?.reclaimableBytes ?? 0),
        })}
        confirmLabel={t('modelCenter.pruneCache')}
        variant="danger"
      />
    </div>
  );
};
