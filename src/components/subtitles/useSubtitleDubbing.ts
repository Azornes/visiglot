import { useCallback, useEffect, useRef, useState } from 'react';
import { open, save } from '@tauri-apps/plugin-dialog';
import { api } from '../../api/tauri';
import { useAudioDataUrlPreview } from '../../hooks/useTtsAudioPlayback';
import { logger } from '../../services/logger';
import { resolveActiveTtsLicenseInfo } from '../../utils/modelCenter';
import { clearGlobalTask, reportGlobalTask } from '../../services/globalTaskStore';
import { soundEffects } from '../../shared-ui';
import {
  computeDubbingProgressStats,
  createBoundedAsyncTaskQueue,
  estimateSubtitleTextWeight,
  recordAudioTake,
  restoreAudioTake,
  type DubbingProgressStats,
  type DubbingTimingSample,
} from '../../services/dubbingQueue';
import {
  collectBatchAudioGroups,
  mapBatchAlignmentToEntries,
} from '../../services/batchAlignment';
import { insertSubtitleRow } from '../../services/subtitleOperations';
import {
  buildDubbingSpeakerSettings,
  buildDubbingTtsOptions,
  buildForcedAlignRequest,
  getActiveDubbingText,
  hasUpToDateDubbedAudio,
  shouldAutoRepairDubbingEntry,
  validateDubbingGeneration,
  withDubbingManifest,
  type DubbingValidationContext,
} from '../../utils/dubbingSettings';
import type {
  AppSettings,
  AudioTakeEntry,
  DubExportProgressEvent,
  ExportDubbedVideoRequest,
  DubbingProjectAsset,
  DubbingProjectAssetReport,
  DubbingProjectDocument,
  DubbingRecastSnapshot,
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
  setSelectedIndices?: React.Dispatch<React.SetStateAction<number[]>>;
  setProject: React.Dispatch<React.SetStateAction<SubtitleProject | null>>;
  setStatusMessage: React.Dispatch<React.SetStateAction<string>>;
  onJumpToRow: (index: number) => void;
  t: { (key: string): string; (key: string, opts: Record<string, unknown>): string };
}

