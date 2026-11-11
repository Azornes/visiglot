import { useState, type ReactNode } from 'react';
import { Play, Loader2, CheckCircle2, XCircle, Info, Crop, AlertTriangle, Download } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { api } from '../../api/tauri';
import { soundEffects } from '../../utils/soundEffects';
import {
  canonicalizeOcrId,
  getOcrDisplayName,
  getTranslatorDisplayName,
} from '../../utils/engineCategories';
import type { DynamicExtensionInfo, SubtitleEntry } from '../../types';

interface TestFeedbackState {
  type: 'success' | 'error' | 'info';
  title: string;
  message: string;
  durationMs?: number;
  previewDataUrl?: string;
}

async function timed<T>(task: () => Promise<T>): Promise<{ value: T; elapsedMs: number }> {
  const start = performance.now();
  const value = await task();
  return { value, elapsedMs: Math.round(performance.now() - start) };
}

function formatSrtSeconds(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `00:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},000`;
}

/**
 * Renders high-contrast sample text onto an offscreen canvas PNG for live OCR engine testing.
 */
function renderOcrTestImageBase64(text: string): { base64: string; dataUrl: string } {
  const cleanText = text.trim() || 'Visiglot OCR Test 2026';
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  const fontSpec = '600 32px "Segoe UI", "Microsoft YaHei", "Meiryo", Arial, sans-serif';
  ctx.font = fontSpec;
  const lines = cleanText.split(/\r?\n/).filter((l) => l.length > 0);
  const measuredWidths = lines.map((line) => ctx.measureText(line).width);
  const maxTextWidth = Math.max(220, ...measuredWidths);

  const paddingX = 48;
  const paddingY = 36;
  const lineHeight = 44;
  canvas.width = Math.max(420, Math.min(1800, Math.ceil(maxTextWidth + paddingX * 2)));
  canvas.height = Math.max(116, Math.ceil(lines.length * lineHeight + paddingY * 2));

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.font = fontSpec;
  ctx.fillStyle = '#111111';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const startY = canvas.height / 2 - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, idx) => {
    ctx.fillText(line, canvas.width / 2, startY + idx * lineHeight);
  });

  const dataUrl = canvas.toDataURL('image/png');
  const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
  return { base64, dataUrl };
}

function resolveTranslatorLabel(
  rawId: string,
  dynamicTranslators: DynamicExtensionInfo[] = []
): string {
  const cleanId = rawId.trim();
  const dynMatch = dynamicTranslators.find(
    (d) => d.id.toLowerCase() === cleanId.replace(/^dynamic:/i, '').toLowerCase()
  );
  if (dynMatch) return dynMatch.name;
  if (cleanId.toLowerCase() === 'googlefree') return 'Google Translate';
  return getTranslatorDisplayName(cleanId);
}

function resolveOcrLabel(
  rawId: string,
  dynamicOcrEngines: DynamicExtensionInfo[] = []
): string {
  const canonical = canonicalizeOcrId(rawId);
  const dynMatch = dynamicOcrEngines.find(
    (d) =>
      d.id.toLowerCase() === rawId.replace(/^dynamic:/i, '').toLowerCase() ||
      d.id.toLowerCase() === canonical.toLowerCase()
  );
  if (dynMatch) return dynMatch.name;
  return getOcrDisplayName(canonical);
}

