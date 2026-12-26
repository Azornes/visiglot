import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { api } from '../../api/tauri';
import { logger } from '../../services/logger';
import { soundEffects } from '../../shared-ui';
import {
  extractFileNameFromPath,
  mergeSubtitleChunkTranslations,
  resolveSuggestedExportPath,
} from '../../services/subtitleOperations';
import type {
  AppSettings,
  QueueItem,
  SubtitleEntry,
  SubtitleProject,
} from '../../types';

export interface ManualInputSession {
  chunk: SubtitleEntry[];
  rawResponse: string;
  errorMessage: string;
  draftText?: string;
}

export interface UseSubtitleTranslationParams {
  settings: AppSettings;
  project: SubtitleProject | null;
  setProject: Dispatch<SetStateAction<SubtitleProject | null>>;
  selectedIndices: number[];
  isTranslating: boolean;
  setIsTranslating: Dispatch<SetStateAction<boolean>>;
  setActiveTranslatingIndices: Dispatch<SetStateAction<number[]>>;
  stopRequestedRef: MutableRefObject<boolean>;
  setStatusMessage: Dispatch<SetStateAction<string>>;
  setShowExportDialog: Dispatch<SetStateAction<boolean>>;
  showManualInput: ManualInputSession | null;
  setShowManualInput: Dispatch<SetStateAction<ManualInputSession | null>>;
  activeManualSessionRef: MutableRefObject<ManualInputSession | null>;
  openManualInput: (data: ManualInputSession) => void;
  setQueue: Dispatch<SetStateAction<QueueItem[]>>;
  queueRef: MutableRefObject<QueueItem[]>;
  setIsQueueProcessing: Dispatch<SetStateAction<boolean>>;
  stopQueueRequestedRef: MutableRefObject<boolean>;
  isQueueProcessingRef: MutableRefObject<boolean>;
  onGoBack?: () => void;
  onNavigateSubView?: (subView: 'table' | 'manual-input' | 'video-extract' | 'video-export') => void;
  t: { (key: string): string; (key: string, opts: Record<string, unknown>): string };
}

