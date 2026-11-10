import React from 'react';
import { CheckCircle2, Download, FolderOpen, RefreshCw, AlertCircle } from 'lucide-react';
import type { ModelStatus, ModelDownloadProgress } from '../../types';
import { useTranslation } from '../../i18n';

interface ModelStatusCardProps {
  engine: string;
  modelId: string;
  title: string;
  description?: string;
  status?: ModelStatus | null;
  isDownloading?: boolean;
  progress?: ModelDownloadProgress | null;
  canDownload?: boolean;
  downloadLabel?: string;
  onDownload?: () => void;
  onOpenFolder?: () => void;
  modelsDir?: string;
  onModelsDirChange?: (val: string) => void;
  dirLabel?: string;
  dirPlaceholder?: string;
}

export const ModelStatusCard: React.FC<ModelStatusCardProps> = ({
  engine: _engine,
  modelId: _modelId,
  title,
  description,
  status,
  isDownloading,
  progress,
  canDownload = true,
  downloadLabel,
  onDownload,
  onOpenFolder,
  modelsDir,
  onModelsDirChange,
  dirLabel,
  dirPlaceholder,
}) => {
  const { t } = useTranslation();
  const isInstalled = status?.installed ?? false;
  const sizeMb = ((status?.total_size_bytes || 0) / (1024 * 1024)).toFixed(1);

  if (isDownloading) {
    return (
      <div className="p-4 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] text-xs space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <RefreshCw size={14} className="animate-spin text-[var(--accent)]" />
            <span className="font-medium text-[var(--fg-heading)]">
              {title}...
            </span>
          </div>
          <span className="font-mono text-xs text-[var(--fg-dim)]">
            {progress ? `${progress.percent.toFixed(1)}%` : '0%'}
          </span>
        </div>
        <div className="w-full h-2 bg-[var(--panel)] rounded-full overflow-hidden border border-[var(--border)]">
          <div
            className="h-full bg-[var(--accent)] transition-all duration-200"
            style={{ width: `${progress ? Math.min(100, Math.max(0, progress.percent)) : 0}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-[11px] text-[var(--fg-dim)]">
          <span className="truncate max-w-[280px]">{progress?.file_name || '...'}</span>
          {progress && progress.total_bytes > 0 && (
            <span>
              {(progress.downloaded_bytes / (1024 * 1024)).toFixed(1)} MB / {(progress.total_bytes / (1024 * 1024)).toFixed(1)} MB
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`p-4 rounded-lg border transition-colors space-y-3 ${
        isInstalled
          ? 'border-emerald-500/30 bg-emerald-500/5'
          : 'border-[var(--border)] bg-[var(--control-bg)]'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <div
          className={`p-1.5 rounded shrink-0 mt-0.5 ${
            isInstalled
              ? 'bg-emerald-500/15 text-emerald-400'
              : 'bg-amber-500/15 text-amber-400'
          }`}
        >
          {isInstalled ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
        </div>
        <div className="space-y-1 flex-1 min-w-0">
          <div className="font-semibold flex items-center gap-2 flex-wrap">
            <span className="text-[var(--fg-heading)] text-xs">{title}</span>
            {isInstalled ? (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-medium">
                {t('settings.modelInstalled')} ({sizeMb} MB)
              </span>
            ) : (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30 font-medium">
                {t('settings.modelMissing')}
              </span>
            )}
          </div>
          {description && (
            <p className="text-[11.5px] text-[var(--fg-dim)] leading-relaxed">
              {description}
            </p>
          )}
          {status?.destination_dir && (
            <p className="text-[10.5px] font-mono text-[var(--fg-dim)] opacity-80 truncate" title={status.destination_dir}>
              {status.destination_dir}
            </p>
          )}
        </div>
      </div>

      {/* Opcjonalne pole własnej ścieżki */}
      {onModelsDirChange !== undefined && (
        <div className="pt-2 border-t border-[var(--border)]/30 space-y-1">
          <label className="text-[11px] font-medium text-[var(--fg-heading)] block">
            {dirLabel || t('settings.globalModelsDir')}
          </label>
          <input
            type="text"
            value={modelsDir || ''}
            onChange={(e) => onModelsDirChange(e.target.value)}
            placeholder={dirPlaceholder || 'models/'}
            className="form-input text-xs w-full font-mono bg-[var(--panel)] border-[var(--border)]"
          />
        </div>
      )}

      {/* Pasek akcji */}
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]/30">
        {canDownload && onDownload && (
          <button
            type="button"
            onClick={onDownload}
            className={`!py-1.5 !px-3 text-xs flex items-center gap-1.5 rounded font-medium transition-colors ${
              isInstalled
                ? 'btn-secondary text-[var(--fg)]'
                : 'bg-[var(--accent)] hover:brightness-110 text-white shadow-2xs'
            }`}
            title={isInstalled ? t('settings.downloadAgain') : t('settings.downloadModel')}
          >
            <Download size={13} />
            <span>{downloadLabel || (isInstalled ? t('settings.downloadAgain') : t('settings.downloadModel'))}</span>
          </button>
        )}
        {onOpenFolder && (
          <button
            type="button"
            onClick={onOpenFolder}
            className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5"
            title={t('settings.openModelsFolder')}
          >
            <FolderOpen size={13} />
            <span>{t('settings.openModelsFolder')}</span>
          </button>
        )}
      </div>
    </div>
  );
};