function TestFeedbackBanner({ feedback }: { feedback: TestFeedbackState }) {
  const boxClass =
    feedback.type === 'success'
      ? 'border-emerald-500/35 bg-emerald-500/[0.06]'
      : feedback.type === 'error'
      ? 'border-red-500/35 bg-red-500/[0.06]'
      : 'border-[var(--border)] bg-[var(--control-bg)]/45';

  const icon =
    feedback.type === 'success' ? (
      <CheckCircle2 size={14} className="text-emerald-500 shrink-0 mt-0.5" />
    ) : feedback.type === 'error' ? (
      <XCircle size={14} className="text-red-500 shrink-0 mt-0.5" />
    ) : (
      <Info size={14} className="text-[var(--accent)] shrink-0 mt-0.5" />
    );

  return (
    <div className="px-4 py-3">
      <div className={`p-3 rounded-lg border text-xs space-y-1.5 ${boxClass}`}>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            {icon}
            <span className="font-semibold text-[var(--fg-heading)] leading-snug">
              {feedback.title}
            </span>
          </div>
          {feedback.durationMs !== undefined && (
            <span className="text-[11px] font-mono text-[var(--fg-dim)] shrink-0">
              {feedback.durationMs} ms
            </span>
          )}
        </div>
        <div className="text-[var(--fg)] whitespace-pre-wrap break-words select-text leading-relaxed ps-5">
          {feedback.message}
        </div>
        {feedback.previewDataUrl && (
          <div className="ps-5 pt-1">
            <img
              src={feedback.previewDataUrl}
              alt="OCR test sample"
              className="max-h-14 max-w-full rounded border border-[var(--border)] bg-white object-contain"
            />
          </div>
        )}
      </div>
    </div>
  );
}

interface TestCardLayoutProps {
  title: string;
  sampleLabel: string;
  sampleDesc: string;
  sampleValue: string;
  samplePlaceholder: string;
  onSampleChange: (value: string) => void;
  onSampleSubmit: () => void;
  runLabel: string;
  runDesc: string;
  runControls: ReactNode;
  notice?: ReactNode;
  feedback: TestFeedbackState | null;
}

function TestCardLayout({
  title,
  sampleLabel,
  sampleDesc,
  sampleValue,
  samplePlaceholder,
  onSampleChange,
  onSampleSubmit,
  runLabel,
  runDesc,
  runControls,
  notice,
  feedback,
}: TestCardLayoutProps) {
  return (
    <div className="space-y-2 pt-1">
      <div className="flex items-center justify-between px-0.5">
        <h3 className="text-xs font-semibold text-[var(--fg-dim)] uppercase tracking-wider">
          {title}
        </h3>
      </div>
      <div className="chatgpt-card">
        <div className="chatgpt-setting-row">
          <div className="flex-1 min-w-0 pe-4">
            <div className="text-[13.5px] font-medium text-[var(--fg-heading)] flex items-center gap-2">
              <span>{sampleLabel}</span>
            </div>
            <div className="text-xs text-[var(--fg-dim)] mt-0.5 leading-relaxed">
              {sampleDesc}
            </div>
          </div>
          <div className="shrink-0 flex items-center gap-2">
            <input
              type="text"
              value={sampleValue}
              onChange={(e) => onSampleChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onSampleSubmit();
                }
              }}
              placeholder={samplePlaceholder}
              className="form-input text-xs w-64 sm:w-72"
            />
          </div>
        </div>

        <div className="chatgpt-setting-row">
          <div className="flex-1 min-w-0 pe-4">
            <div className="text-[13.5px] font-medium text-[var(--fg-heading)] flex items-center gap-2">
              <span>{runLabel}</span>
            </div>
            <div className="text-xs text-[var(--fg-dim)] mt-0.5 leading-relaxed">
              {runDesc}
            </div>
          </div>
          <div className="shrink-0 flex items-center gap-2 flex-wrap justify-end">
            {runControls}
          </div>
        </div>

        {notice}

        {feedback && <TestFeedbackBanner feedback={feedback} />}
      </div>
    </div>
  );
}

export interface OcrTestSectionProps {
  activeEngine: string;
  sourceLanguage: string;
  isMultiEngine?: boolean;
  dynamicOcrEngines?: DynamicExtensionInfo[];
  isModelMissing?: boolean;
  missingReason?: string;
  onDownloadModel?: () => void;
  isDownloadingModel?: boolean;
}

