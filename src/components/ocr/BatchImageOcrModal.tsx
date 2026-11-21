import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  FileJson,
  FileText,
  Image as ImageIcon,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { Modal } from '../../shared-ui';
import { useTranslation } from '../../i18n';
import { api } from '../../api/tauri';
import { logger } from '../../services/logger';
import { solveBlockLayout } from '../../layoutSolver';
import { downloadTextFile } from '../../utils/download';
import { applyGlossaryPostProcess } from '../../utils/glossary';
import {
  buildComicArchiveFilename,
  createZipArchive,
  dataUrlToUint8Array,
  downloadBinaryArchive,
} from '../../utils/zipArchive';
import type { AppSettings, DetectedLine } from '../../types';
import {
  createBatchImageItem,
  enqueueBatchImages,
  formatBatchResultsAsJson,
  formatBatchResultsAsTxt,
  getBatchQueueSummary,
  removeBatchItem,
  retryFailedBatchItems,
  updateBatchItem,
  type BatchImageItem,
} from '../../utils/batchOcrQueue';

export interface BatchImageOcrModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  ocrEngine: string;
  initialFiles?: File[];
  onConsumeInitialFiles?: () => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

function readFileAsDataUrl(file: File): Promise<{ dataUrl: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => resolve({ dataUrl, width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => resolve({ dataUrl, width: 0, height: 0 });
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

async function renderInpaintedCanvasDataUrl(
  sourceDataUrl: string,
  translatedText: string,
  lines?: DetectedLine[],
  preferEditedText = false
): Promise<string | undefined> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return undefined;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 800;
        canvas.height = img.naturalHeight || 600;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(undefined);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const transLines = translatedText
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);

        if (lines && lines.length > 0) {
          lines.forEach((line, idx) => {
            const lineTrans = preferEditedText
              ? transLines[idx] || (lines.length === 1 ? translatedText : line.translated_text || line.text)
              : line.translated_text || transLines[idx] || (lines.length === 1 ? translatedText : line.text);
            if (!lineTrans.trim()) return;
            const pad = 4;
            const rx = Math.max(0, line.x - pad);
            const ry = Math.max(0, line.y - pad);
            const rw = Math.min(canvas.width - rx, Math.max(24, line.width + pad * 2));
            const rh = Math.min(canvas.height - ry, Math.max(18, line.height + pad * 2));

            ctx.fillStyle = line.bg_color || 'rgba(18, 22, 30, 0.92)';
            ctx.fillRect(rx, ry, rw, rh);

            const solved = solveBlockLayout({ ...line, translated_text: lineTrans }, 0);
            ctx.fillStyle = line.text_color || '#ffffff';
            ctx.font = `${solved.fontWeight ?? 600} ${Math.max(11, Math.round(solved.fontSizePx))}px "Roboto Condensed", sans-serif`;
            ctx.textBaseline = 'middle';
            const lineHeight = Math.max(13, Math.round(solved.lineHeightPx));
            const startY = ry + rh / 2 - ((solved.lines.length - 1) * lineHeight) / 2;
            solved.lines.forEach((lStr, lIdx) => {
              ctx.fillText(lStr, rx + 4, startY + lIdx * lineHeight, Math.max(20, rw - 8));
            });
          });
        } else if (translatedText.trim()) {
          // Fallback subtitle banner at bottom when structured line boxes are unavailable
          const bannerH = Math.min(Math.max(54, Math.round(canvas.height * 0.16)), 140);
          ctx.fillStyle = 'rgba(14, 18, 24, 0.88)';
          ctx.fillRect(0, canvas.height - bannerH, canvas.width, bannerH);
          ctx.fillStyle = '#ffffff';
          const fontSize = Math.max(14, Math.min(24, Math.round(bannerH * 0.34)));
          ctx.font = `600 ${fontSize}px "Roboto Condensed", sans-serif`;
          ctx.textBaseline = 'middle';
          const snippet = translatedText.replace(/\s+/g, ' ').trim();
          ctx.fillText(snippet, 16, canvas.height - bannerH / 2, canvas.width - 32);
        }

        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(undefined);
      }
    };
    img.onerror = () => resolve(undefined);
    img.src = sourceDataUrl;
  });
}

