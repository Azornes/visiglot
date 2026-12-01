import { useTranslation } from '../../i18n';
import { memo, Suspense, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  FileText,
  FolderOpen,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  QueueItem,
  SubtitleEntry,
  SubtitleProject,
} from '../../types';
import { api } from '../../api/tauri';
import { open } from '@tauri-apps/plugin-dialog';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { logger } from '../../services/logger';
import { SubtitleTableView } from './SubtitleTableView';
import { SubtitleHeaderToolbar } from './SubtitleHeaderToolbar';
import { shouldShowOriginalSubtitleColumn } from './subtitleTableLayout';
import { useSubtitleTranslation } from './useSubtitleTranslation';
import { useSubtitleDubbing } from './useSubtitleDubbing';
import type { ExplainNuanceRequest } from '../../utils/chatSessions';
import { lazyWithRetry, soundEffects } from '../../shared-ui';
import {
  shiftTranslationsByIndices,
  shiftTranslationsRange,
  isVideoFilePath,
  extractFileNameFromPath,
  categorizeDroppedFiles,
  createQueueItemsFromPaths,
  isDragEventWithFiles,
  resolveSuggestedExportPath,
} from '../../services/subtitleOperations';
import {
  analyzeSubtitleQa,
  applySubtitleQaAutoFix,
  shiftSubtitleTimings,
  discoverGlossaryCandidates,
  applyTranslationMemoryToSubtitles,
  type SubtitleQaIssue,
} from '../../services/subtitleQa';
import {
  analyzeSubtitleCleanup,
  learnCleanupRulesFromDeletion,
  ignoreCleanupCandidate,
  type CleanupCandidate,
} from '../../services/subtitleCleanup';
import { upsertGlossaryEntry } from '../../utils/glossary';
import { translationMemory, computeGlossaryFingerprint } from '../../utils/translationMemory';
import {
  createSubtitleUndoState,
  pushSubtitleUndoSnapshot,
  applySubtitleUndo,
  applySubtitleRedo,
  type SubtitleUndoState,
} from '../../services/subtitleUndo';

const ManualInputDialog = lazyWithRetry(
  () => import('./ManualInputDialog').then((m) => ({ default: m.ManualInputDialog })),
  { label: 'ManualInputDialog', reloadPath: '/src/components/subtitles/ManualInputDialog.tsx' }
);
const VideoExtractDialog = lazyWithRetry(
  () => import('./VideoExtractDialog').then((m) => ({ default: m.VideoExtractDialog })),
  { label: 'VideoExtractDialog', reloadPath: '/src/components/subtitles/VideoExtractDialog.tsx' }
);
const BulkPasteDialog = lazyWithRetry(
  () => import('./BulkPasteDialog').then((m) => ({ default: m.BulkPasteDialog })),
  { label: 'BulkPasteDialog', reloadPath: '/src/components/subtitles/BulkPasteDialog.tsx' }
);
const FindDialog = lazyWithRetry(
  () => import('./FindDialog').then((m) => ({ default: m.FindDialog })),
  { label: 'FindDialog', reloadPath: '/src/components/subtitles/FindDialog.tsx' }
);
const DualSubSettingsDialog = lazyWithRetry(
  () => import('./DualSubSettingsDialog').then((m) => ({ default: m.DualSubSettingsDialog })),
  { label: 'DualSubSettingsDialog', reloadPath: '/src/components/subtitles/DualSubSettingsDialog.tsx' }
);
const GoToLineDialog = lazyWithRetry(
  () => import('./GoToLineDialog').then((m) => ({ default: m.GoToLineDialog })),
  { label: 'GoToLineDialog', reloadPath: '/src/components/subtitles/GoToLineDialog.tsx' }
);
const ShiftLinesDialog = lazyWithRetry(
  () => import('./ShiftLinesDialog').then((m) => ({ default: m.ShiftLinesDialog })),
  { label: 'ShiftLinesDialog', reloadPath: '/src/components/subtitles/ShiftLinesDialog.tsx' }
);
const SubtitleConfirmModals = lazyWithRetry(
  () => import('./SubtitleConfirmModals').then((m) => ({ default: m.SubtitleConfirmModals })),
  { label: 'SubtitleConfirmModals', reloadPath: '/src/components/subtitles/SubtitleConfirmModals.tsx' }
);
const QueuePanel = lazyWithRetry(
  () => import('./QueuePanel').then((m) => ({ default: m.QueuePanel })),
  { label: 'QueuePanel', reloadPath: '/src/components/subtitles/QueuePanel.tsx' }
);
const SubtitleTimeShiftBar = lazyWithRetry(
  () => import('./SubtitleTimeShiftBar').then((m) => ({ default: m.SubtitleTimeShiftBar })),
  { label: 'SubtitleTimeShiftBar', reloadPath: '/src/components/subtitles/SubtitleTimeShiftBar.tsx' }
);
const SubtitleQaPanel = lazyWithRetry(
  () => import('./SubtitleQaPanel').then((m) => ({ default: m.SubtitleQaPanel })),
  { label: 'SubtitleQaPanel', reloadPath: '/src/components/subtitles/SubtitleQaPanel.tsx' }
);
const DubbingStudioPanel = lazyWithRetry(
  () => import('./DubbingStudioPanel').then((m) => ({ default: m.DubbingStudioPanel })),
  { label: 'DubbingStudioPanel', reloadPath: '/src/components/subtitles/DubbingStudioPanel.tsx' }
);

interface SubtitleViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  isActive?: boolean;
  subtitlesSubView?: 'table' | 'manual-input' | 'video-extract';
  onNavigateSubView?: (subView: 'table' | 'manual-input' | 'video-extract') => void;
  onGoBack?: () => void;
  onAskAiExplain?: (req: Omit<ExplainNuanceRequest, 'id'>) => void;
}

