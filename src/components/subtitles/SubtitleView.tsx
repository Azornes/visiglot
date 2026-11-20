import { useTranslation } from '../../i18n';
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  FileText,
  FolderOpen,
  Play,
  Square,
  Save,
  Download,
  Search,
  ClipboardPaste,
  Layers,
  Film,
  Hash,
  ArrowUpDown,
  Languages,
  X,
  Eraser,
  UploadCloud,
  Undo2,
  Redo2,
  ShieldAlert,
  Clock,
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
import { SubtitleQaPanel } from './SubtitleQaPanel';
import { SubtitleTimeShiftBar } from './SubtitleTimeShiftBar';
import { SubtitleConfirmModals } from './SubtitleConfirmModals';
import { ManualInputDialog } from './ManualInputDialog';
import { BulkPasteDialog } from './BulkPasteDialog';
import { FindDialog } from './FindDialog';
import { DualSubSettingsDialog } from './DualSubSettingsDialog';
import { QueuePanel } from './QueuePanel';
import { GoToLineDialog } from './GoToLineDialog';
import { ShiftLinesDialog } from './ShiftLinesDialog';
import { VideoExtractDialog } from './VideoExtractDialog';
import { LanguageSelect } from '../common/LanguageSelect';
import { useSubtitleTranslation } from './useSubtitleTranslation';
import { soundEffects } from '../../shared-ui';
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
import { upsertGlossaryEntry } from '../../utils/glossary';
import { translationMemory, computeGlossaryFingerprint } from '../../utils/translationMemory';
import {
  createSubtitleUndoState,
  pushSubtitleUndoSnapshot,
  applySubtitleUndo,
  applySubtitleRedo,
  type SubtitleUndoState,
} from '../../services/subtitleUndo';

interface SubtitleViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  isActive?: boolean;
  subtitlesSubView?: 'table' | 'manual-input' | 'video-extract';
  onNavigateSubView?: (subView: 'table' | 'manual-input' | 'video-extract') => void;
  onGoBack?: () => void;
}

