import React, { useEffect, useState } from 'react';
import type { TFunction } from 'i18next';
import {
  AlertTriangle,
  ArrowRightLeft,
  FolderOpen,
  HardDrive,
  Loader2,
  Trash2,
} from 'lucide-react';
import {
  CollapsibleCard,
  ConfirmModal,
  Modal,
  PathInput,
  ProgressBar,
  SettingSection,
  soundEffects,
} from '../../../../shared-ui';
import { api } from '../../../../api/tauri';
import { logger } from '../../../../services/logger';
import { formatModelBytes } from '../../../../utils/modelCenter';
import type {
  DuplicateModelCopy,
  ModelMigrationProgress,
  ModelStorageOverview,
} from '../../../../types';

export interface ModelCenterStorageBarProps {
  t: TFunction;
  overview: ModelStorageOverview | null;
  onStorageChanged: () => void;
  onFeedback: (fb: { type: 'success' | 'error'; message: string }) => void;
}

const LOW_FREE_SPACE_BYTES = 40 * 1024 * 1024 * 1024; // 40 GiB warning threshold

function suggestDefaultSiblingRoot(overview: ModelStorageOverview | null): string {
  const nonSystem = overview?.disks.find((d) => !d.isSystemDrive);
  if (nonSystem) {
    return `${nonSystem.root}VisiglotModels`;
  }
  return 'D:\\VisiglotModels';
}

