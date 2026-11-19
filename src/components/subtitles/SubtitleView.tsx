import { useTranslation } from '../../i18n';
import { useState, useEffect, useRef, useCallback } from 'react';
import {
  FileText,
  FolderOpen,
  Play,
  Square,
  Save,
  Download,
  Search,
  ClipboardPaste,
  HelpCircle,
  Layers,
  Film,
  Hash,
  ArrowUpDown,
  Languages,
  X,
  Eraser,
  AlertTriangle,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import type {
  AppSettings,
  QueueItem,
  SubtitleEntry,
  SubtitleProject,
} from '../../types';
import { api } from '../../api/tauri';
import { open } from '@tauri-apps/plugin-dialog';
import { logger } from '../../services/logger';
import { SubtitleTableView } from './SubtitleTableView';
import { ManualInputDialog } from './ManualInputDialog';
import { BulkPasteDialog } from './BulkPasteDialog';
import { FindDialog } from './FindDialog';
import { DualSubSettingsDialog } from './DualSubSettingsDialog';
import { QueuePanel } from './QueuePanel';
import { GoToLineDialog } from './GoToLineDialog';
import { ShiftLinesDialog } from './ShiftLinesDialog';
import { VideoExtractDialog } from './VideoExtractDialog';
import { LanguageSelect } from '../common/LanguageSelect';
import { Modal, soundEffects } from '../../shared-ui';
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

  // Global keydown shortcuts matching desktop subtitle apps (Ctrl+G, Ctrl+F, Ctrl+Shift+V, Ctrl+S, Ctrl+E, F5, Esc)
  useEffect(() => {
    if (!isActive) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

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
          setStatusMessage(t('subtitles.savedProgress', 'Zapisano postęp tłumaczenia'));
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
  }, [isActive, project, isTranslating, selectedIndices, t]);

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
      setStatusMessage(`Przejście do wiersza #${lineNumber}`);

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

    const updatedProject = { ...project, entries: updatedEntries };
    setProject(updatedProject);
    api.saveProgress(updatedProject);
    setStatusMessage(
      `Przesunięto wiersze (${direction === 'down' ? '+1 w dół' : '-1 w górę'}) od wiersza #${startIndex + 1}`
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
            const { getCurrentWindow } = await import('@tauri-apps/api/window');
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
            name: 'Napisy i Kontenery Wideo',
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
        logger.warn('SubtitleView', 'Błąd sprawdzania postępu wideo', err);
      }
      await processVideoSubtitleExtraction(filePath);
      return;
    }

    try {
      setStatusMessage(`Wczytywanie pliku: ${filePath}...`);
      const hasProgress = await api.checkProgress(filePath);
      if (hasProgress) {
        setShowResumePrompt(filePath);
        return;
      }

      await loadProjectDirect(filePath);
    } catch (err: unknown) {
      setStatusMessage(`Błąd ładowania pliku: ${err}`);
    }
  };

  const processVideoSubtitleExtraction = async (filePath: string) => {
    try {
      setStatusMessage(t('subtitles.scanningVideoTracks', 'Wykrywanie ścieżek napisów w wideo...'));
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
              defaultValue: `Wykryto 1 ścieżkę napisów (${trackLabel}). Wyodrębnianie...`,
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
      logger.warn('SubtitleView', 'Błąd automatycznego skanowania ścieżek wideo', err);
    }

    openVideoExtract(filePath);
  };

  const loadProjectDirect = async (filePath: string) => {
    const loaded = await api.loadSubtitles(filePath);
    setProject(loaded);
    setSelectedIndices(loaded.entries.length > 0 ? [loaded.entries[0].index] : []);
    setStatusMessage(`Załadowano pomyślnie ${loaded.entries.length} napisów`);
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
      setSelectedIndices(loaded.entries.length > 0 ? [loaded.entries[0].index] : []);
      setStatusMessage(`Załadowano pomyślnie ${loaded.entries.length} napisów`);
      void api.saveProgress(loaded);
    } catch (err: unknown) {
      setStatusMessage(`Błąd ładowania wyodrębnionych napisów: ${err}`);
      logger.error('SubtitleView', 'Błąd ładowania wyodrębnionych napisów', err);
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
        setSelectedIndices(loaded.entries.length > 0 ? [loaded.entries[0].index] : []);
        setStatusMessage(`Wznowiono stan projektu (${loaded.entries.length} napisów)`);
      } catch (err: unknown) {
        setStatusMessage(`Błąd wznawiania: ${err}, ładowanie bezpośrednie...`);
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

    const updatedProject = { ...project, entries: updatedEntries };
    setProject(updatedProject);
    api.saveProgress(updatedProject);
  };

  const handleShiftTranslationsUp = (indices: number[]) => {
    if (!project || indices.length === 0) return;
    const { updatedEntries, newIndices, changed } = shiftTranslationsByIndices(project.entries, indices, 'up');
    if (!changed) return;

    const updatedProject = { ...project, entries: updatedEntries };
    setProject(updatedProject);
    setSelectedIndices(newIndices);
    api.saveProgress(updatedProject);
    setStatusMessage('Przesunięto tłumaczenia o 1 wiersz w górę');
  };

  const handleShiftTranslationsDown = (indices: number[]) => {
    if (!project || indices.length === 0) return;
    const { updatedEntries, newIndices, changed } = shiftTranslationsByIndices(project.entries, indices, 'down');
    if (!changed) return;

    const updatedProject = { ...project, entries: updatedEntries };
    setProject(updatedProject);
    setSelectedIndices(newIndices);
    api.saveProgress(updatedProject);
    setStatusMessage('Przesunięto tłumaczenia o 1 wiersz w dół');
  };

  const handleDeleteTranslations = (indices: number[]) => {
    if (!project) return;
    const updated = project.entries.map((e) => {
      if (indices.includes(e.index)) {
        return { ...e, translated_text: '', is_translated: false, is_edited: false };
      }
      return e;
    });

    const updatedProject = { ...project, entries: updated };
    setProject(updatedProject);
    api.saveProgress(updatedProject);
    setStatusMessage(`Wyczyszczono tłumaczenie dla ${indices.length} wierszy`);
  };

  const handleClearSelection = () => {
    setSelectedIndices([]);
    setStatusMessage(t('subtitles.selectionCleared', 'Wyczyszczono zaznaczenie'));
  };

  const handleSelectAll = () => {
    if (!project) return;
    setSelectedIndices(project.entries.map((e) => e.index));
    setStatusMessage(
      t('subtitles.allSelected', 'Zaznaczono wszystkie wiersze ({{count}})', {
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
    const updatedProject = { ...project, entries: updatedEntries };
    setProject(updatedProject);
    api.saveProgress(updatedProject);
    setShowClearAllConfirm(false);
    setStatusMessage(
      t('subtitles.allTranslationsCleared', 'Wyczyszczono wszystkie tłumaczenia w projekcie')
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

    const updatedProject = { ...project, entries: reindexed };
    setProject(updatedProject);
    setSelectedIndices(
      reindexed.length > 0 ? [Math.min(indices[0], reindexed.length)] : []
    );
    api.saveProgress(updatedProject);
    setStatusMessage(
      t('subtitles.deletedEntriesMsg', 'Usunięto całkowicie {{count}} napisów', {
        count: indices.length,
      })
    );
    setDeleteEntriesConfirm(null);
  };

  const handleBulkPaste = (pastedLines: string[]) => {
    if (!project || selectedIndices.length === 0) return;
    const startIdx = selectedIndices[0] - 1; // 0-based

    const updated = [...project.entries];
    let appliedCount = 0;
    for (let i = 0; i < pastedLines.length && startIdx + i < updated.length; i++) {
      updated[startIdx + i].translated_text = pastedLines[i];
      updated[startIdx + i].is_translated = true;
      updated[startIdx + i].is_edited = true;
      appliedCount++;
    }

    const updatedProject = { ...project, entries: updated };
    setProject(updatedProject);
    api.saveProgress(updatedProject);
    setShowBulkPaste(false);
    setStatusMessage(`Wklejono pomyślnie ${appliedCount} przetłumaczonych linii`);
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
      setStatusMessage(`Znaleziono w wierszu #${project.entries[foundIdx].index}`);
    } else {
      setStatusMessage(`Nie znaleziono frazy: "${query}"`);
    }
  };

  const translateSingleChunk = async (chunk: SubtitleEntry[]): Promise<boolean> => {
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
        applyChunkTranslations(chunk, res.translations);
        return true;
      } else {
        openManualInput({
          chunk,
          rawResponse: res.raw_response,
          errorMessage: res.error_message || 'Niezgodność liczby zwróconych linii',
        });
        return false;
      }
    } catch (err: unknown) {
      openManualInput({
        chunk,
        rawResponse: '',
        errorMessage: `Błąd połączenia / API: ${err}`,
      });
      return false;
    } finally {
      setActiveTranslatingIndices([]);
    }
  };

  const applyChunkTranslations = (chunk: SubtitleEntry[], translations: string[]) => {
    setProject((prev) => {
      if (!prev) return prev;
      const chunkIndices = chunk.map((e) => e.index);
      const transMap = new Map<number, string>();
      chunk.forEach((entry, i) => {
        transMap.set(entry.index, translations[i] || '');
      });

      const updated = prev.entries.map((e) => {
        if (chunkIndices.includes(e.index)) {
          const text = transMap.get(e.index) || '';
          return {
            ...e,
            translated_text: text,
            is_translated: text.trim().length > 0,
          };
        }
        return e;
      });

      const updatedProject = { ...prev, entries: updated };
      api.saveProgress(updatedProject);
      return updatedProject;
    });
  };

  const handleTranslateSelected = async () => {
    if (!project || selectedIndices.length === 0 || isTranslating) return;
    setIsTranslating(true);
    stopRequestedRef.current = false;

    const chunk = project.entries.filter((e) => selectedIndices.includes(e.index));
    setStatusMessage(`Tłumaczenie zaznaczonych ${chunk.length} linii...`);
    await translateSingleChunk(chunk);
    setIsTranslating(false);
  };

  const handleTranslateAll = async (autoSaveAfter: boolean = false) => {
    if (!project || isTranslating) return;
    setIsTranslating(true);
    stopRequestedRef.current = false;

    const chunkSize = settings.subtitles.default_chunk_size || 50;
    const untranslated = project.entries.filter((e) => !e.is_translated);

    setStatusMessage(`Rozpoczynanie tłumaczenia ${untranslated.length} pozostałych linii...`);

    for (let i = 0; i < untranslated.length; i += chunkSize) {
      if (stopRequestedRef.current) break;
      const chunk = untranslated.slice(i, i + chunkSize);
      setStatusMessage(`Tłumaczenie paczki ${i + 1} - ${Math.min(i + chunkSize, untranslated.length)} z ${untranslated.length}...`);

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
    setStatusMessage(t('subtitles.queueStopped', 'Zatrzymano proces tłumaczenia'));
  };

  useEffect(() => {
    subtitleActionsRef.current = {
      handleOpenFile,
      handleTranslateAll,
      handleTranslateSelected,
      handleStopTranslation,
      handleProcessDroppedPaths,
    };
  });

  const handleStopQueue = () => {
    stopQueueRequestedRef.current = true;
    stopRequestedRef.current = true;
    isQueueProcessingRef.current = false;
    setIsQueueProcessing(false);
    setIsTranslating(false);
    setActiveTranslatingIndices([]);
    soundEffects.playRecordStop();
    setStatusMessage(t('subtitles.queueStopped', 'Zatrzymano przetwarzanie kolejki'));
    setQueue((prev) =>
      prev.map((q) => (q.status === 'translating' ? { ...q, status: 'pending' } : q))
    );
  };

  const handleStartQueue = async () => {
    if (queueRef.current.length === 0 || isQueueProcessingRef.current || isTranslating) return;

    // Reset pending status if everything was finished or had errors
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

      // Mark current item as active
      setQueue((prev) =>
        prev.map((q) => (q.id === currentItem.id ? { ...q, status: 'translating', error: undefined } : q))
      );

      // 1. Load project or progress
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
              ? { ...q, status: 'error', error: `Błąd ładowania: ${loadErr}` }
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

      // 2. Chunk translation loop
      const chunkSize = settings.subtitles.default_chunk_size || 50;
      let hasFailedChunk = false;

      while (!stopQueueRequestedRef.current) {
        const untranslated = currentProject.entries.filter((e) => !e.is_translated);
        if (untranslated.length === 0) break;

        const chunk = untranslated.slice(0, chunkSize);
        setActiveTranslatingIndices(chunk.map((e) => e.index));
        setStatusMessage(
          t('subtitles.queueTranslatingFile', {
            name: currentItem.fileName,
            current: currentProject.entries.length - untranslated.length + 1,
            total: currentProject.entries.length,
          })
        );

        let chunkSuccess = false;
        let chunkTranslations: string[] = [];

        try {
          const res = await api.translateSubtitleChunk(
            chunk,
            settings.translation.source_language,
            settings.translation.target_language,
            settings.subtitles.prompt_profile,
            settings.subtitles.custom_prompt
          );

          if (res.success && res.translations.length === chunk.length) {
            chunkSuccess = true;
            chunkTranslations = res.translations;
          } else {
            logger.warn(
              'SubtitleView',
              `Queue chunk translation count mismatch for ${currentItem.fileName}: expected ${chunk.length}, got ${res.translations.length}`
            );
          }
        } catch (apiErr: unknown) {
          logger.error('SubtitleView', `Queue chunk translation API error: ${apiErr}`);
        } finally {
          setActiveTranslatingIndices([]);
        }

        if (!chunkSuccess) {
          hasFailedChunk = true;
          setQueue((prev) =>
            prev.map((q) =>
              q.id === currentItem.id
                ? { ...q, status: 'error', error: 'Niezgodność paczki lub błąd API' }
                : q
            )
          );
          break;
        }

        // Apply translations to current project
        currentProject = {
          ...currentProject,
          entries: currentProject.entries.map((entry) => {
            const chunkIdx = chunk.findIndex((c) => c.index === entry.index);
            if (chunkIdx !== -1) {
              return {
                ...entry,
                translated_text: chunkTranslations[chunkIdx],
                is_translated: true,
              };
            }
            return entry;
          }),
        };

        await api.saveProgress(currentProject);
        setProject(currentProject);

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

      // 3. Silent auto-export on complete translation
      if (!hasFailedChunk && currentProject.entries.every((e) => e.is_translated)) {
        try {
          const targetCode = (settings.translation.target_language || 'pl').toUpperCase();
          const isDual = settings.subtitles.merge_dual_subs;
          const ext = isDual || currentItem.filePath.toLowerCase().endsWith('.ass') ? '.ass' : '.srt';
          const outputPath = currentItem.filePath.replace(/\.[^.]+$/, `_${targetCode}${ext}`);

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
                ? { ...q, status: 'error', error: `Błąd eksportu: ${exportErr}` }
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
      setStatusMessage(t('subtitles.statusManualSuccess', 'Zastosowano poprawione tłumaczenie'));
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
    setStatusMessage(t('subtitles.statusManualSkipped', 'Pominięto paczkę'));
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
      setStatusMessage(`Wyeksportowano napisy do: ${options.outputPath}`);
    } catch (e: unknown) {
      setStatusMessage(`Błąd eksportu: ${e}`);
    }
  };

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

      {/* Resume Progress Dialog */}
      <Modal
        isOpen={Boolean(showResumePrompt)}
        onClose={() => handleResumeProgress(false)}
        title="Znaleziono zapisany postęp"
        icon={<HelpCircle size={18} color="var(--accent)" />}
        maxWidth="480px"
        bodyClassName="text-xs"
        footer={
          <>
            <button
              type="button"
              onClick={() => handleResumeProgress(false)}
              className="btn-secondary"
            >
              Rozpocznij od nowa
            </button>
            <button
              type="button"
              onClick={() => handleResumeProgress(true)}
              className="btn-primary"
            >
              Wznów postęp
            </button>
          </>
        }
      >
        <p>
          Dla tego pliku istnieje zapisany stan w pliku <span className="font-mono text-[var(--accent)]">.progress.json</span>. Czy chcesz wznowić tłumaczenie od zapisanego momentu?
        </p>
      </Modal>

      {/* Clear All Translations Modal */}
      <Modal
        isOpen={showClearAllConfirm}
        onClose={() => setShowClearAllConfirm(false)}
        title={t('subtitles.clearAllTranslationsConfirmTitle', 'Wyczyścić wszystkie tłumaczenia?')}
        icon={<AlertTriangle size={18} color="var(--c-errored)" />}
        maxWidth="480px"
        bodyClassName="text-xs"
        footer={
          <>
            <button
              type="button"
              onClick={() => setShowClearAllConfirm(false)}
              className="btn-secondary"
            >
              Anuluj
            </button>
            <button
              type="button"
              onClick={confirmClearAllTranslations}
              className="btn-primary"
              style={{ backgroundColor: 'var(--c-errored)', borderColor: 'var(--c-errored)' }}
            >
              <Eraser size={14} />
              <span>{t('subtitles.clearTranslations', 'Wyczyść tłumaczenia')}</span>
            </button>
          </>
        }
      >
        <p className="text-[var(--fg-dim)] leading-relaxed">
          {t(
            'subtitles.clearAllTranslationsConfirmMsg',
            'Czy na pewno chcesz wyczyścić wszystkie przetłumaczone teksty w tym projekcie? Oryginalne linie i znaczniki czasu pozostaną nienaruszone. Operacji nie można cofnąć.'
          )}
        </p>
      </Modal>

      {/* Delete Entries Confirm Modal */}
      <Modal
        isOpen={Boolean(deleteEntriesConfirm)}
        onClose={() => setDeleteEntriesConfirm(null)}
        title={t('subtitles.deleteEntriesConfirmTitle', 'Usuń zaznaczone napisy')}
        icon={<AlertTriangle size={18} color="var(--c-errored)" />}
        maxWidth="480px"
        bodyClassName="text-xs"
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteEntriesConfirm(null)}
              className="btn-secondary"
            >
              Anuluj
            </button>
            <button
              type="button"
              onClick={confirmDeleteEntries}
              className="btn-primary"
              style={{ backgroundColor: 'var(--c-errored)', borderColor: 'var(--c-errored)' }}
            >
              <Trash2 size={14} />
              <span>{t('subtitles.deleteEntries', 'Usuń zaznaczone napisy całkowicie')}</span>
            </button>
          </>
        }
      >
        <p className="text-[var(--fg-dim)] leading-relaxed">
          {t(
            'subtitles.deleteEntriesConfirmMsg',
            'Czy na pewno chcesz całkowicie usunąć {{count}} zaznaczonych napisów (wraz z czasem i tekstem)? Pozostałe napisy zostaną przenumerowane.',
            { count: deleteEntriesConfirm?.length || 0 }
          )}
        </p>
      </Modal>

      {/* Project Status & Top Control Panel (Agent Monitor Style) */}
      <div className="settings-card">
        <div className="settings-card-header flex flex-wrap items-center justify-between gap-2.5" style={{ padding: '7px 12px' }}>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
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
              onClick={() => setShowGoToLine(true)}
              disabled={!project}
              className="icon-btn"
              title="Skocz do wiersza (Ctrl+G)"
            >
              <Hash size={14} />
            </button>
            <button
              type="button"
              onClick={() => setShowShiftLines(true)}
              disabled={!project}
              className="icon-btn"
              title="Korekta przesunięcia wierszy (Shift ±1)"
            >
              <ArrowUpDown size={14} />
            </button>
            <button
              type="button"
              onClick={() => setShowFindDialog(true)}
              disabled={!project}
              className="icon-btn"
              title="Szukaj w napisach (Ctrl+F)"
            >
              <Search size={14} />
            </button>
            <button
              type="button"
              onClick={() => setShowBulkPaste(true)}
              disabled={!project}
              className="icon-btn"
              title="Wklej masowo tłumaczenia (Ctrl+Shift+V)"
            >
              <ClipboardPaste size={14} />
            </button>
            <button
              type="button"
              onClick={handleClearAllTranslations}
              disabled={!project}
              className="icon-btn icon-btn-danger"
              title={t('subtitles.clearAllTranslations', 'Wyczyść wszystkie tłumaczenia')}
            >
              <Eraser size={14} />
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
                <span className="text-[var(--fg-dim)] text-[11px] font-medium">Język:</span>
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
                <span className="text-[var(--fg-dim)]">Profil Promptu:</span>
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
                  <option value="general">Standardowy (General)</option>
                  <option value="english_polish">Angielski &rarr; Polski</option>
                  <option value="chinese_cultivation">Chiński (Donghua / Kultywacja)</option>
                  <option value="custom">Niestandardowy</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[var(--fg-dim)]">Paczka:</span>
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
                <span className="text-[var(--fg-dim)]">linii</span>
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

      {/* Main Table Area */}
      {project ? (
        <SubtitleTableView
          entries={project.entries}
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
          <strong className="text-[var(--fg-heading)] font-medium">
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
