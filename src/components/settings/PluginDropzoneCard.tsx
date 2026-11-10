import React, { useState, useRef } from 'react';
import {
  UploadCloud,
  FileCode,
  Download,
  Upload,
  CheckCircle2,
  AlertCircle,
  Loader2,
  PackagePlus,
  Globe,
} from 'lucide-react';
import type { AppSettings } from '../../types';
import { useTranslation } from '../../i18n';
import { api } from '../../api/tauri';
import { soundEffects } from '../../utils/soundEffects';
import { logger } from '../../services/logger';
import { exportPluginConfigs, parsePluginConfigsBackup } from '../../utils/pluginSchemas';

interface PluginDropzoneCardProps {
  settings: AppSettings;
  onUpdateSettings: (updated: AppSettings) => void;
  onPluginsInstalled: () => void;
}

export const PluginDropzoneCard: React.FC<PluginDropzoneCardProps> = ({
  settings,
  onUpdateSettings,
  onPluginsInstalled,
}) => {
  const { t } = useTranslation();
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [isInstallingUrl, setIsInstallingUrl] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const jsonImportRef = useRef<HTMLInputElement>(null);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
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
          // Check if local file path is available in Tauri environment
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
    <div className="settings-card !p-0 overflow-hidden border border-[var(--border)] bg-[var(--card-bg)] rounded-xl shadow-xs transition-colors duration-150">
      <div className="p-4 sm:p-5 flex flex-col gap-4">
        {/* Header with Title and Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] flex items-center justify-center text-[var(--accent)] shrink-0">
              <PackagePlus size={18} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--fg-heading)] leading-tight">
                {t('plugin.dropzoneTitle')}
              </h3>
              <p className="text-xs text-[var(--fg-dim)] mt-0.5">
                {t('plugin.dropzoneSubtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setShowUrlInput((prev) => !prev)}
              className={`btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 transition-colors ${
                showUrlInput ? '!border-[var(--accent)] !text-[var(--accent)]' : ''
              }`}
              title={t('plugin.installFromUrl')}
            >
              <Globe size={13} />
              <span>{t('plugin.installFromUrl')}</span>
            </button>

            <button
              type="button"
              onClick={handleExportConfigs}
              className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5"
              title={t('plugin.exportConfigs')}
            >
              <Download size={13} />
              <span>{t('plugin.exportConfigs')}</span>
            </button>

            <button
              type="button"
              onClick={() => jsonImportRef.current?.click()}
              className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5"
              title={t('plugin.importConfigs')}
            >
              <Upload size={13} />
              <span>{t('plugin.importConfigs')}</span>
            </button>
          </div>
        </div>

        {/* URL Install Input Bar (Collapsible) */}
        {showUrlInput && (
          <form
            onSubmit={handleInstallFromUrl}
            className="flex items-center gap-2 p-3 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] animate-fadeIn"
          >
            <Globe size={15} className="text-[var(--accent)] shrink-0" />
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder={t('plugin.installUrlPlaceholder') || 'https://raw.githubusercontent.com/.../plugin.js'}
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
          </form>
        )}

        {/* Dropzone Area */}
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`relative border-2 border-dashed rounded-xl p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-all duration-200 ${
            isDraggingOver
              ? 'border-[var(--accent)] bg-[var(--control-bg)] scale-[0.99] shadow-inner'
              : 'border-[var(--border)] hover:border-[var(--border-strong)] bg-[var(--panel)]/50 hover:bg-[var(--panel)]'
          }`}
        >
          {isProcessing ? (
            <div className="flex flex-col items-center gap-2 py-2">
              <Loader2 size={28} className="animate-spin text-[var(--accent)]" />
              <span className="text-xs font-medium text-[var(--fg)]">
                {t('plugin.installing')}
              </span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <div
                className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                  isDraggingOver
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'bg-[var(--control-bg)] text-[var(--fg-dim)]'
                }`}
              >
                {isDraggingOver ? <UploadCloud size={24} /> : <FileCode size={24} />}
              </div>
              <div>
                <p className="text-xs font-medium text-[var(--fg)]">
                  {isDraggingOver ? t('plugin.dropzoneActive') : t('plugin.dropzoneSubtitle')}
                </p>
                <p className="text-[11px] text-[var(--fg-dim)] mt-0.5">
                  {t('plugin.dropzoneBrowse')}
                </p>
              </div>
            </div>
          )}

          {/* Hidden inputs */}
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

        {/* Status Alert Notification */}
        {statusMessage && (
          <div
            className={`flex items-start gap-2.5 p-3 rounded-lg text-xs border animate-fadeIn ${
              statusMessage.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
            }`}
          >
            {statusMessage.type === 'success' ? (
              <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-emerald-400" />
            ) : (
              <AlertCircle size={15} className="shrink-0 mt-0.5 text-rose-400" />
            )}
            <span className="leading-relaxed break-all">{statusMessage.text}</span>
          </div>
        )}
      </div>
    </div>
  );
};
