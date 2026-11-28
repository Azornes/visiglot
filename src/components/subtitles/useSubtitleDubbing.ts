import { useCallback, useEffect, useRef, useState } from 'react';
import { open, save } from '@tauri-apps/plugin-dialog';
import { api } from '../../api/tauri';
import { logger } from '../../services/logger';
import { soundEffects } from '../../shared-ui';
import {
  createBoundedAsyncTaskQueue,
  recordAudioTake,
  restoreAudioTake,
} from '../../services/dubbingQueue';
import {
  collectBatchAudioGroups,
  mapBatchAlignmentToEntries,
} from '../../services/batchAlignment';
import {
  buildDubbingRowFingerprint,
  buildDubbingTtsOptions,
  hasUpToDateDubbedAudio,
} from '../../utils/dubbingSettings';
import type {
  AppSettings,
  AudioTakeEntry,
  DubbingProjectAsset,
  DubbingProjectAssetReport,
  DubbingProjectDocument,
  DubbingRequestSettings,
  SubtitleEntry,
  SubtitleProject,
  TtsGenerationPhaseEvent,
} from '../../types';

interface UseSubtitleDubbingParams {
  project: SubtitleProject | null;
  settings: AppSettings;
  selectedIndices: number[];
  commitProjectEntries: (nextEntries: SubtitleEntry[], recordUndo?: boolean) => void;
  setProject: React.Dispatch<React.SetStateAction<SubtitleProject | null>>;
  setStatusMessage: React.Dispatch<React.SetStateAction<string>>;
  onJumpToRow: (index: number) => void;
  t: (key: string, opts?: Record<string, unknown>) => string;
}