export const SubtitleView = ({
  settings,
  onUpdateSettings,
  isActive = true,
  subtitlesSubView = 'table',
  onNavigateSubView,
  onGoBack,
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
      setStatusMessage(
        t('subtitles.jumpedToLine', {
          line: lineNumber,
          defaultValue: 'Jumped to line #{{line}}',
        })
      );

      setTimeout(() => {
        const row = document.getElementById(`sub-row-${entryId}`);
        if (row) {
          row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 60);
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
            extensions: ['srt', 'ass', 'ssa', 'mkv', 'mp4', 'webm', 'avi'],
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
    const filtered = project.entries.filter((e) => !indices.includes(e.index));
    const reindexed = filtered.map((e, i) => ({ ...e, index: i + 1 }));

    commitProjectEntries(reindexed);
    setSelectedIndices(
      reindexed.length > 0 ? [Math.min(indices[0], reindexed.length)] : []
    );
    setStatusMessage(
      t('subtitles.deletedEntriesMsg', {
        defaultValue: 'Permanently deleted {{count}} subtitles',
        count: indices.length,
      })
    );
    setDeleteEntriesConfirm(null);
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
    setTimeout(() => {
      const row = document.getElementById(`sub-row-${entryIndex}`);
      if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
  }, []);

  const translatedCount = project
    ? project.entries.filter((e) => e.is_translated).length
    : 0;
  const totalCount = project ? project.entries.length : 0;
  const progressPct = totalCount > 0 ? (translatedCount / totalCount) * 100 : 0;

  if (subtitlesSubView === 'manual-input' && showManualInput) {
    return (
      <div className="flex flex-col h-full overflow-hidden p-3 bg-[var(--bg)]">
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
      </div>
    );
  }

  if (subtitlesSubView === 'video-extract' && showVideoExtract) {
    return (
      <div className="flex flex-col h-full overflow-hidden p-3 bg-[var(--bg)]">
        <VideoExtractDialog
          initialVideoPath={extractVideoPath}
          onSubtitlesExtracted={handleSubtitlesExtracted}
          onCancel={handleVideoExtractCancel}
        />
      </div>
    );
  }

  return (
    <div
      className="flex flex-col h-full overflow-hidden p-3 gap-2.5 relative"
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

      {/* Dialogs */}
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
      <GoToLineDialog
        isOpen={showGoToLine}
        onClose={() => setShowGoToLine(false)}
        maxLine={project ? project.entries.length : 1}
        onGoToLine={handleGoToLine}
      />

      {/* Shift Lines Dialog (editsub.py functionality) */}
      {project && (
        <ShiftLinesDialog
          isOpen={showShiftLines}
          onClose={() => setShowShiftLines(false)}
          entries={project.entries}
          selectedIndex={selectedIndices.length > 0 ? selectedIndices[0] - 1 : 0}
          onApplyShift={handleApplyShift}
        />
      )}

      {/* Resume, Clear All, and Delete Confirmation Modals */}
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

      {/* Project Status & Top Control Panel (Agent Monitor Style) */}
      <div className="settings-card">
        <div className="settings-card-header flex flex-wrap items-center justify-between gap-2.5" style={{ padding: '7px 12px' }}>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              data-testid="subtitles-open-file-btn"
              onClick={() => handleOpenFile()}
              className="btn-primary"
            >
              <FolderOpen size={14} />
              <span>{t('subtitles.loadFile', { defaultValue: 'Open Subtitle File' })}</span>
            </button>

            <button
              type="button"
              onClick={() => openVideoExtract(null)}
              className="btn-secondary flex items-center gap-1.5"
              title={t('tooltips.extractSubtitles')}
            >
              <Film size={14} color="var(--accent)" />
              <span>{t('subtitles.videoFfmpegShort', { defaultValue: 'Video (FFmpeg)' })}</span>
            </button>

            <span
              className="pill calm max-w-sm truncate"
              title={project ? (project.origin_video_file || project.source_file) : undefined}
            >
              {project
                ? extractFileNameFromPath(project.origin_video_file || project.source_file)
                : t('subtitles.noFileLoadedShort', { defaultValue: 'No file loaded' })}
            </span>
          </div>

          {/* Progress bar */}
          {project && (
            <div className="flex items-center gap-2.5 flex-1 max-w-md">
              <div className="flex-1 bg-[var(--control-bg)] rounded-full h-2.5 overflow-hidden border border-[var(--border)]">
                <div
                  className="h-full transition-all duration-300"
                  style={{
                    width: `${progressPct}%`,
                    background: 'linear-gradient(90deg, var(--c-working) 0%, var(--accent) 100%)',
                  }}
                />
              </div>
              <span className="text-xs font-mono text-[var(--fg-dim)] shrink-0 tabular-nums">
                {translatedCount}/{totalCount} ({progressPct.toFixed(1)}%)
              </span>
            </div>
          )}

          {/* Quick Tools */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="subtitles-undo-btn"
              onClick={handleUndo}
              disabled={!project || undoState.past.length === 0}
              className="icon-btn disabled:opacity-35"
              title={t('subtitles.undoTooltip')}
              aria-label={t('subtitles.undoTooltip')}
            >
              <Undo2 size={14} />
            </button>
            <button
              type="button"
              data-testid="subtitles-redo-btn"
              onClick={handleRedo}
              disabled={!project || undoState.future.length === 0}
              className="icon-btn disabled:opacity-35"
              title={t('subtitles.redoTooltip')}
              aria-label={t('subtitles.redoTooltip')}
            >
              <Redo2 size={14} />
            </button>
            <div className="w-px h-4 bg-[var(--border)] mx-0.5" />
            <button
              type="button"
              onClick={() => setShowGoToLine(true)}
              disabled={!project}
              className="icon-btn"
              title={t('subtitles.goToLineTooltip', { defaultValue: 'Go to line (Ctrl+G)' })}
            >
              <Hash size={14} />
            </button>
            <button
              type="button"
              data-testid="subtitles-shift-lines-btn"
              onClick={() => setShowShiftLines(true)}
              disabled={!project}
              className="icon-btn"
              title={t('subtitles.shiftLinesTitle', { defaultValue: 'Line Shift Correction (Shift ±1)' })}
            >
              <ArrowUpDown size={14} />
            </button>
            <button
              type="button"
              data-testid="subtitles-find-btn"
              onClick={() => setShowFindDialog(true)}
              disabled={!project}
              className="icon-btn"
              title={t('subtitles.findTooltip', { defaultValue: 'Find in subtitles (Ctrl+F)' })}
            >
              <Search size={14} />
            </button>
            <button
              type="button"
              data-testid="subtitles-bulk-paste-btn"
              onClick={() => setShowBulkPaste(true)}
              disabled={!project}
              className="icon-btn"
              title={t('subtitles.bulkPasteTooltip', { defaultValue: 'Bulk paste translations (Ctrl+Shift+V)' })}
            >
              <ClipboardPaste size={14} />
            </button>
            <button
              type="button"
              onClick={handleClearAllTranslations}
              disabled={!project}
              className="icon-btn icon-btn-danger"
              title={t('subtitles.clearAllTranslations', { defaultValue: 'Clear all translations' })}
            >
              <Eraser size={14} />
            </button>
            <button
              type="button"
              data-testid="subtitles-tools-toggle-btn"
              disabled={!project}
              onClick={() => setShowToolsDrawer((prev) => !prev)}
              className={`filter-chip ${showToolsDrawer ? 'active' : ''} disabled:opacity-40`}
              title={t('subtitles.toolsToggleTooltip')}
            >
              <Clock size={13} />
              <span>{t('subtitles.toolsBtn')}</span>
            </button>
            <button
              type="button"
              data-testid="subtitles-qa-toggle-btn"
              disabled={!project}
              onClick={() => setShowQaPanel((prev) => !prev)}
              className={`filter-chip ${showQaPanel ? 'active' : ''} disabled:opacity-40`}
              title={t('subtitles.qaToggleTooltip')}
            >
              <ShieldAlert size={13} className={qaSummary.errorCount > 0 ? 'text-rose-400' : qaSummary.warningCount > 0 ? 'text-amber-400' : ''} />
              <span>
                {t('subtitles.qaBtn', { count: qaSummary.issues.length })}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowQueuePanel(!showQueuePanel)}
              className={`filter-chip ${showQueuePanel ? 'active' : ''}`}
            >
              <Layers size={13} />
              <span>{t('subtitles.queueBtn', { count: queue.length, defaultValue: `Queue (${queue.length})` })}</span>
            </button>
          </div>
        </div>

        {/* Action Controls & Settings Bar */}
        {project && (
          <div className="px-3 py-1.5 border-t border-[var(--border)] bg-[var(--bg)] flex flex-wrap items-center justify-between gap-2.5 rounded-b-lg">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTranslateSelected}
                disabled={isTranslating || isQueueProcessing}
                className="btn-secondary"
                style={{ padding: '6px 12px', fontSize: '12px' }}
              >
                <Play size={13} color="var(--c-working)" />
                <span>{t('subtitles.translateSelected', { defaultValue: 'Translate selected' })}</span>
              </button>

              <button
                type="button"
                onClick={() => handleTranslateAll(false)}
                disabled={isTranslating || isQueueProcessing}
                className="btn-primary"
                style={{ padding: '6px 14px', fontSize: '12px' }}
              >
                <Play size={13} fill="currentColor" />
                <span>{t('subtitles.translateRemaining', { defaultValue: 'Translate remaining' })}</span>
              </button>

              {selectedIndices.length > 0 && (
                <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[var(--control-bg)] border border-[var(--border)] text-xs select-none">
                  <span className="text-[var(--fg-dim)]">{t('subtitles.selectedLabel', { defaultValue: 'Selected' })}:</span>
                  <span className="font-semibold text-[var(--accent)] font-mono">{selectedIndices.length}</span>
                  <button
                    type="button"
                    onClick={handleClearSelection}
                    className="ml-1 text-[11px] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:underline flex items-center gap-0.5 font-medium transition cursor-pointer"
                    title={t('subtitles.deselectAll', { defaultValue: 'Deselect all (Esc)' })}
                  >
                    <X size={12} />
                    <span>{t('subtitles.deselectAll', { defaultValue: 'Deselect all' })}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSelectAll}
                    className="text-[11px] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:underline ml-1 cursor-pointer"
                    title={t('subtitles.selectAll', { defaultValue: 'Select all (Ctrl+A)' })}
                  >
                    <span>{t('subtitles.selectAllShort', { defaultValue: 'All' })}</span>
                  </button>
                </div>
              )}

              {(isTranslating || isQueueProcessing) && (
                <button
                  type="button"
                  onClick={isQueueProcessing ? handleStopQueue : handleStopTranslation}
                  className="btn-secondary"
                  style={{ color: 'var(--c-errored)', borderColor: 'var(--c-errored)' }}
                >
                  <Square size={13} fill="currentColor" />
                  <span>{t('subtitles.stopBtn', { defaultValue: 'Stop' })}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => project && api.saveProgress(project)}
                className="btn-secondary"
                style={{ padding: '6px 12px', fontSize: '12px' }}
              >
                <Save size={13} />
                <span>{t('subtitles.saveProgressBtn', { defaultValue: 'Save progress' })}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowExportDialog(true)}
                className="btn-secondary"
                style={{ padding: '6px 12px', fontSize: '12px', color: 'var(--c-new)' }}
              >
                <Download size={13} />
                <span>{t('subtitles.exportFile', { defaultValue: 'Export Subtitles' })}</span>
              </button>
            </div>

            {/* Language Pair, Prompt Profile & Chunk Size Selectors */}
            <div className="flex items-center flex-wrap gap-2.5 text-xs">
              <div className="flex items-center gap-1.5 bg-[var(--control-bg)] px-2 py-0.5 rounded-lg border border-[var(--border)]">
                <Languages size={13} className="text-[var(--accent)] shrink-0" />
                <span className="text-[var(--fg-dim)] text-[11px] font-medium">
                  {t('subtitles.languageLabel', { defaultValue: 'Language:' })}
                </span>
                <LanguageSelect
                  value={settings.translation.source_language}
                  onChange={(val) =>
                    onUpdateSettings({
                      ...settings,
                      translation: {
                        ...settings.translation,
                        source_language: val,
                      },
                    })
                  }
                  includeAuto
                  selectClassName="!h-[30px] !min-h-0 !text-xs !py-0 !px-2"
                />
                <span className="text-[var(--fg-dim)] font-bold">&rarr;</span>
                <LanguageSelect
                  value={settings.translation.target_language}
                  onChange={(val) =>
                    onUpdateSettings({
                      ...settings,
                      translation: {
                        ...settings.translation,
                        target_language: val,
                      },
                    })
                  }
                  selectClassName="!h-[30px] !min-h-0 !text-xs !py-0 !px-2"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[var(--fg-dim)]">
                  {t('subtitles.promptProfileLabel', { defaultValue: 'Prompt Profile:' })}
                </span>
                <select
                  value={settings.subtitles.prompt_profile}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      subtitles: {
                        ...settings.subtitles,
                        prompt_profile: e.target.value,
                      },
                    })
                  }
                  className="sort-select"
                  style={{ padding: '4px 24px 4px 10px', fontSize: '11.5px' }}
                >
                  <option value="general">
                    {t('subtitles.profileGeneral', { defaultValue: 'Standard (General)' })}
                  </option>
                  <option value="english_polish">
                    {t('subtitles.profileEnPl', { defaultValue: 'English → Polish' })}
                  </option>
                  <option value="chinese_cultivation">
                    {t('subtitles.profileZhCultivation', { defaultValue: 'Chinese (Donghua / Cultivation)' })}
                  </option>
                  <option value="custom">
                    {t('subtitles.profileCustom', { defaultValue: 'Custom' })}
                  </option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[var(--fg-dim)]">
                  {t('subtitles.batchLabel', { defaultValue: 'Batch:' })}
                </span>
                <input
                  type="number"
                  min="10"
                  max="300"
                  value={settings.subtitles.default_chunk_size}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      subtitles: {
                        ...settings.subtitles,
                        default_chunk_size: Number(e.target.value),
                      },
                    })
                  }
                  className="form-input text-center font-mono"
                  style={{ width: '56px', padding: '3px 6px', fontSize: '11.5px' }}
                />
                <span className="text-[var(--fg-dim)]">
                  {t('subtitles.linesUnit', { defaultValue: 'lines' })}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Optional Queue Drawer */}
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

      {/* Optional Timing ±ms, Shared TM & Auto-Glossary Tools Drawer */}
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

      {/* Optional QA Diagnostics Drawer */}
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
          qaIssuesByRow={qaIssuesByRow}
        />
      ) : (
        <div className="flex-1 bg-[var(--bg)] border-2 border-dashed border-[var(--border)] rounded-xl flex flex-col items-center justify-center p-6 text-center gap-2.5">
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

      {/* Bottom Status Line */}
      <div className="text-xs text-[var(--fg-dim)] px-1 flex items-center justify-between">
        <span className="flex items-center gap-2">
          <span className="dot-indicator dot-working" />
          <span>{t('subtitles.statusLabel', { defaultValue: 'Status:' })}</span>
          <strong data-testid="subtitles-status-message" className="text-[var(--fg-heading)] font-medium">
            {statusMessage ||
              t('subtitles.statusReadyHint', {
                defaultValue: 'Open an .srt or .ass file to get started',
              })}
          </strong>
        </span>
        {project && (
          <span className="text-[var(--fg-dim)] text-[11px]">
            {t('subtitles.tableShortcutsHint', {
              defaultValue: 'Double-click = edit | Right-click = shift menu (Shift Up/Down)',
            })}
          </span>
        )}
      </div>
    </div>
  );
};
