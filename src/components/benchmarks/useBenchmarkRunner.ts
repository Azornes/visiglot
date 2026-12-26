import { useCallback, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { api } from '../../api/tauri';
import { isBrowserPolyfillRuntime } from '../../api/tauriBrowserPolyfill';
import { normalizeSearchText, soundEffects } from '../../shared-ui';
import { logger } from '../../services/logger';
import type { AppSettings } from '../../types';
import { renderSceneSourceToBase64PngAsync } from '../../services/sceneCanvasRenderer';
import {
  ALL_VISUAL_BENCHMARK_SCENES,
  BENCHMARK_SCHEMA_VERSION,
  EMPTY_FRAME_BENCHMARK_SCENES,
  OCR_ENGINE_BENCHMARKS,
  REAL_WORLD_BENCHMARK_SCENES,
  TRANSLATION_BENCHMARK_CORPUS,
  TRANSLATOR_ENGINE_BENCHMARKS,
  VISUAL_BENCHMARK_SCENES,
  evaluateProcessResourceDelta,
  getAllVisualBenchmarkScenesWithCustom,
  getMergedEmpiricalStore,
  getMissingSceneIds,
  isBenchmarkConfigError,
  resolveSceneOcrLang,
  runLocalBenchmarkSuite,
  saveUserMeasuredOcrEngine,
  saveUserMeasuredTranslatorEngine,
  saveUserOcrStabilityReport,
  saveUserResourceTelemetry,
  type LiveBenchmarkRunSummary,
  type ProcessResourceDelta,
  type RawMeasuredOcrScene,
  type VisualBenchmarkScene,
} from '../../services/benchmarkEngine';
import {
  buildBenchmarkFailureToastDescriptor,
  type MissingBenchmarksSummary,
} from './benchmarkPresentation';
import {
  selectQuickSmokeOcrScenes,
  selectQuickSmokeTranslatorSamples,
  type BenchmarkRepeatMode,
  type MultiRunStats,
} from '../../services/benchmarkEnhancements';
import { summarizeLatencySample } from '../../services/benchmarkMetrics';
import { resolveActiveOcrExecutionProfile } from './benchmarkApplyConfig';
import {
  mapRawOcrLines,
  measureStructuredOcrCall,
  runOcrCorpusEvaluation,
  runOcrFrameStabilityCheck,
  runTranslatorCorpusEvaluation,
} from './benchmarkLabRunners';

type ToastKind = 'success' | 'error' | 'info';

export interface UseBenchmarkRunnerOptions {
  settings: AppSettings;
  repeatMode: BenchmarkRepeatMode;
  realismLevel: 'clean' | 'compressed_hud';
  inspectorTranslatorId: string;
  selectedScene: VisualBenchmarkScene;
  missingSummary: MissingBenchmarksSummary;
  comparedOcrIds: string[];
  comparedTranslatorIds: string[];
  testingEngineId: string | null;
  setTestingEngineId: Dispatch<SetStateAction<string | null>>;
  setTestingProgressText: Dispatch<SetStateAction<string>>;
  cancelBatchRef: MutableRefObject<boolean>;
  setComparedOcrIds: Dispatch<SetStateAction<string[]>>;
  setComparedTranslatorIds: Dispatch<SetStateAction<string[]>>;
  setCatalogRevision: Dispatch<SetStateAction<number>>;
  setLiveSummary: Dispatch<SetStateAction<LiveBenchmarkRunSummary | null>>;
  setResourceDelta: Dispatch<SetStateAction<ProcessResourceDelta | null>>;
  syncEmpiricalStoreToSettings: () => void;
  onShowToast?: (msg: string, type?: ToastKind) => void;
  t: { (key: string): string; (key: string, options: Record<string, unknown>): string };
}

const isFatalOcrError = (msg: string): boolean => {
  const folded = normalizeSearchText(msg);
  return (
    folded.includes('nie zostal znaleziony') ||
    folded.includes('nie zostala znaleziona') ||
    folded.includes('nie znaleziono') ||
    folded.includes('not found') ||
    folded.includes('brak pliku') ||
    folded.includes('blad ladowania') ||
    folded.includes('failed to load') ||
    folded.includes('directml') ||
    folded.includes('http 4') ||
    folded.includes('api key') ||
    folded.includes('klucz api') ||
    folded.includes('zablokowany') ||
    folded.includes('blocked')
  );
};

export function useBenchmarkRunner({
  settings,
  repeatMode,
  realismLevel,
  inspectorTranslatorId,
  selectedScene,
  missingSummary,
  comparedOcrIds,
  comparedTranslatorIds,
  testingEngineId,
  setTestingEngineId,
  setTestingProgressText,
  cancelBatchRef,
  setComparedOcrIds,
  setComparedTranslatorIds,
  setCatalogRevision,
  setLiveSummary,
  setResourceDelta,
  syncEmpiricalStoreToSettings,
  onShowToast,
  t,
}: UseBenchmarkRunnerOptions) {
  const [isBatchRunning, setIsBatchRunning] = useState<boolean>(false);
  const [isQuickTestingActivePair, setIsQuickTestingActivePair] = useState<boolean>(false);
  const [lastMultiRunStats, setLastMultiRunStats] = useState<{
    engineId: string;
    stats: MultiRunStats;
  } | null>(null);
  const [isStopping, setIsStopping] = useState<boolean>(false);

  const recordProcessResourceDelta = useCallback(
    async (
      engineId: string,
      resBefore: Awaited<ReturnType<typeof api.getProcessResourceMetrics>> | null,
      tRunStart: number
    ) => {
      const resAfter = await api.getProcessResourceMetrics().catch(() => null);
      if (resBefore && resAfter) {
        const delta = evaluateProcessResourceDelta(
          resBefore,
          resAfter,
          Math.max(1, Math.round(performance.now() - tRunStart)),
          engineId
        );
        saveUserResourceTelemetry(delta);
        setResourceDelta(delta);
      }
    },
    [setResourceDelta]
  );

  const notifyEngineFailureToast = useCallback(
    (kind: 'translator' | 'ocr', engineId: string, lastError: string | null) => {
      soundEffects.playErrorTone();
      const fallbackErrorText =
        kind === 'translator'
          ? t('benchmarks.runner.connectionError', { defaultValue: 'connection error' })
          : t('benchmarks.runner.noResult', { defaultValue: 'no result' });
      const desc = buildBenchmarkFailureToastDescriptor({
        kind,
        engineId,
        lastError,
        isConfigError: isBenchmarkConfigError(lastError),
        fallbackErrorText,
      });
      onShowToast?.(t(desc.key, { ...desc.params, defaultValue: desc.defaultValue }), 'error');
    },
    [onShowToast, t]
  );

  const handleStopTest = useCallback(() => {
    cancelBatchRef.current = true;
    setIsStopping(true);
    setTestingProgressText(
      t('benchmarks.stoppingTest', {
        defaultValue: 'Stopping...',
      })
    );
  }, [cancelBatchRef, setTestingProgressText, t]);

  const handleCancelBatch = useCallback(() => {
    cancelBatchRef.current = true;
    setIsStopping(true);
    setTestingProgressText(
      t('benchmarks.stoppingBatch', {
        defaultValue: 'Stopping after current step...',
      })
    );
  }, [cancelBatchRef, setTestingProgressText, t]);

  const handleTestSingleTranslator = useCallback(
    async (
      engineId: string,
      silentToast = false,
      options?: { onlyMissing?: boolean; onlySampleIds?: string[] }
    ): Promise<boolean> => {
      const existingRecord = getMergedEmpiricalStore().translators[engineId];
      const existingSamples = existingRecord?.samples;
      const samplesToRun =
        options?.onlySampleIds && options.onlySampleIds.length > 0
          ? TRANSLATION_BENCHMARK_CORPUS.filter((s) => options.onlySampleIds!.includes(s.id))
          : options?.onlyMissing
            ? TRANSLATION_BENCHMARK_CORPUS.filter(
                (s) => !existingSamples?.[s.rawSampleKey]?.success
              )
            : TRANSLATION_BENCHMARK_CORPUS;

      if (samplesToRun.length === 0) {
        return options?.onlyMissing ? false : Boolean(existingRecord?.tested);
      }

      if (!isBatchRunning) {
        cancelBatchRef.current = false;
        setIsStopping(false);
      }
      setTestingEngineId(engineId);
      setTestingProgressText(
        `Testing ${engineId} (0/${samplesToRun.length}${repeatMode > 1 ? ` • ${repeatMode}×` : ''})...`
      );

      try {
        await api.reloadDynamicTranslators().catch(() => []);

        const resBefore = await api.getProcessResourceMetrics().catch(() => null);
        const tRunStart = performance.now();
        const effectiveRepeats = options?.onlySampleIds ? 1 : repeatMode;

        const {
          merged,
          newSuccessCount,
          lastError,
          wasCancelled,
          multiRunStats,
        } = await runTranslatorCorpusEvaluation({
          translatorId: engineId,
          samples: samplesToRun,
          existingSamples,
          repeatCount: effectiveRepeats,
          earlyAbortZeroSuccessAtIndex: 1,
          isCancelled: () => cancelBatchRef.current,
          onSampleProgress: (sample, index, total) => {
            setTestingProgressText(
              `Testing ${engineId}: ${index + 1}/${total} (${sample.domainLabel})${effectiveRepeats > 1 ? ` • ${effectiveRepeats}×` : ''}...`
            );
          },
          translateText: (text, sourceLang, targetLang, translatorId) =>
            api.translateText(text, sourceLang, targetLang, translatorId),
        });

        if (multiRunStats) {
          setLastMultiRunStats({
            engineId,
            stats: multiRunStats,
          });
        }

        const tested = merged.successCount > 0;
        saveUserMeasuredTranslatorEngine({
          id: engineId,
          tested,
          testedInEnvironment: isBrowserPolyfillRuntime() ? 'browser_polyfill_sim' : 'user_pc_live',
          testedAt: new Date().toISOString(),
          successCount: merged.successCount,
          totalSamples: TRANSLATION_BENCHMARK_CORPUS.length,
          avgLatencyMs: merged.avgLatencyMs,
          p95LatencyMs: merged.p95LatencyMs,
          burstStressReport: existingRecord?.burstStressReport,
          errorReason: tested ? null : lastError,
          samples: merged.samples,
        });

        await recordProcessResourceDelta(engineId, resBefore, tRunStart);

        setCatalogRevision((r) => r + 1);
        setLiveSummary(runLocalBenchmarkSuite(engineId));
        syncEmpiricalStoreToSettings();

        if (!silentToast) {
          if (wasCancelled) {
            onShowToast?.(
              t('benchmarks.testCancelled', {
                engine: engineId,
                defaultValue: `Stopped testing ${engineId}.`,
              }),
              'info'
            );
          } else if (tested && newSuccessCount > 0) {
            soundEffects.playSuccessChime();
            onShowToast?.(
              t('benchmarks.runner.translatorTestedToast', {
                engine: engineId,
                done: merged.successCount,
                total: TRANSLATION_BENCHMARK_CORPUS.length,
                avgMs: merged.avgLatencyMs,
                defaultValue: 'Tested {{engine}}: {{done}}/{{total}} samples (avg {{avgMs}} ms)',
              }),
              'success'
            );
            if (!comparedTranslatorIds.includes(engineId)) {
              setComparedTranslatorIds((prev) => [...prev.slice(-3), engineId]);
            }
          } else {
            notifyEngineFailureToast('translator', engineId, lastError);
          }
        }
        return options?.onlyMissing ? newSuccessCount > 0 : tested;
      } finally {
        if (!isBatchRunning) {
          cancelBatchRef.current = false;
          setIsStopping(false);
        }
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [
      cancelBatchRef,
      comparedTranslatorIds,
      isBatchRunning,
      notifyEngineFailureToast,
      onShowToast,
      recordProcessResourceDelta,
      repeatMode,
      setCatalogRevision,
      setComparedTranslatorIds,
      setLiveSummary,
      setTestingEngineId,
      setTestingProgressText,
      syncEmpiricalStoreToSettings,
      t,
    ]
  );

  const handleTestSingleOcr = useCallback(
    async (
      engineId: string,
      onlySceneId?: string,
      silentToast = false,
      options?: {
        onlyMissing?: boolean;
        onlySceneIds?: string[];
        includeExtendedScenes?: boolean;
        skipIfComplete?: boolean;
        realismLevel?: 'clean' | 'compressed_hud';
      }
    ): Promise<boolean> => {
      const store = getMergedEmpiricalStore();
      const existingRecord = store.ocr[engineId];
      const existingScenes: Record<string, RawMeasuredOcrScene> = {
        ...(existingRecord?.scenes || {}),
      };
      const effectiveRealism = options?.realismLevel ?? realismLevel;

      const allScenesPool = getAllVisualBenchmarkScenesWithCustom();
      const scenesToRun = onlySceneId
        ? allScenesPool.filter((s) => s.id === onlySceneId)
        : options?.onlySceneIds && options.onlySceneIds.length > 0
          ? allScenesPool.filter((s) => options.onlySceneIds!.includes(s.id))
          : options?.onlyMissing
            ? (() => {
                const pool =
                  options.includeExtendedScenes === false
                    ? VISUAL_BENCHMARK_SCENES
                    : ALL_VISUAL_BENCHMARK_SCENES;
                const missingIds = new Set(
                  getMissingSceneIds(
                    pool.map((s) => s.id),
                    existingScenes
                  )
                );
                const filtered = pool.filter((s) => missingIds.has(s.id));
                if (filtered.length === 0 && options.skipIfComplete) {
                  return [];
                }
                return filtered.length > 0 ? filtered : VISUAL_BENCHMARK_SCENES;
              })()
            : VISUAL_BENCHMARK_SCENES;

      if (scenesToRun.length === 0) {
        return false;
      }

      if (!isBatchRunning) {
        cancelBatchRef.current = false;
        setIsStopping(false);
      }
      setTestingEngineId(engineId);
      try {
        await api.reloadDynamicOcrEngines().catch(() => []);
        const resBefore = await api.getProcessResourceMetrics().catch(() => null);
        const tRunStart = performance.now();

        let lastError: string | null = null;
        let coldStartMs: number | null = existingRecord?.coldStartMs ?? null;

        if (!onlySceneId && coldStartMs === null && scenesToRun.length >= 2 && !cancelBatchRef.current) {
          const warmScene = scenesToRun[0];
          setTestingProgressText(
            t('benchmarks.runner.coldStartWarmup', {
              engine: engineId,
              defaultValue: 'Model warm-up (Cold Start) for {{engine}}...',
            })
          );
          const warmPng = await renderSceneSourceToBase64PngAsync(warmScene, {
            realismLevel: effectiveRealism,
          });
          const warmLang = resolveSceneOcrLang(warmScene);
          try {
            const {
              durationMs: wDur,
              rawLines: wLines,
              recognizedText: wText,
            } = await measureStructuredOcrCall({
              imageBase64: warmPng,
              lang: warmLang,
              engineId,
              ocrImageStructured: api.ocrImageStructured,
            });
            coldStartMs = wDur;
            if ((wLines.length > 0 || wText) && wDur < 1200) {
              existingScenes[warmScene.id] = {
                success: true,
                durationMs: wDur,
                recognizedText: wText,
                lines: mapRawOcrLines(wLines),
              };
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            lastError = msg;
            if (isFatalOcrError(msg)) {
              scenesToRun.length = 0;
            }
          }
        }

        const effectiveOcrRepeats = onlySceneId || options?.onlySceneIds ? 1 : repeatMode;
        const {
          mergedScenes,
          warmLatencies,
          newSuccessCount,
          lastError: evalLastError,
          wasCancelled,
          multiRunStats,
        } = await runOcrCorpusEvaluation({
          engineId,
          scenes: scenesToRun,
          existingScenes,
          realismLevel: effectiveRealism,
          repeatCount: effectiveOcrRepeats,
          allowEarlyFatalAbort: !onlySceneId,
          isFatalError: isFatalOcrError,
          isCancelled: () => cancelBatchRef.current,
          onSceneProgress: (scene, idx, total) => {
            setTestingProgressText(
              `OCR (${engineId}, ${effectiveRealism === 'compressed_hud' ? 'HUD' : 'PNG'}): ${idx + 1}/${total} (${scene.categoryLabel})${effectiveOcrRepeats > 1 ? ` • ${effectiveOcrRepeats}×` : ''}...`
            );
          },
          renderSceneBase64: (scene) =>
            renderSceneSourceToBase64PngAsync(scene, {
              realismLevel: effectiveRealism,
            }),
          ocrImageStructured: api.ocrImageStructured,
        });

        const finalLastError = evalLastError ?? lastError;

        if (multiRunStats) {
          setLastMultiRunStats({
            engineId,
            stats: multiRunStats,
          });
        }

        const emptyFrameIds = new Set(EMPTY_FRAME_BENCHMARK_SCENES.map((s) => s.id));
        const succeededScenes = Object.entries(mergedScenes)
          .filter(([scId, s]) =>
            Boolean(
              s &&
                s.success &&
                (emptyFrameIds.has(scId) ||
                  (s.lines && s.lines.length > 0) ||
                  s.recognizedText.trim().length > 0)
            )
          )
          .map(([, s]) => s);
        const latencies = succeededScenes.map((s) => s.durationMs);
        const rawLatencySummary = summarizeLatencySample(latencies);
        const avgLatencyMs = rawLatencySummary?.avgMs ?? null;
        const p95LatencyMs = rawLatencySummary?.p95Ms ?? null;

        const mergedWarmLatencies =
          options?.onlyMissing ||
          onlySceneId ||
          (options?.onlySceneIds && options.onlySceneIds.length > 0)
            ? [...(existingRecord?.warmLatencies || []), ...warmLatencies]
            : warmLatencies;

        const warmLatencySummary = summarizeLatencySample(
          mergedWarmLatencies.length > 0 ? mergedWarmLatencies : latencies
        );
        const warmP50Ms = warmLatencySummary?.p50Ms ?? null;
        const warmP95Ms = warmLatencySummary?.p95Ms ?? null;

        const tested = succeededScenes.length > 0;
        saveUserMeasuredOcrEngine({
          id: engineId,
          tested,
          testedInEnvironment: isBrowserPolyfillRuntime() ? 'browser_polyfill_sim' : 'user_pc_live',
          testedAt: new Date().toISOString(),
          datasetVersion: BENCHMARK_SCHEMA_VERSION,
          realismLevel: effectiveRealism,
          successCount: succeededScenes.length,
          totalScenes: VISUAL_BENCHMARK_SCENES.length,
          avgLatencyMs,
          p95LatencyMs,
          warmP50Ms,
          warmP95Ms,
          coldStartMs,
          warmLatencies: mergedWarmLatencies.length > 0 ? mergedWarmLatencies : undefined,
          executionProfile: resolveActiveOcrExecutionProfile(settings.ocr, engineId),
          stabilityReport: existingRecord?.stabilityReport,
          errorReason: tested ? null : finalLastError,
          scenes: mergedScenes,
        });

        await recordProcessResourceDelta(engineId, resBefore, tRunStart);

        setCatalogRevision((r) => r + 1);
        setLiveSummary(runLocalBenchmarkSuite(inspectorTranslatorId));
        syncEmpiricalStoreToSettings();

        if (!silentToast) {
          if (wasCancelled) {
            onShowToast?.(
              t('benchmarks.testCancelled', {
                engine: engineId,
                defaultValue: `Stopped testing ${engineId}.`,
              }),
              'info'
            );
          } else if (tested && newSuccessCount > 0) {
            soundEffects.playSuccessChime();
            onShowToast?.(
              t('benchmarks.runner.ocrCompletedToast', {
                engine: engineId,
                count: succeededScenes.length,
                warmMs: warmP50Ms ?? avgLatencyMs,
                defaultValue:
                  'OCR benchmark ({{engine}}) finished: {{count}} scenes measured (Warm P50: {{warmMs}} ms)',
              }),
              'success'
            );
            if (!comparedOcrIds.includes(engineId)) {
              setComparedOcrIds((prev) => [...prev.slice(-3), engineId]);
            }
          } else {
            notifyEngineFailureToast('ocr', engineId, finalLastError);
          }
        }
        return options?.onlyMissing ? newSuccessCount > 0 : tested;
      } finally {
        if (!isBatchRunning) {
          cancelBatchRef.current = false;
          setIsStopping(false);
        }
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [
      cancelBatchRef,
      comparedOcrIds,
      inspectorTranslatorId,
      isBatchRunning,
      notifyEngineFailureToast,
      onShowToast,
      realismLevel,
      recordProcessResourceDelta,
      repeatMode,
      setCatalogRevision,
      setComparedOcrIds,
      setLiveSummary,
      setTestingEngineId,
      setTestingProgressText,
      settings.ocr,
      syncEmpiricalStoreToSettings,
      t,
    ]
  );

  const handleQuickTestActivePair = useCallback(
    async (ocrId: string, translatorId: string) => {
      if (isBatchRunning || isQuickTestingActivePair || testingEngineId) return;
      cancelBatchRef.current = false;
      setIsQuickTestingActivePair(true);
      try {
        const smokeScenes = selectQuickSmokeOcrScenes(ALL_VISUAL_BENCHMARK_SCENES, 3).map(
          (s) => s.id
        );
        const smokeSamples = selectQuickSmokeTranslatorSamples(
          TRANSLATION_BENCHMARK_CORPUS,
          3
        ).map((s) => s.id);
        const ocrOk = await handleTestSingleOcr(ocrId, undefined, true, {
          onlySceneIds: smokeScenes,
        });
        let trOk = false;
        if (!cancelBatchRef.current) {
          trOk = await handleTestSingleTranslator(translatorId, true, {
            onlySampleIds: smokeSamples,
          });
        }
        if (cancelBatchRef.current) {
          onShowToast?.(
            t('benchmarks.testCancelled', {
              engine: `${ocrId} + ${translatorId}`,
              defaultValue: `Testing stopped for ${ocrId} + ${translatorId}.`,
            }),
            'info'
          );
        } else if (ocrOk || trOk) {
          soundEffects.playSuccessChime();
          onShowToast?.(
            `${ocrId} (${ocrOk ? 'OK' : '—'}) + ${translatorId} (${trOk ? 'OK' : '—'})`,
            'success'
          );
        } else {
          soundEffects.playErrorTone();
          onShowToast?.(
            `${ocrId} + ${translatorId}: no live response in this environment.`,
            'error'
          );
        }
      } finally {
        setIsQuickTestingActivePair(false);
      }
    },
    [
      cancelBatchRef,
      handleTestSingleOcr,
      handleTestSingleTranslator,
      isBatchRunning,
      isQuickTestingActivePair,
      onShowToast,
      t,
      testingEngineId,
    ]
  );

  const handleRunRealWorldOcrPack = useCallback(
    async (ocrId: string) => {
      await handleTestSingleOcr(ocrId, undefined, false, {
        onlySceneIds: REAL_WORLD_BENCHMARK_SCENES.map((s) => s.id),
      });
    },
    [handleTestSingleOcr]
  );

  const handleRunEmptyFrameFpTest = useCallback(
    async (ocrId: string) => {
      await handleTestSingleOcr(ocrId, undefined, false, {
        onlySceneIds: EMPTY_FRAME_BENCHMARK_SCENES.map((s) => s.id),
      });
    },
    [handleTestSingleOcr]
  );

  const handleFillMissingScenesForOcr = useCallback(
    async (ocrId: string) => {
      cancelBatchRef.current = false;
      const store = getMergedEmpiricalStore();
      const missingCount = getMissingSceneIds(
        ALL_VISUAL_BENCHMARK_SCENES.map((s) => s.id),
        store.ocr[ocrId]?.scenes
      ).length;
      if (missingCount === 0) {
        onShowToast?.(
          t('benchmarks.runner.allScenesMeasured', {
            engine: ocrId,
            defaultValue: 'All scenes for {{engine}} are already measured.',
          }),
          'info'
        );
        return;
      }
      await handleTestSingleOcr(ocrId, undefined, false, {
        onlyMissing: true,
        includeExtendedScenes: true,
        skipIfComplete: true,
      });
    },
    [cancelBatchRef, handleTestSingleOcr, onShowToast, t]
  );

  const handleFillAllMissingBenchmarks = useCallback(
    async (includePending: boolean) => {
      cancelBatchRef.current = false;
      setIsBatchRunning(true);
      let completedTasks = 0;

      try {
        for (const entry of missingSummary.testedOcrWithMissingScenes) {
          if (cancelBatchRef.current) break;
          const ok = await handleTestSingleOcr(entry.id, undefined, true, {
            onlyMissing: true,
            includeExtendedScenes: true,
            skipIfComplete: true,
          });
          if (ok) completedTasks++;
        }

        for (const entry of missingSummary.testedTranslatorsWithMissingSamples) {
          if (cancelBatchRef.current) break;
          const ok = await handleTestSingleTranslator(entry.id, true, {
            onlyMissing: true,
          });
          if (ok) completedTasks++;
        }

        const stabilityScene =
          VISUAL_BENCHMARK_SCENES.find((s) => s.id === 'scene_fps_tactical_hud') ||
          selectedScene;
        const stabilityLang = resolveSceneOcrLang(stabilityScene);
        for (const ocrId of missingSummary.testedOcrWithoutStabilityIds) {
          if (cancelBatchRef.current) break;
          setTestingEngineId(ocrId);
          try {
            const report = await runOcrFrameStabilityCheck({
              ocrId,
              scene: stabilityScene,
              ocrLang: stabilityLang,
              ocrImageStructured: api.ocrImageStructured,
              isCancelled: () => cancelBatchRef.current,
              onFrameProgress: (f, total) => {
                setTestingProgressText(
                  t('benchmarks.runner.stabilityProgress', {
                    engine: ocrId,
                    frame: f + 1,
                    total,
                    defaultValue: 'Game HUD stability test ({{engine}}): frame {{frame}}/{{total}}...',
                  })
                );
              },
            });
            if (report) {
              saveUserOcrStabilityReport(ocrId, report);
              completedTasks++;
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            logger.warn('Benchmark', `Skipped stability check for ${ocrId}: ${msg}`);
          }
        }

        if (includePending && !cancelBatchRef.current) {
          for (const ocrId of missingSummary.pendingOcrIds) {
            if (cancelBatchRef.current) break;
            const ok = await handleTestSingleOcr(ocrId, undefined, true, {
              onlyMissing: true,
              includeExtendedScenes: true,
              skipIfComplete: true,
            });
            if (ok) completedTasks++;
          }
          for (const trId of missingSummary.pendingTranslatorIds) {
            if (cancelBatchRef.current) break;
            const ok = await handleTestSingleTranslator(trId, true);
            if (ok) completedTasks++;
          }
        }

        setCatalogRevision((r) => r + 1);
        setLiveSummary(runLocalBenchmarkSuite(inspectorTranslatorId));
        syncEmpiricalStoreToSettings();

        if (cancelBatchRef.current) {
          onShowToast?.(
            t('benchmarks.runner.fillMissingStopped', {
              count: completedTasks,
              defaultValue: 'Stopped filling benchmarks (saved {{count}} updates).',
            }),
            'info'
          );
        } else if (completedTasks > 0) {
          soundEffects.playSuccessChime();
          onShowToast?.(
            t('benchmarks.runner.fillMissingDone', {
              count: completedTasks,
              defaultValue: 'Filled missing benchmarks ({{count}} engines/tests)!',
            }),
            'success'
          );
        } else {
          onShowToast?.(
            t('benchmarks.runner.fillMissingNoResponse', {
              defaultValue:
                'None of the missing tests responded in this environment (some engines require Windows Desktop or an API key).',
            }),
            'info'
          );
        }
      } finally {
        cancelBatchRef.current = false;
        setIsBatchRunning(false);
        setIsStopping(false);
        setTestingEngineId(null);
        setTestingProgressText('');
      }
    },
    [
      cancelBatchRef,
      handleTestSingleOcr,
      handleTestSingleTranslator,
      inspectorTranslatorId,
      missingSummary,
      onShowToast,
      selectedScene,
      setCatalogRevision,
      setLiveSummary,
      setTestingEngineId,
      setTestingProgressText,
      syncEmpiricalStoreToSettings,
      t,
    ]
  );

  const handleBatchTestPendingOnPc = useCallback(async () => {
    cancelBatchRef.current = false;
    setIsBatchRunning(true);
    let newlyTestedCount = 0;
    try {
      const pendingOcr = OCR_ENGINE_BENCHMARKS.filter((e) => !e.tested);
      for (const ocr of pendingOcr) {
        if (cancelBatchRef.current) break;
        const ok = await handleTestSingleOcr(ocr.id, undefined, true, {
          onlyMissing: true,
          includeExtendedScenes: true,
          skipIfComplete: true,
        });
        if (ok) newlyTestedCount++;
      }

      const pendingTrans = TRANSLATOR_ENGINE_BENCHMARKS.filter((e) => !e.tested);
      for (const tr of pendingTrans) {
        if (cancelBatchRef.current) break;
        const ok = await handleTestSingleTranslator(tr.id, true);
        if (ok) newlyTestedCount++;
      }

      setLiveSummary(runLocalBenchmarkSuite(inspectorTranslatorId));
      if (cancelBatchRef.current) {
        onShowToast?.(
          t('benchmarks.runner.batchPendingStopped', {
            count: newlyTestedCount,
            defaultValue: 'Stopped testing pending engines (tested {{count}}).',
          }),
          'info'
        );
      } else if (newlyTestedCount > 0) {
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.runner.batchPendingDone', {
            count: newlyTestedCount,
            defaultValue: 'Successfully tested {{count}} new engines on this PC!',
          }),
          'success'
        );
      } else {
        onShowToast?.(
          t('benchmarks.runner.batchPendingNoResponse', {
            defaultValue:
              'None of the pending engines responded in this environment (run the app on Windows or add API keys).',
          }),
          'info'
        );
      }
    } finally {
      cancelBatchRef.current = false;
      setIsBatchRunning(false);
      setIsStopping(false);
      setTestingEngineId(null);
      setTestingProgressText('');
    }
  }, [
    cancelBatchRef,
    handleTestSingleOcr,
    handleTestSingleTranslator,
    inspectorTranslatorId,
    onShowToast,
    setLiveSummary,
    setTestingEngineId,
    setTestingProgressText,
    t,
  ]);

  return {
    isBatchRunning,
    isQuickTestingActivePair,
    isStopping,
    lastMultiRunStats,
    handleStopTest,
    handleCancelBatch,
    handleTestSingleTranslator,
    handleTestSingleOcr,
    handleQuickTestActivePair,
    handleRunRealWorldOcrPack,
    handleRunEmptyFrameFpTest,
    handleFillMissingScenesForOcr,
    handleFillAllMissingBenchmarks,
    handleBatchTestPendingOnPc,
  };
}