function downloadDataUrl(dataUrl: string, filename: string) {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export const BatchImageOcrModal: React.FC<BatchImageOcrModalProps> = ({
  isOpen,
  onClose,
  settings,
  ocrEngine,
  initialFiles,
  onConsumeInitialFiles,
  onShowToast,
}) => {
  const { t } = useTranslation();
  const [items, setItems] = useState<BatchImageItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<'after' | 'before'>('after');
  const [isRunning, setIsRunning] = useState(false);
  const [isRerendering, setIsRerendering] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const abortRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const summary = getBatchQueueSummary(items);
  const selectedItem = items.find((i) => i.id === selectedId) || items[0] || null;

  const handleAddFiles = useCallback(async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    const loaded: BatchImageItem[] = [];
    for (const file of files) {
      try {
        const { dataUrl, width, height } = await readFileAsDataUrl(file);
        loaded.push(
          createBatchImageItem({
            fileName: file.name,
            mimeType: file.type || 'image/png',
            sourceDataUrl: dataUrl,
            width,
            height,
          })
        );
      } catch (err) {
        logger.error('BatchOCR', `Failed to load ${file.name}`, err);
      }
    }
    if (loaded.length > 0) {
      setItems((prev) => enqueueBatchImages(prev, loaded));
      setSelectedId((prev) => prev || loaded[0].id);
    }
  }, []);

  const lastConsumedFilesRef = useRef<File[] | undefined>(undefined);

  useEffect(() => {
    if (!isOpen || !initialFiles || initialFiles.length === 0) return;
    if (lastConsumedFilesRef.current === initialFiles) return;
    lastConsumedFilesRef.current = initialFiles;

    const filesToLoad = initialFiles.filter((f) => f.type.startsWith('image/'));
    if (filesToLoad.length === 0) {
      onConsumeInitialFiles?.();
      return;
    }

    void (async () => {
      const loaded: BatchImageItem[] = [];
      for (const file of filesToLoad) {
        try {
          const { dataUrl, width, height } = await readFileAsDataUrl(file);
          loaded.push(
            createBatchImageItem({
              fileName: file.name,
              mimeType: file.type || 'image/png',
              sourceDataUrl: dataUrl,
              width,
              height,
            })
          );
        } catch (err) {
          logger.error('BatchOCR', `Failed to load ${file.name}`, err);
        }
      }
      if (loaded.length > 0) {
        setItems((prev) => enqueueBatchImages(prev, loaded));
        setSelectedId((prev) => prev || loaded[0].id);
      }
      onConsumeInitialFiles?.();
    })();
  }, [isOpen, initialFiles, onConsumeInitialFiles]);

  const handleStartBatch = async () => {
    if (isRunning || items.length === 0) return;
    setIsRunning(true);
    abortRef.current = false;

    const queueSnapshot = items.filter((i) => i.status === 'queued' || i.status === 'error');
    for (const item of queueSnapshot) {
      if (abortRef.current) break;
      const t0 = performance.now();
      setSelectedId(item.id);
      setItems((prev) => updateBatchItem(prev, item.id, { status: 'ocr', error: undefined }));

      try {
        const base64Payload = item.sourceDataUrl.includes(',')
          ? item.sourceDataUrl.split(',')[1]
          : item.sourceDataUrl;

        const ocrRes = await api.ocrImageStructured(
          base64Payload,
          settings.translation.source_language,
          ocrEngine
        );
        if (abortRef.current) break;

        const recognized = (ocrRes.recognized_text || '').trim();
        setItems((prev) =>
          updateBatchItem(prev, item.id, {
            status: 'translating',
            recognizedText: recognized,
            lines: ocrRes.lines,
            colorProfile: ocrRes.color_profile,
          })
        );

        let translated = '';
        if (recognized && settings.translation.active_provider !== 'Disabled') {
          const rawTranslated = await api.translateText(
            recognized,
            settings.translation.source_language,
            settings.translation.target_language,
            settings.translation.active_provider
          );
          translated = settings.translation.glossary_enabled
            ? applyGlossaryPostProcess(rawTranslated, settings.translation.glossary_entries || [], {
                sourceLang: settings.translation.source_language,
                targetLang: settings.translation.target_language,
              }).text
            : rawTranslated;
        } else {
          translated = recognized;
        }
        if (abortRef.current) break;

        setItems((prev) =>
          updateBatchItem(prev, item.id, {
            status: 'rendering',
            translatedText: translated,
          })
        );

        const renderedDataUrl = await renderInpaintedCanvasDataUrl(
          item.sourceDataUrl,
          translated,
          ocrRes.lines
        );

        setItems((prev) =>
          updateBatchItem(prev, item.id, {
            status: 'done',
            translatedText: translated,
            renderedDataUrl,
            durationMs: Math.round(performance.now() - t0),
          })
        );
      } catch (err) {
        logger.error('BatchOCR', `Failed processing ${item.fileName}`, err);
        setItems((prev) =>
          updateBatchItem(prev, item.id, {
            status: 'error',
            error: String(err),
            durationMs: Math.round(performance.now() - t0),
          })
        );
      }
    }

    setIsRunning(false);
  };

  const handleStopBatch = () => {
    abortRef.current = true;
    setIsRunning(false);
  };

  const handleRetryFailed = () => {
    setItems((prev) => retryFailedBatchItems(prev));
  };

  const handleExportTxt = () => {
    downloadTextFile(
      formatBatchResultsAsTxt(items),
      `visiglot-batch-ocr-${new Date().toISOString().slice(0, 10)}.txt`,
      'text/plain'
    );
  };

  const handleExportJson = () => {
    downloadTextFile(
      formatBatchResultsAsJson(items),
      `visiglot-batch-ocr-${new Date().toISOString().slice(0, 10)}.json`,
      'application/json'
    );
  };

  const handleExportArchive = (format: 'cbz' | 'zip') => {
    const exportable = items.filter((item) => Boolean(item.renderedDataUrl || item.sourceDataUrl));
    if (exportable.length === 0) return;

    const entries = exportable.map((item, idx) => {
      const dataUrl = item.renderedDataUrl || item.sourceDataUrl;
      const mimeMatch = /^data:image\/([a-z0-9+.-]+);/i.exec(dataUrl);
      const rawExt = mimeMatch ? mimeMatch[1].replace('jpeg', 'jpg') : 'png';
      return {
        name: buildComicArchiveFilename(idx, item.fileName, rawExt),
        data: dataUrlToUint8Array(dataUrl),
      };
    });

    const archiveBytes = createZipArchive(entries);
    const stamp = new Date().toISOString().slice(0, 10);
    const mimeType = format === 'cbz' ? 'application/vnd.comicbook+zip' : 'application/zip';
    downloadBinaryArchive(archiveBytes, `visiglot-comic-${stamp}.${format}`, mimeType);
    onShowToast?.(
      t('ocr.batchArchiveExported', { count: entries.length, format: format.toUpperCase() }),
      'success'
    );
  };

  const handleEditSelectedTranslation = (nextText: string) => {
    if (!selectedItem) return;
    setItems((prev) => updateBatchItem(prev, selectedItem.id, { translatedText: nextText }));
  };

  const handleRerenderSelected = async () => {
    if (!selectedItem || isRerendering) return;
    setIsRerendering(true);
    try {
      const nextRendered = await renderInpaintedCanvasDataUrl(
        selectedItem.sourceDataUrl,
        selectedItem.translatedText || '',
        selectedItem.lines,
        true
      );
      if (nextRendered) {
        setItems((prev) =>
          updateBatchItem(prev, selectedItem.id, {
            renderedDataUrl: nextRendered,
            status: selectedItem.status === 'queued' ? 'done' : selectedItem.status,
          })
        );
        setPreviewMode('after');
      }
    } catch (err) {
      logger.error('BatchOCR', `Failed to re-render ${selectedItem.fileName}`, err);
    } finally {
      setIsRerendering(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('ocr.batchModalTitle')}
      subtitle={t('ocr.batchModalSubtitle')}
      icon={<Layers size={16} className="text-[var(--accent)]" />}
      maxWidth="1040px"
    >
      <div data-testid="batch-ocr-modal" className="flex flex-col gap-3 min-h-[460px] max-h-[74vh]">
        {/* Top Action Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border)]">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isRunning}
              className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Upload size={13} />
              <span>{t('ocr.batchAddImagesBtn')}</span>
            </button>
            <input
              ref={fileInputRef}
              data-testid="batch-ocr-file-input"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void handleAddFiles(e.target.files);
                e.target.value = '';
              }}
            />

            {!isRunning ? (
              <button
                type="button"
                data-testid="batch-ocr-start-btn"
                onClick={() => void handleStartBatch()}
                disabled={items.length === 0 || (summary.queued === 0 && summary.error === 0)}
                className="btn-primary !py-1.5 !px-3 text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Play size={13} />
                <span>{t('ocr.batchStartBtn')}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStopBatch}
                className="px-3 py-1.5 rounded-md text-xs font-medium bg-rose-600 hover:bg-rose-500 text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Square size={12} />
                <span>{t('ocr.batchStopBtn')}</span>
              </button>
            )}

            {summary.error > 0 && !isRunning && (
              <button
                type="button"
                onClick={handleRetryFailed}
                className="btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw size={12} />
                <span>{t('ocr.batchRetryFailedBtn', { count: summary.error })}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="batch-download-cbz-btn"
              onClick={() => handleExportArchive('cbz')}
              disabled={items.length === 0 || isRunning}
              className="btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1 cursor-pointer disabled:opacity-40"
              title={t('ocr.batchExportCbzTooltip')}
            >
              <Archive size={12} className="text-[var(--accent)]" />
              <span>CBZ</span>
            </button>
            <button
              type="button"
              data-testid="batch-download-zip-btn"
              onClick={() => handleExportArchive('zip')}
              disabled={items.length === 0 || isRunning}
              className="btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1 cursor-pointer disabled:opacity-40"
              title={t('ocr.batchExportZipTooltip')}
            >
              <Archive size={12} />
              <span>ZIP</span>
            </button>
            <button
              type="button"
              data-testid="batch-ocr-export-txt-btn"
              onClick={handleExportTxt}
              disabled={items.length === 0}
              className="btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1 cursor-pointer disabled:opacity-40"
            >
              <FileText size={12} />
              <span>TXT</span>
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              disabled={items.length === 0}
              className="btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1 cursor-pointer disabled:opacity-40"
            >
              <FileJson size={12} />
              <span>JSON</span>
            </button>
            {items.length > 0 && !isRunning && (
              <button
                type="button"
                onClick={() => {
                  setItems([]);
                  setSelectedId(null);
                }}
                className="px-2.5 py-1.5 rounded-md text-xs border border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-rose-400 cursor-pointer flex items-center gap-1"
              >
                <Trash2 size={12} />
                <span>{t('common.clear')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Progress Bar */}
        {items.length > 0 && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-[var(--fg-dim)]">
              <span>
                {t('ocr.batchProgressSummary', {
                  done: summary.done,
                  total: summary.total,
                  errors: summary.error,
                })}
              </span>
              <span className="font-mono font-semibold text-[var(--accent)]">
                {summary.progressPct}%
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-[var(--control-bg)] overflow-hidden">
              <div
                className="h-full bg-[var(--accent)] transition-all duration-300"
                style={{ width: `${summary.progressPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Main Split Workspace */}
        {items.length === 0 ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOver(false);
              if (e.dataTransfer.files) void handleAddFiles(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`flex-1 min-h-[300px] border-2 border-dashed rounded-xl flex flex-col items-center justify-center gap-3 p-6 text-center cursor-pointer transition-colors ${
              isDragOver
                ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent)]/60'
            }`}
          >
            <ImageIcon size={36} className="text-[var(--accent)] opacity-75" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[var(--fg-heading)]">
                {t('ocr.batchDropzoneTitle')}
              </p>
              <p className="text-xs text-[var(--fg-dim)] max-w-md">
                {t('ocr.batchDropzoneDesc')}
              </p>
            </div>
          </div>
        ) : (
          <div className="flex-1 grid grid-cols-1 md:grid-cols-12 gap-3 min-h-0 overflow-hidden">
            {/* Left Queue List */}
            <div className="md:col-span-4 border border-[var(--border)] rounded-lg bg-[var(--bg)] overflow-y-auto p-2 space-y-1.5 max-h-[420px]">
              {items.map((item, idx) => {
                const isSelected = selectedItem?.id === item.id;
                return (
                  <div
                    key={item.id}
                    onClick={() => setSelectedId(item.id)}
                    className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                        : 'border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--panel-hover)]'
                    }`}
                  >
                    <img
                      src={item.renderedDataUrl || item.sourceDataUrl}
                      alt={item.fileName}
                      className="w-10 h-10 object-cover rounded border border-[var(--border)] shrink-0 bg-black/20"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-[var(--fg-heading)] truncate">
                        {idx + 1}. {item.fileName}
                      </div>
                      <div className="text-[10px] text-[var(--fg-dim)] flex items-center gap-1.5 mt-0.5">
                        {item.status === 'done' && (
                          <span className="text-emerald-400 inline-flex items-center gap-0.5">
                            <CheckCircle2 size={11} /> {t('ocr.batchStatusDone')}
                          </span>
                        )}
                        {item.status === 'error' && (
                          <span className="text-rose-400 inline-flex items-center gap-0.5">
                            <XCircle size={11} /> {t('ocr.batchStatusError')}
                          </span>
                        )}
                        {item.status === 'queued' && <span>{t('ocr.batchStatusQueued')}</span>}
                        {(item.status === 'ocr' ||
                          item.status === 'translating' ||
                          item.status === 'rendering') && (
                          <span className="text-[var(--accent)] inline-flex items-center gap-1">
                            <Loader2 size={11} className="animate-spin" /> {item.status}
                          </span>
                        )}
                        {item.durationMs !== undefined && (
                          <span className="font-mono opacity-70">{item.durationMs}ms</span>
                        )}
                      </div>
                    </div>
                    {!isRunning && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setItems((prev) => removeBatchItem(prev, item.id));
                        }}
                        className="p-1 rounded text-[var(--fg-dim)] hover:text-rose-400 cursor-pointer"
                        title={t('common.delete')}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Right Before/After Preview & Text Pane */}
            <div className="md:col-span-8 border border-[var(--border)] rounded-lg bg-[var(--bg)] p-3 flex flex-col gap-2.5 min-h-0 overflow-y-auto max-h-[420px]">
              {selectedItem && (
                <>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPreviewMode('before')}
                        className={`px-2.5 py-1 rounded text-xs font-medium border cursor-pointer ${
                          previewMode === 'before'
                            ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                            : 'bg-[var(--control-bg)] text-[var(--fg-dim)] border-[var(--border)]'
                        }`}
                      >
                        {t('ocr.batchPreviewBefore')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewMode('after')}
                        className={`px-2.5 py-1 rounded text-xs font-medium border cursor-pointer ${
                          previewMode === 'after'
                            ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                            : 'bg-[var(--control-bg)] text-[var(--fg-dim)] border-[var(--border)]'
                        }`}
                      >
                        {t('ocr.batchPreviewAfter')}
                      </button>
                    </div>

                    {selectedItem.renderedDataUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          downloadDataUrl(
                            selectedItem.renderedDataUrl!,
                            `translated-${selectedItem.fileName.replace(/\.[^.]+$/, '')}.png`
                          )
                        }
                        className="btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download size={12} />
                        <span>{t('ocr.batchDownloadPngBtn')}</span>
                      </button>
                    )}
                  </div>

                  <div className="rounded-lg border border-[var(--border)] bg-black/25 flex items-center justify-center p-2 min-h-[190px] max-h-[240px] overflow-hidden">
                    <img
                      src={
                        previewMode === 'after' && selectedItem.renderedDataUrl
                          ? selectedItem.renderedDataUrl
                          : selectedItem.sourceDataUrl
                      }
                      alt={selectedItem.fileName}
                      className="max-h-[220px] max-w-full object-contain rounded"
                    />
                  </div>

                  {selectedItem.error && (
                    <div className="p-2 rounded bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                      {selectedItem.error}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div className="p-2 rounded border border-[var(--border)] bg-[var(--panel)]">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--fg-dim)] font-semibold mb-1">
                        OCR
                      </div>
                      <div className="whitespace-pre-wrap break-words text-[var(--fg)] max-h-24 overflow-y-auto">
                        {selectedItem.recognizedText || '—'}
                      </div>
                    </div>
                    <div className="p-2 rounded border border-[var(--border)] bg-[var(--panel)] flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] uppercase tracking-wider text-[var(--accent)] font-semibold">
                          {t('quickPopup.translationLabel')}
                        </span>
                        <button
                          type="button"
                          data-testid="batch-rerender-btn"
                          onClick={() => void handleRerenderSelected()}
                          disabled={isRunning || isRerendering || !selectedItem.translatedText.trim()}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--control-bg)] border border-[var(--border)] text-[var(--accent)] hover:border-[var(--accent)] transition-colors cursor-pointer disabled:opacity-40"
                          title={t('ocr.batchRerenderTooltip')}
                        >
                          <RefreshCw size={10} className={isRerendering ? 'animate-spin' : ''} />
                          <span>{t('ocr.batchRerenderBtn')}</span>
                        </button>
                      </div>
                      <textarea
                        data-testid="batch-edit-translation-textarea"
                        value={selectedItem.translatedText}
                        onChange={(e) => handleEditSelectedTranslation(e.target.value)}
                        placeholder={t('ocr.batchEditTranslationPlaceholder')}
                        rows={3}
                        className="w-full min-h-[64px] max-h-28 resize-y rounded bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none px-2 py-1 text-xs text-[var(--fg-heading)] leading-relaxed"
                      />
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
