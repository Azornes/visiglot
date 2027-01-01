import React, { useEffect, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import type { TFunction } from 'i18next';
import {
  AlertTriangle,
  ArrowRightLeft,
  FolderOpen,
  FolderPen,
  FolderPlus,
  HardDrive,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import {
  CollapsibleCard,
  ConfirmModal,
  Modal,
  PathInput,
  ProgressBar,
  SettingSection,
  soundEffects,
  usePathDropTarget,
} from '../../../../shared-ui';
import { api } from '../../../../api/tauri';
import { logger } from '../../../../services/logger';
import { formatModelBytes } from '../../../../utils/modelCenter';
import type {
  DuplicateModelCopy,
  ModelMigrationProgress,
  ModelStorageOverview,
  RuntimeModelCacheSummary,
  StorageDiskInfo,
} from '../../../../types';

export interface ModelCenterStorageBarProps {
  t: TFunction;
  overview: ModelStorageOverview | null;
  cacheSummary: RuntimeModelCacheSummary | null;
  globalModelsDir: string;
  extraModelsDirs: string[];
  huggingfaceCacheDir: string;
  onUpdateStoragePaths?: (patch: {
    global_models_dir?: string;
    extra_models_dirs?: string[];
    huggingface_cache_dir?: string;
  }) => Promise<void> | void;
  onScanNow: () => void;
  isScanning: boolean;
  onRequestPruneCache: () => void;
  pruneBusy: boolean;
  onStorageChanged: () => void;
  onFeedback: (fb: { type: 'success' | 'error'; message: string }) => void;
}

const CRITICAL_FREE_BYTES = 30 * 1024 * 1024 * 1024; // 30 GiB
const WARN_FREE_BYTES = 60 * 1024 * 1024 * 1024; // 60 GiB
const SYSTEM_WARN_FREE_BYTES = 80 * 1024 * 1024 * 1024; // 80 GiB
const BETTER_DRIVE_HEADROOM_BYTES = 100 * 1024 * 1024 * 1024; // 100 GiB more free

function extractDrivePrefix(path?: string | null): string | null {
  if (!path) return null;
  const cleaned = path.replace(/^\\\\\?\\/, '');
  const match = cleaned.match(/^([A-Za-z]:\\?)/);
  if (!match) return null;
  const upper = match[1].toUpperCase();
  return upper.endsWith('\\') ? upper : `${upper}\\`;
}

function getDiskHealthColor(disk: StorageDiskInfo, usedPct: number): string {
  if ((disk.freeBytes > 0 && disk.freeBytes < CRITICAL_FREE_BYTES) || usedPct >= 90) {
    return 'var(--c-errored)';
  }
  if ((disk.freeBytes > 0 && disk.freeBytes < WARN_FREE_BYTES) || usedPct >= 85) {
    return 'var(--c-processing)';
  }
  return 'var(--c-working)';
}

function suggestBestTargetRoot(overview: ModelStorageOverview | null): string {
  const candidates = (overview?.disks ?? []).filter((d) => !d.isSystemDrive);
  if (candidates.length > 0) {
    const best = [...candidates].sort((a, b) => b.freeBytes - a.freeBytes)[0];
    return `${best.root}VisiglotModels`;
  }
  return 'D:\\VisiglotModels';
}

function mergeUniqueFolders(existing: readonly string[], incoming: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of [...existing, ...incoming]) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export const ModelCenterStorageBar: React.FC<ModelCenterStorageBarProps> = ({
  t,
  overview,
  cacheSummary,
  globalModelsDir,
  extraModelsDirs,
  huggingfaceCacheDir,
  onUpdateStoragePaths,
  onScanNow,
  isScanning,
  onRequestPruneCache,
  pruneBusy,
  onStorageChanged,
  onFeedback,
}) => {
  const [moveOpen, setMoveOpen] = useState(false);
  const [targetRoot, setTargetRoot] = useState('');
  const [moveGguf, setMoveGguf] = useState(true);
  const [moveHf, setMoveHf] = useState(true);
  const [removeSource, setRemoveSource] = useState(true);
  const [isMigrating, setIsMigrating] = useState(false);
  const [migrationProgress, setMigrationProgress] = useState<ModelMigrationProgress | null>(null);
  const [duplicatesCollapsed, setDuplicatesCollapsed] = useState(false);
  const [advancedCollapsed, setAdvancedCollapsed] = useState(true);
  const [manualDirInput, setManualDirInput] = useState('');
  const [deleteDupTarget, setDeleteDupTarget] = useState<DuplicateModelCopy | null>(null);
  const [deletingPath, setDeletingPath] = useState<string | null>(null);

  const {
    dropRef: extraDirsDropRef,
    isDragOver: isExtraDirsDragOver,
    dragProps: extraDirsDragProps,
  } = usePathDropTarget({
    priority: 10,
    onDropPaths: (paths) => {
      if (!onUpdateStoragePaths) return;
      void onUpdateStoragePaths({
        extra_models_dirs: mergeUniqueFolders(extraModelsDirs, paths),
      });
    },
  });

  useEffect(() => {
    if (!moveOpen) return;
    let unlistenFn: (() => void) | null = null;
    void api
      .onModelMigrationProgress((prog) => {
        setMigrationProgress(prog);
      })
      .then((u) => {
        unlistenFn = u;
      });
    return () => {
      if (unlistenFn) unlistenFn();
    };
  }, [moveOpen]);

  if (!overview && !onUpdateStoragePaths) return null;

  const systemDisk = overview?.disks.find((d) => d.isSystemDrive);
  const ggufDrive = extractDrivePrefix(overview?.activeModelsDir);
  const hfDrive = extractDrivePrefix(overview?.activeHfCacheDir);
  const hasModelsOnSystemDrive =
    Boolean(systemDisk) &&
    ((systemDisk?.modelsBytes ?? 0) > 0 || (systemDisk?.hfBytes ?? 0) > 0);
  const defaultPointsToSystem = Boolean(
    overview && (overview.usingDefaultModelsDir || overview.usingDefaultHfCacheDir)
  );
  const showSystemWarning = Boolean(
    systemDisk &&
      (hasModelsOnSystemDrive || defaultPointsToSystem) &&
      systemDisk.freeBytes < SYSTEM_WARN_FREE_BYTES
  );

  // Suggest moving if active non-system drive is running low while another non-system drive has plenty of room
  const activeDisks = (overview?.disks ?? []).filter(
    (d) => d.root === ggufDrive || d.root === hfDrive || d.modelsBytes > 0 || d.hfBytes > 0
  );
  const tightActiveDisk = !showSystemWarning
    ? activeDisks.find((d) => d.freeBytes > 0 && d.freeBytes < WARN_FREE_BYTES)
    : undefined;
  const roomyAlternativeDisk = tightActiveDisk
    ? (overview?.disks ?? [])
        .filter(
          (d) =>
            !d.isSystemDrive &&
            d.root !== tightActiveDisk.root &&
            d.freeBytes >= tightActiveDisk.freeBytes + BETTER_DRIVE_HEADROOM_BYTES
        )
        .sort((a, b) => b.freeBytes - a.freeBytes)[0]
    : undefined;
  const showLowSpaceHint = Boolean(tightActiveDisk && roomyAlternativeDisk);

  const handleOpenFolder = async (path: string) => {
    try {
      await api.revealModelLocation(path);
    } catch (err) {
      logger.error('ModelCenterStorageBar', 'Failed to reveal model path', err);
      onFeedback({ type: 'error', message: String(err) });
    }
  };

  const handlePickSingleDir = async (
    field: 'global_models_dir' | 'huggingface_cache_dir',
    currentPath: string,
    title: string
  ) => {
    if (!onUpdateStoragePaths) return;
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title,
        defaultPath: currentPath || undefined,
      });
      if (typeof selected === 'string' && selected.trim()) {
        await onUpdateStoragePaths({ [field]: selected.trim() });
      }
    } catch (err) {
      logger.error('ModelCenterStorageBar', 'Failed picking storage folder', err);
    }
  };

  const handleAddManualDirs = () => {
    if (!onUpdateStoragePaths) return;
    const parts = manualDirInput
      .split(/[;\r\n]+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    void onUpdateStoragePaths({
      extra_models_dirs: mergeUniqueFolders(extraModelsDirs, parts),
    });
    setManualDirInput('');
  };

  const handleBrowseMultipleDirs = async () => {
    if (!onUpdateStoragePaths) return;
    try {
      const selected = await open({
        directory: true,
        multiple: true,
        title: t('settings.extraModelsDirsDialogTitle'),
        defaultPath: extraModelsDirs[0] || globalModelsDir || undefined,
      });
      if (!selected) return;
      const picked = Array.isArray(selected) ? selected : [selected];
      const valid = picked.filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
      if (valid.length > 0) {
        await onUpdateStoragePaths({
          extra_models_dirs: mergeUniqueFolders(extraModelsDirs, valid),
        });
      }
    } catch (err) {
      logger.error('ModelCenterStorageBar', 'Failed to open multi-folder picker', err);
    }
  };

  const handleRemoveExtraDir = (target: string) => {
    if (!onUpdateStoragePaths) return;
    const targetKey = target.trim().toLowerCase();
    void onUpdateStoragePaths({
      extra_models_dirs: extraModelsDirs.filter((dir) => dir.trim().toLowerCase() !== targetKey),
    });
  };

  const handleOpenMoveModal = () => {
    setTargetRoot((prev) => prev || suggestBestTargetRoot(overview));
    setMigrationProgress(null);
    setMoveOpen(true);
  };

  const handleStartMigration = async () => {
    if (!targetRoot.trim() || (!moveGguf && !moveHf)) return;
    setIsMigrating(true);
    setMigrationProgress(null);
    try {
      const res = await api.migrateModelStorage({
        targetRoot: targetRoot.trim(),
        moveGguf,
        moveHf,
        removeSource,
      });
      soundEffects.playSuccessChime();
      const parts = [
        t('modelCenter.storage.moveDoneMsg', {
          files: res.filesCopied,
          size: formatModelBytes(res.bytesCopied),
        }),
      ];
      if (res.bytesRemoved > 0) {
        parts.push(
          t('modelCenter.storage.moveDoneRemoved', {
            size: formatModelBytes(res.bytesRemoved),
          })
        );
      }
      if (res.warnings.length > 0) {
        parts.push(
          t('modelCenter.storage.moveWarningsCount', {
            count: res.warnings.length,
          })
        );
      }
      onFeedback({ type: 'success', message: parts.join(' ') });
      setMoveOpen(false);
      onStorageChanged();
    } catch (err) {
      logger.error('ModelCenterStorageBar', 'Model storage migration failed', err);
      soundEffects.playErrorTone();
      onFeedback({ type: 'error', message: String(err) });
    } finally {
      setIsMigrating(false);
    }
  };

  const handleConfirmDeleteDuplicate = async () => {
    if (!deleteDupTarget) return;
    const target = deleteDupTarget;
    setDeleteDupTarget(null);
    setDeletingPath(target.path);
    try {
      const freed = await api.deleteDuplicateModelCopy(target.path);
      soundEffects.playSuccessChime();
      onFeedback({
        type: 'success',
        message: t('modelCenter.storage.duplicatesDeletedMsg', {
          size: formatModelBytes(freed),
        }),
      });
      onStorageChanged();
    } catch (err) {
      logger.error('ModelCenterStorageBar', 'Failed deleting duplicate copy', err);
      soundEffects.playErrorTone();
      onFeedback({ type: 'error', message: String(err) });
    } finally {
      setDeletingPath(null);
    }
  };

  const migPct =
    migrationProgress && migrationProgress.totalBytes > 0
      ? Math.min(100, (migrationProgress.copiedBytes / migrationProgress.totalBytes) * 100)
      : 0;

  const totalStoredBytes =
    (overview?.modelsDirSizeBytes ?? 0) + (overview?.hfCacheSizeBytes ?? 0) ||
    (cacheSummary?.totalBytes ?? 0);
  const reclaimableBytes = cacheSummary?.reclaimableBytes ?? 0;
  const cacheEntryCount = cacheSummary?.entries.length ?? 0;

  const renderPathRow = (opts: {
    label: string;
    path: string;
    sizeBytes: number;
    isDefault: boolean;
    isShared?: boolean;
    field: 'global_models_dir' | 'huggingface_cache_dir';
    customValue: string;
    dialogTitle: string;
  }) => (
    <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1.5 px-3 py-2 text-xs">
      <span className="w-36 shrink-0 font-medium text-[var(--fg-heading)]">
        {opts.label}
      </span>
      <div className="flex items-center gap-1.5 min-w-0 flex-1 w-full sm:w-auto">
        <code
          dir="ltr"
          className="font-mono text-[11px] text-[var(--fg)] truncate min-w-0 flex-1 text-start"
          title={opts.path}
        >
          {opts.path || '—'}
        </code>
        {opts.isDefault && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] shrink-0">
            {t('modelCenter.storage.defaultBadge')}
          </span>
        )}
        {opts.isShared && (
          <span
            className="text-[10px] px-1.5 py-0.5 rounded shrink-0"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--c-processing) 15%, transparent)',
              color: 'var(--c-processing)',
            }}
            title={t('modelCenter.storage.sharedHfPruneWarning')}
          >
            {t('modelCenter.storage.sharedBadge')}
          </span>
        )}
      </div>
      <div className="flex items-center gap-1.5 shrink-0 ms-auto">
        <span className="text-[11px] text-[var(--fg-dim)] tabular-nums min-w-[54px] text-end">
          <bdi dir="ltr">{formatModelBytes(opts.sizeBytes)}</bdi>
        </span>
        {opts.path && (
          <button
            type="button"
            onClick={() => void handleOpenFolder(opts.path)}
            title={t('modelCenter.openLocationBtn')}
            aria-label={t('modelCenter.openLocationBtn')}
            className="btn-secondary inline-flex items-center justify-center w-7 h-7 !p-0"
          >
            <FolderOpen size={13} />
          </button>
        )}
        {onUpdateStoragePaths && (
          <button
            type="button"
            onClick={() =>
              void handlePickSingleDir(opts.field, opts.customValue || opts.path, opts.dialogTitle)
            }
            title={t('modelCenter.storage.changeFolderBtn')}
            aria-label={t('modelCenter.storage.changeFolderBtn')}
            className="btn-secondary inline-flex items-center justify-center w-7 h-7 !p-0"
          >
            <FolderPen size={13} />
          </button>
        )}
        {onUpdateStoragePaths && opts.customValue.trim().length > 0 && (
          <button
            type="button"
            onClick={() => void onUpdateStoragePaths({ [opts.field]: '' })}
            title={t('modelCenter.storage.resetDefaultBtn')}
            aria-label={t('modelCenter.storage.resetDefaultBtn')}
            className="btn-secondary inline-flex items-center justify-center w-7 h-7 !p-0 text-[var(--fg-dim)] hover:text-[var(--fg)]"
          >
            <RotateCcw size={12} />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <SettingSection title={t('modelCenter.storage.cardTitle')} description={undefined}>
      <div className="p-4 space-y-3">
        {/* Drive capacity strip: balanced single row */}
        {overview && overview.disks.length > 0 && (
          <div className="grid gap-2.5 grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
            {overview.disks.map((disk) => {
              const usedBytes = Math.max(0, disk.totalBytes - disk.freeBytes);
              const usedPct =
                disk.totalBytes > 0 ? Math.min(100, (usedBytes / disk.totalBytes) * 100) : 0;
              const healthColor = getDiskHealthColor(disk, usedPct);
              const isActiveDrive =
                disk.root === ggufDrive ||
                disk.root === hfDrive ||
                disk.modelsBytes > 0 ||
                disk.hfBytes > 0;
              const hasUsage = disk.modelsBytes > 0 || disk.hfBytes > 0;

              return (
                <div
                  key={disk.root}
                  className="p-2.5 rounded-lg border bg-[var(--panel)]/70 space-y-1.5"
                  style={{
                    borderColor: isActiveDrive
                      ? 'color-mix(in srgb, var(--accent) 45%, var(--border))'
                      : 'var(--border)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <HardDrive size={13} className="text-[var(--fg-dim)] shrink-0" />
                      <span className="font-mono font-semibold text-[var(--fg-heading)]">
                        <bdi dir="ltr">{disk.root}</bdi>
                      </span>
                      {disk.isSystemDrive && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded-full font-medium"
                          style={{
                            backgroundColor: `color-mix(in srgb, ${healthColor} 15%, transparent)`,
                            color: healthColor,
                          }}
                        >
                          {t('modelCenter.storage.systemDriveBadge')}
                        </span>
                      )}
                      {isActiveDrive && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded-full font-medium"
                          style={{
                            backgroundColor: 'color-mix(in srgb, var(--accent) 15%, transparent)',
                            color: 'var(--accent)',
                          }}
                        >
                          {t('modelCenter.storage.activeDriveBadge')}
                        </span>
                      )}
                    </div>
                    <span
                      className="text-[11px] tabular-nums font-medium shrink-0"
                      style={{
                        color:
                          healthColor === 'var(--c-working)' ? 'var(--fg-dim)' : healthColor,
                      }}
                    >
                      <bdi dir="ltr">
                        {t('modelCenter.storage.freeOfTotal', {
                          free: formatModelBytes(disk.freeBytes),
                          total: formatModelBytes(disk.totalBytes),
                        })}
                      </bdi>
                    </span>
                  </div>

                  {/* Health-colored drive fill bar */}
                  <div className="w-full h-2 bg-[var(--control-bg)] rounded-full overflow-hidden border border-[var(--border)]/60">
                    <div
                      className="h-full transition-all duration-300"
                      style={{ width: `${usedPct}%`, backgroundColor: healthColor }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[10px] text-[var(--fg-dim)] tabular-nums min-h-[14px]">
                    {hasUsage ? (
                      <>
                        {disk.modelsBytes > 0 && (
                          <span>
                            <bdi dir="ltr">
                              {t('modelCenter.storage.modelsBytesLabel', {
                                size: formatModelBytes(disk.modelsBytes),
                              })}
                            </bdi>
                          </span>
                        )}
                        {disk.hfBytes > 0 && (
                          <span>
                            <bdi dir="ltr">
                              {t('modelCenter.storage.hfBytesLabel', {
                                size: formatModelBytes(disk.hfBytes),
                              })}
                            </bdi>
                          </span>
                        )}
                      </>
                    ) : (
                      <span>{t('modelCenter.storage.noVisiglotModels')}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Contextual warning: system drive OR low free space vs roomy alternative */}
        {showSystemWarning && systemDisk && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border text-xs"
            style={{
              borderColor: 'color-mix(in srgb, var(--c-errored) 40%, var(--border))',
              backgroundColor: 'color-mix(in srgb, var(--c-errored) 8%, transparent)',
              color: 'var(--fg)',
            }}
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <AlertTriangle size={14} className="shrink-0 mt-0.5 text-[var(--c-errored)]" />
              <span>
                {t('modelCenter.storage.systemDriveWarning', {
                  drive: systemDisk.root,
                  free: formatModelBytes(systemDisk.freeBytes),
                })}
              </span>
            </div>
            <button
              type="button"
              onClick={handleOpenMoveModal}
              className="btn-primary inline-flex items-center gap-1.5 text-xs !py-1 !px-2.5 shrink-0"
            >
              <ArrowRightLeft size={12} />
              <span>{t('modelCenter.storage.moveModelsBtn')}</span>
            </button>
          </div>
        )}

        {showLowSpaceHint && tightActiveDisk && roomyAlternativeDisk && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border text-xs"
            style={{
              borderColor: 'color-mix(in srgb, var(--c-processing) 40%, var(--border))',
              backgroundColor: 'color-mix(in srgb, var(--c-processing) 8%, transparent)',
              color: 'var(--fg)',
            }}
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <Info size={14} className="shrink-0 mt-0.5 text-[var(--c-processing)]" />
              <span>
                {t('modelCenter.storage.lowSpaceMoveHint', {
                  drive: tightActiveDisk.root,
                  free: formatModelBytes(tightActiveDisk.freeBytes),
                  targetDrive: roomyAlternativeDisk.root,
                  targetFree: formatModelBytes(roomyAlternativeDisk.freeBytes),
                })}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setTargetRoot(`${roomyAlternativeDisk.root}VisiglotModels`);
                setMigrationProgress(null);
                setMoveOpen(true);
              }}
              className="btn-secondary inline-flex items-center gap-1.5 text-xs !py-1 !px-2.5 shrink-0"
            >
              <ArrowRightLeft size={12} />
              <span>{t('modelCenter.storage.moveModelsBtn')}</span>
            </button>
          </div>
        )}

        {/* Single full-width table for the two active storage paths */}
        {overview && (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)]/45 divide-y divide-[var(--border)]/60 overflow-hidden">
            {renderPathRow({
              label: t('modelCenter.storage.activeGgufLabel'),
              path: overview.activeModelsDir,
              sizeBytes: overview.modelsDirSizeBytes,
              isDefault: overview.usingDefaultModelsDir,
              field: 'global_models_dir',
              customValue: globalModelsDir,
              dialogTitle: t('settings.globalModelsDirDialogTitle'),
            })}
            {renderPathRow({
              label: t('modelCenter.storage.activeHfLabel'),
              path: overview.activeHfCacheDir,
              sizeBytes: overview.hfCacheSizeBytes,
              isDefault: overview.usingDefaultHfCacheDir,
              isShared: overview.usingDefaultHfCacheDir,
              field: 'huggingface_cache_dir',
              customValue: huggingfaceCacheDir,
              dialogTitle: t('settings.hfCacheDirDialogTitle'),
            })}
          </div>
        )}

        {/* Unified summary & action bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--fg-dim)] tabular-nums">
            <span>
              {t('modelCenter.storage.totalSummaryLabel', {
                total: formatModelBytes(totalStoredBytes),
              })}
            </span>
            {reclaimableBytes > 0 && (
              <span
                className="px-1.5 py-0.5 rounded-full text-[10px] font-medium"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--c-processing) 14%, transparent)',
                  color: 'var(--c-processing)',
                }}
              >
                {t('modelCenter.storage.reclaimableSummaryLabel', {
                  size: formatModelBytes(reclaimableBytes),
                })}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {overview && !showSystemWarning && !showLowSpaceHint && (
              <button
                type="button"
                onClick={handleOpenMoveModal}
                className="btn-secondary inline-flex items-center gap-1.5 text-xs h-[30px] !py-0 !px-2.5"
              >
                <ArrowRightLeft size={13} />
                <span>{t('modelCenter.storage.moveModelsBtn')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onScanNow}
              disabled={isScanning}
              className="btn-secondary inline-flex items-center gap-1.5 text-xs h-[30px] !py-0 !px-2.5 disabled:opacity-50"
            >
              <RefreshCw size={13} className={isScanning ? 'animate-spin' : ''} />
              <span>{t('modelCenter.scanFoldersBtn')}</span>
            </button>
            <button
              type="button"
              onClick={onRequestPruneCache}
              disabled={!cacheSummary || reclaimableBytes === 0 || pruneBusy}
              title={
                overview?.usingDefaultHfCacheDir
                  ? t('modelCenter.storage.sharedHfPruneWarning')
                  : t('modelCenter.pruneCache')
              }
              className="btn-secondary inline-flex items-center gap-1.5 text-xs h-[30px] !py-0 !px-2.5 disabled:opacity-50"
            >
              <Trash2 size={13} />
              <span>{t('modelCenter.pruneCache')}</span>
            </button>
          </div>
        </div>

        {/* Auto-shown duplicates section (only when duplicates exist) */}
        {overview && overview.duplicates.length > 0 && (
          <CollapsibleCard
            title={t('modelCenter.storage.duplicatesTitle', {
              count: overview.duplicates.length,
              size: formatModelBytes(overview.totalReclaimableDuplicateBytes),
            })}
            icon={<AlertTriangle size={14} className="text-[var(--c-processing)]" />}
            isCollapsed={duplicatesCollapsed}
            onToggleCollapse={() => setDuplicatesCollapsed((prev) => !prev)}
            bodyClassName="!p-0"
          >
            <div className="divide-y divide-[var(--border)]/60">
              {overview.duplicates.map((group) => (
                <div key={group.repoId} className="p-2.5 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[var(--fg-heading)]">
                      {group.repoId}
                    </span>
                    <span className="text-[10px] text-[var(--c-processing)] font-medium tabular-nums">
                      {formatModelBytes(group.totalReclaimableBytes)}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {group.copies.map((copy) => (
                      <div
                        key={copy.path}
                        className="flex flex-wrap items-center justify-between gap-2 px-2 py-1 rounded bg-[var(--panel)]/65 border border-[var(--border)]/60"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded-full font-medium shrink-0"
                            style={{
                              backgroundColor: copy.suggestedDelete
                                ? 'color-mix(in srgb, var(--c-processing) 16%, transparent)'
                                : 'color-mix(in srgb, var(--c-working) 16%, transparent)',
                              color: copy.suggestedDelete
                                ? 'var(--c-processing)'
                                : 'var(--c-working)',
                            }}
                          >
                            {copy.suggestedDelete
                              ? t('modelCenter.storage.duplicatesDuplicateBadge')
                              : t('modelCenter.storage.duplicatesKeepBadge')}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] shrink-0">
                            {copy.kind === 'hf_cache'
                              ? t('modelCenter.storage.duplicatesKindHf')
                              : t('modelCenter.storage.duplicatesKindLocal')}
                          </span>
                          {!copy.complete && (
                            <span
                              className="text-[10px] px-1.5 py-0.5 rounded shrink-0"
                              style={{
                                backgroundColor: 'color-mix(in srgb, var(--c-errored) 15%, transparent)',
                                color: 'var(--c-errored)',
                              }}
                            >
                              {t('modelCenter.storage.duplicatesIncompleteBadge')}
                            </span>
                          )}
                          <code
                            className="font-mono text-[10px] text-[var(--fg)] truncate min-w-0 flex-1"
                            title={copy.path}
                          >
                            {copy.path}
                          </code>
                          <span className="text-[10px] text-[var(--fg-dim)] tabular-nums shrink-0">
                            {formatModelBytes(copy.sizeBytes)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleOpenFolder(copy.path)}
                            title={t('modelCenter.openLocationBtn')}
                            aria-label={t('modelCenter.openLocationBtn')}
                            className="btn-secondary inline-flex items-center justify-center w-6 h-6 !p-0"
                          >
                            <FolderOpen size={11} />
                          </button>
                          {copy.suggestedDelete && (
                            <button
                              type="button"
                              onClick={() => setDeleteDupTarget(copy)}
                              disabled={deletingPath === copy.path}
                              className="btn-secondary inline-flex items-center gap-1 text-[10px] !py-1 !px-2 text-[var(--c-errored)]"
                            >
                              {deletingPath === copy.path ? (
                                <Loader2 size={11} className="animate-spin" />
                              ) : (
                                <Trash2 size={11} />
                              )}
                              <span>{t('modelCenter.storage.duplicatesDeleteBtn')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </CollapsibleCard>
        )}

        {/* Collapsed Advanced drawer: extra folders + scanned HF repositories */}
        <CollapsibleCard
          title={t('modelCenter.storage.advancedToggleTitle')}
          badge={
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--control-bg)] text-[var(--fg-dim)] font-medium tabular-nums whitespace-nowrap">
              {t('modelCenter.storage.advancedSummary', {
                extras: extraModelsDirs.length,
                repos: cacheEntryCount,
              })}
            </span>
          }
          icon={<Settings2 size={14} />}
          isCollapsed={advancedCollapsed}
          onToggleCollapse={() => setAdvancedCollapsed((prev) => !prev)}
          bodyClassName="space-y-4 !p-3"
        >
          {/* Extra model folders (full width + drag & drop) */}
          {onUpdateStoragePaths && (
            <div
              ref={extraDirsDropRef}
              {...extraDirsDragProps}
              data-drag-over={isExtraDirsDragOver ? 'true' : undefined}
              className="space-y-2"
            >
              <div className="text-xs font-medium text-[var(--fg-heading)]">
                {t('modelCenter.storage.extraFoldersTitle')}
              </div>
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <input
                  type="text"
                  value={manualDirInput}
                  onChange={(e) => setManualDirInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddManualDirs();
                    }
                  }}
                  placeholder={t('settings.extraModelsDirsPlaceholder')}
                  className={`form-input text-xs flex-1 min-w-0 h-[32px] font-mono transition-colors ${
                    isExtraDirsDragOver
                      ? '!border-[var(--accent)] !ring-2 !ring-[var(--accent)]/35 !bg-[var(--accent)]/10'
                      : ''
                  }`.trim()}
                />
                <button
                  type="button"
                  onClick={handleAddManualDirs}
                  disabled={!manualDirInput.trim()}
                  className="btn-secondary h-[32px] !py-0 !px-3 text-xs inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
                >
                  <Plus size={13} />
                  <span>{t('settings.addFolderBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleBrowseMultipleDirs()}
                  className="btn-secondary h-[32px] !py-0 !px-3 text-xs inline-flex items-center gap-1.5 shrink-0"
                >
                  <FolderPlus size={13} />
                  <span>{t('settings.browseFoldersBtn')}</span>
                </button>
              </div>
              {extraModelsDirs.length > 0 && (
                <ul className="space-y-1">
                  {extraModelsDirs.map((dir) => (
                    <li
                      key={dir}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-[var(--border)] bg-[var(--bg)] text-[11px] font-mono text-[var(--fg)]"
                    >
                      <span className="truncate min-w-0 flex-1" title={dir}>
                        {dir}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleOpenFolder(dir)}
                          title={t('modelCenter.openLocationBtn')}
                          aria-label={t('modelCenter.openLocationBtn')}
                          className="p-0.5 rounded text-[var(--fg-dim)] hover:text-[var(--accent)] hover:bg-[var(--panel-hover)] cursor-pointer"
                        >
                          <FolderOpen size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveExtraDir(dir)}
                          aria-label={t('settings.removeFolderBtn')}
                          title={t('settings.removeFolderBtn')}
                          className="p-0.5 rounded text-[var(--fg-dim)] hover:text-[var(--c-errored)] hover:bg-[var(--panel-hover)] cursor-pointer"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Scanned HF repositories with clear app-ownership warning */}
          {cacheSummary && cacheSummary.entries.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[var(--border)]/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--fg-heading)]">
                  {t('modelCenter.cacheEntriesCount', { count: cacheSummary.entries.length })}
                </span>
                {overview?.usingDefaultHfCacheDir && (
                  <span
                    className="text-[10px] px-2 py-0.5 rounded-full font-medium"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--c-processing) 14%, transparent)',
                      color: 'var(--c-processing)',
                    }}
                  >
                    {t('modelCenter.storage.sharedBadge')}
                  </span>
                )}
              </div>
              {overview?.usingDefaultHfCacheDir && (
                <p className="text-[11px] text-[var(--fg-dim)] leading-relaxed">
                  {t('modelCenter.storage.sharedHfPruneWarning')}
                </p>
              )}
              <div className="rounded-md border border-[var(--border)]/70 divide-y divide-[var(--border)]/60 max-h-60 overflow-auto">
                {cacheSummary.entries.map((entry) => (
                  <div
                    key={`${entry.folderName}-${entry.location}`}
                    className="flex items-center justify-between gap-3 px-3 py-1.5 text-[11px]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-mono font-medium text-[var(--fg-heading)] truncate">
                        {entry.repoId}
                      </div>
                      <div
                        className="text-[10px] text-[var(--fg-dim)] truncate"
                        title={entry.location}
                      >
                        {entry.location}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="tabular-nums text-[var(--fg-dim)]">
                        {formatModelBytes(entry.sizeBytes)}
                      </span>
                      <span
                        className="text-[10px] px-1.5 py-0.5 rounded-full font-medium whitespace-nowrap"
                        style={
                          entry.protected
                            ? {
                                backgroundColor:
                                  'color-mix(in srgb, var(--accent) 15%, transparent)',
                                color: 'var(--accent)',
                              }
                            : {
                                backgroundColor: 'var(--control-bg)',
                                color: 'var(--fg-dim)',
                              }
                        }
                      >
                        {entry.protected
                          ? t('modelCenter.cacheEntryProtected')
                          : t('modelCenter.storage.cacheEntryOtherApp')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CollapsibleCard>
      </div>

      {/* Safe migration modal */}
      <Modal
        isOpen={moveOpen}
        onClose={() => {
          if (!isMigrating) setMoveOpen(false);
        }}
        title={t('modelCenter.storage.moveModalTitle')}
        maxWidth="540px"
      >
        <div className="space-y-4 text-xs">
          <p className="text-[var(--fg-dim)] leading-relaxed">
            {t('modelCenter.storage.moveModalDesc')}
          </p>

          <div className="space-y-1.5">
            <label className="font-medium text-[var(--fg-heading)]">
              {t('modelCenter.storage.moveTargetLabel')}
            </label>
            <PathInput
              value={targetRoot}
              onChange={setTargetRoot}
              placeholder={t('modelCenter.storage.moveTargetPlaceholder')}
              mode="directory"
              dialogTitle={t('modelCenter.storage.moveTargetDialogTitle')}
              disabled={isMigrating}
              inputClassName="!bg-[var(--bg)] h-[34px] font-mono text-xs"
            />
            <p className="text-[11px] text-[var(--fg-dim)]">
              {t('modelCenter.storage.moveTargetHint')}
            </p>
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={moveGguf}
                disabled={isMigrating}
                onChange={(e) => setMoveGguf(e.target.checked)}
              />
              <span>
                {t('modelCenter.storage.moveOptionGguf', {
                  size: formatModelBytes(overview?.modelsDirSizeBytes ?? 0),
                })}
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={moveHf}
                disabled={isMigrating}
                onChange={(e) => setMoveHf(e.target.checked)}
              />
              <span>
                {t('modelCenter.storage.moveOptionHf', {
                  size: formatModelBytes(overview?.hfCacheSizeBytes ?? 0),
                })}
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={removeSource}
                disabled={isMigrating}
                onChange={(e) => setRemoveSource(e.target.checked)}
              />
              <span>{t('modelCenter.storage.moveOptionRemoveSource')}</span>
            </label>
          </div>

          {isMigrating && migrationProgress && (
            <div className="space-y-1.5 pt-2 border-t border-[var(--border)]">
              <div className="text-[11px] text-[var(--fg-dim)]">
                {migrationProgress.phase === 'cleaning'
                  ? t('modelCenter.storage.moveProgressCleaning')
                  : t('modelCenter.storage.moveProgressCopying', {
                      item: migrationProgress.currentItem || '…',
                      copied: formatModelBytes(migrationProgress.copiedBytes),
                      total: formatModelBytes(migrationProgress.totalBytes),
                      files: migrationProgress.filesCopied,
                      totalFiles: migrationProgress.totalFiles,
                    })}
              </div>
              <ProgressBar variant="bar" percent={migPct} />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
            <button
              type="button"
              disabled={isMigrating}
              onClick={() => setMoveOpen(false)}
              className="btn-secondary text-xs px-3 py-1.5"
            >
              {t('modelCenter.cancel')}
            </button>
            <button
              type="button"
              disabled={isMigrating || !targetRoot.trim() || (!moveGguf && !moveHf)}
              onClick={() => void handleStartMigration()}
              className="btn-primary inline-flex items-center gap-1.5 text-xs px-3 py-1.5 disabled:opacity-50"
            >
              {isMigrating ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <ArrowRightLeft size={13} />
              )}
              <span>
                {isMigrating
                  ? t('modelCenter.storage.moveRunningBtn')
                  : t('modelCenter.storage.moveStartBtn')}
              </span>
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        isOpen={Boolean(deleteDupTarget)}
        onClose={() => setDeleteDupTarget(null)}
        onConfirm={() => void handleConfirmDeleteDuplicate()}
        title={t('modelCenter.storage.duplicatesConfirmTitle')}
        description={t('modelCenter.storage.duplicatesConfirmDesc', {
          path: deleteDupTarget?.path ?? '',
          size: formatModelBytes(deleteDupTarget?.sizeBytes ?? 0),
        })}
        confirmLabel={t('modelCenter.storage.duplicatesDeleteBtn')}
        variant="danger"
      />
    </SettingSection>
  );
};
