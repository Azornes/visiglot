import React from 'react';
import {
  CheckCircle2,
  Cpu,
  FileDown,
  FolderOpen,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import type { TFunction } from 'i18next';
import { formatModelBytes } from '../../../../utils/modelCenter';
import type {
  CudaGpuInfo,
  PythonBackendRuntimeStatus,
  RuntimeModelCacheSummary,
} from '../../../../types';

export interface ModelCenterHeaderProps {
  t: TFunction;
  isLoading: boolean;
  actionBusyKey: string | null;
  feedback: { type: 'success' | 'error'; message: string } | null;
  onDismissFeedback: () => void;
  onExportDiagnostics: () => void;
  onOpenModelsFolder: () => void;
  onUnloadAllVram: () => void;
  onRefreshAll: () => void;
  stats: {
    installedCount: number;
    totalCount: number;
    loadedCount: number;
    estimatedVramGb: number;
    totalDiskBytes: number;
  };
  runtimeStatus: PythonBackendRuntimeStatus | null;
  cacheSummary: RuntimeModelCacheSummary | null;
  cudaGpus: CudaGpuInfo[];
  cudaFreeGb: string | null;
  cudaTotalGb: string | null;
}

export const ModelCenterHeader: React.FC<ModelCenterHeaderProps> = ({
  t,
  isLoading,
  actionBusyKey,
  feedback,
  onDismissFeedback,
  onExportDiagnostics,
  onOpenModelsFolder,
  onUnloadAllVram,
  onRefreshAll,
  stats,
  runtimeStatus,
  cacheSummary,
  cudaGpus,
  cudaFreeGb,
  cudaTotalGb,
}) => {
  const selectableGpuName = cudaGpus.find((g) => g.selectable)?.name;
  const vramText =
    cudaFreeGb && cudaTotalGb
      ? `${cudaFreeGb} / ${cudaTotalGb} GB`
      : selectableGpuName || t('modelCenter.cpuOnly');

  return (
    <>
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
            onClick={onExportDiagnostics}
            className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5"
          >
            <FileDown size={14} />
            {t('modelCenter.exportDiagnostics')}
          </button>
          <button
            type="button"
            onClick={onOpenModelsFolder}
            className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5"
          >
            <FolderOpen size={14} />
            {t('modelCenter.openModelsFolder')}
          </button>
          <button
            type="button"
            onClick={onUnloadAllVram}
            disabled={actionBusyKey === 'unload-all'}
            className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5"
          >
            <Cpu size={14} />
            {t('modelCenter.unloadAllVram')}
          </button>
          <button
            type="button"
            onClick={onRefreshAll}
            disabled={isLoading}
            className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 py-1.5"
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
            onClick={onDismissFeedback}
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
            <bdi dir="ltr">{stats.installedCount} / {stats.totalCount}</bdi>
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
            <bdi dir="ltr">{formatModelBytes(cacheSummary?.totalBytes ?? stats.totalDiskBytes)}</bdi>
          </div>
        </div>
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
            {cudaFreeGb && cudaTotalGb ? <bdi dir="ltr">{vramText}</bdi> : vramText}
          </div>
        </div>
      </div>
    </>
  );
};
