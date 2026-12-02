import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Crop,
  FileAudio,
  FlaskConical,
  ImagePlus,
  Loader2,
  Mic,
  Play,
  Square,
  Volume2,
} from 'lucide-react';
import type { AppSettings } from '../../types';
import { api } from '../../api/tauri';
import { useTranslation } from '../../i18n';
import { soundEffects } from '../../shared-ui';
import { LanguageSelect } from '../common/LanguageSelect';
import { normalizeLanguageCode } from '../../utils/languages';
import { cancelSpeech, speakText } from '../../utils/speech';
import { logger } from '../../services/logger';
import { formatModelBytes } from '../../utils/modelCenter';
import { readImageFileAsDataUrl, stripDataUrlPrefix } from '../../utils/imageClipboard';
import {
  createTtsAudioPlayer,
  executeOcrBase64Test,
  executeOcrSnipTest,
  executeSynthesizedTtsTest,
  executeTranslatorSingleTest,
  isWebSpeechTtsProvider,
  renderOcrTestImageBase64,
  runWebSpeechTtsTest,
  timed,
  type TestFeedbackState,
} from './engineTestHelpers';
import { useSttCaptureTest } from './hooks/useSttCaptureTest';
import { ModelMissingNotice, TestFeedbackBanner } from './EngineTestSections';
import type { UnifiedPluginItem } from './settingsPluginMetadata';
import type { PluginReadinessInfo } from './tabs/PluginsSettingsTab';

export interface PluginInteractiveTestSectionProps {
  plugin: UnifiedPluginItem;
  formData: AppSettings;
  readiness: PluginReadinessInfo;
  onJumpToConfig?: () => void;
  onDownloadModel?: (engine: string, modelId: string) => void;
  isDownloadingModel?: boolean;
  modelReq?: { engine: string; modelId: string; isBinaryTool?: boolean };
}

function extractAudioExtension(fileName: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(fileName.trim());
  const ext = match ? match[1].toLowerCase() : 'wav';
  return ext || 'wav';
}

