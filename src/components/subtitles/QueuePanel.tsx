import { useState } from 'react';
import { Play, Square, Trash2, ListPlus, CheckCircle2, Clock, AlertCircle, Loader2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { markDropEventHandled, usePathDropTarget } from '../../shared-ui';
import type { QueueItem } from '../../types';
import { isSupportedSubtitleOrVideoPath, isDragEventWithFiles } from '../../services/subtitleOperations';

interface QueuePanelProps {
  queue: QueueItem[];
  isProcessing: boolean;
  onStartQueue: () => void;
  onStopQueue?: () => void;
  onRemoveItem: (id: string) => void;
  onClearQueue: () => void;
  onAddFiles: (paths: string[]) => void;
  onSelectItem?: (filePath: string) => void;
  onClose?: () => void;
}

export const QueuePanel = ({
  queue,
  isProcessing,
  onStartQueue,
  onStopQueue,
  onRemoveItem,
  onClearQueue,
  onAddFiles,
  onSelectItem,
  onClose,
}: QueuePanelProps) => {
  const { t } = useTranslation();
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const { dropRef, isDragOver: isNativeDragOver } = usePathDropTarget({
    priority: 20,
    onDropPaths: (paths) => {
      const supported = paths.filter((p) => isSupportedSubtitleOrVideoPath(p));
      if (supported.length > 0) {
        onAddFiles(supported);
      }
    },
  });

  const handleDragOver = (e: React.DragEvent) => {
    if (!isDragEventWithFiles(e.dataTransfer?.types, e.dataTransfer?.items)) return;
    e.preventDefault();
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!isDragEventWithFiles(e.dataTransfer?.types, e.dataTransfer?.items)) return;
    setIsDraggingOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!isDragEventWithFiles(e.dataTransfer?.types, e.dataTransfer?.items)) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const paths: string[] = [];
      for (let i = 0; i < e.dataTransfer.files.length; i++) {
        const file = e.dataTransfer.files[i];
        const p = (file as unknown as { path?: string }).path;
        if (p && isSupportedSubtitleOrVideoPath(p)) {
          paths.push(p);
        }
      }
      if (paths.length > 0) {
        markDropEventHandled(e.nativeEvent);
        onAddFiles(paths);
      }
    }
  };

  const isQueueDragActive = isDraggingOver || isNativeDragOver;

  return (
    <div
      ref={dropRef}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`bg-[var(--bg-card)] border-b transition ${
        isQueueDragActive ? 'border-[var(--accent)] shadow-lg ring-1 ring-[var(--accent)]/35' : 'border-[var(--border)]'
      }`}
      style={{ padding: '0', overflow: 'hidden' }}
    >
      <div className="settings-card-header">
        <div className="settings-card-title">
          <ListPlus size={17} color="var(--accent)" />
          <h3>{t('subtitles.queueTitle')}</h3>
          <span className="pill calm">{t('subtitles.queueFilesCount', { count: queue.length })}</span>
        </div>

        <div className="flex items-center gap-2">
          {isProcessing ? (
            <button
              type="button"
              onClick={onStopQueue}
              className="btn-danger"
              style={{ padding: '5px 12px', fontSize: '12px' }}
              title={t('subtitles.stopQueue')}
            >
              <Square size={13} fill="currentColor" />
              <span>{t('subtitles.stopQueue')}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartQueue}
              disabled={queue.length === 0}
              className="btn-primary"
              style={{ padding: '5px 12px', fontSize: '12px' }}
              title={t('subtitles.startQueue')}
            >
              <Play size={13} fill="currentColor" />
              <span>{t('subtitles.startQueue')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClearQueue}
            disabled={isProcessing || queue.length === 0}
            className="icon-btn icon-btn-danger"
            style={{ width: '28px', height: '28px' }}
            title={t('subtitles.clearQueue')}
            aria-label={t('subtitles.clearQueue')}
          >
            <Trash2 size={13} />
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="icon-btn icon-btn-sm"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      <div className="p-2.5 bg-transparent">
        {queue.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-3.5 text-center border-2 border-dashed border-[var(--border)] rounded-lg text-[var(--fg-dim)] text-xs gap-1">
            <span>{t('subtitles.queueDropHint')}</span>
            <span className="opacity-60 text-[11px]">{t('subtitles.queueDropSubhint')}</span>
          </div>
        ) : (
          <div className="space-y-2 max-h-48 overflow-y-auto pe-1">
            {queue.map((item) => (
              <div
                key={item.id}
                onClick={() => onSelectItem?.(item.filePath)}
                className={`flex items-center justify-between bg-[var(--bg)] border border-[var(--border)] rounded-lg p-2.5 text-xs hover:border-[var(--border-strong)] transition ${
                  onSelectItem ? 'cursor-pointer hover:bg-[var(--panel-hover)]' : ''
                }`}
                title={
                  onSelectItem
                    ? t('subtitles.openFileInEditor', {
                        fileName: item.fileName,
                        defaultValue: 'Open {{fileName}} in editor',
                      })
                    : undefined
                }
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1 me-3">
                  {item.status === 'completed' && <CheckCircle2 size={15} color="var(--c-new)" />}
                  {item.status === 'translating' && <Loader2 size={15} color="var(--accent)" className="animate-spin" />}
                  {item.status === 'pending' && <Clock size={15} color="var(--fg-dim)" />}
                  {item.status === 'error' && <AlertCircle size={15} color="var(--c-errored)" />}

                  <div className="truncate flex-1">
                    <div className="text-[var(--fg-heading)] font-medium truncate">{item.fileName}</div>
                    <div className="text-[10.5px] text-[var(--fg-dim)] truncate font-mono">{item.filePath}</div>
                    {item.error && (
                      <div className="text-[10px] text-[var(--c-errored)] truncate font-sans">{item.error}</div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {item.status === 'translating' && (
                    <span className="font-mono text-[var(--accent)] text-xs font-semibold tabular-nums">
                      {item.translatedLines}/{item.totalLines} ({item.progress}%)
                    </span>
                  )}
                  {item.status === 'completed' && (
                    <span className="settings-badge active">{t('subtitles.queueCompleted')}</span>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveItem(item.id);
                    }}
                    disabled={isProcessing && item.status === 'translating'}
                    className="icon-btn icon-btn-sm icon-btn-danger"
                    title={t('subtitles.removeFromQueue')}
                    aria-label={t('subtitles.removeFromQueue')}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
