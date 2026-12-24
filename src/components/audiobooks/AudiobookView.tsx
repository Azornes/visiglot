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
import { useAudioDataUrlPreview } from '../../hooks/useTtsAudioPlayback';
import { useTranslation } from '../../i18n';
import { logger } from '../../services/logger';
import { createBoundedAsyncTaskQueue } from '../../services/dubbingQueue';
import {
  AUDIOBOOK_COVER_EXTENSIONS,
  AUDIOBOOK_SOURCE_EXTENSIONS,
  buildAudiobookSpeakerSettings,
  buildAudiobookTtsOptions,
  computeAudiobookStats,
  computeRetryDelayMs,
  createEmptySegment,
  getAudiobookValidationIssues,
  isRateLimitError,
  isSegmentReady,
  makeAudiobookId,
  mergeSegmentWithNext,
  moveArrayItem,
  reindexSegments,
  resolveAudiobookVoice,
  splitChapterAtSegment,
  splitSegmentAtPosition,
  suggestAudiobookExportFilename,
  type AudiobookQueueTarget,
} from '../../services/audiobookHelpers';
import type {
  AppSettings,
  AudiobookChapter,
  AudiobookExportFormat,
  AudiobookExportProgressEvent,
  AudiobookImportOptions,
  AudiobookProject,
  AudiobookProjectSummary,
  AudiobookSegment,
} from '../../types';
import { AudiobookToolbar } from './AudiobookToolbar';
import { AudiobookChaptersSidebar } from './AudiobookChaptersSidebar';
import { AudiobookSegmentList } from './AudiobookSegmentList';
import { AudiobookImportModal } from './AudiobookImportModal';
import { AudiobookMetadataModal } from './AudiobookMetadataModal';
import { AudiobookExportModal } from './AudiobookExportModal';
import { AudiobookAiModal } from './AudiobookAiModal';

export interface AudiobookViewProps {
  settings: AppSettings;
  isActive: boolean;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  onOpenTtsSettings?: () => void;
}

const MAX_SEGMENT_RETRIES = 3;