export const PluginInteractiveTestSection: React.FC<PluginInteractiveTestSectionProps> = ({
  plugin,
  formData,
  readiness,
  onJumpToConfig,
  onDownloadModel,
  isDownloadingModel = false,
  modelReq,
}) => {
  const { t } = useTranslation();

  // Common state
  const [isRunning, setIsRunning] = useState(false);
  const [feedback, setFeedback] = useState<TestFeedbackState | null>(null);

  // Translator inputs
  const [transText, setTransText] = useState(
    'Hello! This is a live translation test in Visiglot.'
  );
  const [transFromLang, setTransFromLang] = useState(() =>
    normalizeLanguageCode(formData.translation?.source_language || 'auto')
  );
  const [transToLang, setTransToLang] = useState(() => {
    const code = normalizeLanguageCode(formData.translation?.target_language || 'pl');
    return code === 'auto' ? 'pl' : code;
  });

  // OCR inputs
  const [ocrText, setOcrText] = useState('Visiglot OCR Test 2026');
  const [ocrLang, setOcrLang] = useState(() =>
    normalizeLanguageCode(formData.translation?.source_language || 'auto')
  );
  const [ocrMode, setOcrMode] = useState<'sample' | 'snip' | 'file' | null>(null);
  const ocrFileInputRef = useRef<HTMLInputElement | null>(null);

  // TTS inputs & audio playback
  const [ttsText, setTtsText] = useState(() => t('settings.ttsDefaultSampleText'));
  const [ttsLang, setTtsLang] = useState(() => {
    const raw = normalizeLanguageCode(
      formData.speech?.language && formData.speech.language !== 'auto'
        ? formData.speech.language
        : formData.translation?.target_language || 'pl'
    );
    return raw === 'auto' ? 'pl' : raw;
  });
  const [isPlayingTts, setIsPlayingTts] = useState(false);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);

  // STT inputs & recording
  const [sttLang, setSttLang] = useState(() =>
    normalizeLanguageCode(formData.speech?.language || 'auto')
  );
  const sttFileInputRef = useRef<HTMLInputElement | null>(null);
  const audioBlobUrlRef = useRef<string | null>(null);

  const {
    isRecording: isRecordingStt,
    isTranscribing: isTranscribingStt,
    seconds: sttSeconds,
    startRecording: startSttRecording,
    finishRecording: finishSttRecording,
    cancelRecording: cancelSttRecording,
  } = useSttCaptureTest({
    logSource: 'PluginInteractiveTest',
    includeAudioPreview: true,
    quoteSuccessMessage: false,
    playSuccess: () => soundEffects.playSuccessChime(),
    playError: () => soundEffects.playErrorTone(),
    onFeedback: setFeedback,
    t,
  });
  const isBusy = isRunning || isTranscribingStt;

  const revokeAudioBlobUrl = useCallback(() => {
    if (audioBlobUrlRef.current) {
      URL.revokeObjectURL(audioBlobUrlRef.current);
      audioBlobUrlRef.current = null;
    }
  }, []);

  const stopTtsPlayback = useCallback(() => {
    cancelSpeech();
    if (ttsAudioRef.current) {
      ttsAudioRef.current.onended = null;
      ttsAudioRef.current.onerror = null;
      ttsAudioRef.current.pause();
      ttsAudioRef.current.currentTime = 0;
      ttsAudioRef.current = null;
    }
    setIsPlayingTts(false);
  }, []);

  useEffect(() => {
    return () => {
      stopTtsPlayback();
      cancelSttRecording();
      revokeAudioBlobUrl();
    };
  }, [stopTtsPlayback, cancelSttRecording, revokeAudioBlobUrl]);

  const syncSettingsToBackend = useCallback(async () => {
    try {
      await api.saveSettings(formData);
    } catch (err) {
      logger.warn('PluginInteractiveTest', 'Failed to pre-sync settings before test', err);
    }
  }, [formData]);

  // ---------------- Translator handler ----------------
  const handleRunTranslatorTest = async () => {
    if (isRunning) return;
    setIsRunning(true);
    setFeedback(null);

    try {
      const providerId = plugin.type === 'dynamic' ? `dynamic:${plugin.id}` : plugin.id;
      const next = await executeTranslatorSingleTest({
        sample: transText,
        fromLang: transFromLang,
        toLang: transToLang,
        providerId,
        providerName: plugin.name,
        includeCopyText: true,
        beforeRun: syncSettingsToBackend,
        deps: {
          translateText: api.translateText,
          playSuccess: () => soundEffects.playSuccessChime(),
          playError: () => soundEffects.playErrorTone(),
          t,
        },
      });
      setFeedback(next);
    } finally {
      setIsRunning(false);
    }
  };

  // ---------------- OCR handlers ----------------
  const targetOcrEngineId = plugin.type === 'dynamic' ? `dynamic:${plugin.id}` : plugin.id;

  const runOcrWithBase64 = async (
    base64: string,
    previewUrl: string,
    mode: 'sample' | 'file'
  ) => {
    setIsRunning(true);
    setOcrMode(mode);
    setFeedback(null);

    try {
      const next = await executeOcrBase64Test({
        base64,
        previewImageUrl: previewUrl,
        lang: ocrLang,
        engineId: targetOcrEngineId,
        engineName: plugin.name,
        includeCopyText: true,
        beforeRun: syncSettingsToBackend,
        deps: {
          ocrImageBase64: api.ocrImageBase64,
          playSuccess: () => soundEffects.playSuccessChime(),
          playError: () => soundEffects.playErrorTone(),
          t,
        },
      });
      setFeedback(next);
    } finally {
      setIsRunning(false);
      setOcrMode(null);
    }
  };

  const handleRunOcrSample = async () => {
    if (isRunning) return;
    try {
      const rendered = renderOcrTestImageBase64(ocrText);
      await runOcrWithBase64(rendered.base64, rendered.dataUrl, 'sample');
    } catch (err) {
      soundEffects.playErrorTone();
      setFeedback({
        type: 'error',
        title: t('settings.ocrTestErrorTitle', { engine: plugin.name }),
        message: String(err),
      });
    }
  };

  const handleRunOcrSnip = async () => {
    if (isRunning) return;
    setIsRunning(true);
    setOcrMode('snip');
    setFeedback({
      type: 'info',
      title: t('settings.ocrTestSnipHintTitle'),
      message: t('settings.ocrTestSnipHintDesc'),
    });

    try {
      const next = await executeOcrSnipTest({
        lang: ocrLang,
        engineId: targetOcrEngineId,
        engineName: plugin.name,
        includeCopyText: true,
        beforeRun: syncSettingsToBackend,
        deps: {
          startInteractiveSnipping: api.startInteractiveSnipping,
          playSuccess: () => soundEffects.playSuccessChime(),
          playError: () => soundEffects.playErrorTone(),
          t,
        },
      });
      setFeedback(next);
    } finally {
      setIsRunning(false);
      setOcrMode(null);
    }
  };

  const handleOcrFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isRunning) return;
    try {
      const dataUrl = await readImageFileAsDataUrl(file);
      const base64 = stripDataUrlPrefix(dataUrl);
      await runOcrWithBase64(base64, dataUrl, 'file');
    } catch (err) {
      soundEffects.playErrorTone();
      setFeedback({
        type: 'error',
        title: t('settings.ocrTestErrorTitle', { engine: plugin.name }),
        message: String(err),
      });
    }
  };

  // ---------------- TTS handler ----------------
  const handleRunTtsTest = async () => {
    if (isPlayingTts) {
      stopTtsPlayback();
      return;
    }
    if (isBusy) return;

    const sample = ttsText.trim();
    if (!sample) {
      soundEffects.playErrorTone();
      setFeedback({
        type: 'error',
        title: t('settings.ttsSynthesisErrorTitle'),
        message: t('plugin.interactiveTestEmptyTtsInput'),
      });
      return;
    }

    const providerId = plugin.id;
    if (isWebSpeechTtsProvider(providerId)) {
      setIsPlayingTts(true);
      setFeedback(null);
      runWebSpeechTtsTest({
        text: sample,
        lang: ttsLang,
        tts: formData.tts,
        onComplete: (fb) => {
          setIsPlayingTts(false);
          setFeedback(fb);
        },
        deps: {
          speakText,
          playError: () => soundEffects.playErrorTone(),
          t,
        },
      });
      return;
    }

    setIsRunning(true);
    setFeedback(null);

    try {
      const res = await executeSynthesizedTtsTest({
        text: sample,
        lang: ttsLang,
        providerId,
        tts: formData.tts,
        includeAudioPreview: true,
        beforeRun: syncSettingsToBackend,
        deps: {
          synthesizeSpeech: api.synthesizeSpeech,
          playError: () => soundEffects.playErrorTone(),
          t,
        },
      });

      if (!res.ok) {
        setFeedback(res.feedback);
        return;
      }

      const audio = createTtsAudioPlayer(res.dataUrl, formData.tts, {
        onEnded: () => {
          if (ttsAudioRef.current === audio) {
            ttsAudioRef.current = null;
          }
          setIsPlayingTts(false);
        },
        onError: () => {
          if (ttsAudioRef.current === audio) {
            ttsAudioRef.current = null;
          }
          setIsPlayingTts(false);
        },
      });
      ttsAudioRef.current = audio;

      setFeedback(res.feedback);
      setIsPlayingTts(true);
      try {
        await audio.play();
      } catch {
        setIsPlayingTts(false);
      }
    } finally {
      setIsRunning(false);
    }
  };

  // ---------------- Speech (STT) handlers ----------------
  const sttIdLower = plugin.id.toLowerCase();
  const isBrowserWebSpeech = sttIdLower === 'webspeech' || sttIdLower === 'edge';
  const isChromeSpeech =
    sttIdLower === 'chrome_speech' ||
    sttIdLower === 'chromespeech' ||
    sttIdLower === 'chromewebspeech';
  const isBrowserOnlyStt = isBrowserWebSpeech || isChromeSpeech;

  const handleToggleSttRecord = async () => {
    if (isRecordingStt) {
      await finishSttRecording({
        providerId: plugin.id,
        providerName: plugin.name,
        lang: sttLang,
      });
      return;
    }
    if (isBusy) return;

    const isEdge = sttIdLower === 'edge';
    const targetLang = sttLang === 'auto' ? 'pl-PL' : sttLang;

    await startSttRecording({
      providerId: plugin.id,
      providerName: plugin.name,
      lang: sttLang,
      chromeLang: targetLang,
      webSpeechLang: targetLang,
      edgeCheckLang: targetLang,
      isEdge,
      speechSettings: formData.speech,
      edgeOptions: isBrowserWebSpeech
        ? {
            processLocally: isEdge || Boolean(formData.speech?.edge_process_locally),
            quality: formData.speech?.edge_quality || 'dictation',
          }
        : undefined,
      beforeStart: !isBrowserOnlyStt ? syncSettingsToBackend : undefined,
      onBeforeStartNew: revokeAudioBlobUrl,
    });
  };

  const handleSttFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isBusy || isRecordingStt) return;

    revokeAudioBlobUrl();
    const objectUrl = URL.createObjectURL(file);
    audioBlobUrlRef.current = objectUrl;
    const ext = extractAudioExtension(file.name);

    setIsRunning(true);
    setFeedback({
      type: 'info',
      title: t('settings.sttTranscribingTitle'),
      message: t('settings.sttTranscribingDesc', { provider: plugin.name }),
      audioUrl: objectUrl,
    });

    try {
      await syncSettingsToBackend();
      const base64 = stripDataUrlPrefix(await readImageFileAsDataUrl(file));
      const { value: transcript, elapsedMs } = await timed(() =>
        api.transcribeAudio(base64, ext, sttLang, plugin.id)
      );
      const trimmed = transcript.trim();
      if (!trimmed) {
        soundEffects.playErrorTone();
        setFeedback({
          type: 'error',
          title: t('settings.sttNoTextTitle'),
          message: t('settings.sttNoTextDesc'),
          durationMs: elapsedMs,
          audioUrl: objectUrl,
          audioMeta: `${file.name} • ${formatModelBytes(file.size)}`,
        });
      } else {
        soundEffects.playSuccessChime();
        setFeedback({
          type: 'success',
          title: t('settings.sttSuccessTitle', { provider: plugin.name }),
          message: trimmed,
          durationMs: elapsedMs,
          copyText: trimmed,
          audioUrl: objectUrl,
          audioMeta: `${file.name} • ${formatModelBytes(file.size)}`,
        });
      }
    } catch (err) {
      soundEffects.playErrorTone();
      setFeedback({
        type: 'error',
        title: t('settings.sttErrorTitle', { provider: plugin.name }),
        message: String(err),
        audioUrl: objectUrl,
      });
    } finally {
      setIsRunning(false);
    }
  };

  // ---------------- Readiness Callout ----------------
  const showReadinessNotice = readiness.status !== 'ready';

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-semibold text-[var(--fg-heading)] flex items-center gap-2">
          <FlaskConical size={15} className="text-[var(--accent)]" />
          <span>{t('plugin.interactiveTestSection')}</span>
        </div>
        <span className="text-[11px] text-[var(--fg-dim)]">
          {t('plugin.interactiveTestSubtitle')}
        </span>
      </div>

      <div className="chatgpt-card">
        {showReadinessNotice && (
          <ModelMissingNotice
            title={readiness.label}
            description={readiness.hint}
            inlineDescription
            containerClassName="px-4 py-3 border-b border-[var(--border)]/45"
            onDownloadModel={
              readiness.status === 'needs_model' && modelReq && onDownloadModel
                ? () => onDownloadModel(modelReq.engine, modelReq.modelId)
                : undefined
            }
            isDownloadingModel={isDownloadingModel}
            secondaryAction={
              onJumpToConfig
                ? {
                    label: t('plugin.interactiveTestGoToConfig'),
                    onClick: onJumpToConfig,
                  }
                : undefined
            }
          />
        )}

        {/* TRANSLATOR SANDBOX */}
        {plugin.category === 'translator' && (
          <>
            <div className="chatgpt-setting-row items-start">
              <div className="flex-1 min-w-0 pe-4">
                <div className="text-[13.5px] font-medium text-[var(--fg-heading)]">
                  {t('plugin.interactiveTestTranslatorInputLabel')}
                </div>
                <div className="text-xs text-[var(--fg-dim)] mt-0.5 leading-relaxed">
                  {t('plugin.interactiveTestTranslatorInputDesc')}
                </div>
              </div>
              <div className="w-full sm:w-80 shrink-0">
                <textarea
                  rows={2}
                  value={transText}
                  onChange={(e) => setTransText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleRunTranslatorTest();
                    }
                  }}
                  placeholder={t('settings.translationTestSamplePlaceholder')}
                  className="form-input text-xs w-full resize-y"
                />
              </div>
            </div>

            <div className="chatgpt-setting-row flex-wrap gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                <LanguageSelect
                  value={transFromLang}
                  onChange={setTransFromLang}
                  includeAuto={true}
                  className="w-40"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (transFromLang === 'auto') return;
                    const prevFrom = transFromLang;
                    setTransFromLang(transToLang);
                    setTransToLang(prevFrom);
                  }}
                  disabled={transFromLang === 'auto'}
                  className="btn-secondary !p-2 disabled:opacity-40"
                  title={t('tooltips.swapLanguages')}
                >
                  <ArrowLeftRight size={13} />
                </button>
                <LanguageSelect
                  value={transToLang}
                  onChange={setTransToLang}
                  includeAuto={false}
                  className="w-40"
                />
              </div>

              <button
                type="button"
                onClick={handleRunTranslatorTest}
                disabled={isRunning}
                className="btn-accent text-xs !py-1.5 !px-3.5 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isRunning ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Play size={13} />
                )}
                <span>
                  {isRunning
                    ? t('settings.translationTesting')
                    : t('plugin.interactiveTestRunTranslatorBtn')}
                </span>
              </button>
            </div>
          </>
        )}

        {/* OCR SANDBOX */}
        {plugin.category === 'ocr' && (
          <>
            <div className="chatgpt-setting-row">
              <div className="flex-1 min-w-0 pe-4">
                <div className="text-[13.5px] font-medium text-[var(--fg-heading)]">
                  {t('plugin.interactiveTestOcrInputLabel')}
                </div>
                <div className="text-xs text-[var(--fg-dim)] mt-0.5 leading-relaxed">
                  {t('plugin.interactiveTestOcrInputDesc')}
                </div>
              </div>
              <div className="shrink-0 flex items-center gap-2">
                <input
                  type="text"
                  value={ocrText}
                  onChange={(e) => setOcrText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleRunOcrSample();
                    }
                  }}
                  placeholder={t('settings.ocrTestSamplePlaceholder')}
                  className="form-input text-xs w-64 sm:w-72"
                />
              </div>
            </div>

            <div className="chatgpt-setting-row flex-wrap gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs text-[var(--fg-dim)]">
                  {t('plugin.interactiveTestLangLabel')}:
                </span>
                <LanguageSelect
                  value={ocrLang}
                  onChange={setOcrLang}
                  includeAuto={true}
                  className="w-40"
                />
              </div>

              <div className="flex items-center gap-2 flex-wrap justify-end">
                <input
                  ref={ocrFileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/bmp,image/*"
                  onChange={handleOcrFileSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => ocrFileInputRef.current?.click()}
                  disabled={isRunning}
                  className="btn-secondary text-xs !py-1.5 !px-3 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {ocrMode === 'file' ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <ImagePlus size={13} />
                  )}
                  <span>{t('plugin.interactiveTestUploadImageBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleRunOcrSnip}
                  disabled={isRunning}
                  className="btn-secondary text-xs !py-1.5 !px-3 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {ocrMode === 'snip' ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Crop size={13} />
                  )}
                  <span>
                    {ocrMode === 'snip'
                      ? t('settings.ocrTestSnipping')
                      : t('settings.ocrTestSnipBtn')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleRunOcrSample}
                  disabled={isRunning}
                  className="btn-accent text-xs !py-1.5 !px-3.5 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {ocrMode === 'sample' ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Play size={13} />
                  )}
                  <span>
                    {ocrMode === 'sample'
                      ? t('settings.ocrTesting')
                      : t('settings.ocrTestBtn')}
                  </span>
                </button>
              </div>
            </div>
          </>
        )}

        {/* TTS SANDBOX */}
        {plugin.category === 'tts' && (
          <>
            <div className="chatgpt-setting-row items-start">
              <div className="flex-1 min-w-0 pe-4">
                <div className="text-[13.5px] font-medium text-[var(--fg-heading)]">
                  {t('plugin.interactiveTestTtsInputLabel')}
                </div>
                <div className="text-xs text-[var(--fg-dim)] mt-0.5 leading-relaxed">
                  {t('plugin.interactiveTestTtsInputDesc')}
                </div>
              </div>
              <div className="w-full sm:w-80 shrink-0">
                <textarea
                  rows={2}
                  value={ttsText}
                  onChange={(e) => setTtsText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleRunTtsTest();
                    }
                  }}
                  placeholder={t('settings.ttsSampleTextPlaceholder')}
                  className="form-input text-xs w-full resize-y"
                />
              </div>
            </div>

            <div className="chatgpt-setting-row flex-wrap gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs text-[var(--fg-dim)]">
                  {t('plugin.interactiveTestLangLabel')}:
                </span>
                <LanguageSelect
                  value={ttsLang}
                  onChange={setTtsLang}
                  includeAuto={false}
                  className="w-40"
                />
              </div>

              <button
                type="button"
                onClick={handleRunTtsTest}
                disabled={isRunning}
                className={`text-xs !py-1.5 !px-3.5 flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                  isPlayingTts
                    ? 'btn-secondary border-teal-400 text-teal-400'
                    : 'btn-accent'
                }`}
              >
                {isRunning ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : isPlayingTts ? (
                  <Square size={13} />
                ) : (
                  <Volume2 size={13} />
                )}
                <span>
                  {isRunning
                    ? t('plugin.interactiveTestSynthesizing')
                    : isPlayingTts
                    ? t('settings.ttsStopPreviewBtn')
                    : t('plugin.interactiveTestListenTtsBtn')}
                </span>
              </button>
            </div>
          </>
        )}

        {/* SPEECH (STT) SANDBOX */}
        {plugin.category === 'speech' && (
          <div className="chatgpt-setting-row flex-wrap gap-3">
            <div className="flex-1 min-w-[200px] pe-2">
              <div className="text-[13.5px] font-medium text-[var(--fg-heading)]">
                {t('plugin.interactiveTestSttLabel')}
              </div>
              <div className="text-xs text-[var(--fg-dim)] mt-0.5 leading-relaxed">
                {isBrowserOnlyStt
                  ? t('plugin.interactiveTestSttBrowserDesc')
                  : t('plugin.interactiveTestSttDesc')}
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap justify-end">
              <LanguageSelect
                value={sttLang}
                onChange={setSttLang}
                includeAuto={true}
                className="w-40"
              />
              {!isBrowserOnlyStt && (
                <>
                  <input
                    ref={sttFileInputRef}
                    type="file"
                    accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a,.webm"
                    onChange={handleSttFileSelected}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => sttFileInputRef.current?.click()}
                    disabled={isBusy || isRecordingStt}
                    className="btn-secondary text-xs !py-1.5 !px-3 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <FileAudio size={13} />
                    <span>{t('plugin.interactiveTestUploadAudioBtn')}</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleToggleSttRecord}
                disabled={isBusy && !isRecordingStt}
                className={`text-xs !py-1.5 !px-3.5 flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                  isRecordingStt
                    ? 'btn-secondary border-red-400 text-red-400 animate-pulse'
                    : 'btn-accent'
                }`}
              >
                {isBusy && !isRecordingStt ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : isRecordingStt ? (
                  <Square size={13} />
                ) : (
                  <Mic size={13} />
                )}
                <span>
                  {isRecordingStt
                    ? t('settings.speechRecordingStop', { seconds: sttSeconds })
                    : t('settings.speechRecordAndTest')}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* RESULT BANNER */}
        {feedback && (
          <TestFeedbackBanner
            feedback={feedback}
            containerClassName="px-4 py-3 border-t border-[var(--border)]/45"
            previewMaxHeightClass="max-h-24"
          />
        )}
      </div>
    </div>
  );
};
