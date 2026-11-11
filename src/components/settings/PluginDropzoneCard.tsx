import React, { useState, useRef, useEffect } from 'react';
import {
  UploadCloud,
  Download,
  Upload,
  CheckCircle2,
  AlertCircle,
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
import { soundEffects } from '../../utils/soundEffects';
import { logger } from '../../services/logger';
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
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [isInstallingUrl, setIsInstallingUrl] = useState(false);
  const [isBackupMenuOpen, setIsBackupMenuOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const jsonImportRef = useRef<HTMLInputElement>(null);
  const backupMenuRef = useRef<HTMLDivElement>(null);
  const dragCounter = useRef(0);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (backupMenuRef.current && !backupMenuRef.current.contains(e.target as Node)) {
        setIsBackupMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current += 1;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDraggingOver(true);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) {
      dragCounter.current = 0;
      setIsDraggingOver(false);
    }
  };

  const processFiles = async (fileList: FileList | File[]) => {
    setIsProcessing(true);
    setStatusMessage(null);

    const files = Array.from(fileList);
    const installedNames: string[] = [];
    let importedConfigsCount = 0;
    const errors: string[] = [];

    for (const file of files) {
      const lowerName = file.name.toLowerCase();

      // Handle JSON configuration backup
      if (lowerName.endsWith('.json')) {
        try {
          const text = await file.text();
          const parsed = parsePluginConfigsBackup(text);
          if (parsed && Object.keys(parsed).length > 0) {
            const currentConfigs = { ...(settings.plugin_configs || {}) };
            const merged = { ...currentConfigs, ...parsed };
            onUpdateSettings({
              ...settings,
              plugin_configs: merged,
            });
            importedConfigsCount += Object.keys(parsed).length;
            soundEffects.playSuccessChime();
          } else {
            errors.push(`${file.name}: ${t('plugin.importError')}`);
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push(`${file.name}: ${msg}`);
        }
        continue;
      }

      // Handle DLL and JS plugins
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
          logger.info('PluginDropzone', `Zainstalowano wtyczkę: ${res.file_name} -> ${res.destination_path}`);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push(`${file.name}: ${msg}`);
          logger.error('PluginDropzone', `Błąd instalacji wtyczki: ${file.name}`, msg);
        }
      } else {
        errors.push(`${file.name}: ${t('plugin.installError', { error: 'Obsługiwane są tylko pliki .dll, .js, .json' })}`);
      }
    }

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

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current = 0;
    setIsDraggingOver(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await processFiles(e.dataTransfer.files);
    }
  };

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
      await processFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleSelectFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await processFiles(e.target.files);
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
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative rounded-2xl border transition-all duration-200 p-4 sm:p-5 overflow-hidden ${
        isDraggingOver
          ? 'border-[var(--accent)] bg-[var(--accent)]/15 shadow-lg ring-2 ring-[var(--accent)]/30'
          : 'border-[var(--border)] bg-[var(--card-bg)] hover:border-[var(--border-strong)]'
      }`}
    >
      {/* Top Header Row: Title & Action Toolbar */}
      <div className="flex flex-col lg:flex-row items-start justify-between gap-4">
        {/* Left: Title & Subtitle */}
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-2xl font-bold text-[var(--fg-heading)] tracking-tight leading-7">
              {t('plugin.pluginTitle')}
            </h2>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-medium bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] transition-all cursor-pointer select-none"
              title={t('plugin.dropzoneBrowse')}
            >
              <UploadCloud size={12} className="text-[var(--accent)]" />
              <span>{t('plugin.dropHint')}</span>
            </button>
          </div>
          <p className="text-xs text-[var(--fg-dim)] mt-1.5 max-w-xl leading-relaxed">
            {t('plugin.pluginHeaderDesc')}
          </p>
        </div>

        {/* Right: Unified Action Buttons Group */}
        <div className="flex items-center gap-1.5 flex-wrap lg:justify-end">
          {/* 1. + Nowa wtyczka QuickJS */}
          <button
            type="button"
            onClick={onOpenScaffoldModal}
            className="btn-primary !py-1.5 !px-3 text-xs flex items-center gap-1.5 whitespace-nowrap shadow-xs"
            title={t('plugin.newPluginDesc')}
          >
            <Plus size={13} />
            <span>{t('plugin.newPlugin')}</span>
          </button>

          {/* 2. Przeładuj */}
          <button
            type="button"
            onClick={onReloadAll}
            disabled={isReloading}
            className="btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1.5 whitespace-nowrap"
            title={t('plugin.reloadDesc')}
          >
            <RefreshCw
              size={13}
              className={isReloading ? 'animate-spin' : ''}
            />
            <span>{isReloading ? t('plugin.reloading') : t('plugin.reload')}</span>
          </button>

          {/* 3. Aktualizacje */}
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

          {/* 4. Testuj wtyczki */}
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

          {/* 5. Folder DLL */}
          <button
            type="button"
            onClick={() => api.openPluginsFolder('native')}
            className="btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1.5 whitespace-nowrap"
            title={t('plugin.openNativeFolder')}
          >
            <FolderOpen size={13} />
            <span>Folder DLL</span>
          </button>

          {/* 6. Folder JS */}
          <button
            type="button"
            onClick={() => api.openPluginsFolder('dynamic')}
            className="btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1.5 whitespace-nowrap"
            title={t('plugin.openDynamicFolder')}
          >
            <FolderOpen size={13} />
            <span>Folder JS</span>
          </button>

          {/* 7. Kopia zapasowa i Narzędzia Dropdown */}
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
        </div>
      </div>

      {/* URL Install Input Bar (Collapsible) */}
      {showUrlInput && (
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
      )}

      {/* Alert message notification (reload, audit result) */}
      {alertMessage && (
        <div className="text-xs p-2.5 mt-3.5 rounded-xl bg-[var(--accent)]/10 border border-[var(--accent)]/30 text-[var(--fg-heading)] flex items-center justify-between animate-fadeIn">
          <span>{alertMessage}</span>
        </div>
      )}

      {/* Status notification (install, import, export result) */}
      {statusMessage && (
        <div
          className={`flex items-start justify-between gap-2.5 p-2.5 mt-3.5 rounded-xl text-xs border animate-fadeIn ${
            statusMessage.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {statusMessage.type === 'success' ? (
              <CheckCircle2 size={15} className="shrink-0 text-emerald-400" />
            ) : (
              <AlertCircle size={15} className="shrink-0 text-rose-400" />
            )}
            <span className="leading-relaxed break-all">{statusMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-[var(--fg-dim)] hover:text-[var(--fg)] p-0.5 cursor-pointer shrink-0 ml-2"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Drag Over Active Overlay */}
      {isDraggingOver && (
        <div className="absolute inset-0 z-30 pointer-events-none rounded-2xl bg-[var(--panel)]/95 backdrop-blur-xs border-2 border-dashed border-[var(--accent)] flex items-center justify-center gap-3.5 p-4 animate-fadeIn shadow-2xl">
          <div className="w-10 h-10 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center shrink-0 shadow-md">
            <UploadCloud size={20} className="animate-bounce" />
          </div>
          <div>
            <p className="text-xs font-semibold text-[var(--fg-heading)]">
              {t('plugin.dropActiveTitle')}
            </p>
            <p className="text-[11px] text-[var(--fg-dim)] mt-0.5">
              {t('plugin.dropActiveDesc')}
            </p>
          </div>
        </div>
      )}

      {/* Processing Loader Overlay */}
      {isProcessing && (
        <div className="absolute inset-0 z-30 pointer-events-none rounded-2xl bg-[var(--panel)]/80 backdrop-blur-xs flex items-center justify-center gap-2.5 p-4 animate-fadeIn">
          <Loader2 size={20} className="animate-spin text-[var(--accent)]" />
          <span className="text-xs font-medium text-[var(--fg-heading)]">
            {t('plugin.installing')}
          </span>
        </div>
      )}

      {/* Hidden File Picker Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".dll,.js,.json"
        onChange={handleSelectFiles}
        className="hidden"
      />
      <input
        ref={jsonImportRef}
        type="file"
        accept=".json"
        onChange={handleImportJsonFile}
        className="hidden"
      />
    </div>
  );
};

export const PluginDropzoneCard = PluginHeaderDropzone;
