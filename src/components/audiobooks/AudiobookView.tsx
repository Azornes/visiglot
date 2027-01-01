import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { open, save } from '@tauri-apps/plugin-dialog';
import { BookHeadphones, ClipboardPaste, FilePlus2, UploadCloud } from 'lucide-react';
import {
  ConfirmModal,
  EmptyState,
  soundEffects,
  usePathDropTarget,
} from '../../shared-ui';
import { api } from '../../api/tauri';
import { useTranslation } from '../../i18n';
import { resolveActiveTtsLicenseInfo } from '../../utils/modelCenter';
import { logger } from '../../services/logger';
import {
  applyCharacterRosterAcrossChapters,
  AUDIOBOOK_SOURCE_EXTENSIONS,
  computeAudiobookQaSummary,
  computeAudiobookStats,
  createEmptySegment,
  formatTtsModelLabel,
  makeAudiobookId,
  mergeSegmentWithNext,
  moveArrayItem,
  reindexSegments,
  replaceTextAcrossChapters,
  splitChapterAtSegment,
  splitSegmentAtPosition,
  suggestAudiobookExportFilename,
} from '../../services/audiobookHelpers';
import type {
  AppSettings,
  AudiobookChapter,
  AudiobookExportPrefs,
  AudiobookExportProgressEvent,
  AudiobookImportOptions,
  AudiobookProject,
  AudiobookSegment,
} from '../../types';
import { AudiobookToolbar } from './AudiobookToolbar';
import { AudiobookChaptersSidebar } from './AudiobookChaptersSidebar';
import { AudiobookSegmentList } from './AudiobookSegmentList';
import { AudiobookImportModal } from './AudiobookImportModal';
import { AudiobookMetadataModal } from './AudiobookMetadataModal';
import { AudiobookExportModal } from './AudiobookExportModal';
import { AudiobookAiModal } from './AudiobookAiModal';
import { VoiceTrainingModal } from '../settings/tabs/VoiceTrainingModal';
import { AudiobookMiniPlayer } from './AudiobookMiniPlayer';
import { useAudiobookQueue } from './useAudiobookQueue';
import { useAudiobookLibrary } from './useAudiobookLibrary';
import { useAudiobookPlayback } from './useAudiobookPlayback';
import {
  getPhaseToneColorVar,
  resolveTtsPhaseDisplay,
} from '../../services/ttsPhaseDisplay';

export interface AudiobookViewProps {
  settings: AppSettings;
  isActive: boolean;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  onOpenTtsSettings?: () => void;
  onSettingsUpdated?: (nextSettings: AppSettings) => void;
}