export const ModelCenterStorageBar: React.FC<ModelCenterStorageBarProps> = ({
  t,
  overview,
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
  const [deleteDupTarget, setDeleteDupTarget] = useState<DuplicateModelCopy | null>(null);
  const [deletingPath, setDeletingPath] = useState<string | null>(null);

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

  if (!overview) return null;

  const systemDisk = overview.disks.find((d) => d.isSystemDrive);
  const hasModelsOnSystemDrive =
    Boolean(systemDisk) &&
    ((systemDisk?.modelsBytes ?? 0) > 0 || (systemDisk?.hfBytes ?? 0) > 0);
  const defaultPointsToSystem =
    overview.usingDefaultModelsDir || overview.usingDefaultHfCacheDir;
  const showSystemWarning =
    Boolean(systemDisk) &&
    (hasModelsOnSystemDrive || defaultPointsToSystem) &&
    (systemDisk?.freeBytes ?? Number.MAX_SAFE_INTEGER) < LOW_FREE_SPACE_BYTES * 2;

  const handleOpenFolder = async (path: string) => {
    try {
      await api.revealModelLocation(path);
    } catch (err) {
      logger.error('ModelCenterStorageBar', 'Failed to reveal model path', err);
      onFeedback({ type: 'error', message: String(err) });
    }
  };

  const handleOpenMoveModal = () => {
    setTargetRoot((prev) => prev || suggestDefaultSiblingRoot(overview));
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

  return (
    <SettingSection
      title={t('modelCenter.storage.disksTitle')}
      description={undefined}
    >
      <div className="p-4 space-y-3">
        {/* Drive capacity strip */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {overview.disks.map((disk) => {
            const usedBytes = Math.max(0, disk.totalBytes - disk.freeBytes);
            const usedPct =
              disk.totalBytes > 0 ? Math.min(100, (usedBytes / disk.totalBytes) * 100) : 0;
            const lowSpace = disk.freeBytes > 0 && disk.freeBytes < LOW_FREE_SPACE_BYTES;
            return (
              <div
                key={disk.root}
                className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--panel)]/70 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <HardDrive size={13} className="text-[var(--fg-dim)] shrink-0" />
                    <span className="font-mono font-semibold text-[var(--fg-heading)]">
                      {disk.root}
                    </span>
                    {disk.isSystemDrive && (
                      <span
                        className="text-[10px] px-1.5 py-0.5 rounded-full font-medium"
                        style={{
                          backgroundColor: lowSpace
                            ? 'color-mix(in srgb, var(--c-errored) 15%, transparent)'
                            : 'color-mix(in srgb, var(--c-processing) 15%, transparent)',
                          color: lowSpace ? 'var(--c-errored)' : 'var(--c-processing)',
                        }}
                      >
                        {t('modelCenter.storage.systemDriveBadge')}
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-[11px] tabular-nums font-medium ${
                      lowSpace ? 'text-[var(--c-errored)]' : 'text-[var(--fg-dim)]'
                    }`}
                  >
                    {t('modelCenter.storage.freeOfTotal', {
                      free: formatModelBytes(disk.freeBytes),
                      total: formatModelBytes(disk.totalBytes),
                    })}
                  </span>
                </div>
                <ProgressBar variant="bar" percent={usedPct} />
                {(disk.modelsBytes > 0 || disk.hfBytes > 0) && (
                  <div className="flex flex-wrap items-center gap-2 text-[10px] text-[var(--fg-dim)] tabular-nums">
                    {disk.modelsBytes > 0 && (
                      <span>
                        {t('modelCenter.storage.modelsBytesLabel', {
                          size: formatModelBytes(disk.modelsBytes),
                        })}
                      </span>
                    )}
                    {disk.hfBytes > 0 && (
                      <span>
                        {t('modelCenter.storage.hfBytesLabel', {
                          size: formatModelBytes(disk.hfBytes),
                        })}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* System drive warning */}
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
              <AlertTriangle
                size={14}
                className="shrink-0 mt-0.5 text-[var(--c-errored)]"
              />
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

        {/* Active GGUF & HF folders summary + Move CTA */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="space-y-1 min-w-0 flex-1 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="text-[var(--fg-dim)] shrink-0">
                {t('modelCenter.storage.activeGgufLabel')}:
              </span>
              <code
                className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg)] truncate max-w-[420px]"
                title={overview.activeModelsDir}
              >
                {overview.activeModelsDir}
              </code>
              <span className="text-[10px] text-[var(--fg-dim)] tabular-nums shrink-0">
                {formatModelBytes(overview.modelsDirSizeBytes)}
              </span>
              {overview.usingDefaultModelsDir && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] shrink-0">
                  {t('modelCenter.storage.defaultBadge')}
                </span>
              )}
              <button
                type="button"
                onClick={() => void handleOpenFolder(overview.activeModelsDir)}
                title={t('modelCenter.openLocationBtn')}
                aria-label={t('modelCenter.openLocationBtn')}
                className="p-0.5 rounded text-[var(--fg-dim)] hover:text-[var(--accent)] hover:bg-[var(--panel-hover)] cursor-pointer shrink-0"
              >
                <FolderOpen size={12} />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="text-[var(--fg-dim)] shrink-0">
                {t('modelCenter.storage.activeHfLabel')}:
              </span>
              <code
                className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg)] truncate max-w-[420px]"
                title={overview.activeHfCacheDir}
              >
                {overview.activeHfCacheDir}
              </code>
              <span className="text-[10px] text-[var(--fg-dim)] tabular-nums shrink-0">
                {formatModelBytes(overview.hfCacheSizeBytes)}
              </span>
              {overview.usingDefaultHfCacheDir && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] shrink-0">
                  {t('modelCenter.storage.defaultBadge')}
                </span>
              )}
              <button
                type="button"
                onClick={() => void handleOpenFolder(overview.activeHfCacheDir)}
                title={t('modelCenter.openLocationBtn')}
                aria-label={t('modelCenter.openLocationBtn')}
                className="p-0.5 rounded text-[var(--fg-dim)] hover:text-[var(--accent)] hover:bg-[var(--panel-hover)] cursor-pointer shrink-0"
              >
                <FolderOpen size={12} />
              </button>
            </div>
          </div>

          {!showSystemWarning && (
            <button
              type="button"
              onClick={handleOpenMoveModal}
              className="btn-secondary inline-flex items-center gap-1.5 text-xs !py-1.5 !px-3 shrink-0"
            >
              <ArrowRightLeft size={13} />
              <span>{t('modelCenter.storage.moveModelsBtn')}</span>
            </button>
          )}
        </div>

        {/* Duplicate detection panel */}
        {overview.duplicates.length > 0 && (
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
                            className="font-mono text-[10px] text-[var(--fg)] truncate max-w-[360px]"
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
                  size: formatModelBytes(overview.modelsDirSizeBytes),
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
                  size: formatModelBytes(overview.hfCacheSizeBytes),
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