export function useSubtitleTranslation({
  settings,
  project,
  setProject,
  selectedIndices,
  isTranslating,
  setIsTranslating,
  setActiveTranslatingIndices,
  stopRequestedRef,
  setStatusMessage,
  setShowExportDialog,
  showManualInput,
  setShowManualInput,
  activeManualSessionRef,
  openManualInput,
  setQueue,
  queueRef,
  setIsQueueProcessing,
  stopQueueRequestedRef,
  isQueueProcessingRef,
  onGoBack,
  onNavigateSubView,
  t,
}: UseSubtitleTranslationParams) {
  const applyChunkTranslations = (chunk: SubtitleEntry[], translations: string[]) => {
    setProject((prev) => {
      if (!prev) return prev;
      const updatedProject = {
        ...prev,
        entries: mergeSubtitleChunkTranslations(prev.entries, chunk, translations),
      };
      api.saveProgress(updatedProject);
      return updatedProject;
    });
  };

  type ChunkRequestResult =
    | { ok: true; translations: string[] }
    | { ok: false; rawResponse: string; errorMessage: string; mismatchedCount?: number };

  const requestChunkTranslation = async (chunk: SubtitleEntry[]): Promise<ChunkRequestResult> => {
    setActiveTranslatingIndices(chunk.map((e) => e.index));
    try {
      const res = await api.translateSubtitleChunk(
        chunk,
        settings.translation.source_language,
        settings.translation.target_language,
        settings.subtitles.prompt_profile,
        settings.subtitles.custom_prompt
      );

      if (res.success && res.translations.length === chunk.length) {
        return { ok: true, translations: res.translations };
      }

      return {
        ok: false,
        rawResponse: res.raw_response,
        errorMessage:
          res.error_message ||
          t('subtitles.returnedLinesMismatch', { defaultValue: 'Returned line count mismatch' }),
        mismatchedCount: res.translations.length,
      };
    } catch (err: unknown) {
      return {
        ok: false,
        rawResponse: '',
        errorMessage: t('subtitles.connectionApiError', {
          error: String(err),
          defaultValue: 'Connection / API error: {{error}}',
        }),
      };
    } finally {
      setActiveTranslatingIndices([]);
    }
  };

  const processProjectChunk = async (
    chunk: SubtitleEntry[],
    options?: {
      targetProject?: SubtitleProject;
      markEmptyAsTranslated?: boolean;
      awaitProgressSave?: boolean;
    }
  ): Promise<
    | { ok: true; updatedProject: SubtitleProject | null }
    | ({ ok: false } & Extract<ChunkRequestResult, { ok: false }>)
  > => {
    const result = await requestChunkTranslation(chunk);
    if (!result.ok) {
      return result;
    }
    if (options?.targetProject) {
      const updatedProject: SubtitleProject = {
        ...options.targetProject,
        entries: mergeSubtitleChunkTranslations(
          options.targetProject.entries,
          chunk,
          result.translations,
          { markEmptyAsTranslated: options.markEmptyAsTranslated }
        ),
      };
      if (options.awaitProgressSave) {
        await api.saveProgress(updatedProject);
      } else {
        api.saveProgress(updatedProject);
      }
      setProject(updatedProject);
      return { ok: true, updatedProject };
    }
    applyChunkTranslations(chunk, result.translations);
    return { ok: true, updatedProject: null };
  };

  const translateSingleChunk = async (chunk: SubtitleEntry[]): Promise<boolean> => {
    const result = await processProjectChunk(chunk);
    if (result.ok) {
      return true;
    }
    openManualInput({
      chunk,
      rawResponse: result.rawResponse,
      errorMessage: result.errorMessage,
    });
    return false;
  };

  const handleTranslateSelected = async () => {
    if (!project || selectedIndices.length === 0 || isTranslating) return;
    setIsTranslating(true);
    stopRequestedRef.current = false;

    const chunk = project.entries.filter((e) => selectedIndices.includes(e.index));
    setStatusMessage(
      t('subtitles.translatingSelectedStatus', {
        count: chunk.length,
        defaultValue: 'Translating {{count}} selected lines...',
      })
    );
    await translateSingleChunk(chunk);
    setIsTranslating(false);
  };

  const handleTranslateAll = async (autoSaveAfter: boolean = false) => {
    if (!project || isTranslating) return;
    setIsTranslating(true);
    stopRequestedRef.current = false;

    const chunkSize = settings.subtitles.default_chunk_size || 50;
    const untranslated = project.entries.filter((e) => !e.is_translated);

    setStatusMessage(
      t('subtitles.startingRemainingStatus', {
        count: untranslated.length,
        defaultValue: 'Starting translation of {{count}} remaining lines...',
      })
    );

    for (let i = 0; i < untranslated.length; i += chunkSize) {
      if (stopRequestedRef.current) break;
      const chunk = untranslated.slice(i, i + chunkSize);
      setStatusMessage(
        t('subtitles.translatingBatchRangeStatus', {
          from: i + 1,
          to: Math.min(i + chunkSize, untranslated.length),
          total: untranslated.length,
          defaultValue: 'Translating batch {{from}} - {{to}} of {{total}}...',
        })
      );

      const ok = await translateSingleChunk(chunk);
      if (!ok) break;
    }

    setIsTranslating(false);
    if (autoSaveAfter && !stopRequestedRef.current) {
      setShowExportDialog(true);
    }
  };

  const handleStopTranslation = () => {
    stopRequestedRef.current = true;
    stopQueueRequestedRef.current = true;
    isQueueProcessingRef.current = false;
    setIsQueueProcessing(false);
    setIsTranslating(false);
    setActiveTranslatingIndices([]);
    setStatusMessage(t('subtitles.queueStopped', { defaultValue: 'Translation process stopped' }));
  };

  const handleStopQueue = () => {
    stopQueueRequestedRef.current = true;
    stopRequestedRef.current = true;
    isQueueProcessingRef.current = false;
    setIsQueueProcessing(false);
    setIsTranslating(false);
    setActiveTranslatingIndices([]);
    soundEffects.playRecordStop();
    setStatusMessage(t('subtitles.queueStopped', { defaultValue: 'Queue processing stopped' }));
    setQueue((prev) =>
      prev.map((q) => (q.status === 'translating' ? { ...q, status: 'pending' } : q))
    );
  };

  const handleStartQueue = async () => {
    if (queueRef.current.length === 0 || isQueueProcessingRef.current || isTranslating) return;

    const hasPending = queueRef.current.some((q) => q.status === 'pending');
    if (!hasPending) {
      setQueue((prev) =>
        prev.map((q) => (q.status !== 'completed' ? { ...q, status: 'pending', error: undefined } : q))
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    setIsQueueProcessing(true);
    isQueueProcessingRef.current = true;
    stopQueueRequestedRef.current = false;
    stopRequestedRef.current = false;
    soundEffects.playRecordStart();

    logger.info('SubtitleView', `Starting batch queue for ${queueRef.current.length} files`);

    while (!stopQueueRequestedRef.current) {
      const currentItem = queueRef.current.find((q) => q.status === 'pending');
      if (!currentItem) break;

      setQueue((prev) =>
        prev.map((q) => (q.id === currentItem.id ? { ...q, status: 'translating', error: undefined } : q))
      );

      let currentProject: SubtitleProject;
      try {
        const hasProg = await api.checkProgress(currentItem.filePath);
        if (hasProg) {
          currentProject = await api.loadProgress(currentItem.filePath);
        } else {
          currentProject = await api.loadSubtitles(currentItem.filePath);
        }
      } catch (loadErr: unknown) {
        logger.error('SubtitleView', `Failed to load queue file: ${currentItem.filePath}`, loadErr);
        setQueue((prev) =>
          prev.map((q) =>
            q.id === currentItem.id
              ? {
                  ...q,
                  status: 'error',
                  error: t('subtitles.queueLoadError', {
                    error: String(loadErr),
                    defaultValue: 'Load error: {{error}}',
                  }),
                }
              : q
          )
        );
        continue;
      }

      setProject(currentProject);
      const totalLines = currentProject.entries.length;
      const initialTranslated = currentProject.entries.filter((e) => e.is_translated).length;

      setQueue((prev) =>
        prev.map((q) =>
          q.id === currentItem.id
            ? {
                ...q,
                totalLines,
                translatedLines: initialTranslated,
                progress: totalLines > 0 ? Math.round((initialTranslated / totalLines) * 100) : 0,
              }
            : q
        )
      );

      const chunkSize = settings.subtitles.default_chunk_size || 50;
      let hasFailedChunk = false;

      while (!stopQueueRequestedRef.current) {
        const untranslated = currentProject.entries.filter((e) => !e.is_translated);
        if (untranslated.length === 0) break;

        const chunk = untranslated.slice(0, chunkSize);
        setStatusMessage(
          t('subtitles.queueTranslatingFile', {
            name: currentItem.fileName,
            current: currentProject.entries.length - untranslated.length + 1,
            total: currentProject.entries.length,
          })
        );

        const chunkResult = await processProjectChunk(chunk, {
          targetProject: currentProject,
          markEmptyAsTranslated: true,
          awaitProgressSave: true,
        });
        if (!chunkResult.ok) {
          if (typeof chunkResult.mismatchedCount === 'number') {
            logger.warn(
              'SubtitleView',
              `Queue chunk translation count mismatch for ${currentItem.fileName}: expected ${chunk.length}, got ${chunkResult.mismatchedCount}`
            );
          } else {
            logger.error('SubtitleView', `Queue chunk translation API error: ${chunkResult.errorMessage}`);
          }
          hasFailedChunk = true;
          setQueue((prev) =>
            prev.map((q) =>
              q.id === currentItem.id
                ? {
                    ...q,
                    status: 'error',
                    error: t('subtitles.queueBatchOrApiError', {
                      defaultValue: 'Batch mismatch or API error',
                    }),
                  }
                : q
            )
          );
          break;
        }

        if (chunkResult.updatedProject) {
          currentProject = chunkResult.updatedProject;
        }

        const newlyTranslated = currentProject.entries.filter((e) => e.is_translated).length;
        const newPct = totalLines > 0 ? Math.round((newlyTranslated / totalLines) * 100) : 0;

        setQueue((prev) =>
          prev.map((q) =>
            q.id === currentItem.id
              ? {
                  ...q,
                  translatedLines: newlyTranslated,
                  progress: newPct,
                }
              : q
          )
        );
      }

      if (stopQueueRequestedRef.current) break;

      if (!hasFailedChunk && currentProject.entries.every((e) => e.is_translated)) {
        try {
          const isDual = settings.subtitles.merge_dual_subs;
          const outputPath = resolveSuggestedExportPath({
            projectSourceFile: currentItem.filePath,
            originVideoFile: currentProject.origin_video_file,
            targetLanguage: settings.translation.target_language,
            format: currentProject.format,
            mergeDualSubs: isDual,
          });

          await api.exportSubtitles({
            outputPath,
            project: currentProject,
            useTranslated: true,
            mergeDual: isDual,
            secondaryOnTop: settings.subtitles.secondary_on_top,
            secondaryScale: settings.subtitles.secondary_scale,
            secondaryAlpha: settings.subtitles.secondary_alpha,
            lineCharLimit: settings.subtitles.line_char_limit,
          });

          setQueue((prev) =>
            prev.map((q) =>
              q.id === currentItem.id
                ? {
                    ...q,
                    status: 'completed',
                    progress: 100,
                    translatedLines: totalLines,
                  }
                : q
            )
          );

          soundEffects.playSuccessChime();
          setStatusMessage(
            t('subtitles.queueExportedFile', { name: extractFileNameFromPath(outputPath) })
          );
        } catch (exportErr: unknown) {
          logger.error('SubtitleView', `Failed to auto-export queue file: ${currentItem.filePath}`, exportErr);
          setQueue((prev) =>
            prev.map((q) =>
              q.id === currentItem.id
                ? {
                    ...q,
                    status: 'error',
                    error: t('subtitles.exportErrorShort', {
                      error: String(exportErr),
                      defaultValue: 'Export error: {{error}}',
                    }),
                  }
                : q
            )
          );
        }
      }
    }

    setIsQueueProcessing(false);
    isQueueProcessingRef.current = false;
    setActiveTranslatingIndices([]);

    if (!stopQueueRequestedRef.current) {
      soundEffects.playSuccessChime();
      setStatusMessage(t('subtitles.queueAllCompleted', { count: queueRef.current.length }));
    }
  };

  const handleManualInputSubmit = (translations: string[]) => {
    if (showManualInput) {
      applyChunkTranslations(showManualInput.chunk, translations);
      activeManualSessionRef.current = null;
      setShowManualInput(null);
      setStatusMessage(t('subtitles.statusManualSuccess', { defaultValue: 'Applied corrected translation' }));
      if (onGoBack) {
        onGoBack();
      } else {
        onNavigateSubView?.('table');
      }
    }
  };

  const handleManualInputSkip = () => {
    activeManualSessionRef.current = null;
    setShowManualInput(null);
    setStatusMessage(t('subtitles.statusManualSkipped', { defaultValue: 'Batch skipped' }));
    if (onGoBack) {
      onGoBack();
    } else {
      onNavigateSubView?.('table');
    }
  };

  const handleManualInputCancel = () => {
    activeManualSessionRef.current = null;
    setShowManualInput(null);
    if (onGoBack) {
      onGoBack();
    } else {
      onNavigateSubView?.('table');
    }
  };

  return {
    handleTranslateSelected,
    handleTranslateAll,
    handleStopTranslation,
    handleStopQueue,
    handleStartQueue,
    handleManualInputSubmit,
    handleManualInputSkip,
    handleManualInputCancel,
  };
}
