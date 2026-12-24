import { useCallback, useEffect, useRef, useState } from 'react';
import { open, save } from '@tauri-apps/plugin-dialog';
import { soundEffects } from '../../shared-ui';
import { api } from '../../api/tauri';
import { useTranslation } from '../../i18n';
import { logger } from '../../services/logger';
import {
  AUDIOBOOK_COVER_EXTENSIONS,
  AUDIOBOOK_SOURCE_EXTENSIONS,
  suggestAudiobookExportFilename,
} from '../../services/audiobookHelpers';
import type {
  AudiobookImportOptions,
  AudiobookProject,
  AudiobookProjectSummary,
} from '../../types';

export interface UseAudiobookLibraryParams {
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onStopPlayback: () => void;
  onProjectOpened: (project: AudiobookProject) => void;
  onProjectDeleted: (projectId: string) => void;
}

export function useAudiobookLibrary({
  notify,
  onStopPlayback,
  onProjectOpened,
  onProjectDeleted,
}: UseAudiobookLibraryParams) {
  const { t } = useTranslation();

  const [library, setLibrary] = useState<AudiobookProjectSummary[]>([]);
  const [project, setProject] = useState<AudiobookProject | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  const projectRef = useRef<AudiobookProject | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const dirtySaveRef = useRef(false);

  useEffect(() => {
    projectRef.current = project;
  }, [project]);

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

  const scheduleSave = useCallback(
    (nextProject: AudiobookProject) => {
      projectRef.current = nextProject;
      dirtySaveRef.current = true;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        flushSaveNow();
      }, 650);
    },
    [flushSaveNow]
  );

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

  const openProjectState = useCallback(
    (loaded: AudiobookProject) => {
      onStopPlayback();
      setProject(loaded);
      projectRef.current = loaded;
      onProjectOpened(loaded);
    },
    [onProjectOpened, onStopPlayback]
  );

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

  const deleteProject = useCallback(
    async (id: string) => {
      try {
        await api.deleteAudiobookProject(id, true);
        setLibrary((prev) => prev.filter((item) => item.id !== id));
        if (projectRef.current?.id === id) {
          onStopPlayback();
          setProject(null);
          projectRef.current = null;
          onProjectDeleted(id);
        }
        notify(t('audiobooks.projectDeleted', { defaultValue: 'Audiobook project deleted.' }), 'info');
      } catch (err) {
        logger.error('Audiobooks', 'Failed to delete project', String(err));
        notify(
          t('audiobooks.deleteFailed', { defaultValue: 'Failed to delete audiobook project.' }),
          'error'
        );
      }
    },
    [notify, onProjectDeleted, onStopPlayback, t]
  );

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

  const handleSubmitPasteText = useCallback(
    async (text: string, options: AudiobookImportOptions): Promise<boolean> => {
      setIsImporting(true);
      try {
        const created = await api.parseAudiobookText(text, options);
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
        return true;
      } catch (err) {
        soundEffects.playErrorTone();
        logger.error('Audiobooks', 'Failed to parse pasted text', String(err));
        notify(String(err), 'error');
        return false;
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

  return {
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
  };
}
