import { useCallback, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { api } from '../../api/tauri';
import { isBrowserPolyfillRuntime } from '../../api/tauriBrowserPolyfill';
import { soundEffects } from '../../shared-ui';
import { logger } from '../../services/logger';
import type { AppSettings } from '../../types';
import {
  renderSceneSourceToBase64Png,
  renderSceneSourceToBase64PngAsync,
} from '../../services/sceneCanvasRenderer';
import {
  ALL_VISUAL_BENCHMARK_SCENES,
  BENCHMARK_SCHEMA_VERSION,
  EMPTY_FRAME_BENCHMARK_SCENES,
  OCR_ENGINE_BENCHMARKS,
  REAL_WORLD_BENCHMARK_SCENES,
  TRANSLATION_BENCHMARK_CORPUS,
  TRANSLATOR_ENGINE_BENCHMARKS,
  VISUAL_BENCHMARK_SCENES,
  detectStubOrEchoTranslation,
  evaluateFrameStability,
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
  type RawMeasuredTranslatorSample,
  type VisualBenchmarkScene,
} from '../../services/benchmarkEngine';
import {
  mergeTranslatorSampleMaps,
  type MissingBenchmarksSummary,
} from './benchmarkPresentation';
import {
  computeMultiRunStats,
  selectQuickSmokeOcrScenes,
  selectQuickSmokeTranslatorSamples,
  type BenchmarkRepeatMode,
  type MultiRunStats,
} from '../../services/benchmarkEnhancements';
import { resolveActiveOcrExecutionProfile } from './benchmarkApplyConfig';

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
  t: (key: string, options?: Record<string, unknown>) => string;
}

const foldPolishDiacritics = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0142/g, 'l')
    .replace(/\u0141/g, 'L')
    .toLowerCase();