/** Interactive test card for the active OCR engine inside Settings -> OCR. */
export function OcrTestSection({
  activeEngine,
  sourceLanguage,
  isMultiEngine = false,
  dynamicOcrEngines = [],
  isModelMissing = false,
  missingReason,
  onDownloadModel,
  isDownloadingModel = false,
}: OcrTestSectionProps) {
  const { t } = useTranslation();
  const [ocrTestText, setOcrTestText] = useState('Visiglot OCR Test 2026');
  const [isTestingOcr, setIsTestingOcr] = useState(false);
  const [ocrTestMode, setOcrTestMode] = useState<'sample' | 'snip' | null>(null);
  const [ocrFeedback, setOcrFeedback] = useState<TestFeedbackState | null>(null);

  const engineId = canonicalizeOcrId(activeEngine || 'windows_ocr');
  const engineName = resolveOcrLabel(activeEngine || 'windows_ocr', dynamicOcrEngines);
  const ocrLang = sourceLanguage || 'auto';

  const handleRunOcrSampleTest = async () => {
    if (isTestingOcr || isModelMissing) return;
    setIsTestingOcr(true);
    setOcrTestMode('sample');
    setOcrFeedback(null);

    let dataUrl: string | undefined;
    try {
      const rendered = renderOcrTestImageBase64(ocrTestText);
      dataUrl = rendered.dataUrl;
      const { value: recognized, elapsedMs: elapsed } = await timed(() =>
        api.ocrImageBase64(rendered.base64, ocrLang, engineId)
      );
      const trimmed = recognized.trim();

      if (!trimmed) {
        soundEffects.playErrorTone();
        setOcrFeedback({
          type: 'error',
          title: t('settings.ocrTestEmptyTitle', { engine: engineName }),
          message: t('settings.ocrTestEmptyDesc'),
          durationMs: elapsed,
          previewDataUrl: dataUrl,
        });
      } else {
        soundEffects.playSuccessChime();
        setOcrFeedback({
          type: 'success',
          title: t('settings.ocrTestSuccessTitle', { engine: engineName }),
          message: trimmed,
          durationMs: elapsed,
          previewDataUrl: dataUrl,
        });
      }
    } catch (err) {
      soundEffects.playErrorTone();
      setOcrFeedback({
        type: 'error',
        title: t('settings.ocrTestErrorTitle', { engine: engineName }),
        message: String(err),
        previewDataUrl: dataUrl,
      });
    } finally {
      setIsTestingOcr(false);
      setOcrTestMode(null);
    }
  };

  const handleRunOcrSnipTest = async () => {
    if (isTestingOcr || isModelMissing) return;
    setIsTestingOcr(true);
    setOcrTestMode('snip');
    setOcrFeedback({
      type: 'info',
      title: t('settings.ocrTestSnipHintTitle'),
      message: t('settings.ocrTestSnipHintDesc'),
    });

    try {
      const { value: res, elapsedMs: elapsed } = await timed(() =>
        api.startInteractiveSnipping(ocrLang, engineId, isMultiEngine ? [engineId] : undefined)
      );

      if (!res) {
        setOcrFeedback({
          type: 'info',
          title: t('settings.ocrTestSnipCancelledTitle'),
          message: t('settings.ocrTestSnipCancelledDesc'),
        });
        return;
      }

      const previewDataUrl = res.image_base64
        ? `data:image/png;base64,${res.image_base64}`
        : undefined;
      const multiFirst = res.multi_results?.[0];
      if (multiFirst && !multiFirst.success) {
        soundEffects.playErrorTone();
        setOcrFeedback({
          type: 'error',
          title: t('settings.ocrTestErrorTitle', { engine: engineName }),
          message: multiFirst.error || t('settings.ocrTestEmptyDesc'),
          durationMs: multiFirst.duration_ms || elapsed,
          previewDataUrl,
        });
        return;
      }

      const trimmed = (res.recognized_text || '').trim();
      if (!trimmed) {
        soundEffects.playErrorTone();
        setOcrFeedback({
          type: 'error',
          title: t('settings.ocrTestEmptyTitle', { engine: engineName }),
          message: t('settings.ocrTestEmptyDesc'),
          durationMs: elapsed,
          previewDataUrl,
        });
      } else {
        soundEffects.playSuccessChime();
        setOcrFeedback({
          type: 'success',
          title: t('settings.ocrTestSuccessTitle', { engine: engineName }),
          message: trimmed,
          durationMs: elapsed,
          previewDataUrl,
        });
      }
    } catch (err) {
      soundEffects.playErrorTone();
      setOcrFeedback({
        type: 'error',
        title: t('settings.ocrTestErrorTitle', { engine: engineName }),
        message: String(err),
      });
    } finally {
      setIsTestingOcr(false);
      setOcrTestMode(null);
    }
  };

  const disabledTooltip = isModelMissing
    ? missingReason || t('settings.ocrModelMissingDisabledTooltip', { engine: engineName })
    : undefined;

  return (
    <TestCardLayout
      title={t('settings.ocrTestSection')}
      sampleLabel={t('settings.ocrTestSampleLabel')}
      sampleDesc={t('settings.ocrTestSampleDesc')}
      sampleValue={ocrTestText}
      samplePlaceholder={t('settings.ocrTestSamplePlaceholder')}
      onSampleChange={setOcrTestText}
      onSampleSubmit={handleRunOcrSampleTest}
      runLabel={t('settings.ocrTestRunLabel')}
      runDesc={t('settings.ocrTestRunDesc', { engine: engineName })}
      feedback={ocrFeedback}
      notice={
        isModelMissing ? (
          <div className="px-4 py-2.5">
            <div className="p-3 rounded-lg border border-amber-500/35 bg-amber-500/[0.08] text-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <AlertTriangle size={15} className="text-amber-500 shrink-0" />
                <div className="space-y-0.5 min-w-0">
                  <div className="font-semibold text-[var(--fg-heading)]">
                    {t('settings.ocrModelMissingTitle')}
                  </div>
                  <div className="text-[11px] text-[var(--fg-dim)] leading-relaxed">
                    {missingReason || t('settings.ocrModelMissingNotice', { engine: engineName })}
                  </div>
                </div>
              </div>
              {onDownloadModel && (
                <button
                  type="button"
                  onClick={onDownloadModel}
                  disabled={isDownloadingModel}
                  className="shrink-0 btn-accent text-xs !py-1 !px-2.5 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isDownloadingModel ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Download size={12} />
                  )}
                  <span>
                    {isDownloadingModel
                      ? t('settings.downloadingModel')
                      : t('settings.downloadModel')}
                  </span>
                </button>
              )}
            </div>
          </div>
        ) : null
      }
      runControls={
        <>
          <button
            type="button"
            onClick={handleRunOcrSnipTest}
            disabled={isTestingOcr || isModelMissing}
            title={disabledTooltip}
            className={`btn-secondary text-xs !py-1.5 !px-3 flex items-center gap-1.5 ${
              isModelMissing ? 'opacity-50 cursor-not-allowed' : ''
            }`}
          >
            {ocrTestMode === 'snip' ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Crop size={13} />
            )}
            <span>
              {ocrTestMode === 'snip'
                ? t('settings.ocrTestSnipping')
                : t('settings.ocrTestSnipBtn')}
            </span>
          </button>
          <button
            type="button"
            onClick={handleRunOcrSampleTest}
            disabled={isTestingOcr || isModelMissing}
            title={disabledTooltip}
            className={`btn-secondary text-xs !py-1.5 !px-3 flex items-center gap-1.5 ${
              isModelMissing ? 'opacity-50 cursor-not-allowed' : ''
            }`}
          >
            {ocrTestMode === 'sample' ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Play size={13} />
            )}
            <span>
              {ocrTestMode === 'sample'
                ? t('settings.ocrTesting')
                : t('settings.ocrTestBtn')}
            </span>
          </button>
        </>
      }
    />
  );
}

