import React, { useState, useRef, useEffect } from 'react';
import {
  UploadCloud,
  Download,
  Upload,
  Loader2,
  Globe,
  Plus,
  RefreshCw,
  Sparkles,
  Activity,
  FolderOpen,
  ChevronDown,
  X,
} from 'lucide-react';
import type { AppSettings } from '../../types';
import { useTranslation } from '../../i18n';
import { api } from '../../api/tauri';
import { logger } from '../../services/logger';
import {
  DropzoneCard,
  soundEffects,
  usePathDropTarget,
  type DropzoneStatusMessage,
} from '../../shared-ui';
import { exportPluginConfigs, parsePluginConfigsBackup } from '../../utils/pluginSchemas';

export interface PluginHeaderDropzoneProps {
  settings: AppSettings;
  onUpdateSettings: (updated: AppSettings) => void;
  onPluginsInstalled: () => void;
  onReloadAll: () => void;
  isReloading: boolean;
  onCheckUpdates: () => void;
  isCheckingUpdates: boolean;
  onTestAllPlugins: () => void;
  isTestingAll: boolean;
  onOpenScaffoldModal: () => void;
  alertMessage?: string | null;
}

export type PluginDropzoneCardProps = PluginHeaderDropzoneProps;

export const PluginHeaderDropzone: React.FC<PluginHeaderDropzoneProps> = ({
  settings,
  onUpdateSettings,
  onPluginsInstalled,
  onReloadAll,
  isReloading,
  onCheckUpdates,
  isCheckingUpdates,
  onTestAllPlugins,
  isTestingAll,
  onOpenScaffoldModal,
  alertMessage,
}) => {
  const { t } = useTranslation();
  const [isProcessing, setIsProcessing] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [isInstallingUrl, setIsInstallingUrl] = useState(false);
  const [isBackupMenuOpen, setIsBackupMenuOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<DropzoneStatusMessage | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const jsonImportRef = useRef<HTMLInputElement>(null);
  const backupMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (backupMenuRef.current && !backupMenuRef.current.contains(e.target as Node)) {
        setIsBackupMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const finalizeDropResult = (
    installedNames: string[],
    importedConfigsCount: number,
    errors: string[]
  ) => {
    setIsProcessing(false);

    if (installedNames.length > 0) {
      soundEffects.playSuccessChime();
      onPluginsInstalled();
    }

    if (errors.length > 0) {
      soundEffects.playErrorTone();
      setStatusMessage({
        type: 'error',
        text: errors.join('; '),
      });
    } else if (installedNames.length > 0 || importedConfigsCount > 0) {
      const parts: string[] = [];
      if (installedNames.length > 0) {
        parts.push(t('plugin.installSuccess', { files: installedNames.join(', ') }));
      }
      if (importedConfigsCount > 0) {
        parts.push(t('plugin.importSuccess', { count: importedConfigsCount }));
      }
      setStatusMessage({
        type: 'success',
        text: parts.join(' | '),
      });
    }
  };

  const applyConfigJsonText = (
    fileName: string,
    text: string,
    errors: string[]
  ): number => {
    try {
      const parsed = parsePluginConfigsBackup(text);
      if (parsed && Object.keys(parsed).length > 0) {
        const currentConfigs = { ...(settings.plugin_configs || {}) };
        const merged = { ...currentConfigs, ...parsed };
        onUpdateSettings({
          ...settings,
          plugin_configs: merged,
        });
        soundEffects.playSuccessChime();
        return Object.keys(parsed).length;
      }
      errors.push(`${fileName}: ${t('plugin.importError')}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${fileName}: ${msg}`);
    }
    return 0;
  };

  const unsupportedExtensionError = (fileName: string) =>
    `${fileName}: ${t('plugin.installError', {
      error: t('plugin.onlySupportedExtensions', {
        defaultValue: 'Only .dll, .js, .json files are supported',
      }),
    })}`;

  const processFiles = async (files: File[]) => {
    setIsProcessing(true);
    setStatusMessage(null);

    const installedNames: string[] = [];
    let importedConfigsCount = 0;
    const errors: string[] = [];

    for (const file of files) {
      const lowerName = file.name.toLowerCase();

      if (lowerName.endsWith('.json')) {
        try {
          const text = await file.text();
          importedConfigsCount += applyConfigJsonText(file.name, text, errors);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push(`${file.name}: ${msg}`);
        }
        continue;
      }

      if (lowerName.endsWith('.dll') || lowerName.endsWith('.js')) {
        try {
          const localPath = (file as unknown as { path?: string }).path;
          let fileBytes: number[] | undefined;

          if (!localPath) {
            const buffer = await file.arrayBuffer();
            fileBytes = Array.from(new Uint8Array(buffer));
          }

          const res = await api.installPluginFile(file.name, fileBytes, localPath);
          installedNames.push(res.file_name);
          logger.info('PluginDropzone', `Installed plugin: ${res.file_name} -> ${res.destination_path}`);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push(`${file.name}: ${msg}`);
          logger.error('PluginDropzone', `Plugin installation failed: ${file.name}`, msg);
        }
      } else {
        errors.push(unsupportedExtensionError(file.name));
      }
    }

    finalizeDropResult(installedNames, importedConfigsCount, errors);
  };

  const processDroppedPaths = async (paths: string[]) => {
    if (paths.length === 0) return;
    setIsProcessing(true);
    setStatusMessage(null);

    const installedNames: string[] = [];
    let importedConfigsCount = 0;
    const errors: string[] = [];

    for (const filePath of paths) {
      const fileName = filePath.split(/[\\/]/).pop() || filePath;
      const lowerName = fileName.toLowerCase();

      if (lowerName.endsWith('.json')) {
        try {
          const { readTextFile } = await import('@tauri-apps/plugin-fs');
          const text = await readTextFile(filePath);
          importedConfigsCount += applyConfigJsonText(fileName, text, errors);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push(`${fileName}: ${msg}`);
        }
        continue;
      }

      if (lowerName.endsWith('.dll') || lowerName.endsWith('.js')) {
        try {
          const res = await api.installPluginFile(fileName, undefined, filePath);
          installedNames.push(res.file_name);
          logger.info('PluginDropzone', `Installed plugin: ${res.file_name} -> ${res.destination_path}`);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push(`${fileName}: ${msg}`);
          logger.error('PluginDropzone', `Plugin installation failed: ${fileName}`, msg);
        }
      } else {
        errors.push(unsupportedExtensionError(fileName));
      }
    }

    finalizeDropResult(installedNames, importedConfigsCount, errors);
  };

  const { dropRef: nativeDropRef, isDragOver: isNativeDragOver } = usePathDropTarget({
    disabled: isProcessing,
    priority: 15,
    onDropPaths: (paths) => {
      void processDroppedPaths(paths);
    },
  });

  const handleExportConfigs = () => {
    try {
      exportPluginConfigs(settings);
      soundEffects.playSuccessChime();
      setStatusMessage({
        type: 'success',
        text: t('plugin.exportSuccess'),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMessage({
        type: 'error',
        text: msg,
      });
    }
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await processFiles(Array.from(e.target.files));
      e.target.value = '';
    }
  };

  const handleInstallFromUrl = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) return;

    setIsInstallingUrl(true);
    setStatusMessage(null);
    try {
      const res = await api.installPluginFromUrl(trimmed);
      soundEffects.playSuccessChime();
      setStatusMessage({
        type: 'success',
        text: t('plugin.installSuccess', { files: res.file_name }),
      });
      setUrlInput('');
      setShowUrlInput(false);
      onPluginsInstalled();
    } catch (err: unknown) {
      soundEffects.playErrorTone();
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMessage({
        type: 'error',
        text: msg,
      });
    } finally {
      setIsInstallingUrl(false);
    }
  };

  return (
    <div
      ref={nativeDropRef}
      className={isNativeDragOver ? 'rounded-2xl ring-2 ring-[var(--accent)]/45' : undefined}
    >
      <DropzoneCard
      title={t('plugin.pluginTitle')}
      description={t('plugin.pluginHeaderDesc')}
      headerHint={t('plugin.dropHint')}
      headerHintTitle={t('plugin.dropzoneBrowse')}
      accept=".dll,.js,.json"
      multiple
      fileInputRef={fileInputRef}
      onFilesDrop={processFiles}
      alertMessage={alertMessage}
      statusMessage={statusMessage}
      onDismissStatus={() => setStatusMessage(null)}
      isProcessing={isProcessing}
      processingLabel={t('plugin.installing')}
      dragOverlayTitle={t('plugin.dropActiveTitle')}
      dragOverlayDesc={t('plugin.dropActiveDesc')}
      toolbarActions={
        <>
          <button
            type="button"
            onClick={onOpenScaffoldModal}
            className="btn-primary !py-1.5 !px-3 text-xs flex items-center gap-1.5 whitespace-nowrap shadow-xs"
            title={t('plugin.newPluginDesc')}
          >
            <Plus size={13} />
            <span>{t('plugin.newPlugin')}</span>
          </button>

          <button
            type="button"
            onClick={onReloadAll}
            disabled={isReloading}
            className="btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1.5 whitespace-nowrap"
            title={t('plugin.reloadDesc')}
          >
            <RefreshCw size={13} className={isReloading ? 'animate-spin' : ''} />
            <span>{isReloading ? t('plugin.reloading') : t('plugin.reload')}</span>
          </button>

          <button
            type="button"
            onClick={onCheckUpdates}
            disabled={isCheckingUpdates}
            className="btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1.5 whitespace-nowrap"
            title={t('plugin.checkUpdates')}
          >
            <Sparkles
              size={13}
              className={isCheckingUpdates ? 'animate-spin text-[var(--accent)]' : ''}
            />
            <span>{isCheckingUpdates ? t('plugin.checkingUpdates') : t('plugin.checkUpdates')}</span>
          </button>

          <button
            type="button"
            onClick={onTestAllPlugins}
            disabled={isTestingAll || isReloading}
            className="btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1.5 whitespace-nowrap"
            title={t('plugin.testAllPlugins')}
          >
            <Activity
              size={13}
              className={isTestingAll ? 'animate-spin text-[var(--accent)]' : ''}
            />
            <span>{isTestingAll ? t('plugin.testingAllPlugins') : t('plugin.testAllPlugins')}</span>
          </button>

          <button
            type="button"
            onClick={() => api.openPluginsFolder('native')}
            className="btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1.5 whitespace-nowrap"
            title={t('plugin.openNativeFolder')}
          >
            <FolderOpen size={13} />
            <span>Folder DLL</span>
          </button>

          <button
            type="button"
            onClick={() => api.openPluginsFolder('dynamic')}
            className="btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1.5 whitespace-nowrap"
            title={t('plugin.openDynamicFolder')}
          >
            <FolderOpen size={13} />
            <span>Folder JS</span>
          </button>

          <div ref={backupMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setIsBackupMenuOpen((prev) => !prev)}
              className={`btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1.5 whitespace-nowrap ${
                isBackupMenuOpen ? '!border-[var(--accent)] !text-[var(--accent)]' : ''
              }`}
              title={t('plugin.backupAndToolsDesc')}
            >
              <Download size={13} />
              <span>{t('plugin.backupAndTools')}</span>
              <ChevronDown
                size={11}
                className={`opacity-60 transition-transform ${isBackupMenuOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {isBackupMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-60 py-1.5 rounded-xl bg-[var(--panel)] border border-[var(--border)] shadow-xl z-50 text-xs animate-fadeIn">
                <button
                  type="button"
                  onClick={() => {
                    setIsBackupMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                  className="w-full px-3 py-2 flex items-center gap-2.5 text-left text-[var(--fg)] hover:bg-[var(--panel-hover)] transition-colors cursor-pointer"
                >
                  <UploadCloud size={14} className="text-[var(--accent)] shrink-0" />
                  <div>
                    <div className="font-medium">{t('plugin.selectFilesFromDisk')}</div>
                    <div className="text-[10px] text-[var(--fg-dim)]">{t('plugin.selectFilesDesc')}</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsBackupMenuOpen(false);
                    setShowUrlInput(true);
                  }}
                  className="w-full px-3 py-2 flex items-center gap-2.5 text-left text-[var(--fg)] hover:bg-[var(--panel-hover)] transition-colors cursor-pointer"
                >
                  <Globe size={14} className="text-sky-400 shrink-0" />
                  <div>
                    <div className="font-medium">{t('plugin.installFromUrl')}</div>
                    <div className="text-[10px] text-[var(--fg-dim)]">{t('plugin.urlInstallDesc')}</div>
                  </div>
                </button>

                <div className="h-px bg-[var(--border)]/50 my-1" />

                <button
                  type="button"
                  onClick={() => {
                    setIsBackupMenuOpen(false);
                    handleExportConfigs();
                  }}
                  className="w-full px-3 py-2 flex items-center gap-2.5 text-left text-[var(--fg)] hover:bg-[var(--panel-hover)] transition-colors cursor-pointer"
                >
                  <Download size={14} className="text-emerald-400 shrink-0" />
                  <div>
                    <div className="font-medium">{t('plugin.exportConfigs')}</div>
                    <div className="text-[10px] text-[var(--fg-dim)]">{t('plugin.exportConfigsDesc')}</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsBackupMenuOpen(false);
                    jsonImportRef.current?.click();
                  }}
                  className="w-full px-3 py-2 flex items-center gap-2.5 text-left text-[var(--fg)] hover:bg-[var(--panel-hover)] transition-colors cursor-pointer"
                >
                  <Upload size={14} className="text-amber-400 shrink-0" />
                  <div>
                    <div className="font-medium">{t('plugin.importConfigs')}</div>
                    <div className="text-[10px] text-[var(--fg-dim)]">{t('plugin.importConfigsDesc')}</div>
                  </div>
                </button>
              </div>
            )}
          </div>
        </>
      }
      collapsibleContent={
        showUrlInput ? (
          <form
            onSubmit={handleInstallFromUrl}
            className="flex items-center gap-2 p-2.5 mt-3.5 rounded-xl bg-[var(--control-bg)] border border-[var(--border)] animate-fadeIn"
          >
            <Globe size={15} className="text-[var(--accent)] shrink-0" />
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder={t('plugin.installUrlPlaceholder')}
              className="form-input text-xs flex-1 bg-transparent border-0 focus:outline-none font-mono text-[var(--fg)] placeholder:text-[var(--fg-dim)]/50"
              autoFocus
            />
            <button
              type="submit"
              disabled={!urlInput.trim() || isInstallingUrl}
              className="btn-primary !py-1 !px-3 text-xs flex items-center gap-1.5 shrink-0"
            >
              {isInstallingUrl ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
              <span>{t('plugin.installUrlBtn')}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowUrlInput(false)}
              className="text-[var(--fg-dim)] hover:text-[var(--fg)] p-1 cursor-pointer"
              title="Zamknij"
            >
              <X size={14} />
            </button>
          </form>
        ) : null
      }
    >
      <input
        ref={jsonImportRef}
        type="file"
        accept=".json"
        onChange={handleImportJsonFile}
        className="hidden"
      />
      </DropzoneCard>
    </div>
  );
};

export const PluginDropzoneCard = PluginHeaderDropzone;
