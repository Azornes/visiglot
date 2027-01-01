import React, { useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { FolderOpen, FolderPlus, Plus, RefreshCw, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { PathInput, SettingRow, usePathDropTarget } from '../../shared-ui';
import { api } from '../../api/tauri';
import { logger } from '../../services/logger';

export interface ModelFoldersControlProps {
  globalModelsDir: string;
  extraModelsDirs: string[];
  huggingfaceCacheDir: string;
  detectedHfCacheRoot?: string | null;
  onGlobalModelsDirChange: (dir: string) => void;
  onExtraModelsDirsChange: (dirs: string[]) => void;
  onHuggingfaceCacheDirChange: (dir: string) => void;
  onScanNow?: () => void;
  isScanning?: boolean;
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

export const ModelFoldersControl: React.FC<ModelFoldersControlProps> = ({
  globalModelsDir,
  extraModelsDirs,
  huggingfaceCacheDir,
  detectedHfCacheRoot,
  onGlobalModelsDirChange,
  onExtraModelsDirsChange,
  onHuggingfaceCacheDirChange,
  onScanNow,
  isScanning = false,
}) => {
  const { t } = useTranslation();
  const [manualDirInput, setManualDirInput] = useState('');

  const {
    dropRef: extraDirsDropRef,
    isDragOver: isExtraDirsDragOver,
    dragProps: extraDirsDragProps,
  } = usePathDropTarget({
    priority: 10,
    onDropPaths: (paths) => {
      onExtraModelsDirsChange(mergeUniqueFolders(extraModelsDirs, paths));
    },
  });

  const handleAddManualDirs = () => {
    const parts = manualDirInput
      .split(/[;\r\n]+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    onExtraModelsDirsChange(mergeUniqueFolders(extraModelsDirs, parts));
    setManualDirInput('');
  };

  const handleBrowseMultipleDirs = async () => {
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
        onExtraModelsDirsChange(mergeUniqueFolders(extraModelsDirs, valid));
      }
    } catch (err) {
      logger.error('ModelFoldersControl', 'Failed to open multi-folder picker', err);
    }
  };

  const handleRemoveExtraDir = (target: string) => {
    const targetKey = target.trim().toLowerCase();
    onExtraModelsDirsChange(
      extraModelsDirs.filter((dir) => dir.trim().toLowerCase() !== targetKey)
    );
  };

  return (
    <>
      <SettingRow
        label={t('settings.globalModelsDir')}
        description={t('settings.globalModelsDirDesc')}
        control={
          <div className="w-full sm:w-[30rem] flex items-center gap-2">
            <PathInput
              value={globalModelsDir}
              onChange={onGlobalModelsDirChange}
              placeholder={t('settings.globalModelsDirPlaceholder')}
              mode="directory"
              dialogTitle={t('settings.globalModelsDirDialogTitle')}
              className="flex-1 min-w-0"
              inputClassName="!bg-[var(--bg)] h-[32px]"
            />
            <button
              type="button"
              onClick={() => api.openModelsFolder()}
              className="btn-secondary h-[32px] !py-0 !px-3 text-xs inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
              title={t('settings.openModelsFolder')}
            >
              <FolderOpen size={13} />
              <span>{t('settings.openBtn')}</span>
            </button>
          </div>
        }
      />

      <SettingRow
        label={t('settings.extraModelsDirs')}
        description={t('settings.extraModelsDirsDesc')}
        control={
          <div
            ref={extraDirsDropRef}
            {...extraDirsDragProps}
            data-drag-over={isExtraDirsDragOver ? 'true' : undefined}
            className="w-full sm:w-96 space-y-1.5"
          >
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
              className={`form-input text-xs w-full h-[32px] font-mono transition-colors ${
                isExtraDirsDragOver
                  ? '!border-[var(--accent)] !ring-2 !ring-[var(--accent)]/35 !bg-[var(--accent)]/10'
                  : ''
              }`.trim()}
            />
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={handleAddManualDirs}
                disabled={!manualDirInput.trim()}
                className="btn-secondary h-[30px] !py-0 !px-3 text-xs inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
                title={t('settings.addFolderBtn')}
              >
                <Plus size={13} />
                <span>{t('settings.addFolderBtn')}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleBrowseMultipleDirs()}
                className="btn-secondary h-[30px] !py-0 !px-3 text-xs inline-flex items-center gap-1.5 shrink-0"
                title={t('settings.browseFoldersBtn')}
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
                    className="flex items-center justify-between gap-2 px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--bg)] text-[11px] font-mono text-[var(--fg)]"
                  >
                    <span className="truncate" title={dir}>
                      {dir}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveExtraDir(dir)}
                      aria-label={t('settings.removeFolderBtn')}
                      title={t('settings.removeFolderBtn')}
                      className="p-0.5 rounded text-[var(--fg-dim)] hover:text-[var(--c-errored)] hover:bg-[var(--panel-hover)] cursor-pointer shrink-0"
                    >
                      <X size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        }
      />

      <SettingRow
        label={t('settings.hfCacheDir')}
        description={t('settings.hfCacheDirDesc')}
        control={
          <div className="w-full sm:w-96 space-y-1.5">
            <PathInput
              value={huggingfaceCacheDir}
              onChange={onHuggingfaceCacheDirChange}
              placeholder={
                detectedHfCacheRoot || t('settings.hfCacheDirPlaceholder')
              }
              mode="directory"
              dialogTitle={t('settings.hfCacheDirDialogTitle')}
              inputClassName="!bg-[var(--bg)] h-[32px]"
            />
            {onScanNow && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onScanNow}
                  disabled={isScanning}
                  className="btn-primary h-[30px] !py-0 !px-3 text-xs inline-flex items-center gap-1.5"
                >
                  <RefreshCw size={13} className={isScanning ? 'animate-spin' : ''} />
                  <span>{t('modelCenter.scanFoldersBtn')}</span>
                </button>
              </div>
            )}
          </div>
        }
      />
    </>
  );
};
