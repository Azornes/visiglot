import { useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Crop,
  Download,
  HardDrive,
  Info,
  Loader2,
  Play,
  X,
  XCircle,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import { api } from '../../api/tauri';
import { CopyButton, soundEffects } from '../../shared-ui';
import { normalizeLanguageCode } from '../../utils/languages';
import {
  canonicalizeOcrId,
  getOcrDisplayName,
  getTranslatorDisplayName,
} from '../../utils/engineCategories';
import type { DynamicExtensionInfo, SubtitleEntry } from '../../types';
import {
  timed,
  type TestFeedbackAction,
  type TestFeedbackState,
} from './engineTestHelpers';
import {
  useOcrEngineTest,
  useTranslatorEngineTest,
} from './hooks/useEngineTestRunners';

function formatSrtSeconds(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `00:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},000`;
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

export interface TestFeedbackBannerProps {
  feedback: TestFeedbackState;
  containerClassName?: string;
  fallbackAction?: TestFeedbackAction;
  previewMaxHeightClass?: string;
  onDismiss?: () => void;
  dismissTitle?: string;
}

export function TestFeedbackBanner({
  feedback,
  containerClassName = 'px-4 py-3',
  fallbackAction,
  previewMaxHeightClass = 'max-h-14',
  onDismiss,
  dismissTitle,
}: TestFeedbackBannerProps) {
  const boxClass =
    feedback.type === 'success'
      ? 'border-emerald-500/35 bg-emerald-500/[0.06]'
      : feedback.type === 'error'
      ? 'border-[var(--c-errored)]/35 bg-[var(--c-errored)]/[0.06]'
      : 'border-[var(--border)] bg-[var(--control-bg)]/45';

  const icon =
    feedback.type === 'success' ? (
      <CheckCircle2 size={14} className="text-emerald-500 shrink-0 mt-0.5" />
    ) : feedback.type === 'error' ? (
      <XCircle size={14} className="text-[var(--c-errored)] shrink-0 mt-0.5" />
    ) : (
      <Info size={14} className="text-[var(--accent)] shrink-0 mt-0.5" />
    );

  const primaryAction = feedback.action ?? fallbackAction;

  return (
    <div className={containerClassName}>
      <div
        role={feedback.type === 'error' ? 'alert' : 'status'}
        className={`p-3 rounded-lg border text-xs space-y-1.5 ${boxClass}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            {icon}
            <span className="font-semibold text-[var(--fg-heading)] leading-snug">
              {feedback.title}
            </span>
          </div>
          {(feedback.durationMs !== undefined ||
            feedback.headerBadge ||
            feedback.copyText ||
            onDismiss) && (
            <div className="flex items-center gap-1.5 shrink-0">
              {feedback.headerBadge && (
                <span className="text-[11px] opacity-80 font-mono text-[var(--fg-dim)]">
                  {feedback.headerBadge}
                </span>
              )}
              {feedback.durationMs !== undefined && (
                <span className="text-[11px] font-mono text-[var(--fg-dim)]">
                  {feedback.durationMs} ms
                </span>
              )}
              {feedback.copyText && <CopyButton text={feedback.copyText} size={13} />}
              {onDismiss && (
                <button
                  type="button"
                  onClick={onDismiss}
                  className="text-[var(--fg-dim)] hover:text-[var(--fg)] p-0.5 rounded cursor-pointer"
                  title={dismissTitle}
                  aria-label={dismissTitle}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          )}
        </div>
        {feedback.message && (
          <div className="text-[var(--fg)] whitespace-pre-wrap break-words select-text leading-relaxed ps-5">
            {feedback.message}
          </div>
        )}
        {feedback.details && (
          <div className="ps-5">
            <div className="p-2 rounded bg-[var(--control-bg)]/80 border border-[var(--border)]/50 font-mono text-[11px] text-[var(--fg-dim)] select-text break-all">
              {feedback.details}
            </div>
          </div>
        )}
        {feedback.previewImageUrl && (
          <div className="ps-5 pt-1">
            <img
              src={feedback.previewImageUrl}
              alt="OCR test sample"
              className={`${previewMaxHeightClass} max-w-full rounded border border-[var(--border)] bg-white object-contain`}
            />
          </div>
        )}
        {feedback.audioUrl && (
          <div className="ps-5 pt-1 space-y-1">
            <audio controls src={feedback.audioUrl} className="w-full max-w-md h-8" />
            {feedback.audioMeta && (
              <div className="text-[10.5px] font-mono text-[var(--fg-dim)] flex items-center gap-1.5">
                <ArrowRight size={10} />
                <span>{feedback.audioMeta}</span>
              </div>
            )}
          </div>
        )}
        {(primaryAction || feedback.secondaryAction) && (
          <div className="ps-5 pt-1 flex items-center gap-2 flex-wrap">
            {primaryAction && (
              <button
                type="button"
                onClick={primaryAction.onClick}
                className="btn-secondary !py-1 !px-2 text-xs inline-flex items-center gap-1.5"
              >
                {primaryAction.icon === 'hard-drive' && <HardDrive size={12} />}
                <span>{primaryAction.label}</span>
              </button>
            )}
            {feedback.secondaryAction && (
              <button
                type="button"
                onClick={feedback.secondaryAction.onClick}
                className="btn-secondary !py-1 !px-2 text-xs inline-flex items-center gap-1.5"
              >
                {feedback.secondaryAction.icon === 'hard-drive' && <HardDrive size={12} />}
                <span>{feedback.secondaryAction.label}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export interface ModelCenterCardActionsProps {
  onOpenModelCenter?: () => void;
  openLabel: string;
  showFallback: boolean;
  fallbackAction?: ReactNode;
}

export function ModelCenterCardActions({
  onOpenModelCenter,
  openLabel,
  showFallback,
  fallbackAction,
}: ModelCenterCardActionsProps) {
  return (
    <div className="flex items-center gap-2 flex-wrap">
      {onOpenModelCenter && (
        <button
          type="button"
          onClick={onOpenModelCenter}
          className="btn-accent !py-1.5 !px-3 text-xs flex items-center gap-1.5 cursor-pointer"
        >
          <HardDrive size={12} />
          <span>{openLabel}</span>
        </button>
      )}
      {showFallback && fallbackAction}
    </div>
  );
}

export interface ModelMissingNoticeProps {
  title: string;
  description?: string;
  onDownloadModel?: () => void;
  isDownloadingModel?: boolean;
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
  containerClassName?: string;
  inlineDescription?: boolean;
}

export function ModelMissingNotice({
  title,
  description,
  onDownloadModel,
  isDownloadingModel = false,
  secondaryAction,
  containerClassName = 'px-4 py-2.5',
  inlineDescription = false,
}: ModelMissingNoticeProps) {
  const { t } = useTranslation();

  return (
    <div className={containerClassName}>
      <div className="p-3 rounded-lg border border-amber-500/35 bg-amber-500/[0.08] text-xs flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <AlertTriangle size={15} className="text-amber-500 shrink-0" />
          {inlineDescription ? (
            <div className="min-w-0">
              <span className="font-semibold text-[var(--fg-heading)]">{title}</span>
              {description && (
                <span className="text-[11px] text-[var(--fg-dim)] ms-2">— {description}</span>
              )}
            </div>
          ) : (
            <div className="space-y-0.5 min-w-0">
              <div className="font-semibold text-[var(--fg-heading)]">{title}</div>
              {description && (
                <div className="text-[11px] text-[var(--fg-dim)] leading-relaxed">
                  {description}
                </div>
              )}
            </div>
          )}
        </div>
        {(onDownloadModel || secondaryAction) && (
          <div className="flex items-center gap-2 shrink-0">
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
            {secondaryAction && (
              <button
                type="button"
                onClick={secondaryAction.onClick}
                className="btn-secondary text-xs !py-1 !px-2.5 cursor-pointer"
              >
                {secondaryAction.label}
              </button>
            )}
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
  sampleValue,
  samplePlaceholder,
  onSampleChange,
  onSampleSubmit,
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
        <div className="p-4 space-y-2.5">
          <div className="flex flex-col sm:flex-row items-stretch gap-2">
            <input
              type="text"
              dir="auto"
              value={sampleValue}
              onChange={(e) => onSampleChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onSampleSubmit();
                }
              }}
              placeholder={samplePlaceholder}
              aria-label={sampleLabel}
              className="form-input text-xs flex-1 min-w-0"
            />
            <div className="shrink-0 flex items-stretch gap-2 flex-wrap">
              {runControls}
            </div>
          </div>
          <p className="text-[11px] text-[var(--fg-dim)] leading-relaxed">
            {runDesc}
          </p>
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
  const engineId = canonicalizeOcrId(activeEngine || 'windows_ocr');
  const engineName = resolveOcrLabel(activeEngine || 'windows_ocr', dynamicOcrEngines);
  const ocrLang = sourceLanguage || 'auto';

  const {
    ocrText: ocrTestText,
    setOcrText: setOcrTestText,
    ocrMode: ocrTestMode,
    isTesting: isTestingOcr,
    feedback: ocrFeedback,
    runSample: handleRunOcrSampleTest,
    runSnip: handleRunOcrSnipTest,
  } = useOcrEngineTest({
    engineId,
    engineName,
    lang: ocrLang,
    multiEngines: isMultiEngine ? [engineId] : undefined,
    isBlocked: isModelMissing,
    t,
  });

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
          <ModelMissingNotice
            title={t('settings.ocrModelMissingTitle')}
            description={missingReason || t('settings.ocrModelMissingNotice', { engine: engineName })}
            onDownloadModel={onDownloadModel}
            isDownloadingModel={isDownloadingModel}
          />
        ) : null
      }
      runControls={
        <>
          <button
            type="button"
            onClick={handleRunOcrSnipTest}
            disabled={isTestingOcr || isModelMissing}
            title={disabledTooltip}
            className={`btn-secondary text-xs !py-2 sm:!py-0 min-h-[34px] !px-3 flex items-center gap-1.5 ${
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
            className={`btn-secondary text-xs !py-2 sm:!py-0 min-h-[34px] !px-3 flex items-center gap-1.5 ${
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
  const rawProvider = activeProvider || 'mymemory';
  const providerName = resolveTranslatorLabel(rawProvider, dynamicTranslators);
  const fromLang = sourceLanguage || 'auto';
  const toLang = targetLanguage || 'Polish';

  const {
    transText: translationTestText,
    setTransText: setTranslationTestText,
    isTesting: isTestingTranslation,
    setTesting: setIsTestingTranslation,
    feedback: translationFeedback,
    setFeedback: setTranslationFeedback,
    runSingle,
  } = useTranslatorEngineTest({
    providerId: normalizedProvider || rawProvider,
    providerName,
    fromLang,
    toLang,
    isBlocked: isModelMissing,
    t,
  });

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

    if (rawProvider !== 'Multi') {
      await runSingle();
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
      const pool: string[] = [];
      if (deeplApiKey.trim() && !disabledPlugins.includes('deepl_translator')) pool.push('DeepL');
      const dynFirst = dynamicTranslators.find(
        (d) => d.enabled && !disabledPlugins.includes(d.id)
      );
      if (dynFirst) pool.push(dynFirst.id);
      if (pool.length === 0) pool.push('mymemory');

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
        from: normalizeLanguageCode(fromLang).toUpperCase(),
        to: normalizeLanguageCode(toLang).toUpperCase(),
      })}
      feedback={translationFeedback}
      notice={
        isModelMissing ? (
          <ModelMissingNotice
            title={t('settings.translationModelMissingTitle')}
            description={
              missingReason ||
              t('settings.translationModelMissingNotice', { engine: providerName })
            }
            onDownloadModel={onDownloadModel}
            isDownloadingModel={isDownloadingModel}
          />
        ) : null
      }
      runControls={
        <button
          type="button"
          onClick={handleRunTranslationTest}
          disabled={isTestingTranslation || isModelMissing}
          title={disabledTooltip}
          className={`btn-secondary text-xs !py-2 sm:!py-0 min-h-[34px] !px-3.5 flex items-center gap-1.5 ${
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
  const profileLabelKeyMap: Record<string, string> = {
    general: 'settings.promptProfileGeneral',
    cultivation: 'settings.promptProfileCultivation',
    anime: 'settings.promptProfileAnime',
    games: 'settings.promptProfileGames',
    custom: 'settings.promptProfileCustom',
  };
  const profileDisplayName = profileLabelKeyMap[profile]
    ? t(profileLabelKeyMap[profile])
    : profile;
  const providerName = resolveTranslatorLabel(activeProvider || 'mymemory', dynamicTranslators);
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
            profile: profileDisplayName,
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
        profile: profileDisplayName,
        provider: providerName,
        from: normalizeLanguageCode(fromLang).toUpperCase(),
        to: normalizeLanguageCode(toLang).toUpperCase(),
      })}
      feedback={subtitlesFeedback}
      runControls={
        <button
          type="button"
          onClick={handleRunSubtitlesTest}
          disabled={isTestingSubtitles}
          className="btn-secondary text-xs !py-2 sm:!py-0 min-h-[34px] !px-3.5 flex items-center gap-1.5"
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