export interface TranslationTestSectionProps {
  activeProvider: string;
  normalizedProvider: string;
  sourceLanguage: string;
  targetLanguage: string;
  deeplApiKey?: string;
  disabledPlugins?: string[];
  dynamicTranslators?: DynamicExtensionInfo[];
  isModelMissing?: boolean;
  missingReason?: string;
  onDownloadModel?: () => void;
  isDownloadingModel?: boolean;
}

/** Interactive test card for the active text translator inside Settings -> Translation. */
export function TranslationTestSection({
  activeProvider,
  normalizedProvider,
  sourceLanguage,
  targetLanguage,
  deeplApiKey = '',
  disabledPlugins = [],
  dynamicTranslators = [],
  isModelMissing = false,
  missingReason,
  onDownloadModel,
  isDownloadingModel = false,
}: TranslationTestSectionProps) {
  const { t } = useTranslation();
  const [translationTestText, setTranslationTestText] = useState(
    'Hello! This is a live translation test in Visiglot.'
  );
  const [isTestingTranslation, setIsTestingTranslation] = useState(false);
  const [translationFeedback, setTranslationFeedback] = useState<TestFeedbackState | null>(null);

  const rawProvider = activeProvider || 'GoogleFree';
  const providerName = resolveTranslatorLabel(rawProvider, dynamicTranslators);
  const fromLang = sourceLanguage || 'auto';
  const toLang = targetLanguage || 'Polish';

  const handleRunTranslationTest = async () => {
    if (isTestingTranslation || isModelMissing) return;

    if (rawProvider === 'Disabled') {
      setTranslationFeedback({
        type: 'info',
        title: t('settings.translationTestDisabledTitle'),
        message: t('settings.translationTestDisabledDesc'),
      });
      return;
    }

    const sample = translationTestText.trim();
    if (!sample) {
      soundEffects.playErrorTone();
      setTranslationFeedback({
        type: 'error',
        title: t('settings.translationTestEmptyInputTitle'),
        message: t('settings.translationTestEmptyInputDesc'),
      });
      return;
    }

    setIsTestingTranslation(true);
    setTranslationFeedback(null);

    try {
      if (rawProvider === 'Multi') {
        const pool: string[] = [];
        if (!disabledPlugins.includes('google_free_translator')) pool.push('GoogleFree');
        if (deeplApiKey.trim() && !disabledPlugins.includes('deepl_translator')) pool.push('DeepL');
        const dynFirst = dynamicTranslators.find(
          (d) => d.enabled && !disabledPlugins.includes(d.id)
        );
        if (dynFirst) pool.push(dynFirst.id);
        if (pool.length === 0) pool.push('GoogleFree');

        const { value: results, elapsedMs: elapsed } = await timed(() =>
          api.translateTextMulti(sample, fromLang, toLang, pool)
        );
        const okCount = results.filter((r) => r.success && r.text.trim()).length;
        const summary = results
          .map((r) =>
            r.success
              ? `${resolveTranslatorLabel(r.provider, dynamicTranslators)} (${r.duration_ms} ms): ${r.text.trim()}`
              : `${resolveTranslatorLabel(r.provider, dynamicTranslators)}: ${r.error || 'Error'}`
          )
          .join('\n');

        if (okCount > 0) {
          soundEffects.playSuccessChime();
          setTranslationFeedback({
            type: 'success',
            title: t('settings.translationTestMultiSuccessTitle', {
              ok: okCount,
              total: results.length,
            }),
            message: summary,
            durationMs: elapsed,
          });
        } else {
          soundEffects.playErrorTone();
          setTranslationFeedback({
            type: 'error',
            title: t('settings.translationTestErrorTitle', { provider: providerName }),
            message: summary,
            durationMs: elapsed,
          });
        }
        return;
      }

      const { value: translated, elapsedMs: elapsed } = await timed(() =>
        api.translateText(sample, fromLang, toLang, normalizedProvider || rawProvider)
      );
      const trimmed = translated.trim();

      if (!trimmed) {
        soundEffects.playErrorTone();
        setTranslationFeedback({
          type: 'error',
          title: t('settings.translationTestEmptyOutputTitle', { provider: providerName }),
          message: t('settings.translationTestEmptyOutputDesc'),
          durationMs: elapsed,
        });
      } else {
        soundEffects.playSuccessChime();
        setTranslationFeedback({
          type: 'success',
          title: t('settings.translationTestSuccessTitle', { provider: providerName }),
          message: trimmed,
          durationMs: elapsed,
        });
      }
    } catch (err) {
      soundEffects.playErrorTone();
      setTranslationFeedback({
        type: 'error',
        title: t('settings.translationTestErrorTitle', { provider: providerName }),
        message: String(err),
      });
    } finally {
      setIsTestingTranslation(false);
    }
  };

  const disabledTooltip = isModelMissing
    ? missingReason || t('settings.translationModelMissingDisabledTooltip', { engine: providerName })
    : undefined;

  return (
    <TestCardLayout
      title={t('settings.translationTestSection')}
      sampleLabel={t('settings.translationTestSampleLabel')}
      sampleDesc={t('settings.translationTestSampleDesc')}
      sampleValue={translationTestText}
      samplePlaceholder={t('settings.translationTestSamplePlaceholder')}
      onSampleChange={setTranslationTestText}
      onSampleSubmit={handleRunTranslationTest}
      runLabel={t('settings.translationTestRunLabel')}
      runDesc={t('settings.translationTestRunDesc', {
        provider: providerName,
        from: fromLang.toUpperCase(),
        to: toLang.toUpperCase(),
      })}
      feedback={translationFeedback}
      notice={
        isModelMissing ? (
          <div className="px-4 py-2.5">
            <div className="p-3 rounded-lg border border-amber-500/35 bg-amber-500/[0.08] text-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <AlertTriangle size={15} className="text-amber-500 shrink-0" />
                <div className="space-y-0.5 min-w-0">
                  <div className="font-semibold text-[var(--fg-heading)]">
                    {t('settings.translationModelMissingTitle')}
                  </div>
                  <div className="text-[11px] text-[var(--fg-dim)] leading-relaxed">
                    {missingReason || t('settings.translationModelMissingNotice', { engine: providerName })}
                  </div>
                </div>
              </div>
              {onDownloadModel && (
                <button
                  type="button"
                  onClick={onDownloadModel}
                  disabled={isDownloadingModel}
                  className="shrink-0 btn-accent text-xs !py-1 !px-2.5 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isDownloadingModel ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Download size={12} />
                  )}
                  <span>
                    {isDownloadingModel
                      ? t('settings.downloadingModel')
                      : t('settings.downloadModel')}
                  </span>
                </button>
              )}
            </div>
          </div>
        ) : null
      }
      runControls={
        <button
          type="button"
          onClick={handleRunTranslationTest}
          disabled={isTestingTranslation || isModelMissing}
          title={disabledTooltip}
          className={`btn-secondary text-xs !py-1.5 !px-3 flex items-center gap-1.5 ${
            isModelMissing ? 'opacity-50 cursor-not-allowed' : ''
          }`}
        >
          {isTestingTranslation ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <Play size={13} />
          )}
          <span>
            {isTestingTranslation
              ? t('settings.translationTesting')
              : t('settings.translationTestBtn')}
          </span>
        </button>
      }
    />
  );
}

