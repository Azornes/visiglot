import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEffects } from '../../shared-ui';
import { api } from '../../api/tauri';
import { useTranslation } from '../../i18n';
import { logger } from '../../services/logger';
import { resolveActiveTtsLicenseInfo } from '../../utils/modelCenter';
import { clearGlobalTask, reportGlobalTask } from '../../services/globalTaskStore';
import {
  computeDubbingProgressStats,
  createBoundedAsyncTaskQueue,
  estimateSubtitleTextWeight,
  type DubbingProgressStats,
  type DubbingTimingSample,
} from '../../services/dubbingQueue';
import {
  AUDIOBOOK_MAX_ASR_SEED_ATTEMPTS,
  buildAudiobookSpeakerSettings,
  buildAudiobookTtsOptions,
  computeAudiobookQaSummary,
  computeAudiobookTakeScore,
  computeNextRetrySeed,
  computeRetryDelayMs,
  getAudiobookValidationIssues,
  isRateLimitError,
  isSegmentReady,
  mergeAudiobookTakes,
  parseSegmentRangeSpec,
  resolveAudiobookAsrBackend,
  resolveAudiobookVoice,
  shouldRetryAudiobookAcoustic,
  shouldRetryAudiobookAsr,
  type AudiobookQueueTarget,
  groupAudiobookTargetsByEngine,
} from '../../services/audiobookHelpers';
import type {
  AppSettings,
  AudiobookAudioTake,
  AudiobookChapter,
  AudiobookGenerationPhaseEvent,
  AudiobookProject,
  AudiobookSegment,
} from '../../types';

const MAX_SEGMENT_RETRIES = 3;

