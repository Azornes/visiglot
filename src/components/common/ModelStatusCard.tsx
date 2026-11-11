import React from 'react';
import { Download, FolderOpen, RefreshCw } from 'lucide-react';
import type { ModelStatus, ModelDownloadProgress } from '../../types';
import { useTranslation } from '../../i18n';
import { EngineStatusBanner } from './ActiveEngineConfigCard';

interface ModelStatusCardProps {
  engine: string;
  modelId: string;
  title: string;
  description?: string;
  status?: ModelStatus | null;
  isDownloading?: boolean;
  progress?: ModelDownloadProgress | null;
  canDownload?: boolean;
  isBinaryTool?: boolean;
  downloadLabel?: string;
  variantControl?: React.ReactNode;
  showOpenFolderAction?: boolean;
  onDownload?: () => void;
  onOpenFolder?: () => void;
  flat?: boolean;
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
  isBinaryTool = false,
  downloadLabel,
  variantControl,
  showOpenFolderAction = false,
  onDownload,
  onOpenFolder,
  flat = true,
}) => {
  const { t } = useTranslation();
  const isInstalled = status?.installed ?? false;
  const sizeMb = ((status?.total_size_bytes || 0) / (1024 * 1024)).toFixed(1);

  if (isDownloading) {
    return (
      <div className={flat ? 'px-4 py-3.5 space-y-3' : 'space-y-3'}>
        <div>
          <div className="text-[13px] font-bold text-[var(--fg-heading)] leading-snug">{title}</div>
          {description && (
            <p className="text-[11.5px] text-[var(--fg-dim)] mt-0.5 leading-relaxed">
              {description}
            </p>
          )}
        </div>

        <div className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/[0.06] p-3.5 text-xs space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <RefreshCw size={14} className="animate-spin text-[var(--accent)] shrink-0" />
              <span className="font-medium text-[var(--fg-heading)] truncate">
                {progress?.file_name || `${title}...`}
              </span>
            </div>
            <span className="font-mono text-xs text-[var(--fg-heading)] font-medium shrink-0">
              {progress ? `${progress.percent.toFixed(1)}%` : '0%'}
            </span>
          </div>
          <div className="w-full h-2 bg-[var(--panel)] rounded-full overflow-hidden border border-[var(--border)]">
            <div
              className="h-full bg-[var(--accent)] transition-all duration-200"
              style={{ width: `${progress ? Math.min(100, Math.max(0, progress.percent)) : 0}%` }}
            />
          </div>
          {progress && progress.total_bytes > 0 && (
            <div className="flex items-center justify-end text-[11px] font-mono text-[var(--fg-dim)]">
              <span>
                {(progress.downloaded_bytes / (1024 * 1024)).toFixed(1)} MB /{' '}
                {(progress.total_bytes / (1024 * 1024)).toFixed(1)} MB
              </span>
            </div>
          )}
        </div>
      </div>
    );
  }

  const statusText = isInstalled
    ? String(
        isBinaryTool
          ? t('settings.toolInstalledReady', { size: sizeMb })
          : t('settings.modelInstalledReady', { size: sizeMb })
      )
    : isBinaryTool
    ? String(t('settings.toolDownloadRequired'))
    : variantControl
    ? String(t('settings.modelDownloadRequiredWithVariant'))
    : String(t('settings.modelDownloadRequiredNoVariant'));

  const hasActions = Boolean(
    variantControl || (canDownload && onDownload) || (showOpenFolderAction && onOpenFolder)
  );

  return (
    <EngineStatusBanner
      flat={flat}
      summary={{
        sectionTitle: title,
        sectionDescription: description,
        title: statusText,
        description: status?.destination_dir || undefined,
        tone: isInstalled ? 'ready' : 'warning',
        actions: hasActions ? (
          <>
            {variantControl}
            {canDownload && onDownload && (
              <button
                type="button"
                onClick={onDownload}
                className={
                  isInstalled
                    ? 'btn-secondary !py-2 !px-3.5 text-xs inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer font-medium'
                    : 'px-4 py-2 rounded-md text-xs font-medium bg-[var(--accent)] hover:brightness-110 text-white shadow-2xs inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-all'
                }
                title={isInstalled ? String(t('settings.downloadAgain')) : String(t('settings.downloadModel'))}
              >
                <Download size={14} />
                <span>
                  {downloadLabel ||
                    (isInstalled ? t('settings.downloadAgain') : t('settings.downloadModel'))}
                </span>
              </button>
            )}
            {showOpenFolderAction && onOpenFolder && (
              <button
                type="button"
                onClick={onOpenFolder}
                className="btn-secondary !py-2 !px-3.5 text-xs inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer font-medium"
                title={String(t('settings.openFolderShort') || t('settings.openModelsFolder'))}
              >
                <FolderOpen size={13} className="text-[var(--accent)]" />
                <span>{t('settings.openFolderShort') || t('settings.openModelsFolder')}</span>
              </button>
            )}
          </>
        ) : undefined,
      }}
    />
  );
};