export const AudiobookView: React.FC<AudiobookViewProps> = ({
  settings,
  isActive,
  onShowToast,
  onOpenTtsSettings,
}) => {
  const { t } = useTranslation();

  const [library, setLibrary] = useState<AudiobookProjectSummary[]>([]);
  const [project, setProject] = useState<AudiobookProject | null>(null);
  const [activeChapterId, setActiveChapterId] = useState<string | null>(null);
  const [sidebarMode, setSidebarMode] = useState<'chapters' | 'library'>('library');
  const [isImporting, setIsImporting] = useState(false);

  const [showImportModal, setShowImportModal] = useState(false);
  const [showMetadataModal, setShowMetadataModal] = useState(false);
  const [showAiModal, setShowAiModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [pendingDeleteProjectId, setPendingDeleteProjectId] = useState<string | null>(null);

  const [isGenerating, setIsGenerating] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [queueCompleted, setQueueCompleted] = useState(0);
  const [queueTotal, setQueueTotal] = useState(0);
  const [activeGeneratingSegmentId, setActiveGeneratingSegmentId] = useState<string | null>(null);
  const [phaseMessage, setPhaseMessage] = useState<string | null>(null);

  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<AudiobookExportProgressEvent | null>(null);
  const [isPlayingChapter, setIsPlayingChapter] = useState(false);
  const [spokenPreviews, setSpokenPreviews] = useState<Record<string, string>>({});

  const pauseRef = useRef(false);
  const cancelRef = useRef(false);
  const cooldownUntilRef = useRef(0);
  const projectRef = useRef<AudiobookProject | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const dirtySaveRef = useRef(false);
  const chapterPlayCancelRef = useRef(false);

  const {
    playingKey: playingSegmentId,
    playFromPath,
    stopPreview: stopPlayback,
  } = useAudioDataUrlPreview<string>(api.readDubbingAudioDataUrl);

  useEffect(() => {
    projectRef.current = project;
  }, [project]);

  const notify = useCallback(
    (msg: string, type: 'success' | 'error' | 'info' = 'info') => {
      onShowToast?.(msg, type);
    },
    [onShowToast]
  );

  const refreshLibrary = useCallback(async () => {
    try {
      const items = await api.listAudiobookProjects();
      setLibrary(items);
    } catch (err) {
      logger.error('Audiobooks', 'Failed to list audiobook projects', String(err));
    }
  }, []);

  useEffect(() => {
    let active = true;
    void api
      .listAudiobookProjects()
      .then((items) => {
        if (active) setLibrary(items);
      })
      .catch((err) => {
        logger.error('Audiobooks', 'Failed to list audiobook projects', String(err));
      });
    return () => {
      active = false;
    };
  }, []);

  // Subscribe to backend phase and export progress events
  useEffect(() => {
    let unlistenGen: (() => void) | null = null;
    let unlistenExport: (() => void) | null = null;
    void api
      .onAudiobookGenerationPhase((ev) => {
        if (projectRef.current && ev.projectId === projectRef.current.id) {
          setPhaseMessage(ev.message);
        }
      })
      .then((fn) => {
        unlistenGen = fn;
      })
      .catch(() => {});

    void api
      .onAudiobookExportProgress((ev) => {
        setExportProgress(ev);
      })
      .then((fn) => {
        unlistenExport = fn;
      })
      .catch(() => {});

    return () => {
      unlistenGen?.();
      unlistenExport?.();
    };
  }, []);

  // Debounced autosave with guaranteed flush on unmount & beforeunload
  const flushSaveNow = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (!dirtySaveRef.current || !projectRef.current) return;
    dirtySaveRef.current = false;
    const snapshot = projectRef.current;
    void api
      .saveAudiobookProject(snapshot)
      .then((summary) => {
        setLibrary((prev) => {
          const others = prev.filter((item) => item.id !== summary.id);
          return [summary, ...others].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        });
      })
      .catch((err) => {
        logger.error('Audiobooks', 'Autosave failed', String(err));
      });
  }, []);

  const scheduleSave = useCallback((nextProject: AudiobookProject) => {
    projectRef.current = nextProject;
    dirtySaveRef.current = true;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      flushSaveNow();
    }, 650);
  }, [flushSaveNow]);

  useEffect(() => {
    const onBeforeUnload = () => flushSaveNow();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      flushSaveNow();
    };
  }, [flushSaveNow]);

  const commitProject = useCallback(
    (updater: (prev: AudiobookProject) => AudiobookProject) => {
      setProject((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        projectRef.current = next;
        scheduleSave(next);
        return next;
      });
    },
    [scheduleSave]
  );

  const openProjectState = useCallback((loaded: AudiobookProject) => {
    stopPlayback();
    setProject(loaded);
    projectRef.current = loaded;
    setActiveChapterId(loaded.chapters[0]?.id ?? null);
    setSidebarMode('chapters');
  }, [stopPlayback]);

  const handleSelectProject = useCallback(
    async (projectId: string) => {
      try {
        const loaded = await api.loadAudiobookProject(projectId);
        if (loaded) {
          openProjectState(loaded);
        }
      } catch (err) {
        logger.error('Audiobooks', 'Failed to load project', String(err));
        notify(
          t('audiobooks.loadFailed', { defaultValue: 'Failed to load audiobook project.' }),
          'error'
        );
      }
    },
    [notify, openProjectState, t]
  );

  const handleDeleteProjectConfirmed = useCallback(async () => {
    if (!pendingDeleteProjectId) return;
    const id = pendingDeleteProjectId;
    setPendingDeleteProjectId(null);
    try {
      await api.deleteAudiobookProject(id, true);
      setLibrary((prev) => prev.filter((item) => item.id !== id));
      if (projectRef.current?.id === id) {
        stopPlayback();
        setProject(null);
        projectRef.current = null;
        setActiveChapterId(null);
        setSidebarMode('library');
      }
      notify(t('audiobooks.projectDeleted', { defaultValue: 'Audiobook project deleted.' }), 'info');
    } catch (err) {
      logger.error('Audiobooks', 'Failed to delete project', String(err));
      notify(
        t('audiobooks.deleteFailed', { defaultValue: 'Failed to delete audiobook project.' }),
        'error'
      );
    }
  }, [notify, pendingDeleteProjectId, stopPlayback, t]);

  const handleImportSourcePath = useCallback(
    async (path: string) => {
      setIsImporting(true);
      try {
        const imported = await api.importAudiobookSource(path, {
          maxSegmentChars: 500,
          defaultPauseMs: 350,
          chapterPauseMs: 1200,
        });
        openProjectState(imported);
        await refreshLibrary();
        soundEffects.playSuccessChime();
        notify(
          t('audiobooks.importSuccess', {
            title: imported.metadata.title,
            chapters: imported.chapters.length,
            defaultValue: 'Imported "{{title}}" ({{chapters}} chapters).',
          }),
          'success'
        );
      } catch (err) {
        soundEffects.playErrorTone();
        logger.error('Audiobooks', 'Failed to import source file', String(err));
        notify(String(err), 'error');
      } finally {
        setIsImporting(false);
      }
    },
    [notify, openProjectState, refreshLibrary, t]
  );

  const handleImportFile = useCallback(async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [
          {
            name: 'Books & Documents',
            extensions: [...AUDIOBOOK_SOURCE_EXTENSIONS],
          },
        ],
      });
      if (typeof selected === 'string' && selected.trim()) {
        await handleImportSourcePath(selected);
      }
    } catch (err) {
      logger.error('Audiobooks', 'File dialog failed', String(err));
    }
  }, [handleImportSourcePath]);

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

  const handleSubmitPasteText = useCallback(
    async (text: string, options: AudiobookImportOptions) => {
      setIsImporting(true);
      try {
        const created = await api.parseAudiobookText(text, options);
        setShowImportModal(false);
        openProjectState(created);
        await refreshLibrary();
        soundEffects.playSuccessChime();
        notify(
          t('audiobooks.createdSuccess', {
            title: created.metadata.title,
            defaultValue: 'Created audiobook "{{title}}".',
          }),
          'success'
        );
      } catch (err) {
        soundEffects.playErrorTone();
        logger.error('Audiobooks', 'Failed to parse pasted text', String(err));
        notify(String(err), 'error');
      } finally {
        setIsImporting(false);
      }
    },
    [notify, openProjectState, refreshLibrary, t]
  );

  const handleOpenProjectFile = useCallback(async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: 'Audiobook Project', extensions: ['json'] }],
      });
      if (typeof selected === 'string' && selected.trim()) {
        const loaded = await api.loadAudiobookProjectFile(selected);
        openProjectState(loaded);
        await refreshLibrary();
        notify(
          t('audiobooks.loadedProjectFile', { defaultValue: 'Loaded audiobook project file.' }),
          'success'
        );
      }
    } catch (err) {
      logger.error('Audiobooks', 'Failed to load project file', String(err));
      notify(String(err), 'error');
    }
  }, [notify, openProjectState, refreshLibrary, t]);

  const handleSaveProjectFile = useCallback(async () => {
    const current = projectRef.current;
    if (!current) return;
    try {
      const target = await save({
        defaultPath: suggestAudiobookExportFilename(current.metadata.title, 'audiobook.json'),
        filters: [{ name: 'Audiobook Project', extensions: ['json'] }],
      });
      if (typeof target === 'string' && target.trim()) {
        await api.saveAudiobookProjectFile(target, current);
        notify(
          t('audiobooks.savedProjectFile', { defaultValue: 'Saved audiobook project file.' }),
          'success'
        );
      }
    } catch (err) {
      logger.error('Audiobooks', 'Failed to save project file', String(err));
      notify(String(err), 'error');
    }
  }, [notify, t]);

  const handlePickCover = useCallback(async () => {
    const current = projectRef.current;
    if (!current) return;
    try {
      const selected = await open({
        multiple: false,
        filters: [
          {
            name: 'Images',
            extensions: [...AUDIOBOOK_COVER_EXTENSIONS],
          },
        ],
      });
      if (typeof selected === 'string' && selected.trim()) {
        const savedPath = await api.importAudiobookCover(current.id, selected);
        commitProject((prev) => ({
          ...prev,
          metadata: { ...prev.metadata, coverPath: savedPath },
        }));
      }
    } catch (err) {
      logger.error('Audiobooks', 'Failed to import cover', String(err));
      notify(String(err), 'error');
    }
  }, [commitProject, notify]);

  // Chapter & segment mutations
  const activeChapter: AudiobookChapter | null = useMemo(() => {
    if (!project) return null;
    return project.chapters.find((c) => c.id === activeChapterId) ?? project.chapters[0] ?? null;
  }, [project, activeChapterId]);

  const stats = useMemo(() => computeAudiobookStats(project), [project]);

  const handleAddChapter = useCallback(() => {
    commitProject((prev) => {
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
  }, [commitProject, t]);

  const handleMoveChapter = useCallback(
    (chapterId: string, direction: -1 | 1) => {
      commitProject((prev) => {
        const idx = prev.chapters.findIndex((c) => c.id === chapterId);
        if (idx < 0) return prev;
        return { ...prev, chapters: moveArrayItem(prev.chapters, idx, idx + direction) };
      });
    },
    [commitProject]
  );

  const handleDeleteChapter = useCallback(
    (chapterId: string) => {
      commitProject((prev) => {
        if (prev.chapters.length <= 1) return prev;
        const nextChapters = prev.chapters.filter((c) => c.id !== chapterId);
        if (activeChapterId === chapterId) {
          setActiveChapterId(nextChapters[0]?.id ?? null);
        }
        return { ...prev, chapters: nextChapters };
      });
    },
    [activeChapterId, commitProject]
  );

  const updateChapter = useCallback(
    (chapterId: string, updater: (ch: AudiobookChapter) => AudiobookChapter) => {
      commitProject((prev) => ({
        ...prev,
        chapters: prev.chapters.map((ch) => (ch.id === chapterId ? updater(ch) : ch)),
      }));
    },
    [commitProject]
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

  // Generation queue with per-target validation, retry + 429 cooldown & optional cloud concurrency
  const runGenerationQueue = useCallback(
    async (targets: AudiobookQueueTarget[], forceRegenerate: boolean) => {
      const current = projectRef.current;
      if (!current) return;

      const resolvedVoices = targets
        .map((target) => {
          const ch = current.chapters.find((c) => c.id === target.chapterId);
          const seg = ch?.segments.find((s) => s.id === target.segmentId);
          return ch && seg ? resolveAudiobookVoice(current, ch, seg, settings) : null;
        })
        .filter((v): v is NonNullable<typeof v> => v !== null);

      const issues = getAudiobookValidationIssues(targets, settings, resolvedVoices);
      if (issues.length > 0) {
        const first = issues[0];
        const msg =
          first.code === 'empty_targets'
            ? t('audiobooks.validation.emptyTargets', {
                defaultValue: 'No segments match the selected generation scope.',
              })
            : first.code === 'web_speech_unsupported'
              ? t('audiobooks.validation.webSpeechUnsupported', {
                  defaultValue:
                    'Web Speech API cannot generate exportable audiobook files. Switch to a file-producing TTS engine in Settings -> TTS.',
                })
              : t('audiobooks.validation.missingGeminiKey', {
                  defaultValue: 'Gemini TTS API key is missing. Configure it in Settings -> TTS.',
                });
        soundEffects.playErrorTone();
        notify(msg, 'error');
        return;
      }

      const allCloud = resolvedVoices.every((v) => {
        const b = v.backend.toLowerCase();
        return b.includes('gemini') || b.includes('openai') || b.includes('custom_http');
      });
      const concurrency = allCloud
        ? Math.max(1, Math.min(4, current.remoteConcurrency ?? 1))
        : 1;
      const taskQueue = createBoundedAsyncTaskQueue(concurrency);

      pauseRef.current = false;
      cancelRef.current = false;
      setIsGenerating(true);
      setIsPaused(false);
      setQueueCompleted(0);
      setQueueTotal(targets.length);
      setPhaseMessage(null);

      const counters = { completed: 0, failures: 0 };

      const processTarget = async (target: AudiobookQueueTarget) => {
        while (pauseRef.current && !cancelRef.current) {
          await new Promise((resolve) => window.setTimeout(resolve, 200));
        }
        if (cancelRef.current) return;

        const latestProject = projectRef.current;
        const ch = latestProject?.chapters.find((c) => c.id === target.chapterId);
        const seg = ch?.segments.find((s) => s.id === target.segmentId);
        if (!latestProject || !ch || !seg) {
          counters.completed += 1;
          setQueueCompleted(counters.completed);
          return;
        }

        const resolved = resolveAudiobookVoice(latestProject, ch, seg, settings);
        const language = latestProject.metadata.language || settings.translation.target_language || 'pl';
        const ttsOptions = buildAudiobookTtsOptions(resolved, settings, language, forceRegenerate);
        const speakerSettings = buildAudiobookSpeakerSettings(resolved, settings);
        const apiKey =
          (settings.tts.gemini_api_key || '').trim() ||
          (settings.llm?.api_key || '').trim() ||
          null;

        setActiveGeneratingSegmentId(seg.id);
        commitProject((prev) => ({
          ...prev,
          chapters: prev.chapters.map((c) =>
            c.id === ch.id
              ? {
                  ...c,
                  segments: c.segments.map((s) =>
                    s.id === seg.id ? { ...s, status: 'processing', error: null } : s
                  ),
                }
              : c
          ),
        }));

        let succeeded = false;
        let lastError = '';
        for (let attempt = 1; attempt <= MAX_SEGMENT_RETRIES && !cancelRef.current; attempt++) {
          const waitMs = cooldownUntilRef.current - Date.now();
          if (waitMs > 0) {
            await new Promise((resolve) => window.setTimeout(resolve, Math.min(waitMs, 60_000)));
          }
          if (cancelRef.current) break;

          try {
            const updatedSeg = await api.generateAudiobookSegmentAudio({
              projectId: latestProject.id,
              chapterId: ch.id,
              segment: {
                ...seg,
                voiceName: resolved.voice,
                referenceAudioPath: resolved.referenceAudioPath ?? null,
                referenceText: resolved.referenceText ?? null,
                stylePrompt: resolved.stylePrompt ?? null,
              },
              language,
              voice: resolved.voice,
              model: resolved.model,
              backend: resolved.backend,
              cleanTextForSpeech: latestProject.cleanTextForSpeech,
              normalizePolishText: latestProject.normalizePolishText,
              trimAudioSilence: latestProject.trimAudioSilence,
              forceRegenerate,
              apiUrl: settings.tts.gemini_api_url || null,
              apiKey,
              speakerSettings,
              ttsOptions,
            });
            commitProject((prev) => ({
              ...prev,
              chapters: prev.chapters.map((c) =>
                c.id === ch.id
                  ? {
                      ...c,
                      segments: c.segments.map((s) => (s.id === seg.id ? updatedSeg : s)),
                    }
                  : c
              ),
            }));
            succeeded = true;
            break;
          } catch (err) {
            lastError = String(err);
            logger.warn(
              'Audiobooks',
              `Segment generation failed (attempt ${attempt}/${MAX_SEGMENT_RETRIES})`,
              lastError
            );
            if (attempt < MAX_SEGMENT_RETRIES && !cancelRef.current) {
              const delayMs = computeRetryDelayMs(attempt, lastError);
              if (isRateLimitError(lastError)) {
                cooldownUntilRef.current = Math.max(
                  cooldownUntilRef.current,
                  Date.now() + delayMs
                );
              }
              await new Promise((resolve) => window.setTimeout(resolve, delayMs));
            }
          }
        }

        if (!succeeded) {
          counters.failures += 1;
          commitProject((prev) => ({
            ...prev,
            chapters: prev.chapters.map((c) =>
              c.id === ch.id
                ? {
                    ...c,
                    segments: c.segments.map((s) =>
                      s.id === seg.id
                        ? {
                            ...s,
                            status: cancelRef.current ? 'pending' : 'failed',
                            error: cancelRef.current ? null : lastError,
                          }
                        : s
                    ),
                  }
                : c
            ),
          }));
        }

        counters.completed += 1;
        setQueueCompleted(counters.completed);
      };

      await Promise.all(targets.map((target) => taskQueue.enqueue(() => processTarget(target))));

      setActiveGeneratingSegmentId(null);
      setIsGenerating(false);
      setIsPaused(false);
      setPhaseMessage(null);

      if (cancelRef.current) {
        notify(t('audiobooks.generationStopped', { defaultValue: 'Generation stopped.' }), 'info');
      } else if (counters.failures > 0) {
        soundEffects.playErrorTone();
        notify(
          t('audiobooks.generationFinishedWithErrors', {
            done: counters.completed - counters.failures,
            failed: counters.failures,
            defaultValue: 'Finished: {{done}} generated, {{failed}} failed.',
          }),
          'error'
        );
      } else {
        soundEffects.playSuccessChime();
        notify(
          t('audiobooks.generationFinished', {
            done: counters.completed,
            defaultValue: 'Generated {{done}} audiobook segments!',
          }),
          'success'
        );
      }
    },
    [commitProject, notify, settings, t]
  );

  const handleGenerateMissing = useCallback(() => {
    const current = projectRef.current;
    if (!current) return;
    const targets: AudiobookQueueTarget[] = [];
    for (const ch of current.chapters) {
      if (!ch.included) continue;
      for (const seg of ch.segments) {
        if (!isSegmentReady(seg) && seg.text.trim().length > 0) {
          targets.push({ chapterId: ch.id, segmentId: seg.id });
        }
      }
    }
    void runGenerationQueue(targets, false);
  }, [runGenerationQueue]);

  const handleGenerateFailed = useCallback(() => {
    const current = projectRef.current;
    if (!current) return;
    const targets: AudiobookQueueTarget[] = [];
    for (const ch of current.chapters) {
      if (!ch.included) continue;
      for (const seg of ch.segments) {
        if ((seg.status === 'failed' || Boolean(seg.error?.trim())) && seg.text.trim().length > 0) {
          targets.push({ chapterId: ch.id, segmentId: seg.id });
        }
      }
    }
    void runGenerationQueue(targets, true);
  }, [runGenerationQueue]);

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
  }, [notify, t]);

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
        });
        setSpokenPreviews((prev) => ({ ...prev, [segmentId]: preview }));
      } catch (err) {
        logger.error('Audiobooks', 'Failed to preview speech text', String(err));
      }
    },
    [activeChapter, settings.translation.target_language]
  );

  const handleStopAllPlayback = useCallback(() => {
    chapterPlayCancelRef.current = true;
    setIsPlayingChapter(false);
    stopPlayback();
  }, [stopPlayback]);

  const handlePlayChapter = useCallback(async () => {
    if (!activeChapter) return;
    const playable = activeChapter.segments.filter((s) => isSegmentReady(s) && s.audioFile);
    if (playable.length === 0) return;

    chapterPlayCancelRef.current = false;
    setIsPlayingChapter(true);
    try {
      for (const seg of playable) {
        if (chapterPlayCancelRef.current || !seg.audioFile) break;
        const ok = await playFromPath(seg.audioFile, seg.id);
        if (!ok || chapterPlayCancelRef.current) break;
        const waitMs = Math.max(250, Math.round(((seg.audioDuration || 1) * 1000) + (seg.pauseAfterMs || 0)));
        const step = 100;
        for (let elapsed = 0; elapsed < waitMs && !chapterPlayCancelRef.current; elapsed += step) {
          await new Promise((resolve) => window.setTimeout(resolve, step));
        }
      }
    } finally {
      setIsPlayingChapter(false);
    }
  }, [activeChapter, playFromPath]);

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

  const handleGenerateChapter = useCallback(() => {
    if (!activeChapter) return;
    const targets = activeChapter.segments
      .filter((s) => s.text.trim().length > 0)
      .map((s) => ({ chapterId: activeChapter.id, segmentId: s.id }));
    void runGenerationQueue(targets, false);
  }, [activeChapter, runGenerationQueue]);

  const handleGenerateAll = useCallback(() => {
    const current = projectRef.current;
    if (!current) return;
    const targets: AudiobookQueueTarget[] = [];
    for (const ch of current.chapters) {
      if (!ch.included) continue;
      for (const seg of ch.segments) {
        if (seg.text.trim().length > 0) {
          targets.push({ chapterId: ch.id, segmentId: seg.id });
        }
      }
    }
    void runGenerationQueue(targets, true);
  }, [runGenerationQueue]);

  const handleGenerateSingleSegment = useCallback(
    (segmentId: string, forceRegenerate: boolean) => {
      if (!activeChapter) return;
      void runGenerationQueue([{ chapterId: activeChapter.id, segmentId }], forceRegenerate);
    },
    [activeChapter, runGenerationQueue]
  );

  const handleStartExport = useCallback(
    async (options: {
      format: AudiobookExportFormat;
      bitrateKbps: number;
      sampleRate: number;
      mono: boolean;
      normalizeLoudness: boolean;
      targetLufs: number;
      includeChapters: boolean;
      includeCover: boolean;
      backgroundMusicPath?: string | null;
      musicVolume: number;
      musicDuckPct: number;
    }) => {
      const current = projectRef.current;
      if (!current) return;
      try {
        const dest = await save({
          defaultPath: suggestAudiobookExportFilename(current.metadata.title, options.format),
          filters: [
            {
              name: `${options.format.toUpperCase()} Audio`,
              extensions: [options.format],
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
    [notify, stats.completedCount, t]
  );

  const ttsProviderLabel = settings.tts.active_provider || 'web_speech';
  const ttsVoiceLabel =
    ttsProviderLabel.includes('gemini')
      ? settings.tts.gemini_voice || 'Kore'
      : settings.tts.voice || 'default';

  return (
    <div
      ref={dropRef}
      className="flex-1 h-full min-h-0 flex flex-col bg-[var(--bg)] relative overflow-hidden"
    >
      {isDragOver && (
        <div className="absolute inset-0 z-40 bg-[var(--bg)]/85 border-2 border-dashed border-[var(--accent)] flex flex-col items-center justify-center gap-2 pointer-events-none">
          <UploadCloud size={36} className="text-[var(--accent)]" />
          <div className="text-[14px] font-semibold text-[var(--fg-heading)]">
            {t('audiobooks.dropHint', { defaultValue: 'Drop TXT, MD, EPUB, or DOCX to import' })}
          </div>
        </div>
      )}

      <AudiobookToolbar
        project={project}
        stats={stats}
        ttsProviderLabel={ttsProviderLabel}
        ttsVoiceLabel={ttsVoiceLabel}
        isGenerating={isGenerating}
        isPaused={isPaused}
        queueCompleted={queueCompleted}
        queueTotal={queueTotal}
        phaseMessage={phaseMessage}
        sidebarMode={sidebarMode}
        onToggleSidebarMode={setSidebarMode}
        onImportFile={() => void handleImportFile()}
        onOpenPasteModal={() => setShowImportModal(true)}
        onOpenProjectFile={() => void handleOpenProjectFile()}
        onSaveProjectFile={() => void handleSaveProjectFile()}
        onOpenMetadata={() => setShowMetadataModal(true)}
        onOpenAiTools={() => setShowAiModal(true)}
        onOpenExport={() => setShowExportModal(true)}
        onOpenTtsSettings={() => onOpenTtsSettings?.()}
        onGenerateMissing={handleGenerateMissing}
        onGenerateFailed={handleGenerateFailed}
        onGenerateChapter={handleGenerateChapter}
        onGenerateAll={handleGenerateAll}
        onTogglePause={() => {
          pauseRef.current = !pauseRef.current;
          setIsPaused(pauseRef.current);
        }}
        onCancelGeneration={() => {
          cancelRef.current = true;
          pauseRef.current = false;
          setIsPaused(false);
        }}
        canGenerateChapter={Boolean(activeChapter && activeChapter.segments.length > 0)}
      />

      <div className="flex-1 min-h-0 flex overflow-hidden">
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

        {project ? (
          <AudiobookSegmentList
            chapter={activeChapter}
            voiceProfiles={settings.tts.voice_profiles ?? []}
            playingSegmentId={playingSegmentId}
            activeGeneratingSegmentId={activeGeneratingSegmentId}
            isGenerating={isGenerating}
            isPlayingChapter={isPlayingChapter}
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
            onReanalyzeSegment={(segmentId) => void handleReanalyzeSegment(segmentId)}
            onPlaySegment={(segmentId, audioPath) => {
              chapterPlayCancelRef.current = true;
              setIsPlayingChapter(false);
              void playFromPath(audioPath, segmentId);
            }}
            onPlayChapter={() => void handlePlayChapter()}
            onStopPlayback={handleStopAllPlayback}
            onSelectTake={handleSelectTake}
            onPreviewSpokenText={(segmentId) => void handlePreviewSpokenText(segmentId)}
            spokenPreviews={spokenPreviews}
          />
        ) : (
          <div className="flex-1 flex items-center justify-center p-6">
            <EmptyState
              icon={<BookHeadphones size={34} className="text-[var(--accent)]" />}
              title={t('audiobooks.emptyTitle', { defaultValue: 'Audiobooks Studio' })}
              description={t('audiobooks.emptyDescription', {
                defaultValue:
                  'Import TXT, Markdown, EPUB, or DOCX books — or paste text — then edit chapters, synthesize with any Visiglot TTS engine, and export to M4B (with chapters & cover), MP3, OPUS, FLAC, or WAV.',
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

      <AudiobookImportModal
        isOpen={showImportModal}
        isBusy={isImporting}
        onClose={() => setShowImportModal(false)}
        onSubmitText={(text, opts) => void handleSubmitPasteText(text, opts)}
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
          language={project.metadata.language || settings.translation.target_language || 'pl'}
          settings={settings}
          onClose={() => setShowAiModal(false)}
          onApplySegments={(nextSegments) =>
            updateChapter(activeChapter.id, (ch) => ({ ...ch, segments: nextSegments }))
          }
        />
      )}

      {project && (
        <AudiobookExportModal
          isOpen={showExportModal}
          project={project}
          stats={stats}
          isExporting={isExporting}
          progress={exportProgress}
          onClose={() => setShowExportModal(false)}
          onStartExport={(opts) => void handleStartExport(opts)}
          onCancelExport={() => void api.cancelAudiobookExport()}
          onPickMusic={handlePickMusic}
        />
      )}

      <ConfirmModal
        isOpen={pendingDeleteProjectId !== null}
        onClose={() => setPendingDeleteProjectId(null)}
        onConfirm={() => handleDeleteProjectConfirmed()}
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