export interface UseAudiobookQueueParams {
  settings: AppSettings;
  isActive?: boolean;
  projectRef: React.MutableRefObject<AudiobookProject | null>;
  activeChapter: AudiobookChapter | null;
  commitProject: (updater: (prev: AudiobookProject) => AudiobookProject) => void;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export function useAudiobookQueue({
  settings,
  isActive = true,
  projectRef,
  activeChapter,
  commitProject,
  notify,
}: UseAudiobookQueueParams) {
  const { t } = useTranslation();

  const [isGenerating, setIsGenerating] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [queueCompleted, setQueueCompleted] = useState(0);
  const [queueTotal, setQueueTotal] = useState(0);
  const [activeGeneratingSegmentId, setActiveGeneratingSegmentId] = useState<string | null>(null);
  const [phaseEvent, setPhaseEvent] = useState<AudiobookGenerationPhaseEvent | null>(null);
  const [progressStats, setProgressStats] = useState<DubbingProgressStats | null>(null);
  const [modelResidency, setModelResidency] = useState<
    'idle' | 'starting' | 'loading' | 'loaded' | null
  >(null);

  const pauseRef = useRef(false);
  const cancelRef = useRef(false);
  const cooldownUntilRef = useRef(0);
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

  const refreshProgressStats = useCallback((nowMs: number = Date.now()) => {
    const timing = runTimingRef.current;
    if (!timing) return;
    const ongoingPauseMs =
      timing.pauseStartedAtMs !== null ? Math.max(0, nowMs - timing.pauseStartedAtMs) : 0;
    const activeElapsedMs = Math.max(
      0,
      nowMs - timing.startedAtMs - timing.pausedAccumMs - ongoingPauseMs
    );
    setProgressStats(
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
    if (!isGenerating || isPaused) return;
    const timer = window.setInterval(() => {
      refreshProgressStats();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isGenerating, isPaused, refreshProgressStats]);

  useEffect(() => {
    let unlistenGen: (() => void) | null = null;
    let unlistenModel: (() => void) | null = null;
    void api
      .onAudiobookGenerationPhase((ev) => {
        if (projectRef.current && ev.projectId === projectRef.current.id) {
          setPhaseEvent(ev);
        }
        if (ev.backend?.toLowerCase() === 'audiocpp') {
          if (ev.phase === 'starting_server') setModelResidency('starting');
          else if (ev.phase === 'loading_model' || ev.phase === 'warming_up') {
            setModelResidency('loading');
          } else if (ev.modelLoaded === true || ev.phase === 'model_loaded') {
            setModelResidency('loaded');
          } else if (ev.phase === 'unloaded') {
            setModelResidency('idle');
          }
        }
      })
      .then((fn) => {
        unlistenGen = fn;
      })
      .catch(() => {});

    void api
      .onAudioCppModelStatus((ev) => {
        if (ev.phase === 'starting_server') {
          setModelResidency('starting');
        } else if (ev.phase === 'loading_model' || ev.phase === 'warming_up') {
          setModelResidency('loading');
        } else if (ev.modelLoaded === true || ev.phase === 'model_loaded') {
          setModelResidency('loaded');
        } else if (ev.phase === 'unloaded') {
          setModelResidency('idle');
          setPhaseEvent((prev) =>
            prev ? { ...prev, modelLoaded: false } : prev
          );
        }
      })
      .then((fn) => {
        unlistenModel = fn;
      })
      .catch(() => {});

    return () => {
      unlistenGen?.();
      unlistenModel?.();
    };
  }, [projectRef]);

  // Seed initial audio.cpp residency dot whenever the tab activates or TTS model changes.
  const isAudioCppProvider = (settings.tts.active_provider || '').toLowerCase() === 'audiocpp';
  useEffect(() => {
    if (!isActive || !isAudioCppProvider) return;
    let cancelled = false;
    const rawModel = (settings.tts.model || '').trim().toLowerCase();
    const expectedModel = rawModel && !rawModel.endsWith('.gguf') ? rawModel : 'drama-3';
    void api
      .getAudioCppStatus()
      .then((status) => {
        if (cancelled) return;
        if (!status.running) {
          setModelResidency('idle');
          return;
        }
        const loaded = status.loadedModels ?? [];
        const isLoaded = loaded.some((id) => id.toLowerCase() === expectedModel);
        setModelResidency(isLoaded ? 'loaded' : 'idle');
      })
      .catch(() => {
        if (!cancelled) setModelResidency(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isActive, isAudioCppProvider, settings.tts.model]);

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

      if (settings.ui?.commercial_safe_mode) {
        const blocked = resolvedVoices.find((v) => {
          const info = resolveActiveTtsLicenseInfo(v.backend, v.model);
          return info?.tier === 'non-commercial';
        });
        if (blocked) {
          const info = resolveActiveTtsLicenseInfo(blocked.backend, blocked.model);
          soundEffects.playErrorTone();
          notify(
            t('audiobooks.validation.commercialSafeBlocked', {
              model: info?.modelValue || blocked.model || blocked.backend,
              license: info?.license || 'Non-commercial',
              defaultValue:
                'Commercial-Safe Mode blocked synthesis with {{model}} ({{license}}). Switch to an MIT/Apache-2.0 engine or disable Commercial-Safe Mode.',
            }),
            'error'
          );
          return;
        }
      }

      if (!allCloud && settings.llm?.api_url) {
        await api
          .unloadLocalLlm(settings.llm.api_url, settings.llm.chat_model || settings.llm.model || '')
          .catch(() => {});
      }

      const restartEveryN = Math.max(0, Math.round(settings.tts.audiocpp_restart_every_n ?? 0));
      const concurrency = allCloud
        ? Math.max(1, Math.min(4, current.remoteConcurrency ?? 1))
        : 1;
      const taskQueue = createBoundedAsyncTaskQueue(concurrency);

      const targetWeights = new Map<string, { units: number; words: number }>();
      let totalUnits = 0;
      let totalWords = 0;
      for (const target of targets) {
        const ch = current.chapters.find((c) => c.id === target.chapterId);
        const seg = ch?.segments.find((s) => s.id === target.segmentId);
        const w = estimateSubtitleTextWeight(seg ? (seg.spokenTextOverride?.trim() || seg.text) : '');
        targetWeights.set(`${target.chapterId}:${target.segmentId}`, {
          units: w.units,
          words: w.words,
        });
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
        total: targets.length,
        completedUnits: 0,
        totalUnits,
        completedWords: 0,
        totalWords,
        concurrency,
        samples: [],
      };
      setProgressStats(
        computeDubbingProgressStats({
          completed: 0,
          total: targets.length,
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

      pauseRef.current = false;
      cancelRef.current = false;
      setIsGenerating(true);
      setIsPaused(false);
      setQueueCompleted(0);
      setQueueTotal(targets.length);
      setPhaseEvent(null);
      reportGlobalTask({
        id: 'audiobook-queue',
        label: current.metadata.title || 'Audiobook',
        current: 0,
        total: targets.length,
        paused: false,
        targetTab: 'audiobooks',
      });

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

        const itemStartMs = Date.now();
        setActiveGeneratingSegmentId(seg.id);
        setPhaseEvent((prev) => ({
          projectId: latestProject.id,
          chapterId: ch.id,
          segmentId: seg.id,
          phase: 'starting',
          model: resolved.model,
          voice: resolved.voice,
          backend: resolved.backend,
          message: 'Preparing synthesis...',
          progress: 0.05,
          modelLoaded:
            resolved.backend === 'audiocpp' && prev?.backend === 'audiocpp'
              ? prev.modelLoaded ?? null
              : null,
        }));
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
        const autoVerifyAsr = Boolean(settings.tts.verify_with_whisper);
        const autoVerifySpeaker =
          Boolean(settings.tts.verify_speaker_similarity) &&
          Boolean(resolved.referenceAudioPath?.trim());
        const speakerThreshold = Math.max(
          0.2,
          Math.min(0.95, settings.tts.speaker_similarity_threshold ?? 0.55)
        );
        const autoRepairAsr = settings.tts.auto_repair_audio ?? true;
        const asrBackend = resolveAudiobookAsrBackend(settings.speech.active_provider);

        const attachSpeakerSimilarity = async (
          generated: AudiobookSegment
        ): Promise<AudiobookSegment> => {
          const refPath = resolved.referenceAudioPath?.trim();
          if (!autoVerifySpeaker || !refPath || !generated.audioFile) return generated;
          setPhaseEvent((prev) =>
            prev
              ? {
                  ...prev,
                  phase: 'verifying_speaker',
                  message: 'Checking voice similarity…',
                  progress: 0.92,
                }
              : prev
          );
          try {
            const simRes = await api.computeSpeakerSimilarityAudiocpp(
              refPath,
              generated.audioFile,
              'wespeaker-resnet34-lm'
            );
            return {
              ...generated,
              speakerSimilarity: simRes.cosineSimilarity,
            };
          } catch (simErr) {
            logger.warn(
              'Audiobooks',
              `WeSpeaker timbre check skipped for segment ${generated.id}`,
              simErr
            );
            return generated;
          }
        };

        const attachAsrMetrics = async (
          generated: AudiobookSegment
        ): Promise<AudiobookSegment> => {
          if (!autoVerifyAsr || !generated.audioFile) return generated;
          setPhaseEvent((prev) =>
            prev
              ? {
                  ...prev,
                  phase: 'verifying_asr',
                  message: 'Verifying audio with ASR…',
                  progress: 0.88,
                }
              : prev
          );
          try {
            const expectedText = (generated.spokenTextOverride?.trim() || generated.text).trim();
            const res = await api.verifyAudioWithWhisper({
              audioPath: generated.audioFile,
              expectedText,
              neighborTexts: [],
              asrBackend,
              modelPath: settings.speech.runtime_model || 'small',
              language: language || null,
              useGpu: settings.speech.use_gpu ?? true,
              gpuDevice: settings.speech.gpu_device ?? null,
              transcriptionMode:
                settings.speech.crisper_whisper_mode ||
                settings.speech.transcription_mode ||
                'verbatim',
              whisperComputeType: settings.speech.whisper_compute_type ?? 'auto',
              whisperVadFilter: settings.speech.whisper_vad_filter ?? true,
              whisperInitialPrompt: settings.speech.whisper_initial_prompt || null,
              autoReleaseModels: settings.speech.auto_release_models ?? true,
            });
            const updatedTakes = generated.takes.map((take, idx) =>
              idx === 0 || take.audioFile === generated.audioFile
                ? {
                    ...take,
                    asrSimilarity: res.similarity,
                    asrTranscript: res.transcribedText,
                  }
                : take
            );
            return {
              ...generated,
              asrVerificationScore: res.similarity,
              asrTranscribedText: res.transcribedText,
              takes: updatedTakes,
            };
          } catch (asrErr) {
            logger.warn(
              'Audiobooks',
              `Auto ASR verification skipped for segment ${generated.id}`,
              asrErr
            );
            return generated;
          }
        };

        for (let attempt = 1; attempt <= MAX_SEGMENT_RETRIES && !cancelRef.current; attempt++) {
          const waitMs = cooldownUntilRef.current - Date.now();
          if (waitMs > 0) {
            await new Promise((resolve) => window.setTimeout(resolve, Math.min(waitMs, 60_000)));
          }
          if (cancelRef.current) break;

          try {
            let bestSeg: AudiobookSegment | null = null;
            let bestScore = -1;
            const candidateTakes: AudiobookAudioTake[] = [];
            const maxSeedTries = autoRepairAsr ? AUDIOBOOK_MAX_ASR_SEED_ATTEMPTS : 1;

            for (let seedTry = 0; seedTry < maxSeedTries && !cancelRef.current; seedTry++) {
              const attemptForce = forceRegenerate || seedTry > 0;
              const attemptSeed =
                seedTry === 0 ? ttsOptions.seed : computeNextRetrySeed(ttsOptions.seed, seedTry);
              const attemptOpts =
                seedTry === 0 ? ttsOptions : { ...ttsOptions, seed: attemptSeed };

              let updatedSeg = await api.generateAudiobookSegmentAudio({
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
                forceRegenerate: attemptForce,
                apiUrl: settings.tts.gemini_api_url || null,
                apiKey,
                speakerSettings,
                ttsOptions: attemptOpts,
                pronunciationRules: latestProject.pronunciationRules ?? [],
              });

              updatedSeg = await attachAsrMetrics(updatedSeg);
              updatedSeg = await attachSpeakerSimilarity(updatedSeg);
              candidateTakes.push(...updatedSeg.takes);

              const asrScore =
                typeof updatedSeg.asrVerificationScore === 'number'
                  ? updatedSeg.asrVerificationScore
                  : null;
              const spkScore =
                typeof updatedSeg.speakerSimilarity === 'number'
                  ? updatedSeg.speakerSimilarity
                  : null;
              const dspScore =
                typeof updatedSeg.audioAcousticScore === 'number'
                  ? updatedSeg.audioAcousticScore
                  : null;
              const score = computeAudiobookTakeScore(updatedSeg) ?? -1;
              if (!bestSeg || score >= bestScore) {
                bestSeg = updatedSeg;
                bestScore = score;
              }
              const retryForAsr = shouldRetryAudiobookAsr(
                updatedSeg.asrVerificationScore,
                seedTry,
                autoRepairAsr,
                maxSeedTries
              );
              const retryForSpeaker =
                autoRepairAsr &&
                seedTry + 1 < maxSeedTries &&
                spkScore !== null &&
                spkScore < speakerThreshold;
              const retryForAcoustic = shouldRetryAudiobookAcoustic(
                updatedSeg,
                seedTry,
                autoRepairAsr,
                maxSeedTries
              );
              if (!retryForAsr && !retryForSpeaker && !retryForAcoustic) {
                break;
              }
              logger.info(
                'Audiobooks',
                `QA retry triggered for segment ${seg.id} (asr=${asrScore !== null ? Math.round(asrScore * 100) + '%' : 'n/a'}, spk=${spkScore !== null ? Math.round(spkScore * 100) + '%' : 'n/a'}, dsp=${dspScore !== null ? dspScore.toFixed(2) : 'n/a'}, q=${updatedSeg.audioQuality ?? 'n/a'}); retrying with seed ${computeNextRetrySeed(ttsOptions.seed, seedTry + 1)}`
              );
            }

            if (bestSeg) {
              const finalizedBest: AudiobookSegment = {
                ...bestSeg,
                takes: mergeAudiobookTakes(bestSeg, candidateTakes),
              };
              commitProject((prev) => ({
                ...prev,
                chapters: prev.chapters.map((c) =>
                  c.id === ch.id
                    ? {
                        ...c,
                        segments: c.segments.map((s) => (s.id === seg.id ? finalizedBest : s)),
                      }
                    : c
                ),
              }));
              succeeded = true;
            }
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
        const nowMs = Date.now();
        const timing = runTimingRef.current;
        if (timing) {
          const rawItemMs = Math.max(200, nowMs - timing.lastItemAtMs);
          const singleItemMs = Math.max(150, nowMs - itemStartMs);
          const w = targetWeights.get(`${target.chapterId}:${target.segmentId}`);
          if (w) {
            timing.completedUnits += w.units;
            timing.completedWords += w.words;
            timing.samples.push({ units: w.units, durationMs: singleItemMs });
            if (timing.samples.length > 60) {
              timing.samples.shift();
            }
          }
          timing.lastItemAtMs = nowMs;
          timing.completed = counters.completed;
          timing.emaMsPerItem =
            timing.emaMsPerItem === null
              ? rawItemMs
              : timing.emaMsPerItem * 0.75 + rawItemMs * 0.25;
          refreshProgressStats(nowMs);
        }
        setQueueCompleted(counters.completed);
        reportGlobalTask({
          id: 'audiobook-queue',
          label: current.metadata.title || 'Audiobook',
          current: counters.completed,
          total: targets.length,
          paused: pauseRef.current,
          targetTab: 'audiobooks',
        });
        if (
          !allCloud &&
          restartEveryN > 0 &&
          counters.completed < targets.length &&
          counters.completed % restartEveryN === 0
        ) {
          logger.info(
            'Audiobooks',
            `Cyclic audio.cpp restart after ${counters.completed} segments to free VRAM.`
          );
          await api.restartAudiocppServer().catch((err) => {
            logger.warn('Audiobooks', 'Cyclic audio.cpp restart failed', err);
          });
        }
      };

      const orderedTargets = allCloud
        ? targets
        : groupAudiobookTargetsByEngine(targets, current, settings);
      if (!allCloud && orderedTargets.length > 1) {
        logger.debug(
          'Audiobooks',
          `Engine-grouped queue ordering active for ${orderedTargets.length} segment(s).`
        );
      }
      await Promise.all(
        orderedTargets.map((target) => taskQueue.enqueue(() => processTarget(target)))
      );

      refreshProgressStats();
      runTimingRef.current = null;
      setActiveGeneratingSegmentId(null);
      setIsGenerating(false);
      setIsPaused(false);
      setPhaseEvent(null);
      clearGlobalTask('audiobook-queue');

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
    [commitProject, notify, projectRef, refreshProgressStats, settings, t]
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
  }, [projectRef, runGenerationQueue]);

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
  }, [projectRef, runGenerationQueue]);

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
  }, [projectRef, runGenerationQueue]);

  const handleGenerateSingleSegment = useCallback(
    (segmentId: string, forceRegenerate: boolean) => {
      if (!activeChapter) return;
      void runGenerationQueue([{ chapterId: activeChapter.id, segmentId }], forceRegenerate);
    },
    [activeChapter, runGenerationQueue]
  );

  const handleGenerateRange = useCallback(
    (spec: string) => {
      if (!activeChapter) return;
      const indices = parseSegmentRangeSpec(spec, activeChapter.segments.length);
      const targets = indices
        .map((idx) => activeChapter.segments[idx])
        .filter((s): s is AudiobookSegment => Boolean(s && s.text.trim().length > 0))
        .map((s) => ({ chapterId: activeChapter.id, segmentId: s.id }));
      if (targets.length === 0) {
        notify(
          t('audiobooks.invalidRangeSpec', {
            defaultValue: 'No valid segments matched the range (example: 3-5, 9, 12-15).',
          }),
          'info'
        );
        return;
      }
      void runGenerationQueue(targets, true);
    },
    [activeChapter, notify, runGenerationQueue, t]
  );

  const handleRegenerateFlagged = useCallback(() => {
    const current = projectRef.current;
    if (!current) return;
    const { flaggedTargets } = computeAudiobookQaSummary(current);
    if (flaggedTargets.length === 0) return;
    void runGenerationQueue(flaggedTargets, true);
  }, [projectRef, runGenerationQueue]);

  const togglePause = useCallback(() => {
    const nextPaused = !pauseRef.current;
    pauseRef.current = nextPaused;
    setIsPaused(nextPaused);
    const timing = runTimingRef.current;
    if (timing) {
      const nowMs = Date.now();
      if (nextPaused) {
        timing.pauseStartedAtMs = nowMs;
      } else if (timing.pauseStartedAtMs !== null) {
        timing.pausedAccumMs += Math.max(0, nowMs - timing.pauseStartedAtMs);
        timing.pauseStartedAtMs = null;
        timing.lastItemAtMs = nowMs;
      }
      refreshProgressStats(nowMs);
    }
  }, [refreshProgressStats]);

  const cancelGeneration = useCallback(() => {
    cancelRef.current = true;
    pauseRef.current = false;
    setIsPaused(false);
  }, []);

  return {
    isGenerating,
    isPaused,
    queueCompleted,
    queueTotal,
    activeGeneratingSegmentId,
    phaseEvent,
    phaseMessage: phaseEvent?.message ?? null,
    progressStats,
    modelResidency: isAudioCppProvider ? modelResidency : null,
    handleGenerateMissing,
    handleGenerateFailed,
    handleGenerateChapter,
    handleGenerateAll,
    handleGenerateSingleSegment,
    handleGenerateRange,
    handleRegenerateFlagged,
    togglePause,
    cancelGeneration,
  };
}