export interface SubtitlesTestSectionProps {
  promptProfile: string;
  customPrompt?: string;
  activeProvider: string;
  sourceLanguage: string;
  targetLanguage: string;
  dynamicTranslators?: DynamicExtensionInfo[];
}

/** Interactive test card for subtitle chunking & prompt profiles inside Settings -> Subtitles. */
export function SubtitlesTestSection({
  promptProfile,
  customPrompt = '',
  activeProvider,
  sourceLanguage,
  targetLanguage,
  dynamicTranslators = [],
}: SubtitlesTestSectionProps) {
  const { t } = useTranslation();
  const [subtitlesTestText, setSubtitlesTestText] = useState(
    'Hello! How are you today? | The ancient sword awakens.'
  );
  const [isTestingSubtitles, setIsTestingSubtitles] = useState(false);
  const [subtitlesFeedback, setSubtitlesFeedback] = useState<TestFeedbackState | null>(null);

  const profile = promptProfile || 'general';
  const providerName = resolveTranslatorLabel(activeProvider || 'GoogleFree', dynamicTranslators);
  const fromLang = sourceLanguage || 'auto';
  const toLang = targetLanguage || 'Polish';

  const handleRunSubtitlesTest = async () => {
    if (isTestingSubtitles) return;

    if (activeProvider === 'Disabled') {
      setSubtitlesFeedback({
        type: 'info',
        title: t('settings.subtitlesTestDisabledTitle'),
        message: t('settings.subtitlesTestDisabledDesc'),
      });
      return;
    }

    const lines = subtitlesTestText
      .split(/\s*\|\s*|\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .slice(0, 6);

    if (lines.length === 0) {
      soundEffects.playErrorTone();
      setSubtitlesFeedback({
        type: 'error',
        title: t('settings.subtitlesTestEmptyInputTitle'),
        message: t('settings.subtitlesTestEmptyInputDesc'),
      });
      return;
    }

    const entries: SubtitleEntry[] = lines.map((line, idx) => ({
      index: idx + 1,
      start_time: formatSrtSeconds(idx * 3 + 1),
      end_time: formatSrtSeconds(idx * 3 + 3),
      start_ms: (idx * 3 + 1) * 1000,
      end_ms: (idx * 3 + 3) * 1000,
      original_text: line,
      translated_text: '',
      is_edited: false,
      is_translated: false,
      open_style: '',
      close_style: '',
      style_name: 'Default',
    }));

    setIsTestingSubtitles(true);
    setSubtitlesFeedback(null);

    try {
      const { value: res, elapsedMs: elapsed } = await timed(() =>
        api.translateSubtitleChunk(
          entries,
          fromLang,
          toLang,
          profile,
          customPrompt.trim() ? customPrompt : undefined
        )
      );

      if (res.success && res.translations.length > 0) {
        const formatted = entries
          .map((e, idx) => `${e.index}. ${res.translations[idx] ?? ''}`)
          .join('\n');
        soundEffects.playSuccessChime();
        setSubtitlesFeedback({
          type: 'success',
          title: t('settings.subtitlesTestSuccessTitle', {
            profile,
            provider: providerName,
          }),
          message: formatted,
          durationMs: elapsed,
        });
      } else {
        soundEffects.playErrorTone();
        setSubtitlesFeedback({
          type: 'error',
          title: t('settings.subtitlesTestErrorTitle', { profile }),
          message: res.error_message || res.raw_response || 'Empty subtitle translation result',
          durationMs: elapsed,
        });
      }
    } catch (err) {
      soundEffects.playErrorTone();
      setSubtitlesFeedback({
        type: 'error',
        title: t('settings.subtitlesTestErrorTitle', { profile }),
        message: String(err),
      });
    } finally {
      setIsTestingSubtitles(false);
    }
  };

  return (
    <TestCardLayout
      title={t('settings.subtitlesTestSection')}
      sampleLabel={t('settings.subtitlesTestSampleLabel')}
      sampleDesc={t('settings.subtitlesTestSampleDesc')}
      sampleValue={subtitlesTestText}
      samplePlaceholder={t('settings.subtitlesTestSamplePlaceholder')}
      onSampleChange={setSubtitlesTestText}
      onSampleSubmit={handleRunSubtitlesTest}
      runLabel={t('settings.subtitlesTestRunLabel')}
      runDesc={t('settings.subtitlesTestRunDesc', {
        profile,
        provider: providerName,
        from: fromLang.toUpperCase(),
        to: toLang.toUpperCase(),
      })}
      feedback={subtitlesFeedback}
      runControls={
        <button
          type="button"
          onClick={handleRunSubtitlesTest}
          disabled={isTestingSubtitles}
          className="btn-secondary text-xs !py-1.5 !px-3 flex items-center gap-1.5"
        >
          {isTestingSubtitles ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <Play size={13} />
          )}
          <span>
            {isTestingSubtitles
              ? t('settings.subtitlesTesting')
              : t('settings.subtitlesTestBtn')}
          </span>
        </button>
      }
    />
  );
}