const isFatalOcrError = (msg: string): boolean => {
  const folded = foldPolishDiacritics(msg);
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

const mapRawOcrLines = (
  rawLines: Array<{
    text: string;
    x: number;
    y: number;
    width: number;
    height: number;
    inpaint_bounds?: { x: number; y: number; w: number; h: number };
    safe_bounds?: { x: number; y: number; w: number; h: number };
    tight_bounds?: { x: number; y: number; w: number; h: number };
    text_color?: string;
    bg_color?: string;
    words?: Array<{ text: string; x: number; y: number; width: number; height: number }>;
  }>
) =>
  rawLines.map((l) => ({
    text: l.text,
    x: l.x,
    y: l.y,
    width: l.width,
    height: l.height,
    ...(l.inpaint_bounds ? { inpaint_bounds: l.inpaint_bounds } : {}),
    ...(l.safe_bounds ? { safe_bounds: l.safe_bounds } : {}),
    ...(l.tight_bounds ? { tight_bounds: l.tight_bounds } : {}),
    ...(l.text_color ? { text_color: l.text_color } : {}),
    ...(l.bg_color ? { bg_color: l.bg_color } : {}),
    words: (l.words || []).map((w) => ({
      text: w.text,
      x: w.x,
      y: w.y,
      width: w.width,
      height: w.height,
    })),
  }));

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

        const newSamples: Record<string, RawMeasuredTranslatorSample> = {};
        const multiRunDurations: number[] = [];
        let newSuccessCount = 0;
        let lastError: string | null = null;
        const effectiveRepeats = options?.onlySampleIds ? 1 : repeatMode;

        for (let i = 0; i < samplesToRun.length; i++) {
          if (cancelBatchRef.current) break;
          const sample = samplesToRun[i];
          setTestingProgressText(
            `Testing ${engineId}: ${i + 1}/${samplesToRun.length} (${sample.domainLabel})${effectiveRepeats > 1 ? ` • ${effectiveRepeats}×` : ''}...`
          );

          const sampleRunDurations: number[] = [];
          let lastGoodOut = '';
          let failedMsg: string | null = null;

          for (let r = 0; r < effectiveRepeats; r++) {
            if (cancelBatchRef.current) break;
            const t0 = performance.now();
            try {
              const out = await api.translateText(
                sample.sourceText,
                sample.sourceLang,
                sample.targetLang,
                engineId
              );
              if (cancelBatchRef.current) break;
              const dur = Math.max(1, Math.round(performance.now() - t0));
              const cleanOut = (out || '').trim();
              const stubCheck = detectStubOrEchoTranslation(
                cleanOut,
                sample.sourceText,
                sample.sourceLang,
                sample.targetLang
              );

              if (stubCheck.isStubOrEcho) {
                throw new Error(
                  stubCheck.detail || stubCheck.reason || 'Empty or untranslated output'
                );
              }
              lastGoodOut = cleanOut;
              sampleRunDurations.push(dur);
              multiRunDurations.push(dur);
            } catch (err) {
              const dur = Math.max(1, Math.round(performance.now() - t0));
              failedMsg = err instanceof Error ? err.message : String(err);
              if (sampleRunDurations.length === 0) {
                sampleRunDurations.push(dur);
              }
              break;
            }
          }

          if (cancelBatchRef.current) break;
          if (lastGoodOut) {
            const stats = computeMultiRunStats(sampleRunDurations);
            newSamples[sample.rawSampleKey] = {
              success: true,
              translatedText: lastGoodOut,
              durationMs: stats.median,
            };
            newSuccessCount++;
          } else {
            lastError = failedMsg || 'Connection error';
            newSamples[sample.rawSampleKey] = {
              success: false,
              translatedText: '',
              durationMs: sampleRunDurations[0] ?? 1,
              error: lastError,
            };
            if (i === 1 && newSuccessCount === 0) {
              break;
            }
          }
        }

        if (effectiveRepeats > 1 && multiRunDurations.length >= 2) {
          setLastMultiRunStats({
            engineId,
            stats: computeMultiRunStats(multiRunDurations),
          });
        }

        const wasCancelled = cancelBatchRef.current;
        const merged = mergeTranslatorSampleMaps(existingSamples, newSamples);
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
            soundEffects.playErrorTone();
            const needsCfg = isBenchmarkConfigError(lastError);
            const cleanErr = lastError?.trim() || '';
            const previewErr =
              cleanErr.length > 220 ? `${cleanErr.slice(0, 217)}...` : cleanErr;
            onShowToast?.(
              needsCfg
                ? t('benchmarks.runner.engineNeedsConfigToast', {
                    engine: engineId,
                    error: previewErr,
                    defaultValue:
                      'Engine {{engine}} requires configuration (API key / server): {{error}}',
                  })
                : t('benchmarks.runner.translatorFailedToast', {
                    engine: engineId,
                    error:
                      previewErr ||
                      t('benchmarks.runner.connectionError', { defaultValue: 'connection error' }),
                    defaultValue: 'Test {{engine}} failed on this PC: {{error}}',
                  }),
              'error'
            );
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
      onShowToast,
      repeatMode,
      setCatalogRevision,
      setComparedTranslatorIds,
      setLiveSummary,
      setResourceDelta,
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
        const warmLatencies: number[] = [];
        let newSuccessCount = 0;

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
          const wt0 = performance.now();
          try {
            const warmStructured = await api.ocrImageStructured(warmPng, warmLang, engineId);
            const wDur = Math.max(1, Math.round(performance.now() - wt0));
            coldStartMs = wDur;
            const wLines = Array.isArray(warmStructured.lines) ? warmStructured.lines : [];
            const wText = (
              warmStructured.recognized_text || wLines.map((l) => l.text).join('\n')
            ).trim();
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
        const ocrMultiRunDurations: number[] = [];

        for (let i = 0; i < scenesToRun.length; i++) {
          if (cancelBatchRef.current) break;
          const scene = scenesToRun[i];
          setTestingProgressText(
            `OCR (${engineId}, ${effectiveRealism === 'compressed_hud' ? 'HUD' : 'PNG'}): ${i + 1}/${scenesToRun.length} (${scene.categoryLabel})${effectiveOcrRepeats > 1 ? ` • ${effectiveOcrRepeats}×` : ''}...`
          );

          const base64Png = await renderSceneSourceToBase64PngAsync(scene, {
            realismLevel: effectiveRealism,
          });
          const ocrLang = resolveSceneOcrLang(scene);
          const sceneRunDurations: number[] = [];
          let lastLines: ReturnType<typeof mapRawOcrLines> = [];
          let lastRecognizedText = '';
          let failedMsg: string | null = null;

          for (let r = 0; r < effectiveOcrRepeats; r++) {
            if (cancelBatchRef.current) break;
            const t0 = performance.now();
            try {
              const structured = await api.ocrImageStructured(base64Png, ocrLang, engineId);
              if (cancelBatchRef.current) break;
              const dur = Math.max(1, Math.round(performance.now() - t0));
              const rawLines = Array.isArray(structured.lines) ? structured.lines : [];
              const recognizedText = (
                structured.recognized_text || rawLines.map((l) => l.text).join('\n')
              ).trim();

              if (!scene.isEmptyFrame && rawLines.length === 0 && !recognizedText) {
                throw new Error(
                  engineId === 'pp_doclayout'
                    ? 'PP-DocLayout-S detected no layout regions on this scene'
                    : 'OCR engine returned no text or bounding lines'
                );
              }

              sceneRunDurations.push(dur);
              ocrMultiRunDurations.push(dur);
              lastLines = mapRawOcrLines(rawLines);
              lastRecognizedText = recognizedText;
            } catch (err) {
              const dur = Math.max(1, Math.round(performance.now() - t0));
              failedMsg = err instanceof Error ? err.message : String(err);
              if (sceneRunDurations.length === 0) sceneRunDurations.push(dur);
              break;
            }
          }

          if (cancelBatchRef.current) break;
          if (!failedMsg && sceneRunDurations.length > 0) {
            const stats = computeMultiRunStats(sceneRunDurations);
            warmLatencies.push(stats.median);
            existingScenes[scene.id] = {
              success: true,
              durationMs: stats.median,
              recognizedText: lastRecognizedText,
              lines: lastLines,
            };
            newSuccessCount++;
          } else {
            const msg = failedMsg || 'OCR error';
            lastError = msg;
            existingScenes[scene.id] = {
              success: false,
              durationMs: sceneRunDurations[0] ?? 1,
              recognizedText: '',
              lines: [],
              error: msg,
            };

            if (i === 0 && !onlySceneId && isFatalOcrError(msg)) {
              break;
            }
          }
        }

        if (effectiveOcrRepeats > 1 && ocrMultiRunDurations.length >= 2) {
          setLastMultiRunStats({
            engineId,
            stats: computeMultiRunStats(ocrMultiRunDurations),
          });
        }

        const emptyFrameIds = new Set(EMPTY_FRAME_BENCHMARK_SCENES.map((s) => s.id));
        const succeededScenes = Object.entries(existingScenes)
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
        const latencies = succeededScenes
          .map((s) => s.durationMs)
          .sort((a, b) => a - b);
        const avgLatencyMs =
          latencies.length > 0
            ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
            : null;
        const p95LatencyMs =
          latencies.length > 0
            ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))]
            : null;

        const mergedWarmLatencies =
          options?.onlyMissing ||
          onlySceneId ||
          (options?.onlySceneIds && options.onlySceneIds.length > 0)
            ? [...(existingRecord?.warmLatencies || []), ...warmLatencies]
            : warmLatencies;

        const warmSorted = (mergedWarmLatencies.length > 0 ? mergedWarmLatencies : latencies)
          .slice()
          .sort((a, b) => a - b);
        const warmP50Ms =
          warmSorted.length > 0 ? warmSorted[Math.floor((warmSorted.length - 1) / 2)] : null;
        const warmP95Ms =
          warmSorted.length > 0
            ? warmSorted[Math.min(warmSorted.length - 1, Math.floor(warmSorted.length * 0.95))]
            : null;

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
          errorReason: tested ? null : lastError,
          scenes: existingScenes,
        });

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

        const wasCancelled = cancelBatchRef.current;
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
            soundEffects.playErrorTone();
            const needsCfg = isBenchmarkConfigError(lastError);
            const cleanErr = lastError?.trim() || '';
            const previewErr =
              cleanErr.length > 220 ? `${cleanErr.slice(0, 217)}...` : cleanErr;
            onShowToast?.(
              needsCfg
                ? t('benchmarks.runner.ocrNeedsConfigToast', {
                    engine: engineId,
                    error: previewErr,
                    defaultValue: 'OCR engine {{engine}} requires configuration: {{error}}',
                  })
                : t('benchmarks.runner.ocrFailedToast', {
                    engine: engineId,
                    error:
                      previewErr ||
                      t('benchmarks.runner.noResult', { defaultValue: 'no result' }),
                    defaultValue: 'OCR test {{engine}} failed on this PC: {{error}}',
                  }),
              'error'
            );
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
      onShowToast,
      realismLevel,
      repeatMode,
      setCatalogRevision,
      setComparedOcrIds,
      setLiveSummary,
      setResourceDelta,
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
        const perturbations = [
          { offsetX: 0, offsetY: 0, noiseSeed: 0 },
          { offsetX: 1, offsetY: 0, noiseSeed: 7 },
          { offsetX: 0, offsetY: 1, noiseSeed: 19 },
        ];
        for (const ocrId of missingSummary.testedOcrWithoutStabilityIds) {
          if (cancelBatchRef.current) break;
          setTestingEngineId(ocrId);
          try {
            const frameLineSets = [];
            for (let f = 0; f < perturbations.length; f++) {
              if (cancelBatchRef.current) break;
              setTestingProgressText(
                t('benchmarks.runner.stabilityProgress', {
                  engine: ocrId,
                  frame: f + 1,
                  total: perturbations.length,
                  defaultValue: 'Game HUD stability test ({{engine}}): frame {{frame}}/{{total}}...',
                })
              );
              const png = renderSceneSourceToBase64Png(stabilityScene, perturbations[f]);
              const res = await api.ocrImageStructured(png, stabilityLang, ocrId);
              frameLineSets.push(
                (res.lines || []).map((l) => ({
                  text: l.text,
                  x: l.x,
                  y: l.y,
                  width: l.width,
                  height: l.height,
                }))
              );
            }
            if (!cancelBatchRef.current && frameLineSets.length === perturbations.length) {
              const report = evaluateFrameStability(stabilityScene.blocks, frameLineSets);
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
