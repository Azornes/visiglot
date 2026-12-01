import {
  useState,
  useRef,
  useEffect,
  useCallback,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { listen } from '@tauri-apps/api/event';
import { api } from '../../api/tauri';
import { translateLineSmart } from '../../services/smartLineFilter';
import { soundEffects, readTextFromClipboard } from '../../shared-ui';
import {
  applyGlossaryPreProcess,
  restoreGlossaryPlaceholders,
} from '../../utils/glossary';
import { computeCleanupRulesFingerprint } from '../../utils/textCleanupRules';
import {
  prepareTextForTranslation,
  finalizeTranslatedText,
} from '../../utils/translationTextPipeline';
import { createCompressedThumbnailDataUrl } from '../../utils/persistentStore';
import {
  isLlmTranslatorProvider,
  rollingContextBuffer,
  loadRollingContextEnabled,
  saveRollingContextEnabled,
  loadFallbackProviders,
  saveFallbackProviders,
  providerFailoverChain,
} from '../../utils/translationResilience';
import { getOcrDisplayName } from '../../utils/engineCategories';
import { speakText } from '../../utils/speech';
import {
  translationMemory,
  computeGlossaryFingerprint,
  loadTranslationMemoryEnabled,
  saveTranslationMemoryEnabled,
  type TranslationMemoryHit,
  type TranslationMemoryStats,
} from '../../utils/translationMemory';
import type {
  AppSettings,
  ClipboardCapturedPayload,
  DetectedLine,
  FullScreenCaptureResult,
  GlossaryEntry,
  MultiOcrResult,
  MultiTranslationResult,
  ScreenBounds,
  TextColorProfile,
} from '../../types';
import type { OcrInputMode } from './OcrSourceCard';
import type { OcrTaskKind } from './ocrTaskQueue';
import type { OcrItemHistory } from './OcrView';

export interface UseOcrCapturePipelineParams {
  settings: AppSettings;
  inputMode: OcrInputMode;
  ocrText: string;
  setOcrText: Dispatch<SetStateAction<string>>;
  setTranslatedText: Dispatch<SetStateAction<string>>;
  setIsLoading: Dispatch<SetStateAction<boolean>>;
  setStatusMessage: (msg: string) => void;
  setPerfMetrics: Dispatch<SetStateAction<{ ocrMs?: number; transMs?: number } | null>>;
  setCaptureModalData: Dispatch<SetStateAction<FullScreenCaptureResult | null>>;
  isMultiOcr: boolean;
  activeSingleOcrEngine: string;
  selectedMultiOcrEngines: string[];
  setMultiOcrResults: Dispatch<SetStateAction<MultiOcrResult[]>>;
  lastCapturedImage: string | null;
  setLastCapturedImage: Dispatch<SetStateAction<string | null>>;
  isMultiEngine: boolean;
  selectedMultiProviders: string[];
  setMultiResults: Dispatch<SetStateAction<MultiTranslationResult[]>>;
  enqueueTask: (kind: OcrTaskKind, label: string, run: () => Promise<void>) => Promise<void>;
  copyToClipboard: (text: string, id?: string) => Promise<boolean>;
  onAddHistory: (item: OcrItemHistory) => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info', details?: unknown) => void;
  onToggleVoiceRecording: () => void;
  t: (key: string, options?: Record<string, unknown>) => string;
}

export function useOcrCapturePipeline({
  settings,
  inputMode,
  ocrText,
  setOcrText,
  setTranslatedText,
  setIsLoading,
  setStatusMessage,
  setPerfMetrics,
  setCaptureModalData,
  isMultiOcr,
  activeSingleOcrEngine,
  selectedMultiOcrEngines,
  setMultiOcrResults,
  lastCapturedImage,
  setLastCapturedImage,
  isMultiEngine,
  selectedMultiProviders,
  setMultiResults,
  enqueueTask,
  copyToClipboard,
  onAddHistory,
  onShowToast,
  onToggleVoiceRecording,
  t,
}: UseOcrCapturePipelineParams) {
  // Game Mode HUD coordinates & detected line geometry
  const [hudCoords, setHudCoords] = useState<ScreenBounds>({
    x: 200,
    y: 200,
    width: 450,
    height: 120,
  });
  const [detectedLines, setDetectedLines] = useState<DetectedLine[]>([]);
  const [detectedColorProfile, setDetectedColorProfile] = useState<TextColorProfile | undefined>();

  // Local Translation Memory (LRU + Fuzzy cache)
  const [tmEnabled, setTmEnabled] = useState<boolean>(() => loadTranslationMemoryEnabled());
  const [lastTmHit, setLastTmHit] = useState<TranslationMemoryHit | null>(null);
  const [tmStats, setTmStats] = useState<TranslationMemoryStats>(() => translationMemory.getStats());

  const toggleTmEnabled = useCallback(() => {
    setTmEnabled((prev) => {
      const next = !prev;
      saveTranslationMemoryEnabled(next);
      if (!next) setLastTmHit(null);
      return next;
    });
  }, []);

  const clearTmCache = useCallback(() => {
    translationMemory.clear();
    setLastTmHit(null);
    setTmStats(translationMemory.getStats());
    setStatusMessage(t('ocr.tmClearedStatus'));
  }, [setStatusMessage, t]);

  // Rolling dialogue context for LLM providers
  const [rollingContextEnabled, setRollingContextEnabledState] = useState<boolean>(() =>
    loadRollingContextEnabled()
  );
  const [rollingContextCount, setRollingContextCount] = useState<number>(() =>
    rollingContextBuffer.size()
  );

  const setRollingContextEnabled = useCallback((next: boolean) => {
    setRollingContextEnabledState(next);
    saveRollingContextEnabled(next);
  }, []);

  const toggleRollingContextEnabled = useCallback(() => {
    setRollingContextEnabledState((prev) => {
      const next = !prev;
      saveRollingContextEnabled(next);
      return next;
    });
  }, []);

  const clearRollingContext = useCallback(() => {
    rollingContextBuffer.clear();
    setRollingContextCount(0);
    setStatusMessage(t('ocr.rollingContextClearedStatus'));
  }, [setStatusMessage, t]);

  // Provider Failover Chain state
  const [fallbackProviders, setFallbackProviders] = useState<string[]>(() =>
    loadFallbackProviders()
  );
  const [lastFailoverNotice, setLastFailoverNotice] = useState<{
    from: string;
    to: string;
  } | null>(null);

  const updateFallbackProviders = useCallback((providers: string[]) => {
    const clean = Array.from(new Set(providers.map((p) => p.trim()).filter(Boolean)));
    setFallbackProviders(clean);
    saveFallbackProviders(clean);
    providerFailoverChain.reset();
  }, []);

  const failoverConfigKey = JSON.stringify([
    settings.translation.active_provider,
    settings.translation.openai_api_url,
    settings.translation.openai_api_key,
    settings.translation.deepl_api_key,
    settings.llm.provider_preset,
    settings.llm.api_url,
    settings.llm.api_key,
    settings.plugin_configs,
  ]);
  const prevFailoverConfigKeyRef = useRef<string>(failoverConfigKey);
  useEffect(() => {
    if (prevFailoverConfigKeyRef.current !== failoverConfigKey) {
      prevFailoverConfigKeyRef.current = failoverConfigKey;
      providerFailoverChain.reset();
    }
  }, [failoverConfigKey]);

  // Stable ROI Change Detection Watch Mode
  const [isWatchingRoi, setIsWatchingRoi] = useState(false);
  const [watchStatus, setWatchStatus] = useState<'initial' | 'unchanged' | 'changing' | 'triggered'>('initial');
  const watchInFlightRef = useRef(false);

  const stopWatchRoi = useCallback(() => {
    setIsWatchingRoi(false);
    api.resetRoiWatchState().catch(() => {});
  }, []);

  const toggleWatchRoi = useCallback(() => {
    setIsWatchingRoi((prev) => {
      const next = !prev;
      api.resetRoiWatchState().catch(() => {});
      if (next) {
        setWatchStatus('initial');
        setStatusMessage(t('ocr.watchRoiStartedStatus'));
      } else {
        setStatusMessage(t('ocr.watchRoiStoppedStatus'));
      }
      return next;
    });
  }, [setStatusMessage, t]);

  const dispatchGameHudUpdate = async (
    translated: string,
    coords: ScreenBounds,
    linesToUse?: DetectedLine[],
    colorProfileToUse?: TextColorProfile
  ) => {
    if (!settings.translation.game_mode) return;

    const transLines = translated
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    let enrichedLines = linesToUse;
    if (linesToUse && linesToUse.length > 1) {
      if (transLines.length === linesToUse.length) {
        enrichedLines = linesToUse.map((l, idx) => ({
          ...l,
          translated_text: transLines[idx] || l.text,
        }));
      } else {
        try {
          enrichedLines = await Promise.all(
            linesToUse.map(async (l, idx) => {
              const trimmed = l.text.trim();
              if (!trimmed) return l;
              try {
                const lTrans = await translateLineSmart(
                  trimmed,
                  settings.translation.source_language,
                  settings.translation.target_language,
                  api.translateText
                );
                return { ...l, translated_text: lTrans.trim() || transLines[idx] || l.text };
              } catch {
                return { ...l, translated_text: transLines[idx] || l.text };
              }
            })
          );
        } catch {
          enrichedLines = linesToUse;
        }
      }
    } else if (linesToUse && linesToUse.length === 1) {
      enrichedLines = [{ ...linesToUse[0], translated_text: translated }];
    }

    api
      .showGameHud(
        translated,
        coords.x,
        coords.y,
        coords.width,
        coords.height,
        settings.translation.game_hud_mode || 'inplace',
        enrichedLines,
        colorProfileToUse
      )
      .catch(console.error);
  };

  const finalizeTranslationResult = async ({
    translatedText: textToUse,
    sourceText,
    providerLabel,
    transMs,
    statusDetail,
    coords,
    linesToUse,
    colorProfileToUse,
    imageBase64,
  }: {
    translatedText: string;
    sourceText: string;
    providerLabel: string;
    transMs: number;
    statusDetail: string;
    coords: ScreenBounds;
    linesToUse?: DetectedLine[];
    colorProfileToUse?: TextColorProfile;
    imageBase64?: string;
  }) => {
    setTranslatedText(textToUse);

    if (settings.tts?.auto_read_translation && textToUse.trim()) {
      speakText(textToUse, settings.translation.target_language, settings.tts);
    }

    if (settings.translation.results_to_clipboard) {
      void copyToClipboard(textToUse, 'trans');
    }

    await dispatchGameHudUpdate(textToUse, coords, linesToUse, colorProfileToUse);

    setPerfMetrics((prev) => {
      const next = { ...prev, transMs };
      const ocrPart = next.ocrMs ? `OCR: ${next.ocrMs}ms, ` : '';
      setStatusMessage(t('ocr.statusDoneSummary', { ocrPart, detail: statusDetail, ms: transMs }));
      return next;
    });

    soundEffects.playSuccessChime();

    const thumbnailBase64 = await createCompressedThumbnailDataUrl(
      imageBase64 ?? lastCapturedImage
    );

    onAddHistory({
      type: 'ocr',
      source_text: sourceText,
      translated_text: textToUse,
      provider: providerLabel,
      source_lang: settings.translation.source_language,
      target_lang: settings.translation.target_language,
      ...(thumbnailBase64 ? { thumbnail_base64: thumbnailBase64 } : {}),
    });
  };

  async function executeTranslation(
    text: string,
    overrideBounds?: ScreenBounds,
    overrideLines?: DetectedLine[],
    overrideColorProfile?: TextColorProfile,
    overrideGlossaryEntries?: GlossaryEntry[],
    forceRefresh = false,
    imageBase64Override?: string
  ) {
    if (!text || !text.trim()) {
      setStatusMessage(t('ocr.statusNoTextToTranslate'));
      return;
    }

    const coords = overrideBounds || hudCoords;
    const linesToUse = overrideLines || detectedLines;
    const colorProfileToUse = overrideColorProfile || detectedColorProfile;
    const glossaryEntries = overrideGlossaryEntries ?? settings.translation.glossary_entries;
    const useGlossary =
      Boolean(overrideGlossaryEntries) || Boolean(settings.translation.glossary_enabled);
    const cleanupEnabled = Boolean(settings.translation.cleanup_rules_enabled);
    const cleanupRules = settings.translation.cleanup_rules;
    const preparedSourceText = prepareTextForTranslation(text, {
      cleanupEnabled,
      cleanupRules,
    });
    const glossaryFingerprint = `${computeGlossaryFingerprint(useGlossary, glossaryEntries)}|${computeCleanupRulesFingerprint(cleanupEnabled, cleanupRules)}`;
    setIsLoading(true);
    const t0 = performance.now();

    try {
      if (isMultiEngine) {
        setLastTmHit(null);
        const activeList =
          selectedMultiProviders.length > 0 ? selectedMultiProviders : ['GoogleFree'];
        setStatusMessage(t('ocr.statusParallelTranslating', { count: activeList.length }));
        const results = await api.translateTextMulti(
          preparedSourceText,
          settings.translation.source_language,
          settings.translation.target_language,
          activeList
        );
        const processedResults = results.map((r) => {
          if (!r.success || !r.text) return r;
          return {
            ...r,
            text: finalizeTranslatedText(r.text, {
              sourceLang: settings.translation.source_language,
              targetLang: settings.translation.target_language,
              glossaryEnabled: useGlossary,
              glossaryEntries,
              cleanupEnabled,
              cleanupRules,
            }),
          };
        });
        const transMs = Math.round(performance.now() - t0);
        setMultiResults(processedResults);

        const firstSuccess = processedResults.find((r) => r.success && r.text.trim());
        const resultText = firstSuccess ? firstSuccess.text : 'Multi-Engine';
        const providerLabel = `Multi (${processedResults.map((r) => r.provider).join(', ')})`;

        await finalizeTranslationResult({
          translatedText: resultText,
          sourceText: text,
          providerLabel,
          transMs,
          statusDetail: `Multi-Engine ${processedResults.length}`,
          coords,
          linesToUse,
          colorProfileToUse,
          imageBase64: imageBase64Override,
        });
      } else {
        const providerName = `${settings.translation.active_provider}`;
        if (tmEnabled && !forceRefresh) {
          const hit = translationMemory.lookup({
            text,
            sourceLang: settings.translation.source_language,
            targetLang: settings.translation.target_language,
            provider: providerName,
            glossaryFingerprint,
          });
          if (hit) {
            setLastTmHit(hit);
            setLastFailoverNotice(null);
            setTmStats(translationMemory.getStats());
            await finalizeTranslationResult({
              translatedText: hit.entry.translatedText,
              sourceText: text,
              providerLabel: `${providerName} (TM)`,
              transMs: 0,
              statusDetail:
                hit.matchType === 'exact'
                  ? t('ocr.tmExactHitDetail')
                  : t('ocr.tmFuzzyHitDetail', { pct: hit.similarityPct }),
              coords,
              linesToUse,
              colorProfileToUse,
              imageBase64: imageBase64Override,
            });
            return;
          }
        }

        setLastTmHit(null);
        const glossaryOpts = {
          sourceLang: settings.translation.source_language,
          targetLang: settings.translation.target_language,
        };
        const extendedApi = api as unknown as {
          translateTextWithContext?: (
            inputText: string,
            sourceLang: string,
            targetLang: string,
            provider: string,
            contextPrompt: string
          ) => Promise<string>;
        };

        const failoverResult = await providerFailoverChain.execute({
          primaryProvider: providerName,
          fallbackProviders,
          translateFn: async (candidateProvider) => {
            const isLlm = isLlmTranslatorProvider(candidateProvider);
            const preProcessed =
              useGlossary && !isLlm
                ? applyGlossaryPreProcess(preparedSourceText, glossaryEntries, glossaryOpts)
                : null;
            const payloadText = preProcessed ? preProcessed.shieldedText : preparedSourceText;

            let rawTranslated: string;
            const contextBlock =
              isLlm && rollingContextEnabled
                ? rollingContextBuffer.buildPromptBlock(
                    settings.translation.source_language,
                    settings.translation.target_language,
                    4
                  )
                : '';

            if (contextBlock && typeof extendedApi.translateTextWithContext === 'function') {
              rawTranslated = await extendedApi.translateTextWithContext(
                payloadText,
                settings.translation.source_language,
                settings.translation.target_language,
                candidateProvider,
                contextBlock
              );
            } else {
              rawTranslated = await api.translateText(
                payloadText,
                settings.translation.source_language,
                settings.translation.target_language,
                candidateProvider
              );
            }

            const restored = preProcessed
              ? restoreGlossaryPlaceholders(rawTranslated, preProcessed.tokenMap)
              : rawTranslated;

            return finalizeTranslatedText(restored, {
              sourceLang: settings.translation.source_language,
              targetLang: settings.translation.target_language,
              glossaryEnabled: useGlossary,
              glossaryEntries,
              cleanupEnabled,
              cleanupRules,
            });
          },
        });

        const trans = failoverResult.text;
        const transMs = Math.round(performance.now() - t0);

        if (failoverResult.fellBackFrom) {
          setLastFailoverNotice({
            from: failoverResult.fellBackFrom,
            to: failoverResult.providerUsed,
          });
          onShowToast?.(
            t('ocr.failoverSwitchedToast', {
              from: failoverResult.fellBackFrom,
              to: failoverResult.providerUsed,
            }),
            'info'
          );
        } else {
          setLastFailoverNotice(null);
        }

        if (rollingContextEnabled) {
          rollingContextBuffer.push({
            source: text,
            translated: trans,
            sourceLang: settings.translation.source_language,
            targetLang: settings.translation.target_language,
          });
          setRollingContextCount(rollingContextBuffer.size());
        }

        if (tmEnabled) {
          translationMemory.record({
            text,
            translatedText: trans,
            sourceLang: settings.translation.source_language,
            targetLang: settings.translation.target_language,
            provider: failoverResult.providerUsed,
            glossaryFingerprint,
          });
          setTmStats(translationMemory.getStats());
        }

        const effectiveLabel = failoverResult.fellBackFrom
          ? `${failoverResult.providerUsed} (Fallback)`
          : failoverResult.providerUsed;

        await finalizeTranslationResult({
          translatedText: trans,
          sourceText: text,
          providerLabel: effectiveLabel,
          transMs,
          statusDetail: failoverResult.fellBackFrom
            ? t('ocr.failoverStatusDetail', { provider: failoverResult.providerUsed })
            : t('ocr.statusTranslationDetail'),
          coords,
          linesToUse,
          colorProfileToUse,
          imageBase64: imageBase64Override,
        });
      }
    } catch (err: unknown) {
      soundEffects.playErrorTone();
      setStatusMessage(t('ocr.statusTranslationError', { error: String(err) }));
    } finally {
      setIsLoading(false);
    }
  }

  async function runTranslation(
    text: string,
    overrideBounds?: ScreenBounds,
    overrideLines?: DetectedLine[],
    overrideColorProfile?: TextColorProfile,
    overrideGlossaryEntries?: GlossaryEntry[],
    forceRefresh = false
  ) {
    await enqueueTask('translate', t('ocr.taskLabelTranslate'), () =>
      executeTranslation(
        text,
        overrideBounds,
        overrideLines,
        overrideColorProfile,
        overrideGlossaryEntries,
        forceRefresh
      )
    );
  }

  const handleOcrResult = async (
    recognized: string,
    imgBase64?: string,
    ocrMs?: number,
    multiResults?: MultiOcrResult[],
    bounds?: ScreenBounds,
    lines?: DetectedLine[],
    colorProfile?: TextColorProfile
  ) => {
    if (bounds) {
      setHudCoords(bounds);
    }
    if (lines) {
      setDetectedLines(lines);
    }
    if (colorProfile) {
      setDetectedColorProfile(colorProfile);
    }
    if (imgBase64) {
      setLastCapturedImage(imgBase64);
    }
    if (multiResults && multiResults.length > 0) {
      setMultiOcrResults(multiResults);
    }
    setOcrText(recognized);

    if (settings.tts?.auto_read_ocr && recognized.trim()) {
      speakText(recognized, settings.translation.source_language, settings.tts);
    }

    if (settings.translation.results_to_clipboard) {
      void copyToClipboard(recognized, 'ocr');
    }

    if (settings.translation.active_provider !== 'Disabled') {
      const ocrInfo =
        isMultiOcr && multiResults?.length
          ? t('ocr.statusMultiOcrTiming', { count: multiResults.length, ms: ocrMs ?? 0 })
          : `OCR: ${ocrMs ? `${ocrMs}ms` : ''}`;
      setStatusMessage(t('ocr.statusOcrThenTranslating', { ocrInfo }));
      await executeTranslation(recognized, bounds, lines, colorProfile, undefined, false, imgBase64);
    } else {
      soundEffects.playSuccessChime();
      setStatusMessage(
        isMultiOcr && multiResults?.length
          ? t('ocr.statusMultiOcrDone', { count: multiResults.length, ms: ocrMs ?? 0 })
          : t('ocr.statusOcrDone', { timing: ocrMs ? `(${ocrMs}ms)` : '' })
      );
      if (settings.translation.game_mode) {
        api
          .showGameHud(
            recognized,
            hudCoords.x,
            hudCoords.y,
            hudCoords.width,
            hudCoords.height,
            settings.translation.game_hud_mode || 'inplace',
            lines || detectedLines,
            colorProfile || detectedColorProfile
          )
          .catch(console.error);
      }
    }
  };

  const handleStart = async () => {
    if (inputMode === 'voice') {
      onToggleVoiceRecording();
      return;
    }

    await enqueueTask('ocr_capture', t('ocr.taskLabelCapture'), async () => {
      setIsLoading(true);

      try {
        if (inputMode === 'text') {
          setStatusMessage(t('ocr.statusTranslatingTextInput'));
          await executeTranslation(ocrText);
          return;
        }

        if (inputMode === 'clipboard') {
          setStatusMessage(t('ocr.statusReadingClipboard'));
          try {
            const clipText = await readTextFromClipboard();
            setOcrText(clipText);
            await executeTranslation(clipText);
          } catch {
            setStatusMessage(t('ocr.statusClipboardReadFailed'));
          }
          return;
        }

        const engineParam = isMultiOcr ? undefined : activeSingleOcrEngine;
        const multiEnginesParam = isMultiOcr
          ? selectedMultiOcrEngines.length > 0
            ? selectedMultiOcrEngines
            : ['windows_ocr', 'google_free', 'rapid_ocr']
          : undefined;

        // Screen mode: check if Saved last area
        if (settings.ocr.last_ocr_area_mode === 'saved') {
          setStatusMessage(
            isMultiOcr
              ? t('ocr.statusCapturingSavedMulti', { count: multiEnginesParam?.length ?? 0 })
              : t('ocr.statusCapturingSaved')
          );
          const t0 = performance.now();
          const res = await api.ocrLastSavedArea(
            settings.translation.source_language,
            engineParam,
            multiEnginesParam
          );
          soundEffects.playShutterSound();
          const ocrMs = Math.round(performance.now() - t0);
          setPerfMetrics((prev) => ({ ...prev, ocrMs }));
          await handleOcrResult(
            res.recognized_text,
            res.image_base64,
            ocrMs,
            res.multi_results,
            res.bounds,
            res.lines,
            res.color_profile
          );
          return;
        }

        // Professional multi-monitor native snipping tool (like ShareX)
        setStatusMessage(
          isMultiOcr
            ? t('ocr.statusSelectAreaMulti', { count: multiEnginesParam?.length ?? 0 })
            : t('ocr.statusSelectArea')
        );
        const t0 = performance.now();
        const res = await api.startInteractiveSnipping(
          settings.translation.source_language,
          engineParam,
          multiEnginesParam
        );
        if (res) {
          soundEffects.playShutterSound();
          const ocrMs = Math.round(performance.now() - t0);
          setPerfMetrics((prev) => ({ ...prev, ocrMs }));
          await handleOcrResult(
            res.recognized_text,
            res.image_base64,
            ocrMs,
            res.multi_results,
            res.bounds,
            res.lines,
            res.color_profile
          );
        } else {
          setStatusMessage(t('ocr.statusSelectionCancelled'));
        }
      } catch (err: unknown) {
        setStatusMessage(t('ocr.statusGenericError', { error: String(err) }));
      } finally {
        setIsLoading(false);
      }
    });
  };

  const handleRegionSelected = async (x1: number, y1: number, x2: number, y2: number) => {
    setCaptureModalData(null);

    await enqueueTask('ocr_capture', t('ocr.taskLabelRegionOcr'), async () => {
      setIsLoading(true);
      setStatusMessage(t('ocr.statusRecognizingOcr'));

      setHudCoords({
        x: Math.min(x1, x2),
        y: Math.min(y1, y2),
        width: Math.abs(x2 - x1),
        height: Math.abs(y2 - y1),
      });

      const engineParam = isMultiOcr ? undefined : activeSingleOcrEngine;
      const multiEnginesParam = isMultiOcr
        ? selectedMultiOcrEngines.length > 0
          ? selectedMultiOcrEngines
          : ['windows_ocr', 'google_free', 'rapid_ocr']
        : undefined;

      const t0 = performance.now();
      try {
        const res = await api.captureAndOcr(
          x1,
          y1,
          x2,
          y2,
          settings.translation.source_language,
          engineParam,
          multiEnginesParam
        );
        soundEffects.playShutterSound();
        const ocrMs = Math.round(performance.now() - t0);
        setPerfMetrics((prev) => ({ ...prev, ocrMs }));
        await handleOcrResult(
          res.recognized_text,
          res.image_base64,
          ocrMs,
          res.multi_results,
          res.bounds,
          res.lines,
          res.color_profile
        );
      } catch (err: unknown) {
        setStatusMessage(t('ocr.statusOcrError', { error: String(err) }));
      } finally {
        setIsLoading(false);
      }
    });
  };

  const handleReRunOcr = async () => {
    if (!lastCapturedImage) {
      await handleStart();
      return;
    }

    await enqueueTask('ocr_rerun', t('ocr.taskLabelRerunOcr'), async () => {
      setIsLoading(true);
      const t0 = performance.now();

      if (isMultiOcr) {
        try {
          const activeList =
            selectedMultiOcrEngines.length > 0
              ? selectedMultiOcrEngines
              : ['windows_ocr', 'google_free', 'rapid_ocr'];
          setStatusMessage(t('ocr.statusRerunningMultiOcr', { count: activeList.length }));
          const results = await api.ocrImageMulti(
            lastCapturedImage,
            settings.translation.source_language,
            activeList
          );
          const ocrMs = Math.round(performance.now() - t0);
          setMultiOcrResults(results);

          const firstSuccess = results.find((r) => r.success && r.text.trim());
          if (firstSuccess) {
            await handleOcrResult(firstSuccess.text, lastCapturedImage, ocrMs, results);
          } else {
            setPerfMetrics((prev) => ({ ...prev, ocrMs }));
            setStatusMessage(t('ocr.statusMultiOcrNoText', { ms: ocrMs }));
          }
        } catch (err: unknown) {
          setStatusMessage(t('ocr.statusRerunMultiOcrError', { error: String(err) }));
        } finally {
          setIsLoading(false);
        }
        return;
      }

      try {
        setStatusMessage(
          t('ocr.statusRerunningSingleOcr', { engine: getOcrDisplayName(activeSingleOcrEngine) })
        );
        const recognized = await api.ocrImageBase64(
          lastCapturedImage,
          settings.translation.source_language,
          activeSingleOcrEngine
        );
        const ocrMs = Math.round(performance.now() - t0);
        setPerfMetrics((prev) => ({ ...prev, ocrMs }));
        await handleOcrResult(recognized, lastCapturedImage, ocrMs);
      } catch (err: unknown) {
        setStatusMessage(t('ocr.statusRerunOcrError', { error: String(err) }));
      } finally {
        setIsLoading(false);
      }
    });
  };

  // Global hotkey trigger listener
  const handleStartRef = useRef(handleStart);
  const executeTranslationRef = useRef(executeTranslation);
  const runTranslationRef = useRef(runTranslation);
  useEffect(() => {
    handleStartRef.current = handleStart;
    executeTranslationRef.current = executeTranslation;
    runTranslationRef.current = runTranslation;
  });

  useEffect(() => {
    let unlistenFn: (() => void) | null = null;
    listen('trigger-global-capture', () => {
      void handleStartRef.current();
    }).then((unlisten) => {
      unlistenFn = unlisten;
    });

    return () => {
      if (unlistenFn) {
        unlistenFn();
      }
    };
  }, []);

  // Quick translate current clipboard text
  const handleTranslateClipboardNow = useCallback(async () => {
    await enqueueTask('clipboard', t('ocr.taskLabelClipboard'), async () => {
      setStatusMessage(t('ocr.statusReadingClipboard'));
      try {
        const clipText = await readTextFromClipboard();
        if (!clipText || !clipText.trim()) {
          setStatusMessage(t('ocr.statusClipboardEmpty'));
          onShowToast?.(t('ocr.toastClipboardEmpty'), 'info');
          return;
        }
        setOcrText(clipText);
        await executeTranslationRef.current(clipText);
      } catch (err) {
        console.error('Failed to read clipboard:', err);
        setStatusMessage(t('ocr.statusClipboardError', { error: String(err) }));
      }
    });
  }, [enqueueTask, setOcrText, setStatusMessage, onShowToast, t]);

  // Debounced live translation in text mode when 'live' mode is selected
  useEffect(() => {
    if (inputMode !== 'text') return;
    if (settings.translation?.text_translation_mode !== 'live') return;
    if (!ocrText || !ocrText.trim()) return;

    const timer = setTimeout(() => {
      void runTranslationRef.current(ocrText);
    }, 600);

    return () => clearTimeout(timer);
  }, [ocrText, inputMode, settings.translation?.text_translation_mode]);

  // Listen for background clipboard capture events
  const lastClipboardTextRef = useRef<string>('');
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<ClipboardCapturedPayload>('clipboard-text-captured', (event) => {
      const { text, autoTranslate } = event.payload;
      if (!text || !text.trim()) return;

      const trimmed = text.trim();
      if (
        settings.translation?.clipboard_dedup !== false &&
        lastClipboardTextRef.current === trimmed
      ) {
        return;
      }
      lastClipboardTextRef.current = trimmed;

      if (settings.translation?.clipboard_ignore_code) {
        if (
          trimmed.startsWith('http://') ||
          trimmed.startsWith('https://') ||
          /^(?:\{[\s\S]*\}|\[[\s\S]*\]|<\?xml|<html)/.test(trimmed)
        ) {
          return;
        }
      }

      let processed = text;
      const cleanRule = settings.translation?.clipboard_clean_rule || 'join_broken_lines';
      if (cleanRule === 'join_broken_lines') {
        processed = processed
          .split(/\r?\n/)
          .reduce((acc, line) => {
            const l = line.trim();
            if (!l) return acc ? `${acc}\n\n` : '';
            if (!acc || acc.endsWith('\n\n')) return acc + l;
            if (acc.endsWith('-')) return acc.slice(0, -1) + l;
            return `${acc} ${l}`;
          }, '')
          .trim();
      } else if (cleanRule === 'clean_spaces') {
        processed = processed.replace(/[ \t]+/g, ' ').trim();
      }

      setOcrText(processed);
      const isAutoMode = (settings.translation?.clipboard_reaction_mode || 'auto') === 'auto';
      if (autoTranslate || isAutoMode) {
        void runTranslationRef.current(processed);
      } else {
        setStatusMessage(t('ocr.statusClipboardCaptured', { count: processed.length }));
      }
    }).then((un) => {
      unlisten = un;
    });

    return () => {
      if (unlisten) unlisten();
    };
  }, [settings.translation, setOcrText, setStatusMessage, t]);

  // Stable ROI Change Detection polling loop
  const handleOcrResultRef = useRef(handleOcrResult);
  useEffect(() => {
    handleOcrResultRef.current = handleOcrResult;
  });

  useEffect(() => {
    if (!isWatchingRoi) return;
    if (inputMode !== 'screen') {
      queueMicrotask(() => setIsWatchingRoi(false));
      return;
    }

    const controller = new AbortController();

    const poll = async () => {
      if (controller.signal.aborted || watchInFlightRef.current) return;
      watchInFlightRef.current = true;
      try {
        // Fast-path: use Rust pixel-level dHash + luma grid probe BEFORE running OCR
        const x1 = settings.ocr.last_ocr_x || 0;
        const y1 = settings.ocr.last_ocr_y || 0;
        const x2 = settings.ocr.last_ocr_x2 || 0;
        const y2 = settings.ocr.last_ocr_y2 || 0;
        if (x2 > x1 && y2 > y1) {
          const probe = await api.probeRoiChange(x1, y1, x2, y2);
          if (controller.signal.aborted) return;
          const mappedStatus =
            probe.status === 'Initial'
              ? 'initial'
              : probe.status === 'Unchanged'
                ? 'unchanged'
                : probe.status === 'Animating'
                  ? 'changing'
                  : 'triggered';
          setWatchStatus(mappedStatus);
          if (!probe.should_run_ocr) {
            return;
          }
        }

        const engineParam = isMultiOcr ? undefined : activeSingleOcrEngine;
        const multiEnginesParam = isMultiOcr
          ? selectedMultiOcrEngines.length > 0
            ? selectedMultiOcrEngines
            : ['windows_ocr', 'google_free', 'rapid_ocr']
          : undefined;
        const t0 = performance.now();
        const res = await api.ocrLastSavedArea(
          settings.translation.source_language,
          engineParam,
          multiEnginesParam
        );
        if (controller.signal.aborted) return;

        if (res.recognized_text.trim()) {
          const ocrMs = Math.round(performance.now() - t0);
          setPerfMetrics((prev) => ({ ...prev, ocrMs }));
          await handleOcrResultRef.current(
            res.recognized_text,
            res.image_base64,
            ocrMs,
            res.multi_results,
            res.bounds,
            res.lines,
            res.color_profile
          );
        }
      } catch {
        // Silently ignore transient capture errors during watch loop
      } finally {
        watchInFlightRef.current = false;
      }
    };

    const timer = setInterval(() => {
      void poll();
    }, 550);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [
    isWatchingRoi,
    inputMode,
    isMultiOcr,
    activeSingleOcrEngine,
    selectedMultiOcrEngines,
    settings.translation.source_language,
    settings.ocr.last_ocr_x,
    settings.ocr.last_ocr_y,
    settings.ocr.last_ocr_x2,
    settings.ocr.last_ocr_y2,
    setPerfMetrics,
  ]);

  return {
    handleStart,
    handleRegionSelected,
    handleOcrResult,
    handleReRunOcr,
    executeTranslation,
    runTranslation,
    handleTranslateClipboardNow,
    tmEnabled,
    toggleTmEnabled,
    clearTmCache,
    tmStats,
    lastTmHit,
    isWatchingRoi,
    watchStatus,
    toggleWatchRoi,
    stopWatchRoi,
    rollingContextEnabled,
    rollingContextCount,
    setRollingContextEnabled,
    toggleRollingContextEnabled,
    clearRollingContext,
    fallbackProviders,
    updateFallbackProviders,
    lastFailoverNotice,
  };
}