export function useSubtitleDubbing({
  project,
  settings,
  selectedIndices,
  commitProjectEntries,
  setSelectedIndices,
  setProject,
  setStatusMessage,
  t,
}: UseSubtitleDubbingParams) {
  const [isDubbing, setIsDubbing] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [dubProgressPct, setDubProgressPct] = useState(0);
  const [dubStats, setDubStats] = useState<DubbingProgressStats | null>(null);
  const [phaseEvent, setPhaseEvent] = useState<TtsGenerationPhaseEvent | null>(null);
  const [isExporting, setIsExporting] = useState<'audio' | 'video' | null>(null);
  const [exportProgress, setExportProgress] = useState<DubExportProgressEvent | null>(null);
  const [takeHistory, setTakeHistory] = useState<Record<string, AudioTakeEntry[]>>({});
  const [recastSnapshots, setRecastSnapshots] = useState<DubbingRecastSnapshot[]>([]);
  const [assetReport, setAssetReport] = useState<DubbingProjectAssetReport | null>(null);
  const {
    playingKey: playingRowIndex,
    playFromPath: playRowAudioFromPath,
    stopPreview: stopPlayback,
  } = useAudioDataUrlPreview<number>(api.readDubbingAudioDataUrl);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  const pauseRef = useRef(false);
  const stopRef = useRef(false);
  const entriesRef = useRef<SubtitleEntry[]>([]);
  const runTimingRef = useRef<{
    startedAtMs: number;
    pausedAccumMs: number;
    pauseStartedAtMs: number | null;
    lastItemAtMs: number;
    emaMsPerItem: number | null;
    completed: number;
    total: number;
    completedUnits: number;
    totalUnits: number;
    completedWords: number;
    totalWords: number;
    concurrency: number;
    samples: DubbingTimingSample[];
  } | null>(null);

  const refreshDubStatsSnapshot = useCallback((nowMs: number = Date.now()) => {
    const timing = runTimingRef.current;
    if (!timing) return;
    const ongoingPauseMs =
      timing.pauseStartedAtMs !== null ? Math.max(0, nowMs - timing.pauseStartedAtMs) : 0;
    const activeElapsedMs = Math.max(
      0,
      nowMs - timing.startedAtMs - timing.pausedAccumMs - ongoingPauseMs
    );
    setDubStats(
      computeDubbingProgressStats({
        completed: timing.completed,
        total: timing.total,
        activeElapsedMs,
        emaMsPerItem: timing.emaMsPerItem,
        nowMs,
        completedUnits: timing.completedUnits,
        remainingUnits: Math.max(0, timing.totalUnits - timing.completedUnits),
        completedWords: timing.completedWords,
        remainingWords: Math.max(0, timing.totalWords - timing.completedWords),
        samples: timing.samples,
        concurrency: timing.concurrency,
      })
    );
  }, []);

  useEffect(() => {
    if (!isDubbing || isPaused) return;
    const timer = window.setInterval(() => {
      refreshDubStatsSnapshot();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isDubbing, isPaused, refreshDubStatsSnapshot]);

  useEffect(() => {
    entriesRef.current = project?.entries ?? [];
  }, [project]);

  // Subscribe to TTS backend progress phases
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let unlistenModel: (() => void) | null = null;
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
    void api
      .onAudioCppModelStatus((event) => {
        if (event.phase === 'unloaded') {
          setPhaseEvent((prev) => (prev ? { ...prev, modelLoaded: false } : prev));
        }
      })
      .then((fn) => {
        unlistenModel = fn;
      })
      .catch(() => {
        // Ignore in non-event preview environments
      });
    return () => {
      if (unlisten) unlisten();
      if (unlistenModel) unlistenModel();
    };
  }, []);

  // Subscribe to backend audio/video dubbing export progress
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void api
      .onDubExportProgress((event) => {
        setExportProgress(event);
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

  const buildRequestSettings = useCallback(
    (entry: SubtitleEntry, forceRegenerate = false, repairAttempt = 0): DubbingRequestSettings => {
      const targetLanguage = settings.translation.target_language || 'Polish';
      const baseSpeaker = buildDubbingSpeakerSettings(entry, settings.tts);
      const speakerSettings =
        repairAttempt > 0
          ? {
              ...baseSpeaker,
              directorNote: [
                baseSpeaker.directorNote,
                'Regenerate cleanly without silence or clipping and fit the subtitle slot timing.',
              ]
                .filter(Boolean)
                .join(' '),
            }
          : baseSpeaker;

      const baseOpts = buildDubbingTtsOptions(settings.tts, entry, targetLanguage, forceRegenerate);
      const ttsOptions =
        repairAttempt > 0
          ? {
              ...baseOpts,
              numSteps: Math.min(16, (baseOpts.numSteps ?? 4) + repairAttempt * 2),
              guidanceScale: Math.min(
                3.0,
                Number(((baseOpts.guidanceScale ?? 1.2) + repairAttempt * 0.2).toFixed(2))
              ),
              forceRegenerate: true,
            }
          : baseOpts;

      return {
        voice: entry.voice_name || settings.tts.voice || 'Kore',
        model:
          settings.tts.active_provider === 'gemini-tts'
            ? settings.tts.gemini_model || 'gemini-2.5-flash-preview-tts'
            : settings.tts.model || settings.tts.active_provider,
        apiUrl: settings.tts.gemini_api_url || undefined,
        apiKey: settings.tts.gemini_api_key || undefined,
        speakerSettings,
        ttsOptions,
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
      recastSnapshots,
    }),
    [recastSnapshots, settings.translation.target_language, settings.tts, takeHistory]
  );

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
      await playRowAudioFromPath(audioPath, index, (err) => {
        logger.warn('SubtitleDubbing', `Audio playback failed for row #${index}`, err);
      });
    },
    [playRowAudioFromPath]
  );

  const runPreflightValidation = useCallback(
    async (targetIndices: number[]): Promise<boolean> => {
      if (!project) return false;
      const runtimeContext: DubbingValidationContext = {};
      const provider = (settings.tts.active_provider || '').toLowerCase();

      if (provider === 'audiocpp') {
        try {
          const ac = await api.getAudioCppStatus();
          runtimeContext.audiocppInstalled = ac.installed;
        } catch {
          // Ignore in browser preview
        }
      } else if (['dots-tts', 'fish-speech', 'voxcpm'].includes(provider)) {
        try {
          const rt = await api.getRuntimeModelBackendStatus();
          const adapter = rt.adapters.find((a) => a.backend === provider);
          runtimeContext.pythonRuntimeError = rt.lastError;
          runtimeContext.pythonAdapterAvailable = adapter?.available;
          runtimeContext.pythonAdapterCuda = adapter?.cuda;
        } catch {
          // Ignore in browser preview
        }
      }

      const errors = validateDubbingGeneration(
        project.entries,
        targetIndices,
        settings,
        runtimeContext
      );
      if (errors.length > 0) {
        setValidationErrors(errors);
        soundEffects.playErrorTone();
        setStatusMessage(errors[0]);
        return false;
      }
      setValidationErrors([]);
      return true;
    },
    [project, setStatusMessage, settings]
  );

  const verifyEntryWithAsr = useCallback(
    async (entry: SubtitleEntry, allEntries: readonly SubtitleEntry[]): Promise<SubtitleEntry> => {
      if (!entry.audio_file) return entry;
      const expected = getActiveDubbingText(entry);
      const neighborTexts = [];
      if (settings.speech.whisper_neighbor_matching ?? true) {
        const prev = allEntries.find((e) => e.index === entry.index - 1);
        const next = allEntries.find((e) => e.index === entry.index + 1);
        if (prev) {
          neighborTexts.push({
            offset: -1,
            text: getActiveDubbingText(prev),
          });
        }
        if (next) {
          neighborTexts.push({
            offset: 1,
            text: getActiveDubbingText(next),
          });
        }
      }
      const res = await api.verifyAudioWithWhisper({
        audioPath: entry.audio_file,
        expectedText: expected,
        neighborTexts,
        asrBackend:
          (settings.speech.active_provider === 'qwen3-asr' ||
          settings.speech.active_provider === 'crisperwhisper' ||
          settings.speech.active_provider === 'moss-transcribe-diarize'
            ? settings.speech.active_provider
            : 'whisper') as 'whisper' | 'qwen3-asr' | 'crisperwhisper' | 'moss-transcribe-diarize',
        modelPath: settings.speech.runtime_model || 'small',
        language: settings.translation.target_language || null,
        useGpu: settings.speech.use_gpu ?? true,
        gpuDevice: settings.speech.gpu_device ?? null,
        transcriptionMode:
          settings.speech.crisper_whisper_mode || settings.speech.transcription_mode || 'verbatim',
        whisperComputeType: settings.speech.whisper_compute_type ?? 'auto',
        whisperVadFilter: settings.speech.whisper_vad_filter ?? true,
        whisperInitialPrompt: settings.speech.whisper_initial_prompt || null,
        autoReleaseModels: settings.speech.auto_release_models ?? true,
      });
      const speakerMatch = /^\[([A-Za-z0-9 _.-]{1,32})\]\s+/.exec(
        (res.transcribedText || '').trim()
      );
      return {
        ...entry,
        speaker: entry.speaker?.trim() || speakerMatch?.[1]?.trim() || entry.speaker,
        verification_score: res.similarity,
        transcribed_text: res.transcribedText,
      };
    },
    [settings.speech, settings.translation.target_language]
  );

  const runDubbingForIndices = useCallback(
    async (targetIndices: number[], forceRegenerate = false) => {
      if (!project || targetIndices.length === 0) return;
      const okPreflight = await runPreflightValidation(targetIndices);
      if (!okPreflight) return;

      stopRef.current = false;
      pauseRef.current = false;
      setIsPaused(false);
      setIsDubbing(true);
      setDubProgressPct(0);
      setPhaseEvent(null);

      const isRemoteGemini = settings.tts.active_provider?.toLowerCase().includes('gemini');
      if (settings.ui?.commercial_safe_mode) {
        const licInfo = resolveActiveTtsLicenseInfo(
          settings.tts.active_provider,
          settings.tts.model
        );
        if (licInfo?.tier === 'non-commercial') {
          setStatusMessage(
            t('audiobooks.validation.commercialSafeBlocked', {
              model: licInfo.modelValue,
              license: licInfo.license,
              defaultValue:
                'Commercial-Safe Mode blocked synthesis with {{model}} ({{license}}). Switch to an MIT/Apache-2.0 engine or disable Commercial-Safe Mode.',
            })
          );
          soundEffects.playErrorTone();
          setIsDubbing(false);
          return;
        }
      }
      if (!isRemoteGemini && settings.llm?.api_url) {
        await api
          .unloadLocalLlm(settings.llm.api_url, settings.llm.chat_model || settings.llm.model || '')
          .catch(() => {});
      }
      const restartEveryN = Math.max(0, Math.round(settings.tts.audiocpp_restart_every_n ?? 0));
      const concurrency = isRemoteGemini
        ? Math.max(1, Math.min(4, settings.tts.remote_generation_concurrency ?? 3))
        : 1;
      const taskQueue = createBoundedAsyncTaskQueue(concurrency);
      const postprocessQueue = createBoundedAsyncTaskQueue(2);
      const repairQueue = createBoundedAsyncTaskQueue(1);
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
      const entryByIndex = new Map(workingEntries.map((e) => [e.index, e]));
      const rowWeights = new Map<number, { units: number; words: number }>();
      let totalUnits = 0;
      let totalWords = 0;
      for (const idx of candidates) {
        const entry = entryByIndex.get(idx);
        const w = estimateSubtitleTextWeight(entry ? getActiveDubbingText(entry) : '');
        rowWeights.set(idx, { units: w.units, words: w.words });
        totalUnits += w.units;
        totalWords += w.words;
      }

      const nowStart = Date.now();
      runTimingRef.current = {
        startedAtMs: nowStart,
        pausedAccumMs: 0,
        pauseStartedAtMs: null,
        lastItemAtMs: nowStart,
        emaMsPerItem: null,
        completed: 0,
        total,
        completedUnits: 0,
        totalUnits,
        completedWords: 0,
        totalWords,
        concurrency,
        samples: [],
      };
      setDubStats(
        computeDubbingProgressStats({
          completed: 0,
          total,
          activeElapsedMs: 0,
          emaMsPerItem: null,
          nowMs: nowStart,
          completedUnits: 0,
          remainingUnits: totalUnits,
          completedWords: 0,
          remainingWords: totalWords,
          concurrency,
        })
      );

      const doneSet = new Set<number>();
      const deferPost = Boolean(settings.tts.defer_postprocess ?? true);
      const trimSilence = Boolean(settings.tts.trim_audio_silence);
      const autoVerifyAsr = Boolean(settings.tts.verify_with_whisper);
      const autoVerifySpeaker = Boolean(settings.tts.verify_speaker_similarity);
      const speakerThreshold = Math.max(
        0.2,
        Math.min(0.95, settings.tts.speaker_similarity_threshold ?? 0.55)
      );
      const autoRepair = settings.tts.auto_repair_audio ?? true;

      const applyFinalizedEntry = (updatedEntry: SubtitleEntry, rowIdx: number) => {
        const withManifest = withDubbingManifest(updatedEntry, settings);
        const pos = workingEntries.findIndex((e) => e.index === rowIdx);
        if (pos !== -1) {
          workingEntries[pos] = withManifest;
          commitProjectEntries([...workingEntries], false);
          setTakeHistory((prev) =>
            recordAudioTake(
              prev,
              withManifest,
              `Take ${(prev[withManifest.id || `subtitle-${rowIdx}`]?.length ?? 0) + 1}`
            )
          );
        }
      };

      const finishWithOptionalAsrAndRepair = async (
        baseEntry: SubtitleEntry,
        rowIdx: number,
        allowRepair: boolean
      ) => {
        let current = baseEntry;
        if (autoVerifyAsr && current.audio_file) {
          setPhaseEvent((prev) => ({
            phase: 'verifying_asr',
            model: prev?.model || settings.speech.runtime_model || 'asr',
            voice: current.voice_name ?? prev?.voice ?? null,
            backend: prev?.backend || settings.speech.active_provider || 'whisper',
            row: rowIdx,
            message: 'Verifying audio with ASR…',
            modelLoaded: prev?.modelLoaded ?? null,
          }));
          try {
            current = await verifyEntryWithAsr(current, workingEntries);
          } catch (asrErr) {
            logger.warn('SubtitleDubbing', `Auto ASR verify skipped for #${rowIdx}`, asrErr);
          }
        }
        const refPath = (current.reference_audio_path || settings.tts.reference_audio_path || '').trim();
        if (autoVerifySpeaker && refPath && current.audio_file) {
          setPhaseEvent((prev) => ({
            phase: 'verifying_speaker',
            model: prev?.model || 'wespeaker-resnet34-lm',
            voice: current.voice_name ?? prev?.voice ?? null,
            backend: prev?.backend || 'audiocpp',
            row: rowIdx,
            message: 'Checking voice similarity…',
            modelLoaded: prev?.modelLoaded ?? null,
          }));
          try {
            const simRes = await api.computeSpeakerSimilarityAudiocpp(
              refPath,
              current.audio_file,
              'wespeaker-resnet34-lm'
            );
            current = { ...current, speaker_similarity: simRes.cosineSimilarity };
          } catch (simErr) {
            logger.warn(
              'SubtitleDubbing',
              `WeSpeaker timbre check skipped for #${rowIdx}`,
              simErr
            );
          }
        }
        applyFinalizedEntry(current, rowIdx);

        if (
          allowRepair &&
          autoRepair &&
          !stopRef.current &&
          shouldAutoRepairDubbingEntry(current, speakerThreshold)
        ) {
          logger.warn(
            'SubtitleDubbing',
            `Row #${rowIdx} flagged for auto-repair (quality=${current.audio_quality}, asr=${current.verification_score}, spk=${current.speaker_similarity})`
          );
          try {
            let repaired = await repairQueue.enqueue(() =>
              api.generateDubbingAudio(current, buildRequestSettings(current, true, 1))
            );
            if (repaired.dub_status !== 'completed' && repaired.audio_file) {
              repaired = await api.postprocessGeneratedDubAudio(repaired, trimSilence);
            }
            if (repaired.audio_file) {
              await finishWithOptionalAsrAndRepair(repaired, rowIdx, false);
            }
          } catch (repErr) {
            logger.warn('SubtitleDubbing', `Auto-repair failed for #${rowIdx}`, repErr);
          }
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

              const itemStartMs = Date.now();
              try {
                const updatedEntry = await api.generateDubbingAudio(
                  currentEntry,
                  buildRequestSettings(currentEntry, forceRegenerate)
                );

                if (deferPost && updatedEntry.dub_status !== 'completed') {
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
                      await finishWithOptionalAsrAndRepair(finalized, rowIdx, true);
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
                  await finishWithOptionalAsrAndRepair(updatedEntry, rowIdx, true);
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
                const nowMs = Date.now();
                const timing = runTimingRef.current;
                if (timing) {
                  const rawItemMs = Math.max(200, nowMs - timing.lastItemAtMs);
                  const singleItemMs = Math.max(150, nowMs - itemStartMs);
                  const w = rowWeights.get(rowIdx);
                  if (w) {
                    timing.completedUnits += w.units;
                    timing.completedWords += w.words;
                    timing.samples.push({ units: w.units, durationMs: singleItemMs });
                    if (timing.samples.length > 60) {
                      timing.samples.shift();
                    }
                  }
                  timing.lastItemAtMs = nowMs;
                  timing.completed = doneSet.size;
                  timing.emaMsPerItem =
                    timing.emaMsPerItem === null
                      ? rawItemMs
                      : timing.emaMsPerItem * 0.75 + rawItemMs * 0.25;
                  refreshDubStatsSnapshot(nowMs);
                }
                setDubProgressPct(Math.round((doneSet.size / total) * 100));
                reportGlobalTask({
                  id: 'dubbing-queue',
                  label: project.source_file.split(/[\\/]/).pop() || 'Dubbing',
                  current: doneSet.size,
                  total,
                  paused: pauseRef.current,
                  targetTab: 'subtitles',
                });
                if (
                  !isRemoteGemini &&
                  restartEveryN > 0 &&
                  doneSet.size < total &&
                  doneSet.size % restartEveryN === 0
                ) {
                  logger.info(
                    'SubtitleDubbing',
                    `Cyclic audio.cpp restart after ${doneSet.size} rows to free VRAM.`
                  );
                  await api.restartAudiocppServer().catch((err) => {
                    logger.warn('SubtitleDubbing', 'Cyclic audio.cpp restart failed', err);
                  });
                }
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
        refreshDubStatsSnapshot();
        runTimingRef.current = null;
        setIsDubbing(false);
        setIsPaused(false);
        setPhaseEvent((prev) => (prev?.phase === 'failed' ? prev : null));
        clearGlobalTask('dubbing-queue');
        if (settings.tts.auto_release_models ?? true) {
          const provider = settings.tts.active_provider;
          if (['dots-tts', 'fish-speech', 'voxcpm'].includes(provider)) {
            void api.unloadRuntimeModel(provider).catch(() => {});
          }
          if (autoVerifyAsr) {
            void api.unloadRuntimeModel(settings.speech.active_provider || 'whisper').catch(() => {});
          }
        }
      }
    },
    [
      buildRequestSettings,
      commitProjectEntries,
      project,
      refreshDubStatsSnapshot,
      runPreflightValidation,
      setStatusMessage,
      settings,
      t,
      verifyEntryWithAsr,
      waitWhilePaused,
    ]
  );

  const handleDubSelected = useCallback(() => {
    void runDubbingForIndices(selectedIndices, false);
  }, [runDubbingForIndices, selectedIndices]);

  const handleRegenerateSelected = useCallback(() => {
    void runDubbingForIndices(selectedIndices, true);
  }, [runDubbingForIndices, selectedIndices]);

  const handleApplyDefaultVoice = useCallback(() => {
    if (!project || selectedIndices.length === 0) return;
    const defaultVoice = settings.tts.voice || 'Kore';
    const selectedSet = new Set(selectedIndices);
    const nextEntries = project.entries.map((entry) =>
      selectedSet.has(entry.index)
        ? {
            ...entry,
            voice_name: defaultVoice,
            reference_audio_path: null,
            reference_text: null,
            style_prompt: null,
          }
        : entry
    );
    commitProjectEntries(nextEntries, true);
    setStatusMessage(
      t('subtitles.dubbingAppliedDefaultVoiceStatus', {
        voice: defaultVoice,
        count: selectedIndices.length,
      })
    );
  }, [commitProjectEntries, project, selectedIndices, setStatusMessage, settings.tts.voice, t]);

  const handleDubRemaining = useCallback(() => {
    if (!project) return;
    const missingOrChanged = project.entries
      .filter((e) => !hasUpToDateDubbedAudio(e, settings))
      .map((e) => e.index);
    const targets =
      missingOrChanged.length > 0 ? missingOrChanged : project.entries.map((e) => e.index);
    void runDubbingForIndices(targets, false);
  }, [project, runDubbingForIndices, settings]);

  const handleRetryFailedRows = useCallback(() => {
    if (!project) return;
    const failed = project.entries
      .filter((e) => e.dub_status === 'failed' || Boolean(e.dub_error?.trim()))
      .map((e) => e.index);
    if (failed.length === 0) return;
    void runDubbingForIndices(failed, true);
  }, [project, runDubbingForIndices]);

  const handleDubBatchGemini = useCallback(async () => {
    if (!project || selectedIndices.length === 0) return;
    const okPreflight = await runPreflightValidation(selectedIndices);
    if (!okPreflight) return;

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
        updated.map((e) => [e.index, withDubbingManifest(e, settings)])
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
    runPreflightValidation,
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
        const working = [...project.entries];
        let totalSplitRows = 0;

        for (const group of groupsToProcess) {
          let splitPaths: string[] = [];
          const groupEntries = working.filter((e) => group.indices.includes(e.index));

          if (useForcedAlignment && groupEntries.length > 0) {
            const combinedText = groupEntries.map((e) => getActiveDubbingText(e)).join(' ');
            const aligned = await api.alignAudio(
              buildForcedAlignRequest(group.sourcePath, combinedText, settings)
            );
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
            working[pos] = withDubbingManifest(updated, settings);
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
        const verified = await verifyEntryWithAsr(entry, project.entries);
        const nextEntries = project.entries.map((e) => (e.index === index ? verified : e));
        commitProjectEntries(nextEntries, false);
        setStatusMessage(
          t('subtitles.dubbingAsrVerifiedStatus', {
            row: index,
            pct: Math.round((verified.verification_score ?? 0) * 100),
          })
        );
      } catch (err) {
        logger.error('SubtitleDubbing', `ASR verification failed for row #${index}`, err);
        setStatusMessage(t('subtitles.dubbingFailedStatus', { error: String(err) }));
      }
    },
    [commitProjectEntries, project, setStatusMessage, t, verifyEntryWithAsr]
  );

  const handleAlignRow = useCallback(
    async (index: number) => {
      if (!project) return;
      const entry = project.entries.find((e) => e.index === index);
      if (!entry?.audio_file) return;
      try {
        const result = await api.alignAudio(
          buildForcedAlignRequest(entry.audio_file, getActiveDubbingText(entry), settings)
        );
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
    [commitProjectEntries, project, setStatusMessage, settings, t]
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

  const handleUpdateRowDubbingMeta = useCallback(
    (
      index: number,
      patch: Partial<
        Pick<
          SubtitleEntry,
          'speaker' | 'voice_name' | 'reference_audio_path' | 'reference_text' | 'style_prompt'
        >
      >
    ) => {
      if (!project) return;
      const nextEntries = project.entries.map((entry) =>
        entry.index === index ? { ...entry, ...patch } : entry
      );
      commitProjectEntries(nextEntries, true);
    },
    [commitProjectEntries, project]
  );

  const handleInsertRow = useCallback(
    (above: boolean) => {
      if (!project) return;
      const anchor = selectedIndices[0] ?? null;
      const { entries, insertedIndex } = insertSubtitleRow(
        project.entries,
        anchor,
        above,
        settings.tts.voice || 'default'
      );
      commitProjectEntries(entries, true);
      setSelectedIndices?.([insertedIndex]);
    },
    [commitProjectEntries, project, selectedIndices, setSelectedIndices, settings.tts.voice]
  );

  const handleClearProblemAudio = useCallback(
    (indices: number[]) => {
      if (!project || indices.length === 0) return;
      const targetSet = new Set(indices);
      const clearedKeys = new Set(
        project.entries
          .filter((e) => targetSet.has(e.index))
          .map((e) => e.id || `subtitle-${e.index}`)
      );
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
              generation_manifest: null,
            }
          : entry
      );
      setTakeHistory((prev) => {
        const next = { ...prev };
        for (const k of clearedKeys) delete next[k];
        return next;
      });
      commitProjectEntries(nextEntries, true);
    },
    [commitProjectEntries, project]
  );

  const handleClearSelectedAudio = useCallback(() => {
    handleClearProblemAudio(selectedIndices);
  }, [handleClearProblemAudio, selectedIndices]);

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

  const applyLoadedDubbingDocument = useCallback(
    (doc: DubbingProjectDocument, statusMessage: string, awaitAssetReport: boolean) => {
      setProject(doc.project);
      if (doc.audioTakeHistory) setTakeHistory(doc.audioTakeHistory);
      if (Array.isArray(doc.recastSnapshots)) setRecastSnapshots(doc.recastSnapshots);
      if (awaitAssetReport) {
        return api.dubbingProjectAssetReport(doc).then((report) => {
          setAssetReport(report);
          setStatusMessage(statusMessage);
        });
      }
      void api.dubbingProjectAssetReport(doc).then(setAssetReport).catch(() => {});
      setStatusMessage(statusMessage);
      return Promise.resolve();
    },
    [setProject, setStatusMessage]
  );

  const handleExportDubbedAudio = useCallback(
    async (opts: {
      smartPlacement: boolean;
      normalizeLoudness: boolean;
      targetLufs: number;
      normalizePerClip: boolean;
      clipFadeMs: number;
      maxSpeedup: number | null;
      allowTailOverlap?: boolean;
    }) => {
      if (!project) return;
      const outPath = await save({
        title: t('subtitles.dubbingExportAudioBtn'),
        defaultPath: 'dubbed_track.mp3',
        filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'flac'] }],
      });
      if (typeof outPath !== 'string' || !outPath.trim()) return;
      setIsExporting('audio');
      setExportProgress({ phase: 'preparing', current: 0, total: 1, percent: 2 });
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
      } finally {
        setIsExporting(null);
        setExportProgress(null);
      }
    },
    [project, setStatusMessage, t]
  );

  const handleExportDubbingAudacityZip = useCallback(async () => {
    if (!project) return;
    const outPath = await save({
      title: t('subtitles.dubbingExportAudacityBtn', { defaultValue: 'Audacity ZIP' }),
      defaultPath: 'dubbing_audacity.zip',
      filters: [{ name: 'Audacity Multitrack ZIP', extensions: ['zip'] }],
    });
    if (typeof outPath !== 'string' || !outPath.trim()) return;
    setIsExporting('audio');
    setExportProgress({ phase: 'preparing', current: 0, total: 1, percent: 10 });
    try {
      await api.exportDubbingAudacityZip({
        path: outPath,
        entries: project.entries,
        title: project.source_file?.split(/[\\/]/).pop() || 'Visiglot Dubbing',
        sampleRate: 24000,
      });
      soundEffects.playSuccessChime();
      setStatusMessage(t('subtitles.exportedToStatus', { path: outPath }));
    } catch (err) {
      logger.error('SubtitleDubbing', 'Audacity ZIP export failed', err);
      soundEffects.playErrorTone();
      setStatusMessage(t('subtitles.exportErrorShort', { error: String(err) }));
    } finally {
      setIsExporting(null);
      setExportProgress(null);
    }
  }, [project, setStatusMessage, t]);

  const handleExportDubbedVideo = useCallback(
    async (request: ExportDubbedVideoRequest): Promise<boolean> => {
      setIsExporting('video');
      setExportProgress({ phase: 'preparing', current: 0, total: 1, percent: 2 });
      try {
        await api.exportDubbedVideo(request);
        soundEffects.playSuccessChime();
        setStatusMessage(t('subtitles.exportedToStatus', { path: request.outputPath }));
        return true;
      } catch (err) {
        logger.error('SubtitleDubbing', 'Video dubbing export failed', err);
        soundEffects.playErrorTone();
        setStatusMessage(t('subtitles.exportErrorShort', { error: String(err) }));
        return false;
      } finally {
        setIsExporting(null);
        setExportProgress(null);
      }
    },
    [setStatusMessage, t]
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
      await applyLoadedDubbingDocument(
        doc,
        t('subtitles.dubbingProjectLoadedStatus', { count: doc.project.entries.length }),
        true
      );
    } catch (err) {
      logger.error('SubtitleDubbing', 'Load dubbing project failed', err);
    }
  }, [applyLoadedDubbingDocument, t]);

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
      await applyLoadedDubbingDocument(
        imported.document,
        t('subtitles.dubbingPackageImportedStatus', {
          count: imported.extractedFiles.length,
        }),
        true
      );
    } catch (err) {
      logger.error('SubtitleDubbing', 'Import dubbing package failed', err);
    }
  }, [applyLoadedDubbingDocument, t]);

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
    dubStats,
    phaseEvent,
    isExporting,
    exportProgress,
    takeHistory,
    recastSnapshots,
    handleSaveRecastSnapshot: (snapshot: DubbingRecastSnapshot) =>
      setRecastSnapshots((prev) => [snapshot, ...prev].slice(0, 20)),
    assetReport,
    playingRowIndex,
    validationErrors,
    dismissValidationErrors: () => setValidationErrors([]),
    handlePlayRowAudio,
    handleStopPlayback: stopPlayback,
    handleDubSelected,
    handleRegenerateSelected,
    handleApplyDefaultVoice,
    handleDubRemaining,
    handleDubBatchGemini,
    handleRetryFailedRows,
    handleRetryDubbingIndices: (indices: number[]) => void runDubbingForIndices(indices, true),
    handleSplitBatchAudio,
    handleTogglePause: () => {
      const nextPaused = !pauseRef.current;
      pauseRef.current = nextPaused;
      const timing = runTimingRef.current;
      const nowMs = Date.now();
      if (timing) {
        if (nextPaused) {
          timing.pauseStartedAtMs = nowMs;
        } else if (timing.pauseStartedAtMs !== null) {
          timing.pausedAccumMs += Math.max(0, nowMs - timing.pauseStartedAtMs);
          timing.pauseStartedAtMs = null;
          timing.lastItemAtMs = nowMs;
        }
        refreshDubStatsSnapshot(nowMs);
      }
      setIsPaused(nextPaused);
    },
    handleStopDubbing: () => {
      stopRef.current = true;
      pauseRef.current = false;
      const timing = runTimingRef.current;
      if (timing && timing.pauseStartedAtMs !== null) {
        timing.pausedAccumMs += Math.max(0, Date.now() - timing.pauseStartedAtMs);
        timing.pauseStartedAtMs = null;
      }
      setIsPaused(false);
    },
    handleFitRowToSlot,
    handleVerifyRowAsr,
    handleAlignRow,
    handleUpdateRowTiming,
    handleUpdateRowDubbingMeta,
    handleInsertRow,
    handleClearSelectedAudio,
    handleClearProblemAudio,
    handleRefreshAssetReport,
    handleRelinkAsset,
    handleRestoreTake,
    handleExportDubbedAudio,
    handleExportDubbingAudacityZip,
    handleExportDubbedVideo,
    handleSaveDubbingProject,
    handleLoadDubbingProject,
    handleExportDubbingPackage,
    handleImportDubbingPackage,
    handleCleanupOrphans,
  };
}