export const AudiobookView: React.FC<AudiobookViewProps> = ({
  settings,
  isActive,
  onShowToast,
  onOpenTtsSettings,
  onSettingsUpdated,
}) => {
  const { t } = useTranslation();

  const [activeChapterId, setActiveChapterId] = useState<string | null>(null);
  const [sidebarMode, setSidebarMode] = useState<'chapters' | 'library'>('library');
  const [workspacePreset, setWorkspacePreset] = useState<'full' | 'script' | 'qa'>('full');
  const [showImportModal, setShowImportModal] = useState(false);
  const [showMetadataModal, setShowMetadataModal] = useState(false);
  const [showAiModal, setShowAiModal] = useState(false);
  const [showVoiceTrainingModal, setShowVoiceTrainingModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showFindReplace, setShowFindReplace] = useState(false);
  const [globalFind, setGlobalFind] = useState('');
  const [globalReplace, setGlobalReplace] = useState('');
  const [globalMatchCase, setGlobalMatchCase] = useState(false);
  const [globalWholeWord, setGlobalWholeWord] = useState(false);
  const [pendingDeleteProjectId, setPendingDeleteProjectId] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<AudiobookExportProgressEvent | null>(null);
  const [spokenPreviews, setSpokenPreviews] = useState<Record<string, string>>({});
  const [undoStack, setUndoStack] = useState<AudiobookChapter[][]>([]);
  const [redoStack, setRedoStack] = useState<AudiobookChapter[][]>([]);

  const stopPlaybackRef = useRef<() => void>(() => {});

  const notify = useCallback(
    (msg: string, type: 'success' | 'error' | 'info' = 'info') => {
      onShowToast?.(msg, type);
    },
    [onShowToast]
  );

  const {
    library,
    project,
    projectRef,
    isImporting,
    commitProject,
    handleSelectProject,
    deleteProject,
    handleImportSourcePath,
    handleImportFile,
    handleSubmitPasteText,
    handleOpenProjectFile,
    handleSaveProjectFile,
    handlePickCover,
  } = useAudiobookLibrary({
    notify,
    onStopPlayback: useCallback(() => stopPlaybackRef.current(), []),
    onProjectOpened: useCallback((loaded: AudiobookProject) => {
      setActiveChapterId(loaded.chapters[0]?.id ?? null);
      setSidebarMode('chapters');
      setUndoStack([]);
      setRedoStack([]);
    }, []),
    onProjectDeleted: useCallback(() => {
      setActiveChapterId(null);
      setSidebarMode('library');
      setUndoStack([]);
      setRedoStack([]);
    }, []),
  });

  const playback = useAudiobookPlayback({
    projectRef,
    onActivateChapter: useCallback((chapterId: string) => {
      setActiveChapterId(chapterId);
    }, []),
  });

  useEffect(() => {
    stopPlaybackRef.current = playback.stopPlayback;
  }, [playback.stopPlayback]);

  useEffect(() => {
    let unlistenExport: (() => void) | null = null;
    void api
      .onAudiobookExportProgress((ev) => {
        setExportProgress(ev);
      })
      .then((fn) => {
        unlistenExport = fn;
      })
      .catch(() => {});

    return () => {
      unlistenExport?.();
    };
  }, []);

  const { dropRef, isDragOver } = usePathDropTarget({
    disabled: !isActive || showImportModal || showMetadataModal || showExportModal,
    priority: 5,
    onDropPaths: (paths) => {
      const match = paths.find((p) => {
        const ext = p.split('.').pop()?.toLowerCase() ?? '';
        return (AUDIOBOOK_SOURCE_EXTENSIONS as readonly string[]).includes(ext);
      });
      if (match) {
        void handleImportSourcePath(match);
      }
    },
  });

  const activeChapter: AudiobookChapter | null = useMemo(() => {
    if (!project) return null;
    return project.chapters.find((c) => c.id === activeChapterId) ?? project.chapters[0] ?? null;
  }, [project, activeChapterId]);

  const { prevChapter, nextChapter } = useMemo(() => {
    if (!project || !activeChapter) {
      return { prevChapter: null, nextChapter: null };
    }
    const idx = project.chapters.findIndex((c) => c.id === activeChapter.id);
    if (idx < 0) return { prevChapter: null, nextChapter: null };
    return {
      prevChapter: idx > 0 ? project.chapters[idx - 1] : null,
      nextChapter: idx + 1 < project.chapters.length ? project.chapters[idx + 1] : null,
    };
  }, [project, activeChapter]);

  const stats = useMemo(() => computeAudiobookStats(project), [project]);
  const qaStats = useMemo(() => computeAudiobookQaSummary(project), [project]);

  const commitWithUndo = useCallback(
    (updater: (prev: AudiobookProject) => AudiobookProject) => {
      const current = projectRef.current;
      if (current) {
        setUndoStack((prev) => [...prev.slice(-29), current.chapters]);
        setRedoStack([]);
      }
      commitProject(updater);
    },
    [commitProject, projectRef]
  );

  const handleUndo = useCallback(() => {
    const current = projectRef.current;
    if (!current || undoStack.length === 0) return;
    const prevChapters = undoStack[undoStack.length - 1];
    setUndoStack((stack) => stack.slice(0, -1));
    setRedoStack((stack) => [...stack.slice(-29), current.chapters]);
    commitProject((prev) => ({ ...prev, chapters: prevChapters }));
  }, [commitProject, projectRef, undoStack]);

  const handleRedo = useCallback(() => {
    const current = projectRef.current;
    if (!current || redoStack.length === 0) return;
    const nextChapters = redoStack[redoStack.length - 1];
    setRedoStack((stack) => stack.slice(0, -1));
    setUndoStack((stack) => [...stack.slice(-29), current.chapters]);
    commitProject((prev) => ({ ...prev, chapters: nextChapters }));
  }, [commitProject, projectRef, redoStack]);

  useEffect(() => {
    if (!isActive) return;
    const speeds = [0.75, 1, 1.25, 1.5, 1.75, 2];
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditable) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (!playback.playingSegmentId) return;
      if (e.code === 'Space') {
        e.preventDefault();
        playback.togglePlayPause();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        playback.seek(playback.currentTime - 5);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        playback.seek(playback.currentTime + 5);
      } else if (e.key === '[' || e.key === ']') {
        const curIdx = Math.max(0, speeds.indexOf(playback.playbackRate));
        const nextIdx = Math.max(0, Math.min(speeds.length - 1, curIdx + (e.key === ']' ? 1 : -1)));
        playback.setPlaybackRate(speeds[nextIdx]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRedo, handleUndo, isActive, playback]);

  const handleAddChapter = useCallback(() => {
    commitWithUndo((prev) => {
      const newChapter: AudiobookChapter = {
        id: makeAudiobookId('ch'),
        title: `${t('audiobooks.chapterDefaultName', { defaultValue: 'Chapter' })} ${prev.chapters.length + 1}`,
        included: true,
        pauseAfterMs: prev.chapterPauseMs,
        voiceProfileId: null,
        segments: [createEmptySegment(prev.defaultPauseMs, '', 0)],
      };
      setActiveChapterId(newChapter.id);
      return { ...prev, chapters: [...prev.chapters, newChapter] };
    });
  }, [commitWithUndo, t]);

  const handleMoveChapter = useCallback(
    (chapterId: string, direction: -1 | 1) => {
      commitWithUndo((prev) => {
        const idx = prev.chapters.findIndex((c) => c.id === chapterId);
        if (idx < 0) return prev;
        return { ...prev, chapters: moveArrayItem(prev.chapters, idx, idx + direction) };
      });
    },
    [commitWithUndo]
  );

  const handleDeleteChapter = useCallback(
    (chapterId: string) => {
      commitWithUndo((prev) => {
        if (prev.chapters.length <= 1) return prev;
        const nextChapters = prev.chapters.filter((c) => c.id !== chapterId);
        if (activeChapterId === chapterId) {
          setActiveChapterId(nextChapters[0]?.id ?? null);
        }
        return { ...prev, chapters: nextChapters };
      });
    },
    [activeChapterId, commitWithUndo]
  );

  const updateChapter = useCallback(
    (chapterId: string, updater: (ch: AudiobookChapter) => AudiobookChapter) => {
      commitWithUndo((prev) => ({
        ...prev,
        chapters: prev.chapters.map((ch) => (ch.id === chapterId ? updater(ch) : ch)),
      }));
    },
    [commitWithUndo]
  );

  const handleUpdateSegment = useCallback(
    (segmentId: string, patch: Partial<AudiobookSegment>) => {
      if (!activeChapter) return;
      updateChapter(activeChapter.id, (ch) => ({
        ...ch,
        segments: ch.segments.map((seg) => {
          if (seg.id !== segmentId) return seg;
          const textChanged =
            (patch.text !== undefined && patch.text !== seg.text) ||
            (patch.spokenTextOverride !== undefined &&
              patch.spokenTextOverride !== seg.spokenTextOverride);
          return {
            ...seg,
            ...patch,
            ...(textChanged && seg.status === 'completed'
              ? { status: 'pending', error: null }
              : {}),
          };
        }),
      }));
    },
    [activeChapter, updateChapter]
  );

  const handleSelectTake = useCallback(
    (segmentId: string, takeAudioFile: string) => {
      if (!activeChapter) return;
      updateChapter(activeChapter.id, (ch) => ({
        ...ch,
        segments: ch.segments.map((seg) => {
          if (seg.id !== segmentId) return seg;
          const take = seg.takes.find((item) => item.audioFile === takeAudioFile);
          if (!take) return seg;
          return {
            ...seg,
            audioFile: take.audioFile,
            audioDuration: take.audioDuration ?? seg.audioDuration,
            voiceName: take.voiceName ?? seg.voiceName,
            status: 'completed',
            error: null,
          };
        }),
      }));
    },
    [activeChapter, updateChapter]
  );

  const {
    isGenerating,
    isPaused,
    queueCompleted,
    queueTotal,
    activeGeneratingSegmentId,
    phaseEvent,
    phaseMessage,
    progressStats,
    modelResidency,
    handleGenerateMissing,
    handleGenerateFailed,
    handleGenerateChapter,
    handleGenerateAll,
    handleGenerateSingleSegment,
    handleGenerateRange,
    handleRegenerateFlagged,
    togglePause,
    cancelGeneration,
  } = useAudiobookQueue({
    settings,
    isActive,
    projectRef,
    activeChapter,
    commitProject,
    notify,
  });

  const handleReanalyzeSegment = useCallback(
    async (segmentId: string) => {
      if (!activeChapter) return;
      const seg = activeChapter.segments.find((s) => s.id === segmentId);
      if (!seg?.audioFile) return;
      try {
        const updated = await api.reanalyzeAudiobookSegmentAudio(seg);
        updateChapter(activeChapter.id, (ch) => ({
          ...ch,
          segments: ch.segments.map((s) => (s.id === segmentId ? updated : s)),
        }));
        notify(
          t('audiobooks.reanalyzeDone', { defaultValue: 'Audio quality re-analyzed.' }),
          'success'
        );
      } catch (err) {
        logger.error('Audiobooks', 'Failed to re-analyze segment audio', String(err));
        notify(String(err), 'error');
      }
    },
    [activeChapter, notify, t, updateChapter]
  );

  const handleCleanupCache = useCallback(async () => {
    const current = projectRef.current;
    if (!current) return null;
    try {
      const res = await api.cleanupAudiobookCache(current);
      notify(
        t('audiobooks.cacheCleanupToast', {
          deleted: res.deletedCount,
          defaultValue: 'Cleaned {{deleted}} unused cached audio file(s).',
        }),
        'success'
      );
      return res;
    } catch (err) {
      logger.error('Audiobooks', 'Failed to clean audiobook cache', String(err));
      notify(String(err), 'error');
      return null;
    }
  }, [notify, projectRef, t]);

  const handlePreviewSpokenText = useCallback(
    async (segmentId: string) => {
      const current = projectRef.current;
      const seg = activeChapter?.segments.find((s) => s.id === segmentId);
      if (!current || !seg) return;
      try {
        const preview = await api.previewAudiobookSpeechText({
          text: seg.spokenTextOverride?.trim() || seg.text,
          cleanTextForSpeech: current.cleanTextForSpeech,
          normalizePolishText: current.normalizePolishText,
          language: current.metadata.language || settings.translation.target_language || 'pl',
          pronunciationRules: current.pronunciationRules ?? [],
        });
        setSpokenPreviews((prev) => ({ ...prev, [segmentId]: preview }));
      } catch (err) {
        logger.error('Audiobooks', 'Failed to preview speech text', String(err));
      }
    },
    [activeChapter, projectRef, settings.translation.target_language]
  );

  const handlePickMusic = useCallback(async (): Promise<string | null> => {
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'flac', 'ogg', 'm4a', 'opus'] }],
      });
      return typeof selected === 'string' && selected.trim() ? selected : null;
    } catch (err) {
      logger.error('Audiobooks', 'Music picker failed', String(err));
      return null;
    }
  }, []);

  const handleGenerateAudioAsset = useCallback(
    async (params: { kind: 'sfx' | 'music'; prompt: string; durationSeconds: number }) => {
      const current = projectRef.current;
      if (!current) return null;
      try {
        const res = await api.generateAudiobookAudioAsset({
          projectId: current.id,
          kind: params.kind,
          prompt: params.prompt,
          durationSeconds: params.durationSeconds,
        });
        soundEffects.playSuccessChime();
        notify(
          t('audiobooks.assetGenerated', {
            model: res.modelId,
            defaultValue: 'Generated audio asset with {{model}}.',
          }),
          'success'
        );
        return { path: res.path, durationSeconds: res.durationSeconds };
      } catch (err) {
        soundEffects.playErrorTone();
        logger.error('Audiobooks', 'Failed to generate audio asset', String(err));
        notify(String(err), 'error');
        return null;
      }
    },
    [notify, projectRef, t]
  );

  const handleStartExport = useCallback(
    async (options: AudiobookExportPrefs) => {
      const current = projectRef.current;
      if (!current) return;
      try {
        const exportExt = options.format === 'audacity' ? 'zip' : options.format;
        const filterName =
          options.format === 'audacity'
            ? 'Audacity Multitrack ZIP'
            : `${options.format.toUpperCase()} Audio`;
        const dest = await save({
          defaultPath: suggestAudiobookExportFilename(current.metadata.title, options.format),
          filters: [
            {
              name: filterName,
              extensions: [exportExt],
            },
          ],
        });
        if (typeof dest !== 'string' || !dest.trim()) return;

        setIsExporting(true);
        setExportProgress({
          stage: 'preparing',
          current: 0,
          total: stats.completedCount,
          progress: 0.02,
          message: t('audiobooks.exportStarting', { defaultValue: 'Preparing audiobook export...' }),
        });

        const result = await api.exportAudiobook({
          project: current,
          outputPath: dest,
          ...options,
        });

        soundEffects.playSuccessChime();
        setShowExportModal(false);
        notify(
          t('audiobooks.exportSuccess', {
            format: result.format.toUpperCase(),
            chapters: result.chapterCount,
            defaultValue: 'Exported {{format}} audiobook ({{chapters}} chapters)!',
          }),
          'success'
        );
      } catch (err) {
        soundEffects.playErrorTone();
        logger.error('Audiobooks', 'Audiobook export failed', String(err));
        notify(String(err), 'error');
      } finally {
        setIsExporting(false);
        setExportProgress(null);
      }
    },
    [notify, projectRef, stats.completedCount, t]
  );

  const handlePasteSubmit = useCallback(
    async (text: string, options: AudiobookImportOptions) => {
      const ok = await handleSubmitPasteText(text, options);
      if (ok) setShowImportModal(false);
    },
    [handleSubmitPasteText]
  );

  const rawTtsProvider = settings.tts.active_provider || 'web_speech';
  const ttsProviderLabel =
    rawTtsProvider === 'web_speech' ? 'Web Speech' : rawTtsProvider;
  const rawTtsModelLabel = formatTtsModelLabel(rawTtsProvider, settings.tts.model);
  const ttsModelLabel =
    rawTtsModelLabel === 'web_speech' ? 'Web Speech' : rawTtsModelLabel;
  const rawTtsVoice = rawTtsProvider.includes('gemini')
    ? settings.tts.gemini_voice || 'Kore'
    : settings.tts.voice || 'default';
  const ttsVoiceLabel =
    rawTtsVoice === 'default'
      ? t('audiobooks.defaultVoiceShort', { defaultValue: 'Default' })
      : rawTtsVoice;
  const ttsLicenseInfo = useMemo(
    () => resolveActiveTtsLicenseInfo(settings.tts.active_provider, settings.tts.model),
    [settings.tts.active_provider, settings.tts.model]
  );

  const activePhaseDisplay = useMemo(
    () =>
      resolveTtsPhaseDisplay(
        phaseEvent,
        t,
        t('audiobooks.statusProcessing', { defaultValue: 'Generating...' })
      ),
    [phaseEvent, t]
  );

  return (
    <div
      ref={dropRef}
      className="flex-1 h-full min-h-0 flex flex-col bg-[var(--bg)] relative overflow-hidden"
    >
      {isDragOver && (
        <div className="absolute inset-0 z-40 bg-[var(--bg)]/85 border-2 border-dashed border-[var(--accent)] flex flex-col items-center justify-center gap-2 pointer-events-none">
          <UploadCloud size={36} className="text-[var(--accent)]" />
          <div className="text-[14px] font-semibold text-[var(--fg-heading)]">
            {t('audiobooks.dropHint', { defaultValue: 'Drop TXT, MD, EPUB, DOCX, FB2, MOBI, or PDF to import' })}
          </div>
        </div>
      )}

      <AudiobookToolbar
        project={project}
        stats={stats}
        qaStats={qaStats}
        onRegenerateFlagged={handleRegenerateFlagged}
        ttsProviderLabel={ttsProviderLabel}
        ttsModelLabel={ttsModelLabel}
        ttsVoiceLabel={ttsVoiceLabel}
        ttsLicenseInfo={ttsLicenseInfo}
        modelResidency={modelResidency}
        workspacePreset={workspacePreset}
        onChangeWorkspacePreset={setWorkspacePreset}
        isGenerating={isGenerating}
        isPaused={isPaused}
        queueCompleted={queueCompleted}
        queueTotal={queueTotal}
        phaseEvent={phaseEvent}
        phaseMessage={phaseMessage}
        progressStats={progressStats}
        sidebarMode={sidebarMode}
        onToggleSidebarMode={setSidebarMode}
        onImportFile={() => void handleImportFile()}
        onOpenPasteModal={() => setShowImportModal(true)}
        onOpenProjectFile={() => void handleOpenProjectFile()}
        onSaveProjectFile={() => void handleSaveProjectFile()}
        onOpenMetadata={() => setShowMetadataModal(true)}
        onOpenAiTools={() => setShowAiModal(true)}
        onOpenVoiceTraining={() => setShowVoiceTrainingModal(true)}
        onToggleFindReplace={() => setShowFindReplace((v) => !v)}
        onOpenExport={() => setShowExportModal(true)}
        onOpenTtsSettings={() => onOpenTtsSettings?.()}
        onGenerateMissing={handleGenerateMissing}
        onGenerateFailed={handleGenerateFailed}
        onGenerateChapter={handleGenerateChapter}
        onGenerateAll={handleGenerateAll}
        onTogglePause={togglePause}
        onCancelGeneration={cancelGeneration}
        canGenerateChapter={Boolean(activeChapter && activeChapter.segments.length > 0)}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
      />

      {project && showFindReplace && (
        <div
          data-testid="audiobook-find-replace-bar"
          className="shrink-0 border-b border-[var(--border)] bg-[var(--control-bg)]/50 px-3 py-1.5 flex flex-wrap items-center gap-2 text-[11px]"
        >
          <input
            type="text"
            data-testid="audiobook-global-find-input"
            value={globalFind}
            onChange={(e) => setGlobalFind(e.target.value)}
            placeholder={t('audiobooks.findPlaceholder', { defaultValue: 'Find across all chapters...' })}
            className="h-7 px-2 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] w-48"
          />
          <input
            type="text"
            data-testid="audiobook-global-replace-input"
            value={globalReplace}
            onChange={(e) => setGlobalReplace(e.target.value)}
            placeholder={t('audiobooks.replacePlaceholder', { defaultValue: 'Replace with...' })}
            className="h-7 px-2 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] w-44"
          />
          <label className="inline-flex items-center gap-1 text-[var(--fg-dim)] cursor-pointer">
            <input
              type="checkbox"
              checked={globalMatchCase}
              onChange={(e) => setGlobalMatchCase(e.target.checked)}
            />
            <span>{t('audiobooks.pronunciationCase', { defaultValue: 'Case' })}</span>
          </label>
          <label className="inline-flex items-center gap-1 text-[var(--fg-dim)] cursor-pointer">
            <input
              type="checkbox"
              checked={globalWholeWord}
              onChange={(e) => setGlobalWholeWord(e.target.checked)}
            />
            <span>{t('audiobooks.wholeWordLabel', { defaultValue: 'Whole word' })}</span>
          </label>
          <button
            type="button"
            data-testid="audiobook-global-replace-btn"
            disabled={!globalFind}
            onClick={() => {
              const current = projectRef.current;
              if (!current || !globalFind) return;
              const res = replaceTextAcrossChapters(current.chapters, {
                find: globalFind,
                replace: globalReplace,
                caseSensitive: globalMatchCase,
                wholeWord: globalWholeWord,
              });
              if (res.totalMatches > 0) {
                commitWithUndo((prev) => ({ ...prev, chapters: res.chapters }));
              }
              notify(
                t('audiobooks.replaceDone', {
                  matches: res.totalMatches,
                  segments: res.replacedSegments,
                  defaultValue: 'Replaced {{matches}} match(es) in {{segments}} segment(s).',
                }),
                res.totalMatches > 0 ? 'success' : 'info'
              );
            }}
            className="h-7 px-2.5 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg,#fff)] font-medium disabled:opacity-45 cursor-pointer"
          >
            {t('audiobooks.replaceAllBtn', { defaultValue: 'Replace all' })}
          </button>
          <button
            type="button"
            onClick={() => setShowFindReplace(false)}
            className="ms-auto h-7 px-2 rounded border border-[var(--border)] bg-[var(--panel)] text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer"
          >
            {t('audiobooks.done', { defaultValue: 'Done' })}
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 flex overflow-hidden">
        {workspacePreset !== 'script' && (
          <AudiobookChaptersSidebar
            mode={sidebarMode}
            project={project}
            library={library}
            activeChapterId={activeChapter?.id ?? null}
            voiceProfiles={settings.tts.voice_profiles ?? []}
            onSelectProject={(id) => void handleSelectProject(id)}
            onDeleteProject={(id) => setPendingDeleteProjectId(id)}
            onSelectChapter={setActiveChapterId}
            onAddChapter={handleAddChapter}
            onToggleChapterIncluded={(chapterId, included) =>
              updateChapter(chapterId, (ch) => ({ ...ch, included }))
            }
            onRenameChapter={(chapterId, title) =>
              updateChapter(chapterId, (ch) => ({ ...ch, title }))
            }
            onMoveChapter={handleMoveChapter}
            onDeleteChapter={handleDeleteChapter}
            onUpdateChapterVoice={(chapterId, voiceProfileId) =>
              updateChapter(chapterId, (ch) => ({ ...ch, voiceProfileId }))
            }
            onUpdateChapterPause={(chapterId, pauseAfterMs) =>
              updateChapter(chapterId, (ch) => ({ ...ch, pauseAfterMs }))
            }
          />
        )}

        {project ? (
          <AudiobookSegmentList
            chapter={activeChapter}
            voiceProfiles={settings.tts.voice_profiles ?? []}
            externalFilter={workspacePreset === 'qa' ? 'flagged' : undefined}
            hideDspBadges={workspacePreset === 'script'}
            onUserFilterChange={(nextFilter) => {
              if (workspacePreset === 'qa' && nextFilter !== 'flagged') {
                setWorkspacePreset('full');
              }
            }}
            playingSegmentId={playback.playingSegmentId}
            activeGeneratingSegmentId={activeGeneratingSegmentId}
            activePhaseLabel={activeGeneratingSegmentId ? activePhaseDisplay.compactLabel : null}
            activePhaseToneColor={
              activeGeneratingSegmentId ? getPhaseToneColorVar(activePhaseDisplay.tone) : null
            }
            isGenerating={isGenerating}
            isPlayingChapter={playback.isContinuous}
            onUpdateSegment={handleUpdateSegment}
            onAddSegment={() => {
              if (!activeChapter) return;
              updateChapter(activeChapter.id, (ch) => ({
                ...ch,
                segments: reindexSegments([
                  ...ch.segments,
                  createEmptySegment(project.defaultPauseMs, '', ch.segments.length),
                ]),
              }));
            }}
            onSplitSegment={(segmentId, splitIndex) => {
              if (!activeChapter) return;
              updateChapter(activeChapter.id, (ch) => ({
                ...ch,
                segments: splitSegmentAtPosition(ch.segments, segmentId, splitIndex),
              }));
            }}
            onSplitChapterHere={(segmentId) => {
              if (!activeChapter) return;
              commitProject((prev) => {
                const { chapters, newChapterId } = splitChapterAtSegment(
                  prev.chapters,
                  activeChapter.id,
                  segmentId,
                  `${t('audiobooks.chapterDefaultName', { defaultValue: 'Chapter' })} ${prev.chapters.length + 1}`
                );
                if (newChapterId) setActiveChapterId(newChapterId);
                return { ...prev, chapters };
              });
            }}
            onMergeWithNext={(segmentId) => {
              if (!activeChapter) return;
              updateChapter(activeChapter.id, (ch) => ({
                ...ch,
                segments: mergeSegmentWithNext(ch.segments, segmentId),
              }));
            }}
            onMoveSegment={(segmentId, direction) => {
              if (!activeChapter) return;
              updateChapter(activeChapter.id, (ch) => {
                const idx = ch.segments.findIndex((s) => s.id === segmentId);
                if (idx < 0) return ch;
                return {
                  ...ch,
                  segments: reindexSegments(moveArrayItem(ch.segments, idx, idx + direction)),
                };
              });
            }}
            onDeleteSegment={(segmentId) => {
              if (!activeChapter) return;
              updateChapter(activeChapter.id, (ch) => ({
                ...ch,
                segments: reindexSegments(ch.segments.filter((s) => s.id !== segmentId)),
              }));
            }}
            onGenerateSegment={handleGenerateSingleSegment}
            onGenerateRange={handleGenerateRange}
            onReanalyzeSegment={(segmentId) => void handleReanalyzeSegment(segmentId)}
            onPlaySegment={(segmentId, audioPath) => void playback.playSegment(segmentId, audioPath)}
            onPlayBoundary={(aId, aPath, pauseMs, bId, bPath) =>
              void playback.playBoundary(aId, aPath, pauseMs, bId, bPath)
            }
            onPlayChapter={() => {
              if (activeChapter) playback.playFromChapter(activeChapter.id);
            }}
            onStopPlayback={playback.stopPlayback}
            onSelectTake={handleSelectTake}
            onPreviewSpokenText={(segmentId) => void handlePreviewSpokenText(segmentId)}
            spokenPreviews={spokenPreviews}
            prevChapterTitle={prevChapter?.title ?? null}
            nextChapterTitle={nextChapter?.title ?? null}
            onSelectPrevChapter={
              prevChapter ? () => setActiveChapterId(prevChapter.id) : undefined
            }
            onSelectNextChapter={
              nextChapter ? () => setActiveChapterId(nextChapter.id) : undefined
            }
          />
        ) : (
          <div className="flex-1 flex items-center justify-center p-6">
            <EmptyState
              icon={<BookHeadphones size={34} className="text-[var(--accent)]" />}
              title={t('audiobooks.emptyTitle', { defaultValue: 'Audiobooks Studio' })}
              description={t('audiobooks.emptyDescription', {
                defaultValue:
                  'Import TXT, Markdown, EPUB, DOCX, FB2, MOBI, or PDF books — or paste text — then edit chapters, synthesize with any Visiglot TTS engine, and export to M4B (with chapters & cover), MP3, OPUS, FLAC, WAV, Video Book MP4, EPUB3 Read-Along, or Audacity ZIP.',
              })}
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={isImporting}
                    onClick={() => void handleImportFile()}
                    className="h-9 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg,#fff)] text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <FilePlus2 size={14} />
                    <span>{t('audiobooks.importBook', { defaultValue: 'Import Book' })}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isImporting}
                    onClick={() => setShowImportModal(true)}
                    className="h-9 px-4 rounded-lg border border-[var(--border-strong)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[12px] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <ClipboardPaste size={14} />
                    <span>{t('audiobooks.pasteText', { defaultValue: 'Paste Text' })}</span>
                  </button>
                </div>
              }
            />
          </div>
        )}
      </div>

      {playback.playingSegmentId && (
        <AudiobookMiniPlayer
          chapterTitle={playback.playingChapterTitle}
          previewText={playback.playingPreviewText}
          audioPath={playback.playingAudioFile}
          isPlaying={playback.isPlaying}
          currentTime={playback.currentTime}
          duration={playback.duration}
          playbackRate={playback.playbackRate}
          queuePos={playback.queuePos}
          queueLen={playback.queueLen}
          onTogglePlayPause={playback.togglePlayPause}
          onSeek={playback.seek}
          onChangeRate={playback.setPlaybackRate}
          onPrev={playback.skipPrev}
          onNext={playback.skipNext}
          onStop={playback.stopPlayback}
        />
      )}

      <AudiobookImportModal
        isOpen={showImportModal}
        isBusy={isImporting}
        onClose={() => setShowImportModal(false)}
        onSubmitText={(text, opts) => void handlePasteSubmit(text, opts)}
      />

      {project && (
        <AudiobookMetadataModal
          isOpen={showMetadataModal}
          project={project}
          voiceProfiles={settings.tts.voice_profiles ?? []}
          onClose={() => setShowMetadataModal(false)}
          onUpdateProject={(patch) => commitProject((prev) => ({ ...prev, ...patch }))}
          onUpdateMetadata={(patch) =>
            commitProject((prev) => ({
              ...prev,
              metadata: { ...prev.metadata, ...patch },
            }))
          }
          onPickCover={() => void handlePickCover()}
          onRemoveCover={() =>
            commitProject((prev) => ({
              ...prev,
              metadata: { ...prev.metadata, coverPath: null },
            }))
          }
          onCleanupCache={handleCleanupCache}
        />
      )}

      {project && activeChapter && (
        <AudiobookAiModal
          isOpen={showAiModal}
          chapter={activeChapter}
          allChapters={project.chapters}
          language={project.metadata.language || settings.translation.target_language || 'pl'}
          settings={settings}
          characterRoster={project.characterRoster ?? []}
          seriesId={project.seriesId ?? null}
          onChangeSeriesId={(nextSeriesId) =>
            commitProject((prev) => ({ ...prev, seriesId: nextSeriesId }))
          }
          onUpdateCharacterRoster={(nextRoster) =>
            commitProject((prev) => ({ ...prev, characterRoster: nextRoster }))
          }
          onSaveVoiceProfile={async (profile) => {
            const existing = settings.tts.voice_profiles ?? [];
            const nextProfiles = [...existing, profile];
            const nextSettings = {
              ...settings,
              tts: { ...settings.tts, voice_profiles: nextProfiles },
            };
            await api.saveSettings(nextSettings);
            onSettingsUpdated?.(nextSettings);
          }}
          onBatchCastRosterAllChapters={() => {
            const current = projectRef.current;
            if (!current) return 0;
            const res = applyCharacterRosterAcrossChapters(
              current.chapters,
              current.characterRoster ?? []
            );
            if (res.updatedCount > 0) {
              commitWithUndo((prev) => ({ ...prev, chapters: res.chapters }));
            }
            return res.updatedCount;
          }}
          onClose={() => setShowAiModal(false)}
          onApplySegments={(nextSegments) =>
            updateChapter(activeChapter.id, (ch) => ({ ...ch, segments: nextSegments }))
          }
        />
      )}

      {showVoiceTrainingModal && (
        <VoiceTrainingModal
          defaultLanguage={
            project?.metadata.language ||
            (settings.speech.language && settings.speech.language !== 'auto'
              ? settings.speech.language
              : settings.translation.target_language || 'pl')
          }
          commercialSafeMode={Boolean(settings.ui?.commercial_safe_mode)}
          onClose={() => setShowVoiceTrainingModal(false)}
          onProfileActivated={(profile) => {
            const existing = settings.tts.voice_profiles ?? [];
            const exists = existing.some((p) => p.id === profile.id);
            const nextProfiles = exists
              ? existing.map((p) => (p.id === profile.id ? profile : p))
              : [...existing, profile];
            const nextSettings = {
              ...settings,
              tts: { ...settings.tts, voice_profiles: nextProfiles },
            };
            void api.saveSettings(nextSettings);
            onSettingsUpdated?.(nextSettings);
            setShowVoiceTrainingModal(false);
          }}
        />
      )}

      {project && (
        <AudiobookExportModal
          key={project.id}
          isOpen={showExportModal}
          project={project}
          stats={stats}
          isExporting={isExporting}
          progress={exportProgress}
          commercialSafeMode={Boolean(settings.ui?.commercial_safe_mode)}
          ttsLicenseInfo={ttsLicenseInfo}
          onClose={() => setShowExportModal(false)}
          onSavePrefs={(prefs) => commitProject((prev) => ({ ...prev, exportPrefs: prefs }))}
          onStartExport={(opts) => void handleStartExport(opts)}
          onCancelExport={() => void api.cancelAudiobookExport()}
          onPickMusic={handlePickMusic}
          onGenerateAudioAsset={handleGenerateAudioAsset}
        />
      )}

      <ConfirmModal
        isOpen={pendingDeleteProjectId !== null}
        onClose={() => setPendingDeleteProjectId(null)}
        onConfirm={() => {
          const id = pendingDeleteProjectId;
          setPendingDeleteProjectId(null);
          if (id) void deleteProject(id);
        }}
        title={t('audiobooks.deleteProjectTitle', { defaultValue: 'Delete audiobook project?' })}
        description={t('audiobooks.deleteProjectDesc', {
          defaultValue:
            'This removes the project and its cached audio clips from the library.',
        })}
        confirmLabel={t('audiobooks.delete', { defaultValue: 'Delete' })}
        variant="danger"
      />
    </div>
  );
};