export function useSubtitleDubbing({
  project,
  settings,
  selectedIndices,
  commitProjectEntries,
  setProject,
  setStatusMessage,
  t,
}: UseSubtitleDubbingParams) {
  const [isDubbing, setIsDubbing] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [dubProgressPct, setDubProgressPct] = useState(0);
  const [phaseEvent, setPhaseEvent] = useState<TtsGenerationPhaseEvent | null>(null);
  const [takeHistory, setTakeHistory] = useState<Record<string, AudioTakeEntry[]>>({});
  const [assetReport, setAssetReport] = useState<DubbingProjectAssetReport | null>(null);
  const [playingRowIndex, setPlayingRowIndex] = useState<number | null>(null);
  const [hasAutosaveRecovery, setHasAutosaveRecovery] = useState(false);

  const pauseRef = useRef(false);
  const stopRef = useRef(false);
  const entriesRef = useRef<SubtitleEntry[]>([]);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const pendingAutosaveDocRef = useRef<DubbingProjectDocument | null>(null);

  useEffect(() => {
    entriesRef.current = project?.entries ?? [];
  }, [project]);

  const stopPlayback = useCallback(() => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current = null;
    }
    setPlayingRowIndex(null);
  }, []);

  useEffect(() => () => stopPlayback(), [stopPlayback]);

  // Subscribe to TTS backend progress phases
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void api
      .onTtsGenerationPhase((event) => {
        setPhaseEvent(event);
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {
        // Ignore in non-event preview environments
      });
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  // Detect interrupted dubbing autosave on mount
  useEffect(() => {
    const controller = new AbortController();
    void api
      .loadDubbingAutosave()
      .then((doc) => {
        if (controller.signal.aborted || !doc?.project?.entries?.length) return;
        pendingAutosaveDocRef.current = doc;
        setHasAutosaveRecovery(true);
      })
      .catch(() => {
        // Autosave unavailable in preview or absent
      });
    return () => {
      controller.abort();
    };
  }, []);

  const buildRequestSettings = useCallback(
    (entry: SubtitleEntry, forceRegenerate = false): DubbingRequestSettings => {
      const targetLanguage = settings.translation.target_language || 'Polish';
      return {
        voice: entry.voice_name || settings.tts.voice || 'Kore',
        model:
          settings.tts.active_provider === 'gemini-tts'
            ? settings.tts.gemini_model || 'gemini-2.5-flash-preview-tts'
            : settings.tts.model || settings.tts.active_provider,
        apiUrl: settings.tts.gemini_api_url || undefined,
        apiKey: settings.tts.gemini_api_key || undefined,
        speakerSettings: entry.style_prompt
          ? { directorNote: entry.style_prompt }
          : settings.tts.style_prompt
            ? { directorNote: settings.tts.style_prompt }
            : undefined,
        ttsOptions: buildDubbingTtsOptions(settings.tts, entry, targetLanguage, forceRegenerate),
        cleanTextForSpeech: true,
        normalizePolishText: targetLanguage.toLowerCase().startsWith('pl'),
        trimAudioSilence: Boolean(settings.tts.trim_audio_silence),
        deferPostprocess: settings.tts.defer_postprocess ?? true,
        autoReleaseModels: settings.tts.auto_release_models ?? true,
      };
    },
    [settings]
  );

  const buildDocument = useCallback(
    (proj: SubtitleProject): DubbingProjectDocument => ({
      schemaVersion: 2,
      app: 'Visiglot',
      savedAt: new Date().toISOString(),
      project: proj,
      settings: {
        ttsProvider: settings.tts.active_provider,
        voice: settings.tts.voice,
        targetLanguage: settings.translation.target_language,
        referenceAudioPath: settings.tts.reference_audio_path || '',
        qualityPreset: settings.tts.quality_preset || 'balanced',
      },
      modelProfiles: settings.tts.model_profiles ?? [],
      voiceProfiles: settings.tts.voice_profiles ?? [],
      audioTakeHistory: takeHistory,
    }),
    [settings.translation.target_language, settings.tts, takeHistory]
  );

  // Debounced autosave of active dubbing sessions
  useEffect(() => {
    if (!project || isDubbing) return;
    const hasDubContent = project.entries.some((e) => Boolean(e.audio_file || e.batch_audio_file));
    if (!hasDubContent) return;
    const timer = window.setTimeout(() => {
      void api.saveDubbingAutosave(buildDocument(project)).catch(() => {
        // Ignore autosave errors in non-Tauri preview
      });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [buildDocument, isDubbing, project]);

  const waitWhilePaused = useCallback(async () => {
    while (pauseRef.current && !stopRef.current) {
      await new Promise((r) => setTimeout(r, 150));
    }
  }, []);

  const handlePlayRowAudio = useCallback(
    async (index: number) => {
      const entry = entriesRef.current.find((e) => e.index === index);
      const audioPath = entry?.audio_file?.trim();
      if (!audioPath) return;
      stopPlayback();
      try {
        const dataUrl = await api.readDubbingAudioDataUrl(audioPath);
        const audio = new Audio(dataUrl);
        audioPlayerRef.current = audio;
        setPlayingRowIndex(index);
        audio.onended = () => setPlayingRowIndex(null);
        audio.onerror = () => setPlayingRowIndex(null);
        await audio.play();
      } catch (err) {
        logger.warn('SubtitleDubbing', `Audio playback failed for row #${index}`, err);
        stopPlayback();
      }
    },
    [stopPlayback]
  );

  const runDubbingForIndices = useCallback(
    async (targetIndices: number[], forceRegenerate = false) => {
      if (!project || targetIndices.length === 0) return;
      stopRef.current = false;
      pauseRef.current = false;
      setIsPaused(false);
      setIsDubbing(true);
      setDubProgressPct(0);

      const isRemoteGemini = settings.tts.active_provider?.toLowerCase().includes('gemini');
      const concurrency = isRemoteGemini
        ? Math.max(1, Math.min(4, settings.tts.remote_generation_concurrency ?? 3))
        : 1;
      const taskQueue = createBoundedAsyncTaskQueue(concurrency);
      const postprocessQueue = createBoundedAsyncTaskQueue(2);
      const deferredTasks: Array<Promise<void>> = [];

      const workingEntries = [...project.entries];
      const candidates = targetIndices.filter((idx) => {
        if (forceRegenerate) return true;
        const found = workingEntries.find((e) => e.index === idx);
        return found ? !hasUpToDateDubbedAudio(found, settings) : false;
      });

      if (candidates.length === 0) {
        setIsDubbing(false);
        setStatusMessage(t('subtitles.dubbingAllRowsUpToDate'));
        return;
      }

      const total = candidates.length;
      const doneSet = new Set<number>();
      const deferPost = Boolean(settings.tts.defer_postprocess ?? true);
      const trimSilence = Boolean(settings.tts.trim_audio_silence);

      const applyCompletedEntry = (updatedEntry: SubtitleEntry, rowIdx: number) => {
        const withFp: SubtitleEntry = {
          ...updatedEntry,
          generation_fingerprint: buildDubbingRowFingerprint(updatedEntry, settings),
        };
        const pos = workingEntries.findIndex((e) => e.index === rowIdx);
        if (pos !== -1) {
          workingEntries[pos] = withFp;
          commitProjectEntries([...workingEntries], false);
          setTakeHistory((prev) =>
            recordAudioTake(
              prev,
              withFp,
              `Take ${(prev[withFp.id || `subtitle-${rowIdx}`]?.length ?? 0) + 1}`
            )
          );
        }
      };

      try {
        await Promise.all(
          candidates.map((rowIdx) =>
            taskQueue.enqueue(async () => {
              await waitWhilePaused();
              if (stopRef.current) return;

              const currentEntry = workingEntries.find((e) => e.index === rowIdx);
              if (!currentEntry) return;

              try {
                const updatedEntry = await api.generateDubbingAudio(
                  currentEntry,
                  buildRequestSettings(currentEntry, forceRegenerate)
                );

                if (deferPost && updatedEntry.dub_status !== 'completed') {
                  // Place intermediate entry immediately and offload FFmpeg/LUFS analysis in parallel
                  const pos = workingEntries.findIndex((e) => e.index === rowIdx);
                  if (pos !== -1) {
                    workingEntries[pos] = updatedEntry;
                    commitProjectEntries([...workingEntries], false);
                  }
                  const postJob = postprocessQueue.enqueue(async () => {
                    try {
                      const finalized = await api.postprocessGeneratedDubAudio(
                        updatedEntry,
                        trimSilence
                      );
                      applyCompletedEntry(finalized, rowIdx);
                    } catch (postErr) {
                      logger.warn(
                        'SubtitleDubbing',
                        `Deferred postprocess failed for row #${rowIdx}`,
                        postErr
                      );
                    }
                  });
                  deferredTasks.push(postJob);
                } else {
                  applyCompletedEntry(updatedEntry, rowIdx);
                }
              } catch (err) {
                logger.warn('SubtitleDubbing', `Row #${rowIdx} dubbing failed`, err);
                const pos = workingEntries.findIndex((e) => e.index === rowIdx);
                if (pos !== -1) {
                  workingEntries[pos] = {
                    ...workingEntries[pos],
                    dub_status: 'failed',
                    dub_error: String(err),
                  };
                  commitProjectEntries([...workingEntries], false);
                }
              } finally {
                doneSet.add(rowIdx);
                setDubProgressPct(Math.round((doneSet.size / total) * 100));
              }
            })
          )
        );

        if (deferredTasks.length > 0) {
          await Promise.all(deferredTasks);
        }

        soundEffects.playSuccessChime();
        setStatusMessage(t('subtitles.dubbingCompletedStatus', { count: doneSet.size }));
      } finally {
        setIsDubbing(false);
        setIsPaused(false);
      }
    },
    [
      buildRequestSettings,
      commitProjectEntries,
      project,
      setStatusMessage,
      settings,
      t,
      waitWhilePaused,
    ]
  );

  const handleDubSelected = useCallback(() => {
    // Explicit "Dub selected" forces regeneration if selected rows already had audio
    const hasExisting = selectedIndices.some((idx) =>
      project?.entries.find((e) => e.index === idx)?.audio_file
    );
    void runDubbingForIndices(selectedIndices, hasExisting);
  }, [project, runDubbingForIndices, selectedIndices]);

  const handleDubRemaining = useCallback(() => {
    if (!project) return;
    const missingOrChanged = project.entries
      .filter((e) => !hasUpToDateDubbedAudio(e, settings))
      .map((e) => e.index);
    const targets =
      missingOrChanged.length > 0 ? missingOrChanged : project.entries.map((e) => e.index);
    void runDubbingForIndices(targets, false);
  }, [project, runDubbingForIndices, settings]);

  const handleDubBatchGemini = useCallback(async () => {
    if (!project || selectedIndices.length === 0) return;
    const selectedSet = new Set(selectedIndices);
    const subset = project.entries.filter((e) => selectedSet.has(e.index));
    if (subset.length === 0) return;

    setIsDubbing(true);
    setDubProgressPct(15);
    try {
      const updated = await api.generateDubbingAudioBatch(
        subset,
        buildRequestSettings(subset[0], false),
        2.5,
        0.9
      );
      const updatedByIndex = new Map(
        updated.map((e) => [
          e.index,
          { ...e, generation_fingerprint: buildDubbingRowFingerprint(e, settings) },
        ])
      );
      const nextEntries = project.entries.map((e) => updatedByIndex.get(e.index) ?? e);
      commitProjectEntries(nextEntries, true);
      setDubProgressPct(100);
      soundEffects.playSuccessChime();
      setStatusMessage(t('subtitles.dubbingCompletedStatus', { count: updated.length }));
    } catch (err) {
      logger.error('SubtitleDubbing', 'Batch Gemini dubbing failed', err);
      soundEffects.playErrorTone();
      setStatusMessage(t('subtitles.dubbingFailedStatus', { error: String(err) }));
    } finally {
      setIsDubbing(false);
    }
  }, [
    buildRequestSettings,
    commitProjectEntries,
    project,
    selectedIndices,
    setStatusMessage,
    settings,
    t,
  ]);

  const handleSplitBatchAudio = useCallback(
    async (useForcedAlignment: boolean) => {
      if (!project) return;
      const groups = collectBatchAudioGroups(project.entries);
      if (groups.length === 0) return;

      const selectedSet = new Set(selectedIndices);
      const targetGroups =
        selectedSet.size > 0
          ? groups.filter((g) => g.indices.some((idx) => selectedSet.has(idx)))
          : groups;
      const groupsToProcess = targetGroups.length > 0 ? targetGroups : groups;

      setIsDubbing(true);
      setDubProgressPct(10);
      try {
        let working = [...project.entries];
        let totalSplitRows = 0;

        for (const group of groupsToProcess) {
          let splitPaths: string[] = [];
          const groupEntries = working.filter((e) => group.indices.includes(e.index));

          if (useForcedAlignment && groupEntries.length > 0) {
            const combinedText = groupEntries
              .map((e) =>
                e.is_translated && e.translated_text.trim() ? e.translated_text : e.original_text
              )
              .join(' ');
            const aligned = await api.alignAudio({
              backend: settings.speech.aligner_backend || 'qwen3-forced-aligner',
              audioPath: group.sourcePath,
              text: combinedText,
              modelPath: '',
              language:
                settings.speech.forced_aligner_language ||
                settings.translation.target_language ||
                null,
              useGpu: settings.speech.use_gpu ?? true,
              gpuDevice: settings.speech.gpu_device ?? null,
              autoReleaseModels: settings.speech.auto_release_models ?? true,
            });
            const spans = mapBatchAlignmentToEntries(group, aligned.items, groupEntries);
            splitPaths = await api.splitDubBatchAudioByTimestamps(
              group.sourcePath,
              spans.map((s) => ({ startTime: s.startTime, endTime: s.endTime }))
            );
          } else {
            splitPaths = await api.splitDubBatchAudioSource(group.sourcePath, 0.9);
          }

          for (let i = 0; i < group.indices.length && i < splitPaths.length; i += 1) {
            const rowIdx = group.indices[i];
            const pos = working.findIndex((e) => e.index === rowIdx);
            if (pos === -1) continue;
            const updated = await api.postprocessGeneratedDubAudio(
              { ...working[pos], audio_file: splitPaths[i], batch_audio_file: null },
              Boolean(settings.tts.trim_audio_silence)
            );
            working[pos] = {
              ...updated,
              generation_fingerprint: buildDubbingRowFingerprint(updated, settings),
            };
            totalSplitRows += 1;
          }
        }

        commitProjectEntries(working, true);
        setDubProgressPct(100);
        soundEffects.playSuccessChime();
        setStatusMessage(t('subtitles.dubbingSplitBatchSuccess', { count: totalSplitRows }));
      } catch (err) {
        logger.error('SubtitleDubbing', 'Batch audio split failed', err);
        soundEffects.playErrorTone();
        setStatusMessage(t('subtitles.dubbingFailedStatus', { error: String(err) }));
      } finally {
        setIsDubbing(false);
      }
    },
    [commitProjectEntries, project, selectedIndices, setStatusMessage, settings, t]
  );

  const handleFitRowToSlot = useCallback(
    async (index: number) => {
      if (!project) return;
      const entry = project.entries.find((e) => e.index === index);
      if (!entry) return;
      try {
        const fitted = await api.fitDubRowAudioToSlot(entry, 1.35);
        const nextEntries = project.entries.map((e) => (e.index === index ? fitted : e));
        commitProjectEntries(nextEntries, true);
        setStatusMessage(t('subtitles.dubbingFitSlotSuccess', { row: index }));
      } catch (err) {
        logger.error('SubtitleDubbing', `Fit to slot failed for row #${index}`, err);
        setStatusMessage(t('subtitles.dubbingFailedStatus', { error: String(err) }));
      }
    },
    [commitProjectEntries, project, setStatusMessage, t]
  );

  const handleVerifyRowAsr = useCallback(
    async (index: number) => {
      if (!project) return;
      const entry = project.entries.find((e) => e.index === index);
      if (!entry?.audio_file) return;
      try {
        const expected =
          entry.is_translated && entry.translated_text.trim()
            ? entry.translated_text
            : entry.original_text;
        const neighborTexts = [];
        const neighborMatching = settings.speech.whisper_neighbor_matching ?? true;
        if (neighborMatching) {
          const prev = project.entries.find((e) => e.index === index - 1);
          const next = project.entries.find((e) => e.index === index + 1);
          if (prev) {
            neighborTexts.push({
              offset: -1,
              text: prev.is_translated && prev.translated_text.trim()
                ? prev.translated_text
                : prev.original_text,
            });
          }
          if (next) {
            neighborTexts.push({
              offset: 1,
              text: next.is_translated && next.translated_text.trim()
                ? next.translated_text
                : next.original_text,
            });
          }
        }
        const result = await api.verifyAudioWithWhisper({
          audioPath: entry.audio_file,
          expectedText: expected,
          neighborTexts,
          asrBackend:
            (settings.speech.active_provider === 'qwen3-asr' ||
            settings.speech.active_provider === 'crisperwhisper'
              ? settings.speech.active_provider
              : 'whisper') as 'whisper' | 'qwen3-asr' | 'crisperwhisper',
          modelPath: settings.speech.runtime_model || 'small',
          language: settings.translation.target_language || null,
          useGpu: settings.speech.use_gpu ?? true,
          gpuDevice: settings.speech.gpu_device ?? null,
          transcriptionMode: settings.speech.crisper_whisper_mode || settings.speech.transcription_mode || 'verbatim',
          whisperComputeType: settings.speech.whisper_compute_type ?? 'auto',
          whisperVadFilter: settings.speech.whisper_vad_filter ?? true,
          whisperInitialPrompt: settings.speech.whisper_initial_prompt || null,
          autoReleaseModels: settings.speech.auto_release_models ?? true,
        });
        const nextEntries = project.entries.map((e) =>
          e.index === index
            ? {
                ...e,
                verification_score: result.similarity,
                transcribed_text: result.transcribedText,
              }
            : e
        );
        commitProjectEntries(nextEntries, false);
        setStatusMessage(
          t('subtitles.dubbingAsrVerifiedStatus', {
            row: index,
            pct: Math.round(result.similarity * 100),
          })
        );
      } catch (err) {
        logger.error('SubtitleDubbing', `ASR verification failed for row #${index}`, err);
        setStatusMessage(t('subtitles.dubbingFailedStatus', { error: String(err) }));
      }
    },
    [commitProjectEntries, project, setStatusMessage, settings.speech, settings.translation.target_language, t]
  );

  const handleAlignRow = useCallback(
    async (index: number) => {
      if (!project) return;
      const entry = project.entries.find((e) => e.index === index);
      if (!entry?.audio_file) return;
      try {
        const text =
          entry.is_translated && entry.translated_text.trim()
            ? entry.translated_text
            : entry.original_text;
        const result = await api.alignAudio({
          audioPath: entry.audio_file,
          text,
          language:
            settings.speech.forced_aligner_language ||
            settings.translation.target_language ||
            null,
          backend: settings.speech.aligner_backend || 'qwen3-forced-aligner',
          modelPath: '',
          useGpu: settings.speech.use_gpu ?? true,
          gpuDevice: settings.speech.gpu_device ?? null,
          autoReleaseModels: settings.speech.auto_release_models ?? true,
        });
        const nextEntries = project.entries.map((e) =>
          e.index === index ? { ...e, alignment: result.items } : e
        );
        commitProjectEntries(nextEntries, false);
        setStatusMessage(t('subtitles.dubbingAlignSuccessStatus', { row: index }));
      } catch (err) {
        logger.error('SubtitleDubbing', `Forced alignment failed for row #${index}`, err);
        setStatusMessage(t('subtitles.dubbingFailedStatus', { error: String(err) }));
      }
    },
    [commitProjectEntries, project, setStatusMessage, settings.speech, settings.translation.target_language, t]
  );

  const handleUpdateRowTiming = useCallback(
    (index: number, startMs: number, endMs: number, startTime: string, endTime: string) => {
      if (!project) return;
      const slotSec = Math.max(0.1, (endMs - startMs) / 1000);
      const nextEntries = project.entries.map((entry) => {
        if (entry.index !== index) return entry;
        let timingQuality = entry.timing_quality;
        if (typeof entry.audio_duration === 'number' && entry.audio_duration > 0) {
          timingQuality =
            entry.audio_duration <= slotSec + 0.05
              ? 'fits'
              : entry.audio_duration <= slotSec * 1.5
                ? 'needs-speedup'
                : 'too-long';
        }
        return {
          ...entry,
          start_ms: startMs,
          end_ms: endMs,
          start_time: startTime,
          end_time: endTime,
          timing_quality: timingQuality,
        };
      });
      commitProjectEntries(nextEntries, true);
    },
    [commitProjectEntries, project]
  );

  const handleClearProblemAudio = useCallback(
    (indices: number[]) => {
      if (!project || indices.length === 0) return;
      const targetSet = new Set(indices);
      const nextEntries = project.entries.map((entry) =>
        targetSet.has(entry.index)
          ? {
              ...entry,
              audio_file: null,
              batch_audio_file: null,
              audio_duration: null,
              timing_quality: null,
              audio_quality: null,
              audio_quality_issues: [],
              dub_status: null,
              dub_error: null,
              verification_score: null,
              transcribed_text: null,
              alignment: null,
              generation_fingerprint: null,
            }
          : entry
      );
      commitProjectEntries(nextEntries, true);
    },
    [commitProjectEntries, project]
  );

  const handleRefreshAssetReport = useCallback(async () => {
    if (!project) {
      setAssetReport(null);
      return;
    }
    try {
      const report = await api.dubbingProjectAssetReport(buildDocument(project));
      setAssetReport(report);
    } catch (err) {
      logger.warn('SubtitleDubbing', 'Asset report failed', err);
    }
  }, [buildDocument, project]);

  const handleRelinkAsset = useCallback(
    (asset: DubbingProjectAsset, newPath: string) => {
      if (!project) return;
      let nextProject = project;
      if (asset.kind === 'subtitle-source') {
        nextProject = { ...project, source_file: newPath };
        setProject(nextProject);
      } else if (asset.kind === 'video-source') {
        nextProject = { ...project, origin_video_file: newPath };
        setProject(nextProject);
      } else if (asset.kind === 'audio' && typeof asset.row === 'number') {
        const nextEntries = project.entries.map((e, idx) =>
          idx === asset.row || e.index === asset.row ? { ...e, audio_file: newPath } : e
        );
        commitProjectEntries(nextEntries, true);
        nextProject = { ...project, entries: nextEntries };
      } else if (asset.kind === 'batch-audio' && typeof asset.row === 'number') {
        const nextEntries = project.entries.map((e, idx) =>
          idx === asset.row || e.index === asset.row ? { ...e, batch_audio_file: newPath } : e
        );
        commitProjectEntries(nextEntries, true);
        nextProject = { ...project, entries: nextEntries };
      }
      void api.dubbingProjectAssetReport(buildDocument(nextProject)).then(setAssetReport).catch(() => {});
    },
    [buildDocument, commitProjectEntries, project, setProject]
  );

  const handleRestoreTake = useCallback(
    (index: number, take: AudioTakeEntry) => {
      if (!project) return;
      const nextEntries = project.entries.map((e) =>
        e.index === index ? restoreAudioTake(e, take) : e
      );
      commitProjectEntries(nextEntries, true);
    },
    [commitProjectEntries, project]
  );

  const handleRestoreDubbingAutosave = useCallback(() => {
    const doc = pendingAutosaveDocRef.current;
    if (!doc?.project) return;
    setProject(doc.project);
    if (doc.audioTakeHistory) setTakeHistory(doc.audioTakeHistory);
    pendingAutosaveDocRef.current = null;
    setHasAutosaveRecovery(false);
    void api.dubbingProjectAssetReport(doc).then(setAssetReport).catch(() => {});
    setStatusMessage(
      t('subtitles.dubbingProjectLoadedStatus', { count: doc.project.entries.length })
    );
  }, [setProject, setStatusMessage, t]);

  const handleDiscardDubbingAutosave = useCallback(() => {
    pendingAutosaveDocRef.current = null;
    setHasAutosaveRecovery(false);
    void api.clearDubbingAutosave().catch(() => {});
  }, []);

  const handleExportDubbedAudio = useCallback(
    async (opts: {
      smartPlacement: boolean;
      normalizeLoudness: boolean;
      targetLufs: number;
      normalizePerClip: boolean;
      clipFadeMs: number;
      maxSpeedup: number | null;
    }) => {
      if (!project) return;
      const outPath = await save({
        title: t('subtitles.dubbingExportAudioBtn'),
        defaultPath: 'dubbed_track.mp3',
        filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'flac'] }],
      });
      if (typeof outPath !== 'string' || !outPath.trim()) return;
      try {
        await api.exportDubbedAudio({
          path: outPath,
          entries: project.entries,
          ...opts,
        });
        soundEffects.playSuccessChime();
        setStatusMessage(t('subtitles.exportedToStatus', { path: outPath }));
      } catch (err) {
        logger.error('SubtitleDubbing', 'Audio mix export failed', err);
        soundEffects.playErrorTone();
        setStatusMessage(t('subtitles.exportErrorShort', { error: String(err) }));
      }
    },
    [project, setStatusMessage, t]
  );

  const handleExportDubbedVideo = useCallback(
    async (opts: {
      audioMixMode: 'duck' | 'mix' | 'replace';
      originalAudioVolume: number;
      smartPlacement: boolean;
      normalizeLoudness: boolean;
      targetLufs: number;
      normalizePerClip: boolean;
      clipFadeMs: number;
      maxSpeedup: number | null;
    }) => {
      if (!project) return;
      let videoPath = project.origin_video_file || '';
      if (!videoPath) {
        const picked = await open({
          multiple: false,
          filters: [{ name: 'Video', extensions: ['mp4', 'mkv', 'webm', 'mov', 'avi'] }],
        });
        if (typeof picked === 'string') videoPath = picked;
      }
      if (!videoPath) return;

      const outPath = await save({
        title: t('subtitles.dubbingExportVideoBtn'),
        defaultPath: 'dubbed_video.mp4',
        filters: [{ name: 'Video', extensions: ['mp4', 'mkv'] }],
      });
      if (typeof outPath !== 'string' || !outPath.trim()) return;
      try {
        await api.exportDubbedVideo({
          videoPath,
          outputPath: outPath,
          entries: project.entries,
          ...opts,
        });
        soundEffects.playSuccessChime();
        setStatusMessage(t('subtitles.exportedToStatus', { path: outPath }));
      } catch (err) {
        logger.error('SubtitleDubbing', 'Video dubbing export failed', err);
        soundEffects.playErrorTone();
        setStatusMessage(t('subtitles.exportErrorShort', { error: String(err) }));
      }
    },
    [project, setStatusMessage, t]
  );

  const handleSaveDubbingProject = useCallback(async () => {
    if (!project) return;
    const outPath = await save({
      title: t('subtitles.dubbingSaveProjectBtn'),
      defaultPath: 'dubbing-project.stdproj',
      filters: [{ name: 'Dubbing Project', extensions: ['stdproj', 'json'] }],
    });
    if (typeof outPath !== 'string' || !outPath.trim()) return;
    try {
      await api.saveDubbingProject(outPath, buildDocument(project));
      soundEffects.playSuccessChime();
      setStatusMessage(t('subtitles.dubbingProjectSavedStatus', { path: outPath }));
    } catch (err) {
      logger.error('SubtitleDubbing', 'Save dubbing project failed', err);
    }
  }, [buildDocument, project, setStatusMessage, t]);

  const handleLoadDubbingProject = useCallback(async () => {
    const picked = await open({
      multiple: false,
      filters: [{ name: 'Dubbing Project', extensions: ['stdproj', 'json'] }],
    });
    if (typeof picked !== 'string' || !picked.trim()) return;
    try {
      const doc = await api.loadDubbingProject(picked);
      setProject(doc.project);
      if (doc.audioTakeHistory) setTakeHistory(doc.audioTakeHistory);
      const report = await api.dubbingProjectAssetReport(doc);
      setAssetReport(report);
      setStatusMessage(t('subtitles.dubbingProjectLoadedStatus', { count: doc.project.entries.length }));
    } catch (err) {
      logger.error('SubtitleDubbing', 'Load dubbing project failed', err);
    }
  }, [setProject, setStatusMessage, t]);

  const handleExportDubbingPackage = useCallback(async () => {
    if (!project) return;
    const outPath = await save({
      title: t('subtitles.dubbingExportPackageBtn'),
      defaultPath: 'dubbing-package.stdpack',
      filters: [{ name: 'Dubbing Package', extensions: ['stdpack', 'zip'] }],
    });
    if (typeof outPath !== 'string' || !outPath.trim()) return;
    try {
      await api.exportDubbingPackage(outPath, buildDocument(project));
      soundEffects.playSuccessChime();
      setStatusMessage(t('subtitles.dubbingPackageExportedStatus', { path: outPath }));
    } catch (err) {
      logger.error('SubtitleDubbing', 'Export dubbing package failed', err);
    }
  }, [buildDocument, project, setStatusMessage, t]);

  const handleImportDubbingPackage = useCallback(async () => {
    const picked = await open({
      multiple: false,
      filters: [{ name: 'Dubbing Package', extensions: ['stdpack', 'zip'] }],
    });
    if (typeof picked !== 'string' || !picked.trim()) return;
    try {
      const imported = await api.importDubbingPackage(picked);
      setProject(imported.document.project);
      if (imported.document.audioTakeHistory) {
        setTakeHistory(imported.document.audioTakeHistory);
      }
      const report = await api.dubbingProjectAssetReport(imported.document);
      setAssetReport(report);
      setStatusMessage(
        t('subtitles.dubbingPackageImportedStatus', {
          count: imported.extractedFiles.length,
        })
      );
    } catch (err) {
      logger.error('SubtitleDubbing', 'Import dubbing package failed', err);
    }
  }, [setProject, setStatusMessage, t]);

  const handleCleanupOrphans = useCallback(async () => {
    if (!project) return;
    const refs: string[] = [];
    for (const entry of project.entries) {
      if (entry.audio_file) refs.push(entry.audio_file);
      if (entry.batch_audio_file) refs.push(entry.batch_audio_file);
    }
    for (const takes of Object.values(takeHistory)) {
      for (const take of takes) refs.push(take.audioFile);
    }
    try {
      const res = await api.cleanupOrphanedDubAudio(refs);
      setStatusMessage(
        t('subtitles.dubbingCleanupDoneStatus', {
          deleted: res.deletedCount,
        })
      );
    } catch (err) {
      logger.error('SubtitleDubbing', 'Orphan cleanup failed', err);
    }
  }, [project, setStatusMessage, t, takeHistory]);

  return {
    isDubbing,
    isPaused,
    dubProgressPct,
    phaseEvent,
    takeHistory,
    assetReport,
    playingRowIndex,
    hasAutosaveRecovery,
    handlePlayRowAudio,
    handleStopPlayback: stopPlayback,
    handleDubSelected,
    handleDubRemaining,
    handleDubBatchGemini,
    handleRetryDubbingIndices: (indices: number[]) => void runDubbingForIndices(indices, true),
    handleSplitBatchAudio,
    handleTogglePause: () => {
      pauseRef.current = !pauseRef.current;
      setIsPaused(pauseRef.current);
    },
    handleStopDubbing: () => {
      stopRef.current = true;
      pauseRef.current = false;
      setIsPaused(false);
    },
    handleFitRowToSlot,
    handleVerifyRowAsr,
    handleAlignRow,
    handleUpdateRowTiming,
    handleClearProblemAudio,
    handleRefreshAssetReport,
    handleRelinkAsset,
    handleRestoreTake,
    handleRestoreDubbingAutosave,
    handleDiscardDubbingAutosave,
    handleExportDubbedAudio,
    handleExportDubbedVideo,
    handleSaveDubbingProject,
    handleLoadDubbingProject,
    handleExportDubbingPackage,
    handleImportDubbingPackage,
    handleCleanupOrphans,
  };
}