export const SubtitleView = memo(({
  settings,
  onUpdateSettings,
  isActive = true,
  subtitlesSubView = 'table',
  onNavigateSubView,
  onGoBack,
  onAskAiExplain,
}: SubtitleViewProps) => {
  const { t } = useTranslation();

  const [project, setProject] = useState<SubtitleProject | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [activeTranslatingIndices, setActiveTranslatingIndices] = useState<number[]>([]);

  const [isTranslating, setIsTranslating] = useState(false);
  const stopRequestedRef = useRef(false);

  const [statusMessage, setStatusMessage] = useState<string>('');

  // Dialog States
  const [showManualInput, setShowManualInput] = useState<{
    chunk: SubtitleEntry[];
    rawResponse: string;
    errorMessage: string;
    draftText?: string;
  } | null>(null);

  const activeManualSessionRef = useRef<{
    chunk: SubtitleEntry[];
    rawResponse: string;
    errorMessage: string;
    draftText?: string;
  } | null>(null);

  const openManualInput = useCallback(
    (data: { chunk: SubtitleEntry[]; rawResponse: string; errorMessage: string; draftText?: string }) => {
      activeManualSessionRef.current = data;
      setShowManualInput(data);
      onNavigateSubView?.('manual-input');
    },
    [onNavigateSubView]
  );

  const handleDraftChange = useCallback((text: string) => {
    if (activeManualSessionRef.current) {
      activeManualSessionRef.current.draftText = text;
    }
  }, []);

  const subtitleActionsRef = useRef<{
    handleOpenFile?: (customPath?: string) => Promise<void>;
    handleTranslateAll?: (autoSaveAfter?: boolean) => Promise<void>;
    handleTranslateSelected?: () => Promise<void>;
    handleStopTranslation?: () => void;
    handleProcessDroppedPaths?: (paths: string[]) => Promise<void>;
  }>({});

  if (subtitlesSubView !== 'manual-input' && showManualInput) {
    setShowManualInput(null);
  }

  useEffect(() => {
    if (subtitlesSubView === 'manual-input' && !showManualInput) {
      if (activeManualSessionRef.current) {
        const session = activeManualSessionRef.current;
        queueMicrotask(() => setShowManualInput(session));
      } else {
        onNavigateSubView?.('table');
      }
    }
  }, [subtitlesSubView, showManualInput, onNavigateSubView]);

  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [showFindDialog, setShowFindDialog] = useState(false);
  const [showExportDialog, setShowExportDialog] = useState(false);
  const [showResumePrompt, setShowResumePrompt] = useState<string | null>(null);

  // Go to Line, Shift Lines, and Video Extract Dialog States
  const [showGoToLine, setShowGoToLine] = useState(false);
  const [showShiftLines, setShowShiftLines] = useState(false);
  const [showVideoExtract, setShowVideoExtract] = useState(false);
  const [extractVideoPath, setExtractVideoPath] = useState<string | null>(null);
  const activeVideoPathRef = useRef<string | null>(null);
  const [showClearAllConfirm, setShowClearAllConfirm] = useState(false);
  const [deleteEntriesConfirm, setDeleteEntriesConfirm] = useState<number[] | null>(null);

  // QA Panel, Timing/Glossary Tools & Undo/Redo history
  const [showQaPanel, setShowQaPanel] = useState(false);
  const [showToolsDrawer, setShowToolsDrawer] = useState(false);
  const [showTranslationPanel, setShowTranslationPanel] = useState(true);
  const [showDubbingPanel, setShowDubbingPanel] = useState(false);
  const [scrollToRowRequest, setScrollToRowRequest] = useState<{ index: number; seq: number } | null>(null);
  const scrollSeqRef = useRef(0);
  const [shorteningRowIndex, setShorteningRowIndex] = useState<number | null>(null);
  const [qaFilterOnlyIssues, setQaFilterOnlyIssues] = useState(false);
  const [undoState, setUndoState] = useState<SubtitleUndoState>(() => createSubtitleUndoState());
  const undoStateRef = useRef<SubtitleUndoState>(undoState);
  useEffect(() => {
    undoStateRef.current = undoState;
  }, [undoState]);

  const openVideoExtract = useCallback(
    (filePath: string | null) => {
      activeVideoPathRef.current = filePath;
      setExtractVideoPath(filePath);
      setShowVideoExtract(true);
      onNavigateSubView?.('video-extract');
    },
    [onNavigateSubView]
  );

  const handleVideoExtractCancel = useCallback(() => {
    setShowVideoExtract(false);
    setExtractVideoPath(null);
    activeVideoPathRef.current = null;
    if (onGoBack) {
      onGoBack();
    } else {
      onNavigateSubView?.('table');
    }
  }, [onGoBack, onNavigateSubView]);

  if (subtitlesSubView !== 'video-extract' && showVideoExtract) {
    setShowVideoExtract(false);
  }

  useEffect(() => {
    if (subtitlesSubView === 'video-extract' && !showVideoExtract) {
      const path = activeVideoPathRef.current;
      queueMicrotask(() => {
        setExtractVideoPath(path);
        setShowVideoExtract(true);
      });
    }
  }, [subtitlesSubView, showVideoExtract]);

  // Queue State
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [isQueueProcessing, setIsQueueProcessing] = useState(false);
  const [showQueuePanel, setShowQueuePanel] = useState(false);
  const stopQueueRequestedRef = useRef<boolean>(false);
  const isQueueProcessingRef = useRef<boolean>(false);
  const queueRef = useRef<QueueItem[]>(queue);
  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  // Drag & Drop State
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const html5DragCounter = useRef(0);
  const lastDropTimeRef = useRef<number>(0);

  const isActiveRef = useRef<boolean>(isActive);
  if (!isActive && isDraggingOver) {
    setIsDraggingOver(false);
  }
  useEffect(() => {
    isActiveRef.current = isActive;
    if (!isActive) {
      html5DragCounter.current = 0;
    }
  }, [isActive]);

  const projectRef = useRef<SubtitleProject | null>(project);
  useEffect(() => {
    projectRef.current = project;
  }, [project]);

  const showQueuePanelRef = useRef<boolean>(showQueuePanel);
  useEffect(() => {
    showQueuePanelRef.current = showQueuePanel;
  }, [showQueuePanel]);

  const commitProjectEntries = useCallback(
    (nextEntries: SubtitleEntry[], recordUndo = true) => {
      const current = projectRef.current;
      if (!current) return;
      if (recordUndo) {
        setUndoState((prev) => pushSubtitleUndoSnapshot(prev, current.entries));
      }
      const updatedProject = { ...current, entries: nextEntries };
      setProject(updatedProject);
      api.saveProgress(updatedProject);
    },
    []
  );

  const handleUndo = useCallback(() => {
    const current = projectRef.current;
    if (!current) return;
    const result = applySubtitleUndo(undoStateRef.current, current.entries);
    if (!result.entries) return;
    setUndoState(result.state);
    const updatedProject = { ...current, entries: result.entries };
    setProject(updatedProject);
    api.saveProgress(updatedProject);
    setStatusMessage(t('subtitles.undoAppliedStatus'));
  }, [t]);

  const handleRedo = useCallback(() => {
    const current = projectRef.current;
    if (!current) return;
    const result = applySubtitleRedo(undoStateRef.current, current.entries);
    if (!result.entries) return;
    setUndoState(result.state);
    const updatedProject = { ...current, entries: result.entries };
    setProject(updatedProject);
    api.saveProgress(updatedProject);
    setStatusMessage(t('subtitles.redoAppliedStatus'));
  }, [t]);

  // Global keydown shortcuts matching desktop subtitle apps (Ctrl+Z, Ctrl+Y, Ctrl+G, Ctrl+F, Ctrl+Shift+V, Ctrl+S, Ctrl+E, F5, Esc)
  useEffect(() => {
    if (!isActive) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (!isInput && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (
        !isInput &&
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        setShowGoToLine(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setShowFindDialog(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        setShowBulkPaste(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (project) {
          api.saveProgress(project);
          setStatusMessage(
            t('subtitles.savedProgress', { defaultValue: 'Translation progress saved' })
          );
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        if (project) {
          setShowExportDialog(true);
        }
        return;
      }
      if (!isInput && e.key === 'F5') {
        e.preventDefault();
        if (e.shiftKey) {
          void subtitleActionsRef.current.handleTranslateAll?.(false);
        } else {
          void subtitleActionsRef.current.handleTranslateSelected?.();
        }
        return;
      }
      if (e.key === 'Escape' && isTranslating) {
        e.preventDefault();
        subtitleActionsRef.current.handleStopTranslation?.();
        return;
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isActive, project, isTranslating, selectedIndices, t, handleUndo, handleRedo]);

  // Auto-save interval (e.g. every 5 minutes)
  useEffect(() => {
    if (!project) return;
    const interval = (settings.subtitles.auto_save_interval_mins || 5) * 60 * 1000;
    const timer = setInterval(() => {
      api.saveProgress(project);
    }, interval);
    return () => clearInterval(timer);
  }, [project, settings.subtitles.auto_save_interval_mins]);

  const handleGoToLine = (lineNumber: number) => {
    if (!project) return;
    const targetIdx = lineNumber - 1;
    if (targetIdx >= 0 && targetIdx < project.entries.length) {
      const entryId = project.entries[targetIdx].index;
      setSelectedIndices([entryId]);
      scrollSeqRef.current += 1;
      setScrollToRowRequest({ index: entryId, seq: scrollSeqRef.current });
      setStatusMessage(
        t('subtitles.jumpedToLine', {
          line: lineNumber,
          defaultValue: 'Jumped to line #{{line}}',
        })
      );
    }
  };

  const handleApplyShift = (startIndex: number, direction: 'down' | 'up') => {
    if (!project) return;
    const { updatedEntries, changed } = shiftTranslationsRange(project.entries, startIndex, direction);
    if (!changed) return;

    commitProjectEntries(updatedEntries);
    setStatusMessage(
      t('subtitles.shiftedLines', {
        direction:
          direction === 'down'
            ? t('subtitles.shiftDownShort', { defaultValue: '+1 down' })
            : t('subtitles.shiftUpShort', { defaultValue: '-1 up' }),
        line: startIndex + 1,
        defaultValue: 'Shifted lines ({{direction}}) from line #{{line}}',
      })
    );
  };

  // Process Dropped Subtitle & Video Files
  const handleProcessDroppedPaths = async (paths: string[]) => {
    if (!paths || paths.length === 0 || !isActiveRef.current) return;

    // Prevent duplicate triggers if both Tauri and HTML5 fire
    const now = Date.now();
    if (now - lastDropTimeRef.current < 400) return;
    lastDropTimeRef.current = now;

    const { subtitlePaths, allValidPaths, invalidPaths } = categorizeDroppedFiles(paths);

    if (allValidPaths.length === 0) {
      soundEffects.playErrorTone();
      setStatusMessage(t('subtitles.unsupportedDropFormat'));
      logger.warn('SubtitleView', 'Dropped unsupported files', invalidPaths);
      return;
    }

    if (allValidPaths.length === 1) {
      const singlePath = allValidPaths[0];
      const fileName = extractFileNameFromPath(singlePath);

      if (isVideoFilePath(singlePath)) {
        soundEffects.playSuccessChime();
        await subtitleActionsRef.current.handleOpenFile?.(singlePath);
        return;
      }

      // If Queue Panel is currently open, user might want to add to queue
      if (showQueuePanelRef.current) {
        const newItems = createQueueItemsFromPaths([singlePath]);
        setQueue((prev) => [...prev, ...newItems]);
        soundEffects.playSuccessChime();
        setStatusMessage(t('subtitles.fileAddedToQueue', { name: fileName }));
        if (!projectRef.current) {
          await subtitleActionsRef.current.handleOpenFile?.(singlePath);
        }
      } else {
        // Direct open in editor
        soundEffects.playSuccessChime();
        await subtitleActionsRef.current.handleOpenFile?.(singlePath);
      }
      return;
    }

    // Multiple files dropped (batch queue processing)
    const newItems = createQueueItemsFromPaths(allValidPaths);
    setQueue((prev) => [...prev, ...newItems]);
    setShowQueuePanel(true);
    soundEffects.playSuccessChime();
    setStatusMessage(t('subtitles.multipleFilesAddedToQueue', { count: allValidPaths.length }));

    // If no project loaded and first file is a subtitle file, load it into the editor
    if (!projectRef.current && subtitlePaths.length > 0) {
      await subtitleActionsRef.current.handleOpenFile?.(subtitlePaths[0]);
    }
  };

  // Register Tauri 2 Native Window/Webview Drag & Drop Listener
  useEffect(() => {
    const lifecycle: { mounted: boolean; unlistenFn: (() => void) | null } = {
      mounted: true,
      unlistenFn: null,
    };

    const setupTauriDropListener = async () => {
      try {
        const internals = (globalThis as unknown as {
          __TAURI_INTERNALS__?: {
            metadata?: {
              currentWebview?: { label?: string };
              currentWindow?: { label?: string };
            };
          };
        }).__TAURI_INTERNALS__;

        if (!internals) return;

        let cleanup: (() => void) | undefined;

        // 1. Try getCurrentWebview().onDragDropEvent
        try {
          const { getCurrentWebview } = await import('@tauri-apps/api/webview');
          const webview = getCurrentWebview();
          if (webview && typeof webview.onDragDropEvent === 'function') {
            cleanup = await webview.onDragDropEvent((event) => {
              if (!lifecycle.mounted || !isActiveRef.current) return;
              const payload = event.payload;
              if (payload.type === 'enter') {
                if (payload.paths && payload.paths.length > 0) {
                  setIsDraggingOver(true);
                }
              } else if (payload.type === 'over') {
                // Keep active state if already dragging files
              } else if (payload.type === 'drop') {
                setIsDraggingOver(false);
                html5DragCounter.current = 0;
                if (payload.paths && payload.paths.length > 0) {
                  void subtitleActionsRef.current.handleProcessDroppedPaths?.(payload.paths);
                }
              } else if (payload.type === 'leave') {
                setIsDraggingOver(false);
                html5DragCounter.current = 0;
              }
            });
          }
        } catch (wvErr) {
          logger.warn('SubtitleView', 'getCurrentWebview onDragDropEvent fallback', wvErr);
        }

        // 2. Fallback to getCurrentWindow().onDragDropEvent
        if (!cleanup) {
          try {
            const win = getCurrentWindow();
            if (win && typeof win.onDragDropEvent === 'function') {
              cleanup = await win.onDragDropEvent((event) => {
                if (!lifecycle.mounted || !isActiveRef.current) return;
                const payload = event.payload;
                if (payload.type === 'enter') {
                  if (payload.paths && payload.paths.length > 0) {
                    setIsDraggingOver(true);
                  }
                } else if (payload.type === 'over') {
                  // Keep active state if already dragging files
                } else if (payload.type === 'drop') {
                  setIsDraggingOver(false);
                  html5DragCounter.current = 0;
                  if (payload.paths && payload.paths.length > 0) {
                    void subtitleActionsRef.current.handleProcessDroppedPaths?.(payload.paths);
                  }
                } else if (payload.type === 'leave') {
                  setIsDraggingOver(false);
                  html5DragCounter.current = 0;
                }
              });
            }
          } catch (winErr) {
            logger.warn('SubtitleView', 'getCurrentWindow onDragDropEvent fallback', winErr);
          }
        }

        if (lifecycle.mounted && cleanup) {
          lifecycle.unlistenFn = cleanup;
        } else if (cleanup) {
          cleanup();
        }
      } catch (err) {
        logger.warn('SubtitleView', 'Tauri drag-drop setup failed', err);
      }
    };

    setupTauriDropListener();

    return () => {
      lifecycle.mounted = false;
      if (lifecycle.unlistenFn) {
        try {
          lifecycle.unlistenFn();
        } catch (err) {
          logger.warn('SubtitleView', 'Failed to unlisten drag-drop event', err);
        }
      }
    };
  }, []);

  // HTML5 Drag & Drop Fallback Handlers (strictly external file drops, ignoring text selection)
  const isEventWithFiles = (e: React.DragEvent): boolean => {
    return isDragEventWithFiles(e.dataTransfer?.types, e.dataTransfer?.items);
  };

  const handleHtml5DragEnter = (e: React.DragEvent) => {
    if (!isActiveRef.current || !isEventWithFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    html5DragCounter.current += 1;
    setIsDraggingOver(true);
  };

  const handleHtml5DragOver = (e: React.DragEvent) => {
    if (!isActiveRef.current || !isEventWithFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleHtml5DragLeave = (e: React.DragEvent) => {
    if (!isActiveRef.current || !isEventWithFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    html5DragCounter.current = Math.max(0, html5DragCounter.current - 1);
    if (html5DragCounter.current === 0) {
      setIsDraggingOver(false);
    }
  };

  const handleHtml5Drop = (e: React.DragEvent) => {
    if (!isActiveRef.current || !isEventWithFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    html5DragCounter.current = 0;
    setIsDraggingOver(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const paths: string[] = [];
      for (let i = 0; i < e.dataTransfer.files.length; i++) {
        const file = e.dataTransfer.files[i];
        const p = (file as unknown as { path?: string }).path;
        if (p) {
          paths.push(p);
        }
      }
      if (paths.length > 0) {
        handleProcessDroppedPaths(paths);
      }
    }
  };

  // Open Subtitle File
  const handleOpenFile = async (customPath?: string) => {
    let filePath = customPath;
    if (!filePath) {
      const selected = await open({
        multiple: false,
        filters: [
          {
            name: t('subtitles.fileDialogFilterName', {
              defaultValue: 'Subtitles & Video Containers',
            }),
            extensions: ['srt', 'ass', 'ssa', 'vtt', 'mkv', 'mp4', 'webm', 'avi'],
          },
        ],
      });
      if (typeof selected === 'string') {
        filePath = selected;
      }
    }

    if (!filePath) return;

    if (isVideoFilePath(filePath)) {
      try {
        const hasProgress = await api.checkProgress(filePath);
        if (hasProgress) {
          setShowResumePrompt(filePath);
          return;
        }
      } catch (err: unknown) {
        logger.warn('SubtitleView', 'Failed to check video progress', err);
      }
      await processVideoSubtitleExtraction(filePath);
      return;
    }

    try {
      setStatusMessage(
        t('subtitles.loadingFilePath', {
          path: filePath,
          defaultValue: 'Loading file: {{path}}...',
        })
      );
      const hasProgress = await api.checkProgress(filePath);
      if (hasProgress) {
        setShowResumePrompt(filePath);
        return;
      }

      await loadProjectDirect(filePath);
    } catch (err: unknown) {
      setStatusMessage(
        t('subtitles.loadFileError', {
          error: String(err),
          defaultValue: 'File loading error: {{error}}',
        })
      );
    }
  };

  const processVideoSubtitleExtraction = async (filePath: string) => {
    try {
      setStatusMessage(
        t('subtitles.scanningVideoTracks', { defaultValue: 'Detecting subtitle tracks in video...' })
      );
      const tracks = await api.listVideoSubtitleTracks(filePath);
      if (tracks.length === 1) {
        const codecLower = (tracks[0].codec_name || '').toLowerCase();
        const isGraphic =
          codecLower.includes('pgs') ||
          codecLower.includes('dvd') ||
          codecLower.includes('vob');

        if (!isGraphic) {
          const trackLabel =
            tracks[0].display_name ||
            tracks[0].language ||
            tracks[0].codec_name.toUpperCase();
          setStatusMessage(
            t('subtitles.extractingSingleTrack', {
              defaultValue: 'Detected 1 subtitle track ({{name}}). Extracting...',
              name: trackLabel,
            })
          );
          const extractedPath = await api.extractVideoSubtitles(
            filePath,
            tracks[0].track_index,
            undefined,
            tracks[0].codec_name
          );
          await handleSubtitlesExtracted(extractedPath, filePath);
          return;
        }
      }
    } catch (err: unknown) {
      logger.warn('SubtitleView', 'Auto-scan of video subtitle tracks failed', err);
    }

    openVideoExtract(filePath);
  };

  const loadProjectDirect = async (filePath: string) => {
    const loaded = await api.loadSubtitles(filePath);
    setProject(loaded);
    setUndoState(createSubtitleUndoState());
    setQaFilterOnlyIssues(false);
    setSelectedIndices(loaded.entries.length > 0 ? [loaded.entries[0].index] : []);
    setStatusMessage(
      t('subtitles.loadedSuccessCount', {
        count: loaded.entries.length,
        defaultValue: 'Successfully loaded {{count}} subtitles',
      })
    );
  };

  const handleSubtitlesExtracted = async (extractedPath: string, originVideoPath?: string) => {
    setShowVideoExtract(false);
    setExtractVideoPath(null);
    activeVideoPathRef.current = null;
    if (onGoBack) {
      onGoBack();
    } else {
      onNavigateSubView?.('table');
    }
    try {
      const loaded = await api.loadSubtitles(extractedPath);
      if (originVideoPath) {
        loaded.origin_video_file = originVideoPath;
        const ext = loaded.format || (extractedPath.toLowerCase().endsWith('.srt') ? 'srt' : 'ass');
        loaded.source_file = originVideoPath.replace(/\.[^.]+$/, `.${ext}`);
      }
      setProject(loaded);
      setUndoState(createSubtitleUndoState());
      setQaFilterOnlyIssues(false);
      setSelectedIndices(loaded.entries.length > 0 ? [loaded.entries[0].index] : []);
      setStatusMessage(
        t('subtitles.loadedSuccessCount', {
          count: loaded.entries.length,
          defaultValue: 'Successfully loaded {{count}} subtitles',
        })
      );
      void api.saveProgress(loaded);
    } catch (err: unknown) {
      setStatusMessage(
        t('subtitles.loadExtractedError', {
          error: String(err),
          defaultValue: 'Failed to load extracted subtitles: {{error}}',
        })
      );
      logger.error('SubtitleView', 'Failed to load extracted subtitles', err);
    }
  };

  const handleResumeProgress = async (resume: boolean) => {
    if (!showResumePrompt) return;
    const path = showResumePrompt;
    setShowResumePrompt(null);

    if (resume) {
      try {
        const loaded = await api.loadProgress(path);
        setProject(loaded);
        setUndoState(createSubtitleUndoState());
        setQaFilterOnlyIssues(false);
        setSelectedIndices(loaded.entries.length > 0 ? [loaded.entries[0].index] : []);
        setStatusMessage(
          t('subtitles.resumedProjectStatus', {
            count: loaded.entries.length,
            defaultValue: 'Resumed project state ({{count}} subtitles)',
          })
        );
      } catch (err: unknown) {
        setStatusMessage(
          t('subtitles.resumeErrorFallback', {
            error: String(err),
            defaultValue: 'Resume failed: {{error}}, loading directly...',
          })
        );
        if (isVideoFilePath(path)) {
          await processVideoSubtitleExtraction(path);
        } else {
          await loadProjectDirect(path);
        }
      }
    } else {
      if (isVideoFilePath(path)) {
        await processVideoSubtitleExtraction(path);
      } else {
        await loadProjectDirect(path);
      }
    }
  };

  const handleSelectIndex = (index: number, isMulti: boolean, isRange: boolean) => {
    if (isRange && selectedIndices.length > 0) {
      const last = selectedIndices[selectedIndices.length - 1];
      const start = Math.min(last, index);
      const end = Math.max(last, index);
      const range: number[] = [];
      for (let i = start; i <= end; i++) range.push(i);
      setSelectedIndices(range);
    } else if (isMulti) {
      if (selectedIndices.includes(index)) {
        setSelectedIndices(selectedIndices.filter((i) => i !== index));
      } else {
        setSelectedIndices([...selectedIndices, index]);
      }
    } else {
      setSelectedIndices([index]);
    }
  };

  const handleEditCell = (index: number, field: 'original' | 'translated', value: string) => {
    if (!project) return;
    const updatedEntries = project.entries.map((e) => {
      if (e.index === index) {
        const copy = { ...e };
        if (field === 'original') copy.original_text = value;
        if (field === 'translated') {
          copy.translated_text = value;
          copy.is_translated = true;
          copy.is_edited = true;
        }
        return copy;
      }
      return e;
    });

    commitProjectEntries(updatedEntries);
  };

  const handleShiftTranslationsUp = (indices: number[]) => {
    if (!project || indices.length === 0) return;
    const { updatedEntries, newIndices, changed } = shiftTranslationsByIndices(project.entries, indices, 'up');
    if (!changed) return;

    commitProjectEntries(updatedEntries);
    setSelectedIndices(newIndices);
    setStatusMessage(t('subtitles.shiftedUpStatus', { defaultValue: 'Shifted translations up by 1 row' }));
  };

  const handleShiftTranslationsDown = (indices: number[]) => {
    if (!project || indices.length === 0) return;
    const { updatedEntries, newIndices, changed } = shiftTranslationsByIndices(project.entries, indices, 'down');
    if (!changed) return;

    commitProjectEntries(updatedEntries);
    setSelectedIndices(newIndices);
    setStatusMessage(t('subtitles.shiftedDownStatus', { defaultValue: 'Shifted translations down by 1 row' }));
  };

  const handleDeleteTranslations = (indices: number[]) => {
    if (!project) return;
    const updated = project.entries.map((e) => {
      if (indices.includes(e.index)) {
        return { ...e, translated_text: '', is_translated: false, is_edited: false };
      }
      return e;
    });

    commitProjectEntries(updated);
    setStatusMessage(
      t('subtitles.clearedRowsStatus', {
        count: indices.length,
        defaultValue: 'Cleared translation for {{count}} rows',
      })
    );
  };

  const handleClearSelection = () => {
    setSelectedIndices([]);
    setStatusMessage(t('subtitles.selectionCleared', { defaultValue: 'Selection cleared' }));
  };

  const handleSelectAll = () => {
    if (!project) return;
    setSelectedIndices(project.entries.map((e) => e.index));
    setStatusMessage(
      t('subtitles.allSelected', {
        defaultValue: 'Selected all rows ({{count}})',
        count: project.entries.length,
      })
    );
  };

  const handleManualInputSelected = (indices: number[]) => {
    if (!project || indices.length === 0) return;
    const chunk = project.entries.filter((e) => indices.includes(e.index));
    if (chunk.length === 0) return;
    const rawResponse = chunk
      .map(
        (e, idx) =>
          `${idx + 1}. ${
            e.translated_text
              ? e.translated_text.replace(/\n/g, ' ')
              : e.original_text.replace(/\n/g, ' ')
          }`
      )
      .join('\n');
    openManualInput({
      chunk,
      rawResponse,
      errorMessage: '',
    });
  };

  const handleBulkPasteFromIndex = (index: number) => {
    if (!project) return;
    setSelectedIndices([index]);
    setShowBulkPaste(true);
  };

  const handleClearAllTranslations = () => {
    if (!project) return;
    setShowClearAllConfirm(true);
  };

  const confirmClearAllTranslations = () => {
    if (!project) return;
    const updatedEntries = project.entries.map((e) => ({
      ...e,
      translated_text: '',
      is_translated: false,
      is_edited: false,
    }));
    commitProjectEntries(updatedEntries);
    setShowClearAllConfirm(false);
    setStatusMessage(
      t('subtitles.allTranslationsCleared', { defaultValue: 'Cleared all translations in project' })
    );
  };

  const handleDeleteEntriesRequest = (indices: number[]) => {
    if (!project || indices.length === 0) return;
    setDeleteEntriesConfirm(indices);
  };

  const confirmDeleteEntries = () => {
    if (!project || !deleteEntriesConfirm) return;
    const indices = deleteEntriesConfirm;
    const indexSet = new Set(indices);
    const deletedEntries = project.entries.filter((e) => indexSet.has(e.index));
    const filtered = project.entries.filter((e) => !indexSet.has(e.index));
    const reindexed = filtered.map((e, i) => ({ ...e, index: i + 1 }));

    commitProjectEntries(reindexed);
    setSelectedIndices(
      reindexed.length > 0 ? [Math.min(indices[0], reindexed.length)] : []
    );
    setDeleteEntriesConfirm(null);

    if (settings.subtitles.smart_cleanup_enabled !== false && deletedEntries.length > 0) {
      const { updatedRules, learnedNewCount } = learnCleanupRulesFromDeletion(
        project,
        deletedEntries,
        settings.subtitles.learned_cleanup_rules || []
      );
      onUpdateSettings({
        ...settings,
        subtitles: {
          ...settings.subtitles,
          learned_cleanup_rules: updatedRules,
        },
      });
      setStatusMessage(
        learnedNewCount > 0
          ? t('subtitles.deletedEntriesLearnedMsg', {
              count: indices.length,
              learned: learnedNewCount,
            })
          : t('subtitles.deletedEntriesMsg', {
              defaultValue: 'Permanently deleted {{count}} subtitles',
              count: indices.length,
            })
      );
    } else {
      setStatusMessage(
        t('subtitles.deletedEntriesMsg', {
          defaultValue: 'Permanently deleted {{count}} subtitles',
          count: indices.length,
        })
      );
    }
  };

  const handleBulkPaste = (pastedLines: string[]) => {
    if (!project || selectedIndices.length === 0) return;
    const startIdx = selectedIndices[0] - 1; // 0-based

    const updated = project.entries.map((e) => ({ ...e }));
    let appliedCount = 0;
    for (let i = 0; i < pastedLines.length && startIdx + i < updated.length; i++) {
      updated[startIdx + i].translated_text = pastedLines[i];
      updated[startIdx + i].is_translated = true;
      updated[startIdx + i].is_edited = true;
      appliedCount++;
    }

    commitProjectEntries(updated);
    setShowBulkPaste(false);
    setStatusMessage(
      t('subtitles.bulkPastedStatus', {
        count: appliedCount,
        defaultValue: 'Successfully pasted {{count}} translated lines',
      })
    );
  };

  const handleFind = (query: string, matchCase: boolean, direction: 'forward' | 'backward') => {
    if (!project || !query) return;
    const current = selectedIndices.length > 0 ? selectedIndices[0] - 1 : 0;
    const len = project.entries.length;

    let foundIdx = -1;
    if (direction === 'forward') {
      for (let i = 1; i <= len; i++) {
        const checkIdx = (current + i) % len;
        const entry = project.entries[checkIdx];
        const matchOrig = matchCase
          ? entry.original_text.includes(query)
          : entry.original_text.toLowerCase().includes(query.toLowerCase());
        const matchTrans = matchCase
          ? entry.translated_text.includes(query)
          : entry.translated_text.toLowerCase().includes(query.toLowerCase());
        if (matchOrig || matchTrans) {
          foundIdx = checkIdx;
          break;
        }
      }
    } else {
      for (let i = 1; i <= len; i++) {
        const checkIdx = (current - i + len) % len;
        const entry = project.entries[checkIdx];
        const matchOrig = matchCase
          ? entry.original_text.includes(query)
          : entry.original_text.toLowerCase().includes(query.toLowerCase());
        const matchTrans = matchCase
          ? entry.translated_text.includes(query)
          : entry.translated_text.toLowerCase().includes(query.toLowerCase());
        if (matchOrig || matchTrans) {
          foundIdx = checkIdx;
          break;
        }
      }
    }

    if (foundIdx !== -1) {
      setSelectedIndices([project.entries[foundIdx].index]);
      setStatusMessage(
        t('subtitles.foundAtRowStatus', {
          row: project.entries[foundIdx].index,
          defaultValue: 'Found at row #{{row}}',
        })
      );
    } else {
      setStatusMessage(
        t('subtitles.phraseNotFoundStatus', {
          query,
          defaultValue: 'Phrase not found: "{{query}}"',
        })
      );
    }
  };

  const {
    handleTranslateSelected,
    handleTranslateAll,
    handleStopTranslation,
    handleStopQueue,
    handleStartQueue,
    handleManualInputSubmit,
    handleManualInputSkip,
    handleManualInputCancel,
  } = useSubtitleTranslation({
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
  });

  useEffect(() => {
    subtitleActionsRef.current = {
      handleOpenFile,
      handleTranslateAll,
      handleTranslateSelected,
      handleStopTranslation,
      handleProcessDroppedPaths,
    };
  });

  const handleExport = async (options: {
    outputPath: string;
    useTranslated: boolean;
    mergeDual: boolean;
    secondaryOnTop: boolean;
    secondaryScale: number;
    secondaryAlpha: number;
    lineCharLimit: number;
  }) => {
    if (!project) return;
    try {
      await api.exportSubtitles({
        outputPath: options.outputPath,
        project,
        useTranslated: options.useTranslated,
        mergeDual: options.mergeDual,
        secondaryOnTop: options.secondaryOnTop,
        secondaryScale: options.secondaryScale,
        secondaryAlpha: options.secondaryAlpha,
        lineCharLimit: options.lineCharLimit,
      });
      setStatusMessage(
        t('subtitles.exportedToStatus', {
          path: options.outputPath,
          defaultValue: 'Exported subtitles to: {{path}}',
        })
      );
    } catch (e: unknown) {
      setStatusMessage(
        t('subtitles.exportErrorShort', {
          error: String(e),
          defaultValue: 'Export error: {{error}}',
        })
      );
    }
  };

  const isAssProject =
    project?.format?.toLowerCase() === 'ass' || project?.format?.toLowerCase() === 'ssa';

  const qaSummary = useMemo(
    () =>
      analyzeSubtitleQa(project?.entries ?? [], {
        maxLineChars: settings.subtitles.line_char_limit || 42,
        glossaryEntries: settings.translation.glossary_enabled
          ? settings.translation.glossary_entries
          : undefined,
        sourceLang: settings.translation.source_language,
        targetLang: settings.translation.target_language,
        isAssFormat: isAssProject,
      }),
    [
      project?.entries,
      settings.subtitles.line_char_limit,
      settings.translation.glossary_enabled,
      settings.translation.glossary_entries,
      settings.translation.source_language,
      settings.translation.target_language,
      isAssProject,
    ]
  );

  const glossaryCandidates = useMemo(
    () =>
      showToolsDrawer && project
        ? discoverGlossaryCandidates(project.entries, settings.translation.glossary_entries || [], 2)
        : [],
    [showToolsDrawer, project, settings.translation.glossary_entries]
  );

  const [cleanupDismissedFile, setCleanupDismissedFile] = useState<string | null>(null);

  const cleanupAnalysis = useMemo(() => {
    if (!project) {
      return {
        context: { seriesKey: '', authorKey: '', displaySeries: '', displayAuthor: '' },
        candidates: [] as CleanupCandidate[],
        byRow: new Map<number, CleanupCandidate>(),
        summaryCounts: { music: 0, empty: 0, style: 0, outro: 0, learnedText: 0 },
      };
    }
    return analyzeSubtitleCleanup(
      project,
      settings.subtitles.learned_cleanup_rules || [],
      settings.subtitles.smart_cleanup_enabled !== false
    );
  }, [project, settings.subtitles.learned_cleanup_rules, settings.subtitles.smart_cleanup_enabled]);

  const handleApplySmartCleanup = useCallback(() => {
    if (!project || cleanupAnalysis.candidates.length === 0) return;
    const targetIndices = new Set(cleanupAnalysis.candidates.map((c) => c.entryIndex));
    const deletedEntries = project.entries.filter((e) => targetIndices.has(e.index));
    if (deletedEntries.length === 0) return;

    const reindexed = project.entries
      .filter((e) => !targetIndices.has(e.index))
      .map((e, i) => ({ ...e, index: i + 1 }));

    commitProjectEntries(reindexed);
    setSelectedIndices((prev) => prev.filter((idx) => !targetIndices.has(idx)));

    if (settings.subtitles.smart_cleanup_enabled !== false) {
      const { updatedRules } = learnCleanupRulesFromDeletion(
        project,
        deletedEntries,
        settings.subtitles.learned_cleanup_rules || []
      );
      onUpdateSettings({
        ...settings,
        subtitles: {
          ...settings.subtitles,
          learned_cleanup_rules: updatedRules,
        },
      });
    }

    soundEffects.playSuccessChime();
    setStatusMessage(
      t('subtitles.smartCleanupAppliedMsg', {
        count: deletedEntries.length,
      })
    );
  }, [project, cleanupAnalysis.candidates, commitProjectEntries, settings, onUpdateSettings, t]);

  const handleSelectSmartCleanup = useCallback(() => {
    if (cleanupAnalysis.candidates.length === 0) return;
    const indices = cleanupAnalysis.candidates.map((c) => c.entryIndex);
    setSelectedIndices(indices);
    setScrollToRowRequest((prev) => ({ index: indices[0], seq: (prev?.seq ?? 0) + 1 }));
  }, [cleanupAnalysis.candidates]);

  const handleIgnoreCleanupCandidate = useCallback(
    (candidate: CleanupCandidate) => {
      const updatedRules = ignoreCleanupCandidate(
        candidate,
        cleanupAnalysis.context,
        settings.subtitles.learned_cleanup_rules || []
      );
      onUpdateSettings({
        ...settings,
        subtitles: {
          ...settings.subtitles,
          learned_cleanup_rules: updatedRules,
        },
      });
    },
    [cleanupAnalysis.context, settings, onUpdateSettings]
  );

  const qaIssuesByRow = useMemo(() => {
    const map = new Map<number, SubtitleQaIssue[]>();
    for (const issue of qaSummary.issues) {
      const list = map.get(issue.entryIndex);
      if (list) list.push(issue);
      else map.set(issue.entryIndex, [issue]);
    }
    return map;
  }, [qaSummary.issues]);

  const displayedEntries = useMemo(() => {
    if (!project) return [];
    if (!qaFilterOnlyIssues) return project.entries;
    return project.entries.filter((e) => qaSummary.affectedIndices.has(e.index));
  }, [project, qaFilterOnlyIssues, qaSummary.affectedIndices]);

  const handleQaAutoFixAll = useCallback(() => {
    if (!project) return;
    const { updatedEntries, fixedCount } = applySubtitleQaAutoFix(
      project.entries,
      qaSummary.issues,
      {
        maxLineChars: settings.subtitles.line_char_limit || 42,
        isAssFormat: isAssProject,
      }
    );
    if (fixedCount === 0) return;
    commitProjectEntries(updatedEntries);
    setStatusMessage(t('subtitles.qaAutoFixedStatus', { count: fixedCount }));
  }, [
    project,
    qaSummary.issues,
    settings.subtitles.line_char_limit,
    isAssProject,
    commitProjectEntries,
    t,
  ]);

  const handleTimeShift = useCallback(
    (deltaMs: number, onlySelected: boolean) => {
      if (!project) return;
      const { updatedEntries, shiftedCount } = shiftSubtitleTimings(
        project.entries,
        deltaMs,
        onlySelected ? selectedIndices : undefined
      );
      if (shiftedCount === 0) return;
      commitProjectEntries(updatedEntries);
      setStatusMessage(
        t('subtitles.timeShiftedStatus', {
          ms: deltaMs > 0 ? `+${deltaMs}` : `${deltaMs}`,
          count: shiftedCount,
        })
      );
    },
    [project, selectedIndices, commitProjectEntries, t]
  );

  const handleApplyTmPrefill = useCallback(() => {
    if (!project) return;
    const glossaryFingerprint = computeGlossaryFingerprint(
      Boolean(settings.translation.glossary_enabled),
      settings.translation.glossary_entries
    );
    const { updatedEntries, filledCount } = applyTranslationMemoryToSubtitles(
      project.entries,
      translationMemory,
      {
        sourceLang: settings.translation.source_language,
        targetLang: settings.translation.target_language,
        provider: settings.translation.active_provider,
        glossaryFingerprint,
      }
    );
    if (filledCount === 0) {
      setStatusMessage(t('subtitles.tmPrefillNoneStatus'));
      return;
    }
    commitProjectEntries(updatedEntries);
    setStatusMessage(t('subtitles.tmPrefillAppliedStatus', { count: filledCount }));
  }, [project, settings.translation, commitProjectEntries, t]);

  const handleAddDiscoveredGlossary = useCallback(
    (source: string, target: string) => {
      const result = upsertGlossaryEntry(settings.translation.glossary_entries, {
        source,
        target,
        source_lang: settings.translation.source_language,
        target_lang: settings.translation.target_language,
      });
      if (!result) return;
      onUpdateSettings({
        ...settings,
        translation: {
          ...settings.translation,
          glossary_enabled: true,
          glossary_entries: result.entries,
        },
      });
      setStatusMessage(
        t('subtitles.glossaryCandidateAddedStatus', { source, target })
      );
    },
    [settings, onUpdateSettings, t]
  );

  const handleShortenHighCps = useCallback(
    async (entryIndex: number) => {
      if (!project) return;
      const entry = project.entries.find((e) => e.index === entryIndex);
      if (!entry || !entry.translated_text.trim()) return;

      setShorteningRowIndex(entryIndex);
      try {
        const leadingAss = entry.translated_text.trim().match(/^((?:\{\\[^}]*\})+)/)?.[1] || '';
        const body = entry.translated_text.trim().slice(leadingAss.length).trim();
        const durationSec = Math.max(0.5, (entry.end_ms - entry.start_ms) / 1000);
        const maxChars = Math.max(16, Math.floor(durationSec * 20));
        const prompt = `Condense this subtitle line to at most ${maxChars} characters while keeping the exact meaning and language. Output ONLY the shortened subtitle text:\n${body}`;

        const shortened = await api.translateText(
          prompt,
          settings.translation.target_language,
          settings.translation.target_language,
          settings.translation.active_provider
        );
        const cleaned = shortened.trim().replace(/^["']|["']$/g, '').trim();
        if (!cleaned) return;

        const nextEntries = project.entries.map((e) =>
          e.index === entryIndex
            ? {
                ...e,
                translated_text: `${leadingAss}${cleaned}`,
                is_edited: true,
              }
            : e
        );
        commitProjectEntries(nextEntries);
        setStatusMessage(t('subtitles.qaShortenedStatus', { row: entryIndex }));
      } catch (err) {
        setStatusMessage(t('subtitles.qaShortenErrorStatus', { error: String(err) }));
      } finally {
        setShorteningRowIndex(null);
      }
    },
    [project, settings.translation, commitProjectEntries, t]
  );

  const handleJumpToQaRow = useCallback((entryIndex: number) => {
    setSelectedIndices([entryIndex]);
    scrollSeqRef.current += 1;
    setScrollToRowRequest({ index: entryIndex, seq: scrollSeqRef.current });
  }, []);

  const dubbing = useSubtitleDubbing({
    project,
    settings,
    selectedIndices,
    commitProjectEntries,
    setSelectedIndices,
    setProject,
    setStatusMessage,
    onJumpToRow: handleJumpToQaRow,
    t,
  });

  const dubbedCount = useMemo(() => {
    if (!project) return 0;
    let count = 0;
    for (let i = 0; i < project.entries.length; i++) {
      if (project.entries[i].audio_file) count++;
    }
    return count;
  }, [project]);

  const translatedCount = useMemo(() => {
    if (!project) return 0;
    let count = 0;
    for (let i = 0; i < project.entries.length; i++) {
      if (project.entries[i].is_translated) count++;
    }
    return count;
  }, [project]);
  const totalCount = project ? project.entries.length : 0;
  const progressPct = totalCount > 0 ? (translatedCount / totalCount) * 100 : 0;

  if (subtitlesSubView === 'manual-input' && showManualInput) {
    return (
      <div className="flex flex-col flex-1 h-full min-h-0 overflow-hidden p-0 bg-[var(--bg)]">
        <Suspense fallback={null}>
          <ManualInputDialog
            chunk={showManualInput.chunk}
            rawResponse={showManualInput.rawResponse}
            errorMessage={showManualInput.errorMessage}
            initialDraftText={showManualInput.draftText}
            onDraftChange={handleDraftChange}
            onSubmit={handleManualInputSubmit}
            onSkip={handleManualInputSkip}
            onCancel={handleManualInputCancel}
            targetLang={settings.translation.target_language}
            promptProfile={settings.subtitles.prompt_profile}
            customPrompt={settings.subtitles.custom_prompt}
          />
        </Suspense>
      </div>
    );
  }

  if (subtitlesSubView === 'video-extract' && showVideoExtract) {
    return (
      <div className="flex flex-col h-full overflow-hidden p-3 bg-[var(--bg)]">
        <Suspense fallback={null}>
          <VideoExtractDialog
            initialVideoPath={extractVideoPath}
            onSubtitlesExtracted={handleSubtitlesExtracted}
            onCancel={handleVideoExtractCancel}
          />
        </Suspense>
      </div>
    );
  }

  return (
    <div
      className="flex flex-col flex-1 h-full min-h-0 overflow-hidden p-0 gap-0 relative"
      onDragEnter={handleHtml5DragEnter}
      onDragOver={handleHtml5DragOver}
      onDragLeave={handleHtml5DragLeave}
      onDrop={handleHtml5Drop}
    >
      {/* Drag & Drop Visual Overlay */}
      {isDraggingOver && (
        <div
          className="absolute inset-0 z-50 rounded-xl flex flex-col items-center justify-center p-6 text-center pointer-events-none select-none transition-all duration-150 animate-in fade-in"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--bg) 88%, transparent)',
            backdropFilter: 'blur(8px)',
            border: '2px dashed var(--accent)',
            boxShadow: '0 0 30px color-mix(in srgb, var(--accent) 30%, transparent)',
          }}
        >
          <div className="flex flex-col items-center gap-3 max-w-md pointer-events-none select-none">
            <div
              className="w-16 h-16 rounded-2xl flex items-center justify-center shadow-lg animate-pulse"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent) 15%, transparent)',
                border: '1px solid color-mix(in srgb, var(--accent) 35%, transparent)',
              }}
            >
              <UploadCloud size={32} color="var(--accent)" />
            </div>
            <div className="flex flex-col gap-1">
              <h3 className="text-lg font-bold text-[var(--fg-heading)]">
                {t('subtitles.dropTitle')}
              </h3>
              <p className="text-xs text-[var(--fg-dim)]">
                {t('subtitles.dropSubtitle')}
              </p>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap justify-center mt-1">
              {['.SRT', '.ASS', '.SSA', '.MKV', '.MP4', '.WEBM', '.AVI', '.MOV'].map((ext) => (
                <span
                  key={ext}
                  className="px-2 py-0.5 rounded text-[11px] font-mono font-medium tracking-wide"
                  style={{
                    backgroundColor: 'var(--panel)',
                    border: '1px solid var(--border)',
                    color: 'var(--fg)',
                  }}
                >
                  {ext}
                </span>
              ))}
            </div>
            <p className="text-[11px] text-[var(--fg-dim)] opacity-75 mt-1">
              {t('subtitles.dropHint')}
            </p>
          </div>
        </div>
      )}

      {/* Dialogs (lazy-loaded and conditionally mounted) */}
      <Suspense fallback={null}>
        {showBulkPaste && (
          <BulkPasteDialog
            startIndex={selectedIndices.length > 0 ? selectedIndices[0] - 1 : 0}
            totalSubtitles={project ? project.entries.length : 0}
            onSubmit={handleBulkPaste}
            onClose={() => setShowBulkPaste(false)}
          />
        )}

        {showFindDialog && (
          <FindDialog
            onFind={handleFind}
            onClose={() => setShowFindDialog(false)}
          />
        )}

        {showExportDialog && project && (
          <DualSubSettingsDialog
            initialSettings={settings.subtitles}
            suggestedFileName={resolveSuggestedExportPath({
              projectSourceFile: project.source_file,
              originVideoFile: project.origin_video_file,
              targetLanguage: settings.translation.target_language,
              format: project.format,
              mergeDualSubs: settings.subtitles.merge_dual_subs,
            })}
            onExport={handleExport}
            onClose={() => setShowExportDialog(false)}
          />
        )}

        {/* Go to Line Dialog */}
        {showGoToLine && (
          <GoToLineDialog
            isOpen={showGoToLine}
            onClose={() => setShowGoToLine(false)}
            maxLine={project ? project.entries.length : 1}
            onGoToLine={handleGoToLine}
          />
        )}

        {/* Shift Lines Dialog (editsub.py functionality) */}
        {project && showShiftLines && (
          <ShiftLinesDialog
            isOpen={showShiftLines}
            onClose={() => setShowShiftLines(false)}
            entries={project.entries}
            selectedIndex={selectedIndices.length > 0 ? selectedIndices[0] - 1 : 0}
            onApplyShift={handleApplyShift}
          />
        )}

        {/* Resume, Clear All, and Delete Confirmation Modals */}
        {(showResumePrompt !== null || showClearAllConfirm || deleteEntriesConfirm !== null) && (
          <SubtitleConfirmModals
            showResumePrompt={showResumePrompt}
            onResumeProgress={handleResumeProgress}
            showClearAllConfirm={showClearAllConfirm}
            onCloseClearAll={() => setShowClearAllConfirm(false)}
            onConfirmClearAll={confirmClearAllTranslations}
            deleteEntriesConfirm={deleteEntriesConfirm}
            onCloseDeleteEntries={() => setDeleteEntriesConfirm(null)}
            onConfirmDeleteEntries={confirmDeleteEntries}
          />
        )}
      </Suspense>

      {/* Project Status & Top Control Panel */}
      <SubtitleHeaderToolbar
        project={project}
        settings={settings}
        selectedIndices={selectedIndices}
        canUndo={undoState.past.length > 0}
        canRedo={undoState.future.length > 0}
        isTranslating={isTranslating}
        isQueueProcessing={isQueueProcessing}
        queueLength={queue.length}
        showToolsDrawer={showToolsDrawer}
        showQaPanel={showQaPanel}
        showQueuePanel={showQueuePanel}
        showTranslationPanel={showTranslationPanel}
        showDubbingPanel={showDubbingPanel}
        dubbedCount={dubbedCount}
        qaIssuesCount={qaSummary.issues.length}
        qaErrorCount={qaSummary.errorCount}
        qaWarningCount={qaSummary.warningCount}
        onOpenFile={() => handleOpenFile()}
        onOpenVideoExtract={() => openVideoExtract(null)}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onOpenGoToLine={() => setShowGoToLine(true)}
        onOpenShiftLines={() => setShowShiftLines(true)}
        onOpenFindDialog={() => setShowFindDialog(true)}
        onOpenBulkPaste={() => setShowBulkPaste(true)}
        onClearAllTranslations={handleClearAllTranslations}
        onToggleToolsDrawer={() => setShowToolsDrawer((prev) => !prev)}
        onToggleQaPanel={() => setShowQaPanel((prev) => !prev)}
        onToggleQueuePanel={() => setShowQueuePanel((prev) => !prev)}
        onToggleTranslationPanel={() => setShowTranslationPanel((prev) => !prev)}
        onToggleDubbingPanel={() => setShowDubbingPanel((prev) => !prev)}
        onTranslateSelected={handleTranslateSelected}
        onTranslateAll={() => handleTranslateAll(false)}
        onClearSelection={handleClearSelection}
        onSelectAll={handleSelectAll}
        onStopActive={isQueueProcessing ? handleStopQueue : handleStopTranslation}
        onSaveProgress={() => {
          if (project) {
            void api.saveProgress(project);
          }
        }}
        onOpenExportDialog={() => setShowExportDialog(true)}
        onUpdateSettings={onUpdateSettings}
        onExplainSelectedInAi={
          onAskAiExplain
            ? () => {
                if (!project || project.entries.length === 0) return;
                const targetIdx = selectedIndices[0] ?? 0;
                const entry = project.entries[targetIdx] ?? project.entries[0];
                if (!entry) return;
                onAskAiExplain({
                  sourceText: entry.original_text,
                  translatedText: entry.translated_text,
                  sourceLang: settings.translation.source_language,
                  targetLang: settings.translation.target_language,
                  origin: 'subtitles',
                });
              }
            : undefined
        }
      />

      {/* Optional Drawers (lazy-loaded on demand) */}
      {(showQueuePanel || (project && (showToolsDrawer || showQaPanel || showDubbingPanel))) && (
        <Suspense fallback={null}>
          {showQueuePanel && (
            <QueuePanel
              queue={queue}
              isProcessing={isQueueProcessing}
              onStartQueue={handleStartQueue}
              onStopQueue={handleStopQueue}
              onRemoveItem={(id) => setQueue((prev) => prev.filter((q) => q.id !== id))}
              onClearQueue={() => setQueue([])}
              onSelectItem={(filePath) => handleOpenFile(filePath)}
              onAddFiles={(paths) => {
                handleProcessDroppedPaths(paths);
              }}
            />
          )}

          {project && showToolsDrawer && (
            <SubtitleTimeShiftBar
              selectedCount={selectedIndices.length}
              untranslatedCount={Math.max(0, totalCount - translatedCount)}
              tmEntryCount={translationMemory.getStats().entryCount}
              glossaryCandidates={glossaryCandidates}
              onShiftTime={handleTimeShift}
              onApplyTmPrefill={handleApplyTmPrefill}
              onAddGlossaryCandidate={handleAddDiscoveredGlossary}
              onClose={() => setShowToolsDrawer(false)}
            />
          )}

          {project && showQaPanel && (
            <SubtitleQaPanel
              summary={qaSummary}
              filterOnlyIssues={qaFilterOnlyIssues}
              onToggleFilterOnlyIssues={() => setQaFilterOnlyIssues((prev) => !prev)}
              onJumpToRow={handleJumpToQaRow}
              onAutoFixAll={handleQaAutoFixAll}
              onShortenHighCps={handleShortenHighCps}
              shorteningIndex={shorteningRowIndex}
              onClose={() => setShowQaPanel(false)}
            />
          )}

          {project && showDubbingPanel && (
            <DubbingStudioPanel
              project={project}
              settings={settings}
              selectedIndices={selectedIndices}
              isDubbing={dubbing.isDubbing}
              isPaused={dubbing.isPaused}
              dubProgressPct={dubbing.dubProgressPct}
              phaseEvent={dubbing.phaseEvent}
              takeHistory={dubbing.takeHistory}
              assetReport={dubbing.assetReport}
              qaIssuesByRow={qaIssuesByRow}
              playingRowIndex={dubbing.playingRowIndex}
              hasAutosaveRecovery={dubbing.hasAutosaveRecovery}
              validationErrors={dubbing.validationErrors}
              onDismissValidationErrors={dubbing.dismissValidationErrors}
              onDubSelected={dubbing.handleDubSelected}
              onRegenerateSelected={dubbing.handleRegenerateSelected}
              onApplyDefaultVoice={dubbing.handleApplyDefaultVoice}
              onDubRemaining={dubbing.handleDubRemaining}
              onDubBatchGemini={dubbing.handleDubBatchGemini}
              onRetryFailed={dubbing.handleRetryFailedRows}
              onClearSelectedAudio={dubbing.handleClearSelectedAudio}
              onInsertRow={dubbing.handleInsertRow}
              onRetryIndices={dubbing.handleRetryDubbingIndices}
              onSplitBatchAudio={dubbing.handleSplitBatchAudio}
              onTogglePause={dubbing.handleTogglePause}
              onStopDubbing={dubbing.handleStopDubbing}
              onPlayRowAudio={dubbing.handlePlayRowAudio}
              onStopPlayback={dubbing.handleStopPlayback}
              onJumpToRow={handleJumpToQaRow}
              onSelectRows={(indices) => setSelectedIndices(indices)}
              onUpdateEntries={(nextEntries) => commitProjectEntries(nextEntries, true)}
              onUpdateRowDubbingMeta={dubbing.handleUpdateRowDubbingMeta}
              onUpdateRowTiming={dubbing.handleUpdateRowTiming}
              onClearProblemAudio={dubbing.handleClearProblemAudio}
              onRefreshAssetReport={dubbing.handleRefreshAssetReport}
              onRelinkAsset={dubbing.handleRelinkAsset}
              onRestoreAutosave={dubbing.handleRestoreDubbingAutosave}
              onDiscardAutosave={dubbing.handleDiscardDubbingAutosave}
              onFitRowToSlot={dubbing.handleFitRowToSlot}
              onVerifyRowAsr={dubbing.handleVerifyRowAsr}
              onAlignRow={dubbing.handleAlignRow}
              onRestoreTake={dubbing.handleRestoreTake}
              onExportDubbedAudio={dubbing.handleExportDubbedAudio}
              onExportDubbedVideo={dubbing.handleExportDubbedVideo}
              onCleanupOrphans={dubbing.handleCleanupOrphans}
              onSaveDubbingProject={dubbing.handleSaveDubbingProject}
              onLoadDubbingProject={dubbing.handleLoadDubbingProject}
              onExportDubbingPackage={dubbing.handleExportDubbingPackage}
              onImportDubbingPackage={dubbing.handleImportDubbingPackage}
              onClose={() => setShowDubbingPanel(false)}
            />
          )}
        </Suspense>
      )}

      {/* Smart Cleanup Suggestion Banner (auto-detected & learned unnecessary subtitles) */}
      {project &&
        cleanupAnalysis.candidates.length > 0 &&
        cleanupDismissedFile !== project.source_file && (
          <div className="px-3 py-1.5 border-b border-rose-500/35 bg-rose-500/10 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 select-none">
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <span className="inline-flex items-center gap-1.5 font-semibold text-rose-400 shrink-0">
                <Trash2 size={13} />
                <span>
                  {t('subtitles.smartCleanupDetectedTitle', {
                    count: cleanupAnalysis.candidates.length,
                  })}
                </span>
              </span>

              {(cleanupAnalysis.context.displaySeries || cleanupAnalysis.context.displayAuthor) && (
                <span className="text-[11px] text-[var(--fg-dim)] truncate max-w-xs">
                  ({[cleanupAnalysis.context.displayAuthor, cleanupAnalysis.context.displaySeries]
                    .filter(Boolean)
                    .join(' · ')})
                </span>
              )}

              <div className="flex items-center gap-1 flex-wrap">
                {cleanupAnalysis.summaryCounts.music > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-[10px] text-rose-300">
                    {t('subtitles.cleanupTagMusic', { count: cleanupAnalysis.summaryCounts.music })}
                  </span>
                )}
                {cleanupAnalysis.summaryCounts.empty > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-[10px] text-rose-300">
                    {t('subtitles.cleanupTagEmpty', { count: cleanupAnalysis.summaryCounts.empty })}
                  </span>
                )}
                {cleanupAnalysis.summaryCounts.style > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-[10px] text-rose-300">
                    {t('subtitles.cleanupTagStyle', { count: cleanupAnalysis.summaryCounts.style })}
                  </span>
                )}
                {cleanupAnalysis.summaryCounts.outro > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-[10px] text-rose-300">
                    {t('subtitles.cleanupTagOutro', { count: cleanupAnalysis.summaryCounts.outro })}
                  </span>
                )}
                {cleanupAnalysis.summaryCounts.learnedText > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-[10px] text-rose-300">
                    {t('subtitles.cleanupTagLearned', { count: cleanupAnalysis.summaryCounts.learnedText })}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleSelectSmartCleanup}
                className="btn-secondary !py-1 !px-2 text-[11px] h-6"
              >
                {t('subtitles.smartCleanupSelectBtn', {
                  count: cleanupAnalysis.candidates.length,
                })}
              </button>
              <button
                type="button"
                data-testid="subtitles-smart-cleanup-btn"
                onClick={handleApplySmartCleanup}
                className="btn-primary !py-1 !px-2.5 text-[11px] h-6"
                style={{ backgroundColor: 'var(--c-errored)', borderColor: 'var(--c-errored)' }}
              >
                <Trash2 size={12} />
                <span>
                  {t('subtitles.smartCleanupApplyBtn', {
                    count: cleanupAnalysis.candidates.length,
                  })}
                </span>
              </button>
              <button
                type="button"
                data-testid="subtitles-smart-cleanup-disable-btn"
                onClick={() => {
                  onUpdateSettings({
                    ...settings,
                    subtitles: {
                      ...settings.subtitles,
                      smart_cleanup_enabled: false,
                    },
                  });
                  setStatusMessage(t('subtitles.smartCleanupDisabledMsg'));
                }}
                className="btn-secondary !py-1 !px-2 text-[11px] h-6"
                title={t('subtitles.smartCleanupDisableTooltip')}
              >
                {t('subtitles.smartCleanupDisableBtn')}
              </button>
              <button
                type="button"
                onClick={() => setCleanupDismissedFile(project.source_file)}
                className="icon-btn icon-btn-sm"
                title={t('common.close', { defaultValue: 'Close' })}
                aria-label={t('common.close', { defaultValue: 'Close' })}
              >
                <X size={12} />
              </button>
            </div>
          </div>
        )}

      {/* Main Table Area */}
      {project ? (
        <SubtitleTableView
          entries={displayedEntries}
          selectedIndices={selectedIndices}
          activeTranslatingIndices={activeTranslatingIndices}
          onSelectIndex={handleSelectIndex}
          onClearSelection={handleClearSelection}
          onSelectAll={handleSelectAll}
          onEditCell={handleEditCell}
          onShiftTranslationsUp={handleShiftTranslationsUp}
          onShiftTranslationsDown={handleShiftTranslationsDown}
          onDeleteTranslations={handleDeleteTranslations}
          onDeleteEntries={handleDeleteEntriesRequest}
          onTranslateSelected={handleTranslateSelected}
          onManualInputSelected={handleManualInputSelected}
          onBulkPasteFromIndex={handleBulkPasteFromIndex}
          onClearAllTranslations={handleClearAllTranslations}
          showOriginalColumn={shouldShowOriginalSubtitleColumn(
            showTranslationPanel,
            showDubbingPanel
          )}
          showDubbingColumns={showDubbingPanel}
          playingDubRowIndex={dubbing.playingRowIndex}
          scrollToRowRequest={scrollToRowRequest}
          onPlayDubAudio={dubbing.handlePlayRowAudio}
          onStopDubAudio={dubbing.handleStopPlayback}
          onGenerateSingleDubRow={(idx) => dubbing.handleRetryDubbingIndices([idx])}
          qaIssuesByRow={qaIssuesByRow}
          cleanupCandidatesByRow={cleanupAnalysis.byRow}
          onIgnoreCleanupCandidate={handleIgnoreCleanupCandidate}
        />
      ) : (
        <div className="flex-1 m-3 bg-[var(--bg)] border-2 border-dashed border-[var(--border)] rounded-xl flex flex-col items-center justify-center p-6 text-center gap-2.5">
          <div className="stat-icon-wrap" style={{ width: '44px', height: '44px' }}>
            <FileText size={22} color="var(--accent)" />
          </div>
          <h3 className="font-semibold text-[var(--fg-heading)] text-base">
            {t('subtitles.emptyStateTitle', { defaultValue: 'No subtitle file loaded' })}
          </h3>
          <p className="text-xs text-[var(--fg-dim)] max-w-sm">
            {t('subtitles.emptyStateDesc', {
              defaultValue:
                'Click the button below or drag a subtitle file (.srt, .ass, .ssa) or video file (.mkv, .mp4) to start editing and translating.',
            })}
          </p>
          <button
            type="button"
            onClick={() => handleOpenFile()}
            className="btn-primary mt-2"
          >
            <FolderOpen size={16} />
            <span>{t('subtitles.selectFileFromDisk', { defaultValue: 'Choose file from disk' })}</span>
          </button>
        </div>
      )}

      {/* Bottom Status Line (Status + Active File & Progress Pill + Shortcuts Hint) */}
      <div className="shrink-0 text-xs text-[var(--fg-dim)] px-2.5 py-1 border-t border-[var(--border)] bg-[var(--panel)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex items-center gap-1.5 min-w-0">
            <span className="dot-indicator dot-working shrink-0" />
            <span>{t('subtitles.statusLabel', { defaultValue: 'Status:' })}</span>
            <strong data-testid="subtitles-status-message" className="text-[var(--fg-heading)] font-medium truncate max-w-xs">
              {statusMessage ||
                t('subtitles.statusReadyHint', {
                  defaultValue: 'Open an .srt or .ass file to get started',
                })}
            </strong>
          </span>

          {project && (
            <div
              className="flex items-center gap-2 px-2 py-0.5 rounded-md bg-[var(--control-bg)] border border-[var(--border)] min-w-0 max-w-md"
              title={project.origin_video_file || project.source_file}
            >
              <span className="text-[11px] font-medium text-[var(--fg-heading)] truncate">
                {extractFileNameFromPath(project.origin_video_file || project.source_file)}
              </span>
              <span className="w-px h-3 bg-[var(--border)] shrink-0" />
              <div className="w-16 bg-[var(--bg)] rounded-full h-1.5 overflow-hidden border border-[var(--border)] shrink-0">
                <div
                  className="h-full transition-all duration-300"
                  style={{
                    width: `${progressPct}%`,
                    background: 'linear-gradient(90deg, var(--c-working) 0%, var(--accent) 100%)',
                  }}
                />
              </div>
              <span className="text-[11px] font-mono text-[var(--fg-dim)] shrink-0 tabular-nums">
                {translatedCount}/{totalCount}
              </span>
            </div>
          )}
        </div>

        {project && (
          <span className="text-[var(--fg-dim)] text-[11px] shrink-0">
            {t('subtitles.tableShortcutsHint', {
              defaultValue: 'Double-click = edit | Right-click = shift menu (Shift Up/Down)',
            })}
          </span>
        )}
      </div>
    </div>
  );
});
