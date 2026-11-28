import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Download,
  FileDown,
  FolderOpen,
  HardDrive,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Square,
  Star,
  Terminal,
  Trash2,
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
  computeDownloadFraction,
  filterInventoryItems,
  formatDownloadEta,
  formatModelBytes,
  summarizeModelInventory,
  type ModelCapabilityFilter,
} from '../../../utils/modelCenter';
import type {
  AudioCppDownloadProgress,
  AudioCppStatusResponse,
  CudaGpuInfo,
  PythonBackendRuntimeStatus,
  PythonEnvironmentReport,
  PythonSetupStatus,
  RuntimeBackendJobStatus,
  RuntimeModelCacheSummary,
  RuntimeModelCatalogItem,
  RuntimeModelInventoryItem,
} from '../../../types';

interface ActiveDownloadState {
  jobId: string;
  backend: string;
  modelPath: string;
  displayName: string;
  job: RuntimeBackendJobStatus | null;
}

export const ModelCenterTab: React.FC = () => {
  const { t } = useTranslation();

  const [isLoading, setIsLoading] = useState(true);
  const [ffmpegOk, setFfmpegOk] = useState<boolean | null>(null);
  const [cudaGpus, setCudaGpus] = useState<CudaGpuInfo[]>([]);
  const [pythonEnv, setPythonEnv] = useState<PythonEnvironmentReport | null>(null);
  const [runtimeStatus, setRuntimeStatus] = useState<PythonBackendRuntimeStatus | null>(null);
  const [pythonSetup, setPythonSetup] = useState<PythonSetupStatus | null>(null);
  const [audiocppStatus, setAudiocppStatus] = useState<AudioCppStatusResponse | null>(null);
  const [audiocppSetup, setAudiocppSetup] = useState<PythonSetupStatus | null>(null);
  const [audiocppBackendChoice, setAudiocppBackendChoice] = useState<'cuda' | 'vulkan' | 'cpu'>('cuda');

  const [catalog, setCatalog] = useState<RuntimeModelCatalogItem[]>(() => buildCatalogFallbackItems());
  const [inventory, setInventory] = useState<RuntimeModelInventoryItem[]>([]);
  const [cacheSummary, setCacheSummary] = useState<RuntimeModelCacheSummary | null>(null);

  const [filter, setFilter] = useState<ModelCapabilityFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeDownloads, setActiveDownloads] = useState<Record<string, ActiveDownloadState>>({});
  const [dramaProgress, setDramaProgress] = useState<AudioCppDownloadProgress | null>(null);
  const [isDownloadingDrama, setIsDownloadingDrama] = useState(false);

  const [actionBusyKey, setActionBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RuntimeModelInventoryItem | null>(null);
  const [confirmPruneCache, setConfirmPruneCache] = useState(false);
  const [setupLogsCollapsed, setSetupLogsCollapsed] = useState(false);
  const [showRequirementsReport, setShowRequirementsReport] = useState(false);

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
      const [ff, gpus, pyDiag, pySet, acStatus, acSet, rtStatus] = await Promise.all([
        api.checkFfmpeg().catch(() => false),
        api.listCudaGpus().catch(() => []),
        api.getPythonBackendDiagnostics().catch(() => null),
        api.getPythonBackendSetupStatus().catch(() => null),
        api.getAudioCppStatus().catch(() => null),
        api.getAudioCppSetupStatus().catch(() => null),
        api.getRuntimeModelBackendStatus().catch(() => null),
      ]);

      setFfmpegOk(ff);
      setCudaGpus(gpus);
      setPythonEnv(pyDiag);
      setPythonSetup(pySet);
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
        // Offline / Python missing: catalog.json local fallback remains intact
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
        // Build static fallback view from catalog when Python runtime is offline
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

  // Poll setup logs while python or audiocpp setup runs
  useEffect(() => {
    const setupRunning = Boolean(pythonSetup?.running || audiocppSetup?.running);
    if (!setupRunning) return;
    const timer = window.setInterval(() => {
      if (pythonSetup?.running) {
        void api.getPythonBackendSetupStatus().then((st) => {
          setPythonSetup(st);
          if (!st.running) void refreshAll();
        }).catch(() => {});
      }
      if (audiocppSetup?.running) {
        void api.getAudioCppSetupStatus().then((st) => {
          setAudiocppSetup(st);
          if (!st.running) void refreshAll();
        }).catch(() => {});
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [pythonSetup?.running, audiocppSetup?.running, refreshAll]);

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

  const stats = useMemo(() => summarizeModelInventory(inventory), [inventory]);

  const filteredInventory = useMemo(
    () => filterInventoryItems(inventory, filter, searchQuery),
    [inventory, filter, searchQuery]
  );

  const catalogByRef = useMemo(() => {
    const map = new Map<string, RuntimeModelCatalogItem>();
    for (const c of catalog) {
      map.set(`${c.backend}::${c.value}`, c);
    }
    return map;
  }, [catalog]);

  const handleStartPythonSetup = async () => {
    setActionBusyKey('py-setup');
    setFeedback(null);
    try {
      const st = await api.startPythonBackendSetup();
      setPythonSetup(st);
      logger.info('ModelCenter', 'Started Python uv backend setup');
    } catch (err) {
      logger.error('ModelCenter', 'Python setup failed to start', err);
      setFeedback({ type: 'error', message: String(err) });
    } finally {
      setActionBusyKey(null);
    }
  };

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

  const handleRestartPythonBackend = async () => {
    setActionBusyKey('py-restart');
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

  const handleStopPythonBackend = async () => {
    setActionBusyKey('py-stop');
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

  const handleStartModelDownload = async (item: RuntimeModelInventoryItem) => {
    const key = `${item.backend}::${item.configuredReference}`;
    setActionBusyKey(`dl-${key}`);
    setFeedback(null);
    try {
      const job = await api.startRuntimeModelDownload({
        backend: item.backend,
        modelPath: item.configuredReference,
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
    const missing = inventory.filter(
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
      await handleStartModelDownload(item);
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
        pythonEnv: pythonEnv
          ? {
              pythonFound: pythonEnv.pythonFound,
              uvFound: pythonEnv.uvFound,
              ffmpegAvailable: pythonEnv.ffmpegAvailable,
              ffprobeAvailable: pythonEnv.ffprobeAvailable,
              doctorOk: pythonEnv.doctorOk,
            }
          : null,
        pythonBackend: runtimeStatus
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

  const cudaFreeGb =
    runtimeStatus?.cudaMemory?.freeBytes != null
      ? (runtimeStatus.cudaMemory.freeBytes / 1024 ** 3).toFixed(1)
      : null;
  const cudaTotalGb =
    runtimeStatus?.cudaMemory?.totalBytes != null
      ? (runtimeStatus.cudaMemory.totalBytes / 1024 ** 3).toFixed(1)
      : null;

  const missingDownloadCount = inventory.filter(
    (item) => !item.downloaded && item.canDownload && item.runtimeAvailable
  ).length;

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
          <div className="text-lg font-semibold text-[var(--fg-heading)] mt-0.5">
            {stats.installedCount} / {stats.totalCount}
          </div>
        </div>
        <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-card)]">
          <div className="text-[10px] uppercase tracking-wider text-[var(--fg-dim)]">
            {t('modelCenter.kpiLoadedVram')}
          </div>
          <div className="text-lg font-semibold text-[var(--fg-heading)] mt-0.5">
            {runtimeStatus?.loadedModels ?? stats.loadedCount}
            {stats.estimatedVramGb > 0 ? ` (~${stats.estimatedVramGb.toFixed(1)} GB)` : ''}
          </div>
        </div>
        <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-card)]">
          <div className="text-[10px] uppercase tracking-wider text-[var(--fg-dim)]">
            {t('modelCenter.kpiDiskUsed')}
          </div>
          <div className="text-lg font-semibold text-[var(--fg-heading)] mt-0.5">
            {formatModelBytes(cacheSummary?.totalBytes ?? stats.totalDiskBytes)}
          </div>
        </div>
        <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-card)]">
          <div className="text-[10px] uppercase tracking-wider text-[var(--fg-dim)]">
            {t('modelCenter.kpiCudaVram')}
          </div>
          <div className="text-lg font-semibold text-[var(--fg-heading)] mt-0.5 truncate">
            {cudaFreeGb && cudaTotalGb
              ? `${cudaFreeGb} / ${cudaTotalGb} GB`
              : cudaGpus.some((g) => g.selectable)
                ? cudaGpus.find((g) => g.selectable)?.name
                : t('modelCenter.cpuOnly')}
          </div>
        </div>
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
                  {pythonEnv?.doctorOk ? (
                    <CheckCircle2 size={13} className="text-[var(--c-working)]" />
                  ) : (
                    <XCircle size={13} className="text-[var(--c-awaiting_permission)]" />
                  )}
                  <span>
                    Python & uv Adapters:{' '}
                    <strong>
                      {pythonEnv?.doctorOk ? 'OK' : t('modelCenter.incomplete')}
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
            {/* Python / uv Worker Status */}
            <div className="p-3.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Server size={15} className="text-[var(--accent)]" />
                  <span className="text-sm font-medium text-[var(--fg-heading)]">
                    {t('modelCenter.pythonRuntimeTitle')}
                  </span>
                </div>
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${
                    runtimeStatus?.running
                      ? 'bg-[var(--c-working)]/15 text-[var(--c-working)]'
                      : pythonEnv?.pythonFound
                        ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                        : 'bg-[var(--c-errored)]/15 text-[var(--c-errored)]'
                  }`}
                >
                  {runtimeStatus?.running
                    ? `${t('modelCenter.statusRunning')} (PID ${runtimeStatus.pid ?? '?'})`
                    : pythonEnv?.pythonFound
                      ? t('modelCenter.statusStandby')
                      : t('modelCenter.statusNotInstalled')}
                </span>
              </div>

              <div className="text-xs text-[var(--fg-dim)] space-y-1">
                <div>{pythonEnv?.message || t('modelCenter.checkingEnv')}</div>
                <div className="flex flex-wrap gap-3 text-[11px]">
                  <span>
                    uv: <strong>{pythonEnv?.uvFound ? 'OK' : t('modelCenter.missing')}</strong>
                  </span>
                  <span>
                    FFmpeg/FFprobe:{' '}
                    <strong>
                      {ffmpegOk ? 'OK' : t('modelCenter.missing')}
                    </strong>
                  </span>
                  <span>
                    Doctor:{' '}
                    <strong>{pythonEnv?.doctorOk ? 'OK' : t('modelCenter.incomplete')}</strong>
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleStartPythonSetup}
                  disabled={Boolean(pythonSetup?.running) || actionBusyKey === 'py-setup'}
                  className="btn-primary inline-flex items-center gap-1.5 text-xs px-2.5 py-1"
                >
                  {pythonSetup?.running ? <Loader2 size={12} className="animate-spin" /> : <Wrench size={12} />}
                  {pythonSetup?.running
                    ? t('modelCenter.setupRunning')
                    : t('modelCenter.runPythonSetup')}
                </button>
                <button
                  type="button"
                  onClick={handleRestartPythonBackend}
                  disabled={actionBusyKey === 'py-restart' || !pythonEnv?.pythonFound}
                  className="btn-secondary inline-flex items-center gap-1.5 text-xs px-2.5 py-1"
                >
                  <RefreshCw size={12} />
                  {t('modelCenter.restartWorker')}
                </button>
                {runtimeStatus?.running && (
                  <button
                    type="button"
                    onClick={handleStopPythonBackend}
                    disabled={actionBusyKey === 'py-stop'}
                    className="btn-secondary inline-flex items-center gap-1.5 text-xs px-2.5 py-1"
                  >
                    <Square size={12} />
                    {t('modelCenter.stopWorker')}
                  </button>
                )}
              </div>
            </div>

            {/* audio.cpp Native GGUF Server */}
            <div className="p-3.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Activity size={15} className="text-[var(--accent)]" />
                  <span className="text-sm font-medium text-[var(--fg-heading)]">
                    {t('modelCenter.audiocppTitle')}
                  </span>
                </div>
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${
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

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <select
                  value={audiocppBackendChoice}
                  onChange={(e) => setAudiocppBackendChoice(e.target.value as 'cuda' | 'vulkan' | 'cpu')}
                  aria-label={t('modelCenter.audiocppBackendLabel')}
                  className="input-field text-xs py-1 px-2"
                >
                  <option value="cuda">CUDA</option>
                  <option value="vulkan">Vulkan</option>
                  <option value="cpu">CPU</option>
                </select>
                <button
                  type="button"
                  onClick={() => handleStartAudiocppSetup(false)}
                  disabled={Boolean(audiocppSetup?.running) || actionBusyKey === 'ac-setup'}
                  className="btn-primary inline-flex items-center gap-1.5 text-xs px-2.5 py-1"
                >
                  {audiocppSetup?.running ? <Loader2 size={12} className="animate-spin" /> : <Wrench size={12} />}
                  {audiocppStatus?.installed ? t('modelCenter.updateAudiocpp') : t('modelCenter.installAudiocpp')}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadDrama3}
                  disabled={isDownloadingDrama}
                  className="btn-secondary inline-flex items-center gap-1.5 text-xs px-2.5 py-1"
                >
                  {isDownloadingDrama ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
                  {t('modelCenter.downloadDrama3')}
                </button>
                {audiocppStatus?.running && (
                  <button
                    type="button"
                    onClick={handleStopAudiocpp}
                    disabled={actionBusyKey === 'ac-stop'}
                    className="btn-secondary inline-flex items-center gap-1.5 text-xs px-2.5 py-1"
                  >
                    <Square size={12} />
                    {t('modelCenter.stopWorker')}
                  </button>
                )}
              </div>

              {dramaProgress && isDownloadingDrama && (
                <div className="pt-1 space-y-1">
                  <div className="flex justify-between text-[11px] text-[var(--fg-dim)]">
                    <span className="truncate">{dramaProgress.fileName}</span>
                    <span>
                      {formatModelBytes(dramaProgress.downloadedBytes)}
                      {dramaProgress.totalBytes ? ` / ${formatModelBytes(dramaProgress.totalBytes)}` : ''}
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
            </div>
          </div>

          {(pythonSetup?.log || audiocppSetup?.log) && (
            <CollapsibleCard
              title={t('modelCenter.setupLogsTitle')}
              icon={<Terminal size={14} />}
              isCollapsed={setupLogsCollapsed}
              onToggleCollapse={() => setSetupLogsCollapsed((c) => !c)}
            >
              <pre className="text-[11px] font-mono bg-[var(--bg)] border border-[var(--border)] rounded-lg p-3 max-h-56 overflow-auto whitespace-pre-wrap text-[var(--fg-dim)]">
                {[pythonSetup?.log, audiocppSetup?.log].filter(Boolean).join('\n\n---\n\n')}
              </pre>
            </CollapsibleCard>
          )}
        </div>
      </SettingSection>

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
          </div>
        </SettingSection>
      )}

      {/* Unified Model Catalog & Inventory */}
      <SettingSection
        title={t('modelCenter.inventoryTitle')}
        description={t('modelCenter.inventoryDesc')}
      >
        <div className="p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'tts', 'asr', 'align', 'installed'] as const).map((chip) => (
                <button
                  key={chip}
                  type="button"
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
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              {missingDownloadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleDownloadMissingModels()}
                  className="btn-secondary inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 shrink-0"
                >
                  <Download size={12} />
                  {t('modelCenter.downloadMissing', { count: missingDownloadCount })}
                </button>
              )}
              <div className="relative flex-1 sm:w-64">
                <Search size={14} className="absolute start-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('modelCenter.searchPlaceholder')}
                  className="input-field w-full ps-8 pe-3 py-1.5 text-xs"
                />
              </div>
            </div>
          </div>

          {filteredInventory.length === 0 ? (
            <EmptyState
              icon={<Cpu size={24} />}
              title={t('modelCenter.emptyTitle')}
              description={t('modelCenter.emptyDesc')}
            />
          ) : (
            <div className="space-y-2.5">
              {filteredInventory.map((item) => {
                const itemKey = `${item.backend}::${item.configuredReference}`;
                const catalogMeta = catalogByRef.get(itemKey);
                const activeJob = activeDownloads[itemKey];
                const prog = activeJob?.job?.progressPayload;
                const fraction = prog ? computeDownloadFraction(prog) : null;

                return (
                  <div
                    key={itemKey}
                    className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--panel)] flex flex-col gap-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[var(--fg-heading)]">
                            {item.displayName}
                          </span>
                          {catalogMeta?.recommended && (
                            <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)] font-medium">
                              <Star size={10} />
                              {t('modelCenter.recommended')}
                            </span>
                          )}
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] font-mono">
                            {item.backend}
                          </span>
                          {item.capabilities.map((cap) => (
                            <span
                              key={cap}
                              className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--fg-dim)] uppercase"
                            >
                              {cap}
                            </span>
                          ))}
                        </div>

                        {catalogMeta?.description && (
                          <p className="text-xs text-[var(--fg-dim)]">
                            {catalogMeta.description}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--fg-dim)]">
                          <span>
                            {t('modelCenter.packageLabel')}: <code>{item.package}</code>
                          </span>
                          <span>
                            {t('modelCenter.sizeLabel')}:{' '}
                            {formatModelBytes(item.sizeBytes ?? item.estimatedSizeBytes)}
                          </span>
                          {item.estimatedVramGb != null && (
                            <span>VRAM: ~{item.estimatedVramGb} GB</span>
                          )}
                          {catalogMeta?.license && (
                            <span>{t('modelCenter.licenseLabel')}: {catalogMeta.license}</span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 flex-wrap">
                        <span
                          className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${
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
                              : item.runtimeAvailable
                                ? t('modelCenter.statusNotDownloaded')
                                : t('modelCenter.statusRuntimeMissing')}
                        </span>

                        {activeJob ? (
                          <button
                            type="button"
                            onClick={() => handleCancelModelDownload(itemKey, activeJob.jobId)}
                            className="btn-secondary inline-flex items-center gap-1 text-xs px-2.5 py-1 text-[var(--c-errored)]"
                          >
                            <X size={12} />
                            {t('modelCenter.cancel')}
                          </button>
                        ) : (
                          <>
                            {!item.downloaded && item.canDownload && (
                              <button
                                type="button"
                                onClick={() => handleStartModelDownload(item)}
                                disabled={actionBusyKey === `dl-${itemKey}`}
                                className="btn-primary inline-flex items-center gap-1 text-xs px-2.5 py-1"
                              >
                                <Download size={12} />
                                {t('modelCenter.downloadAction')}
                              </button>
                            )}
                            {item.runtimeAvailable && (item.downloaded || item.loaded) && (
                              <button
                                type="button"
                                onClick={() => handleLoadOrUnloadModel(item)}
                                disabled={actionBusyKey === `vram-${itemKey}`}
                                className="btn-secondary inline-flex items-center gap-1 text-xs px-2.5 py-1"
                              >
                                {item.loaded ? <Square size={12} /> : <Play size={12} />}
                                {item.loaded ? t('modelCenter.unloadAction') : t('modelCenter.loadAction')}
                              </button>
                            )}
                            {item.canDelete && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(item)}
                                disabled={actionBusyKey === `del-${itemKey}`}
                                aria-label={t('modelCenter.deleteAction')}
                                className="btn-secondary inline-flex items-center gap-1 text-xs px-2 py-1 text-[var(--c-errored)]"
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {activeJob && (
                      <div className="space-y-1">
                        <div className="flex flex-wrap justify-between gap-2 text-[11px] text-[var(--fg-dim)]">
                          <span>
                            {prog?.currentFile || item.configuredReference}
                          </span>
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
