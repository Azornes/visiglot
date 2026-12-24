import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEffects } from '../../shared-ui';
import { api } from '../../api/tauri';
import { useTranslation } from '../../i18n';
import { logger } from '../../services/logger';
import { createBoundedAsyncTaskQueue } from '../../services/dubbingQueue';
import {
  buildAudiobookSpeakerSettings,
  buildAudiobookTtsOptions,
  computeRetryDelayMs,
  getAudiobookValidationIssues,
  isRateLimitError,
  isSegmentReady,
  resolveAudiobookVoice,
  type AudiobookQueueTarget,
} from '../../services/audiobookHelpers';
import type { AppSettings, AudiobookChapter, AudiobookProject } from '../../types';

const MAX_SEGMENT_RETRIES = 3;

export interface UseAudiobookQueueParams {
  settings: AppSettings;
  projectRef: React.MutableRefObject<AudiobookProject | null>;
  activeChapter: AudiobookChapter | null;
  commitProject: (updater: (prev: AudiobookProject) => AudiobookProject) => void;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export function useAudiobookQueue({
  settings,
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
  const [phaseMessage, setPhaseMessage] = useState<string | null>(null);

  const pauseRef = useRef(false);
  const cancelRef = useRef(false);
  const cooldownUntilRef = useRef(0);

  useEffect(() => {
    let unlistenGen: (() => void) | null = null;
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

    return () => {
      unlistenGen?.();
    };
  }, [projectRef]);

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
    [commitProject, notify, projectRef, settings, t]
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

  const togglePause = useCallback(() => {
    pauseRef.current = !pauseRef.current;
    setIsPaused(pauseRef.current);
  }, []);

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
    phaseMessage,
    handleGenerateMissing,
    handleGenerateFailed,
    handleGenerateChapter,
    handleGenerateAll,
    handleGenerateSingleSegment,
    togglePause,
    cancelGeneration,
  };
}
