import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  ClipboardPaste,
  Clock,
  Download,
  FilePlus2,
  FolderOpen,
  Info,
  Library,
  Loader2,
  Pause,
  Play,
  Redo2,
  Replace,
  RotateCcw,
  Save,
  Settings2,
  SlidersHorizontal,
  Square,
  Sparkles,
  Undo2,
  Wand2,
} from 'lucide-react';
import { ProgressBar } from '../../shared-ui';
import { useTranslation } from '../../i18n';
import type { ActiveTtsLicenseInfo } from '../../utils/modelCenter';
import type { AudiobookGenerationPhaseEvent, AudiobookProject } from '../../types';
import {
  formatAudiobookDuration,
  formatAudiobookProgressDuration,
  type AudiobookQaSummary,
  type AudiobookStats,
} from '../../services/audiobookHelpers';
import {
  formatCompactDuration,
  type DubbingProgressStats,
} from '../../services/dubbingQueue';
import {
  getModelBadgeColorVar,
  getPhaseToneColorVar,
  resolveTtsPhaseDisplay,
} from '../../services/ttsPhaseDisplay';

export interface AudiobookToolbarProps {
  project: AudiobookProject | null;
  stats: AudiobookStats;
  qaStats?: AudiobookQaSummary | null;
  onRegenerateFlagged?: () => void;
  ttsProviderLabel: string;
  ttsModelLabel?: string;
  ttsVoiceLabel: string;
  ttsLicenseInfo?: ActiveTtsLicenseInfo | null;
  modelResidency?: 'idle' | 'starting' | 'loading' | 'loaded' | null;
  workspacePreset?: 'full' | 'script' | 'qa';
  onChangeWorkspacePreset?: (preset: 'full' | 'script' | 'qa') => void;
  isGenerating: boolean;
  isPaused: boolean;
  queueCompleted: number;
  queueTotal: number;
  phaseEvent?: AudiobookGenerationPhaseEvent | null;
  phaseMessage?: string | null;
  progressStats?: DubbingProgressStats | null;
  sidebarMode: 'chapters' | 'library';
  onToggleSidebarMode: (mode: 'chapters' | 'library') => void;
  onImportFile: () => void;
  onOpenPasteModal: () => void;
  onOpenProjectFile: () => void;
  onSaveProjectFile: () => void;
  onOpenMetadata: () => void;
  onOpenAiTools: () => void;
  onOpenVoiceTraining?: () => void;
  onToggleFindReplace?: () => void;
  onOpenExport: () => void;
  onOpenTtsSettings: () => void;
  onGenerateMissing: () => void;
  onGenerateFailed: () => void;
  onGenerateChapter: () => void;
  onGenerateAll: () => void;
  onTogglePause: () => void;
  onCancelGeneration: () => void;
  canGenerateChapter: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
}

export const AudiobookToolbar: React.FC<AudiobookToolbarProps> = ({
  project,
  stats,
  qaStats,
  onRegenerateFlagged,
  ttsProviderLabel,
  ttsModelLabel,
  ttsVoiceLabel,
  ttsLicenseInfo,
  modelResidency = null,
  workspacePreset = 'full',
  onChangeWorkspacePreset,
  isGenerating,
  isPaused,
  queueCompleted,
  queueTotal,
  phaseEvent = null,
  phaseMessage = null,
  progressStats = null,
  sidebarMode,
  onToggleSidebarMode,
  onImportFile,
  onOpenPasteModal,
  onOpenProjectFile,
  onSaveProjectFile,
  onOpenMetadata,
  onOpenAiTools,
  onOpenVoiceTraining,
  onToggleFindReplace,
  onOpenExport,
  onOpenTtsSettings,
  onGenerateMissing,
  onGenerateFailed,
  onGenerateChapter,
  onGenerateAll,
  onTogglePause,
  onCancelGeneration,
  canGenerateChapter,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
}) => {
  const { t } = useTranslation();
  const [menuOpen, setMenuOpen] = useState(false);

  const queuePct = queueTotal > 0 ? Math.round((queueCompleted / queueTotal) * 100) : 0;
  const phaseDisplay = resolveTtsPhaseDisplay(
    phaseEvent ?? (phaseMessage ? { phase: 'synthesizing', message: phaseMessage } : null),
    t,
    t('audiobooks.statusProcessing', { defaultValue: 'Generating...' })
  );
  const badgeColor = getModelBadgeColorVar(phaseDisplay.modelBadge);
  const toneColor = getPhaseToneColorVar(phaseDisplay.tone);

  const isAudioCpp = ttsProviderLabel.toLowerCase() === 'audiocpp';
  const effectiveModelLabel = ttsModelLabel || ttsProviderLabel;
  const residencyColor =
    modelResidency === 'loaded'
      ? 'var(--c-working)'
      : modelResidency === 'starting' || modelResidency === 'loading'
        ? 'var(--c-new)'
        : 'var(--fg-dim)';
  const residencyTooltip = isAudioCpp
    ? modelResidency === 'loaded'
      ? t('audiobooks.modelResidencyLoaded', {
          defaultValue: 'Model loaded in memory (ready)',
        })
      : modelResidency === 'starting'
        ? t('audiobooks.modelResidencyStarting', {
            defaultValue: 'audio.cpp server is starting…',
          })
        : modelResidency === 'loading'
          ? t('audiobooks.modelResidencyLoading', {
              defaultValue: 'Model is loading into memory…',
            })
          : t('audiobooks.modelResidencyIdle', {
              defaultValue: 'Model not loaded yet (first run loads weights into memory)',
            })
    : '';
  const rawAuthor = (project?.metadata.author || '').trim();
  const isUnknownAuthor = !rawAuthor || rawAuthor.toLowerCase() === 'unknown';
  const remainingEstimatedDuration = formatAudiobookDuration(
    Math.max(0, stats.estimatedTotalDurationSec - stats.completedDurationSec)
  );
  const progressDurationLabel = formatAudiobookProgressDuration(stats);
  const completionPct =
    stats.segmentCount > 0
      ? Math.round((stats.completedCount / stats.segmentCount) * 100)
      : 0;
  const completionPctLabel =
    stats.completedCount > 0 && completionPct === 0 ? '<1' : String(completionPct);
  const licenseSuffix =
    ttsLicenseInfo &&
    (ttsLicenseInfo.tier === 'non-commercial' || ttsLicenseInfo.tier === 'conditional')
      ? ` · ${ttsLicenseInfo.license}`
      : '';
  const engineButtonTooltip = [
    `${ttsProviderLabel} · ${effectiveModelLabel} · ${ttsVoiceLabel}${licenseSuffix}`,
    residencyTooltip,
    t('audiobooks.configureTtsTooltip', {
      defaultValue: 'Configure active TTS engine, voice cloning, and Voice Profiles',
    }),
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <header className="shrink-0 border-b border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2 justify-between">
        {/* Left group: mode toggle + import/file actions */}
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--control-bg)] p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => onToggleSidebarMode('library')}
              data-testid="audiobook-mode-library"
              className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer ${
                sidebarMode === 'library'
                  ? 'bg-[color-mix(in_srgb,var(--accent)_74%,#260a02)] text-white'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg-heading)]'
              }`}
            >
              <Library size={12} />
              <span>{t('audiobooks.library', { defaultValue: 'Library' })}</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleSidebarMode('chapters')}
              disabled={!project}
              data-testid="audiobook-mode-chapters"
              className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 transition-colors ${
                !project ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
              } ${
                sidebarMode === 'chapters'
                  ? 'bg-[color-mix(in_srgb,var(--accent)_74%,#260a02)] text-white'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg-heading)]'
              }`}
            >
              <BookOpen size={12} />
              <span>{t('audiobooks.chapters', { defaultValue: 'Chapters' })}</span>
            </button>
          </div>

          <div className="w-px h-4 bg-[var(--border)] mx-0.5 shrink-0 hidden sm:block" />

          <button
            type="button"
            onClick={onImportFile}
            data-testid="audiobook-import-file-btn"
            className="h-7 px-2.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg)] text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <FilePlus2 size={13} className="text-[var(--accent)]" />
            <span>{t('audiobooks.importBook', { defaultValue: 'Import Book' })}</span>
          </button>

          <button
            type="button"
            onClick={onOpenPasteModal}
            data-testid="audiobook-paste-text-btn"
            className="h-7 px-2.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg)] text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <ClipboardPaste size={13} />
            <span>{t('audiobooks.pasteText', { defaultValue: 'Paste Text' })}</span>
          </button>

          <button
            type="button"
            onClick={onOpenProjectFile}
            title={t('audiobooks.openProjectFile', { defaultValue: 'Open .audiobook.json project file' })}
            aria-label={t('audiobooks.openProjectFile', { defaultValue: 'Open .audiobook.json project file' })}
            className="h-7 px-2 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg-heading)] text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
          >
            <FolderOpen size={13} />
          </button>

          {project && (
            <>
              <button
                type="button"
                onClick={onSaveProjectFile}
                title={t('audiobooks.saveProjectFile', { defaultValue: 'Export .audiobook.json project file' })}
                aria-label={t('audiobooks.saveProjectFile', { defaultValue: 'Export .audiobook.json project file' })}
                className="h-7 px-2 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg-heading)] text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
              >
                <Save size={13} />
              </button>
              <div className="w-px h-4 bg-[var(--border)] mx-0.5 shrink-0 hidden sm:block" />
              {onUndo && onRedo && (
                <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--control-bg)] overflow-hidden">
                  <button
                    type="button"
                    disabled={!canUndo}
                    onClick={onUndo}
                    title={t('audiobooks.undo', { defaultValue: 'Undo (Ctrl+Z)' })}
                    aria-label={t('audiobooks.undo', { defaultValue: 'Undo (Ctrl+Z)' })}
                    className="h-7 px-2 hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg-heading)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Undo2 size={12} />
                  </button>
                  <button
                    type="button"
                    disabled={!canRedo}
                    onClick={onRedo}
                    title={t('audiobooks.redo', { defaultValue: 'Redo (Ctrl+Shift+Z)' })}
                    aria-label={t('audiobooks.redo', { defaultValue: 'Redo (Ctrl+Shift+Z)' })}
                    className="h-7 px-2 border-s border-[var(--border)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg-heading)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Redo2 size={12} />
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={onOpenMetadata}
                data-testid="audiobook-metadata-btn"
                className="h-7 px-2.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg)] text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <SlidersHorizontal size={13} />
                <span>{t('audiobooks.metadataAndCover', { defaultValue: 'Metadata' })}</span>
              </button>
              <button
                type="button"
                onClick={onOpenAiTools}
                data-testid="audiobook-ai-tools-btn"
                className="h-7 px-2.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg)] text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Wand2 size={13} className="text-[var(--accent)]" />
                <span>{t('audiobooks.ai.toolbarBtn', { defaultValue: 'AI Tools' })}</span>
              </button>
              {onOpenVoiceTraining && (
                <button
                  type="button"
                  onClick={onOpenVoiceTraining}
                  data-testid="audiobook-train-lora-btn"
                  className="h-7 px-2.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg)] text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Sparkles size={13} className="text-[var(--accent)]" />
                  <span>{t('voiceTraining.openWizardBtn')}</span>
                </button>
              )}
              {onToggleFindReplace && (
                <button
                  type="button"
                  onClick={onToggleFindReplace}
                  data-testid="audiobook-find-replace-toggle"
                  className="h-7 px-2.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg)] text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Replace size={13} />
                  <span>{t('audiobooks.findReplaceBtn', { defaultValue: 'Find & Replace' })}</span>
                </button>
              )}
            </>
          )}
        </div>

        {/* Right group: TTS pill + Generate + Export */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenTtsSettings}
            data-testid="audiobook-tts-engine-btn"
            title={engineButtonTooltip}
            className="h-7 px-2.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer max-w-[260px]"
          >
            {isAudioCpp ? (
              <span
                data-testid="audiobook-model-residency-dot"
                className={`w-2 h-2 rounded-full shrink-0 ${
                  modelResidency === 'starting' || modelResidency === 'loading'
                    ? 'animate-pulse'
                    : ''
                }`}
                style={{ backgroundColor: residencyColor }}
              />
            ) : (
              <Settings2 size={12} className="text-[var(--accent)] shrink-0" />
            )}
            <span className="truncate font-medium text-[var(--fg)]">{effectiveModelLabel}</span>
            <span className="text-[var(--fg-dim)]">·</span>
            <span className="truncate text-[var(--fg-dim)]">{ttsVoiceLabel}</span>
            {ttsLicenseInfo &&
              (ttsLicenseInfo.tier === 'non-commercial' ||
                ttsLicenseInfo.tier === 'conditional') && (
                <span
                  data-testid="audiobook-tts-license-badge"
                  title={t('audiobooks.licenseWarningTooltip', {
                    model: ttsLicenseInfo.modelValue,
                    license: ttsLicenseInfo.license,
                    defaultValue: 'Model {{model}} uses license: {{license}}',
                  })}
                  className={`inline-flex items-center gap-0.5 ms-0.5 shrink-0 text-[10px] font-semibold ${
                    ttsLicenseInfo.tier === 'non-commercial'
                      ? 'text-[var(--c-errored)]'
                      : 'text-[var(--fg-dim)]'
                  }`}
                >
                  {ttsLicenseInfo.tier === 'non-commercial' ? (
                    <>
                      <AlertTriangle size={11} />
                      <span>NC</span>
                    </>
                  ) : (
                    <Info size={11} />
                  )}
                </span>
              )}
          </button>

          {project && !isGenerating && (
            <div className="relative">
              <div className="inline-flex rounded-lg overflow-hidden border border-[color-mix(in_srgb,var(--accent)_80%,#260a02)]">
                <button
                  type="button"
                  onClick={onGenerateMissing}
                  data-testid="audiobook-generate-btn"
                  title={
                    stats.missingCount > 0
                      ? t('audiobooks.generateMissingTooltip', {
                          count: stats.missingCount,
                          duration: remainingEstimatedDuration,
                          defaultValue: 'Generate {{count}} missing segment(s) (~{{duration}} estimated)',
                        })
                      : t('audiobooks.regenerateAll', { defaultValue: 'Regenerate all segments' })
                  }
                  className="h-7 px-2.5 bg-[color-mix(in_srgb,var(--accent)_74%,#260a02)] hover:bg-[color-mix(in_srgb,var(--accent)_66%,#1f0701)] text-white text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Sparkles size={13} />
                  <span>
                    {stats.missingCount > 0
                      ? t('audiobooks.generateMissingCount', {
                          count: stats.missingCount,
                          defaultValue: 'Generate ({{count}})',
                        })
                      : t('audiobooks.generateAll', { defaultValue: 'Generate All' })}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-label={t('audiobooks.moreGenerateOptions', {
                    defaultValue: 'More generation options',
                  })}
                  className="h-7 px-1.5 bg-[color-mix(in_srgb,var(--accent)_74%,#260a02)] hover:bg-[color-mix(in_srgb,var(--accent)_66%,#1f0701)] text-white border-s border-white/25 text-[10px] cursor-pointer"
                >
                  ▾
                </button>
              </div>
              {menuOpen && (
                <div
                  className="absolute end-0 top-8 z-30 min-w-[200px] rounded-lg border border-[var(--border-strong)] bg-[var(--panel)] shadow-lg py-1"
                  onMouseLeave={() => setMenuOpen(false)}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onGenerateMissing();
                    }}
                    className="w-full px-3 py-1.5 text-start text-[11px] text-[var(--fg)] hover:bg-[var(--panel-hover)] flex items-center gap-2 cursor-pointer"
                  >
                    <Play size={12} />
                    <span>{t('audiobooks.generateMissing', { defaultValue: 'Generate missing segments' })}</span>
                  </button>
                  {stats.failedCount > 0 && (
                    <button
                      type="button"
                      data-testid="audiobook-retry-failed-btn"
                      onClick={() => {
                        setMenuOpen(false);
                        onGenerateFailed();
                      }}
                      className="w-full px-3 py-1.5 text-start text-[11px] text-[var(--c-errored)] hover:bg-[var(--panel-hover)] flex items-center gap-2 cursor-pointer"
                    >
                      <RotateCcw size={12} />
                      <span>
                        {t('audiobooks.retryFailedCount', {
                          count: stats.failedCount,
                          defaultValue: 'Retry failed ({{count}})',
                        })}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!canGenerateChapter}
                    onClick={() => {
                      setMenuOpen(false);
                      onGenerateChapter();
                    }}
                    className="w-full px-3 py-1.5 text-start text-[11px] text-[var(--fg)] hover:bg-[var(--panel-hover)] disabled:opacity-45 flex items-center gap-2 cursor-pointer"
                  >
                    <BookOpen size={12} />
                    <span>{t('audiobooks.generateCurrentChapter', { defaultValue: 'Generate active chapter' })}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onGenerateAll();
                    }}
                    className="w-full px-3 py-1.5 text-start text-[11px] text-[var(--fg)] hover:bg-[var(--panel-hover)] flex items-center gap-2 cursor-pointer"
                  >
                    <RotateCcw size={12} />
                    <span>{t('audiobooks.regenerateAll', { defaultValue: 'Regenerate all segments' })}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {project && isGenerating && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onTogglePause}
                className="h-7 px-2.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border-strong)] text-[var(--fg)] text-[11px] font-medium flex items-center gap-1 cursor-pointer"
              >
                {isPaused ? <Play size={12} /> : <Pause size={12} />}
                <span>
                  {isPaused
                    ? t('audiobooks.resume', { defaultValue: 'Resume' })
                    : t('audiobooks.pause', { defaultValue: 'Pause' })}
                </span>
              </button>
              <button
                type="button"
                onClick={onCancelGeneration}
                className="h-7 px-2 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--c-errored)] text-[var(--c-errored)] text-[11px] font-medium flex items-center gap-1 cursor-pointer"
              >
                <Square size={11} />
                <span>{t('audiobooks.stop', { defaultValue: 'Stop' })}</span>
              </button>
            </div>
          )}

          {project && (
            <button
              type="button"
              onClick={onOpenExport}
              data-testid="audiobook-export-btn"
              className="h-7 px-2.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Download size={13} className="text-[var(--c-working)]" />
              <span>{t('audiobooks.export', { defaultValue: 'Export' })}</span>
            </button>
          )}
        </div>
      </div>

      {/* Compact unified book overview + workspace switcher strip */}
      {project && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--fg-dim)] pt-0.5 border-t border-[var(--border)]/60">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-semibold text-[var(--fg-heading)] truncate max-w-[300px]">
              {project.metadata.title || t('audiobooks.untitled', { defaultValue: 'Untitled Audiobook' })}
            </span>
            {isUnknownAuthor ? (
              <button
                type="button"
                onClick={onOpenMetadata}
                title={t('audiobooks.editAuthorTooltip', {
                  defaultValue: 'Click to set author & metadata',
                })}
                className="text-[var(--fg-dim)]/80 hover:text-[var(--accent)] underline decoration-dotted cursor-pointer truncate max-w-[160px]"
              >
                {t('audiobooks.unknownAuthor', { defaultValue: 'Unknown author' })}
              </button>
            ) : (
              <span className="truncate max-w-[200px]">— {rawAuthor}</span>
            )}
            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[9.5px] uppercase font-medium">
              {project.sourceFormat?.toLowerCase() === 'paste'
                ? t('audiobooks.sourcePaste', { defaultValue: 'Pasted' })
                : project.sourceFormat}
            </span>
            <span
              data-testid="audiobook-summary-stats"
              title={t('audiobooks.durationIncludesPausesHint', {
                defaultValue:
                  'Includes segment and chapter pauses (individual cards show clip length only)',
              })}
              className="tabular-nums text-[var(--fg)]"
            >
              {t('audiobooks.summaryStatsCompact', {
                completed: stats.completedCount,
                total: stats.segmentCount,
                pct: completionPctLabel,
                duration: `\u2066${progressDurationLabel}\u2069`,
                chapters: stats.includedChapterCount,
                defaultValue: '{{completed}}/{{total}} ({{pct}}%) · {{duration}} · {{chapters}} ch',
              })}
            </span>
            <div
              className="w-16 h-1.5 rounded-full bg-[var(--control-bg)] border border-[var(--border)] overflow-hidden shrink-0 hidden sm:block"
              title={`${completionPctLabel}%`}
            >
              <div
                className="h-full bg-[var(--c-working)] transition-all duration-200"
                style={{
                  width: `${completionPct}%`,
                  minWidth: stats.completedCount > 0 ? '3px' : undefined,
                }}
              />
            </div>
            {qaStats && qaStats.avgAsrPct !== null && (
              <span
                data-testid="audiobook-qa-avg-asr"
                className={`px-1.5 py-0.5 rounded border text-[10px] font-medium tabular-nums ${
                  qaStats.avgAsrPct >= 85
                    ? 'border-[var(--c-working)]/50 bg-[var(--c-working)]/10 text-[var(--c-working)]'
                    : qaStats.avgAsrPct >= 78
                      ? 'border-[var(--c-new)]/50 bg-[var(--c-new)]/10 text-[var(--c-new)]'
                      : 'border-[var(--c-errored)]/50 bg-[var(--c-errored)]/10 text-[var(--c-errored)]'
                }`}
              >
                {t('audiobooks.avgAsrLabel', {
                  pct: qaStats.avgAsrPct,
                  count: qaStats.scoredCount,
                  defaultValue: 'Avg ASR {{pct}}% ({{count}})',
                })}
              </span>
            )}
            {qaStats && qaStats.flaggedTargets.length > 0 && !isGenerating && onRegenerateFlagged && (
              <button
                type="button"
                data-testid="audiobook-regen-flagged-btn"
                onClick={onRegenerateFlagged}
                className="px-2 py-0.5 rounded border border-[var(--c-errored)]/50 bg-[var(--c-errored)]/10 hover:bg-[var(--c-errored)]/20 text-[var(--c-errored)] text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw size={10} />
                <span>
                  {t('audiobooks.regenFlaggedCount', {
                    count: qaStats.flaggedTargets.length,
                    defaultValue: 'Regenerate flagged ({{count}})',
                  })}
                </span>
              </button>
            )}
          </div>

          {onChangeWorkspacePreset && (
            <div
              data-testid="audiobook-workspace-switcher"
              role="group"
              aria-label={t('audiobooks.workspaceSwitcherAria', {
                defaultValue: 'Audiobook workspace view',
              })}
              className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--control-bg)] p-0.5 text-[10.5px] shrink-0"
            >
              {(
                [
                  ['full', t('audiobooks.workspaceFull', { defaultValue: 'Full' })],
                  ['script', t('audiobooks.workspaceScript', { defaultValue: 'Script' })],
                  ['qa', t('audiobooks.workspaceQa', { defaultValue: 'QA' })],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={workspacePreset === id}
                  onClick={() => onChangeWorkspacePreset(id)}
                  className={`h-5 px-2 rounded-md transition-colors cursor-pointer ${
                    workspacePreset === id
                      ? 'bg-[var(--accent)] text-[var(--accent-fg,#fff)] font-medium'
                      : 'text-[var(--fg-dim)] hover:text-[var(--fg-heading)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Full-width live generation & model-loading progress strip */}
      {project && isGenerating && (
        <div
          data-testid="audiobook-progress-panel"
          className="flex flex-col gap-1.5 bg-[var(--control-bg)]/70 border border-[var(--border)] rounded-md p-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="font-medium text-[var(--fg-heading)] flex items-center gap-1.5 min-w-0">
                {isPaused ? (
                  <Pause size={12} className="text-[var(--c-new)] shrink-0" />
                ) : phaseDisplay.modelBadge === 'loading' || phaseDisplay.modelBadge === 'starting' ? (
                  <Loader2
                    size={12}
                    className="animate-spin shrink-0"
                    style={{ color: toneColor }}
                  />
                ) : (
                  <Activity
                    size={12}
                    className="animate-pulse shrink-0"
                    style={{ color: toneColor }}
                  />
                )}
                <span className="truncate">
                  {isPaused
                    ? t('subtitles.dubbingPausedLabel', { defaultValue: 'Paused' })
                    : phaseDisplay.label}
                </span>
              </span>

              {phaseDisplay.modelBadgeLabel && !isPaused && (
                <span
                  data-testid="audiobook-model-status-badge"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] font-medium shrink-0"
                  style={{
                    color: badgeColor,
                    borderColor: `color-mix(in srgb, ${badgeColor} 45%, transparent)`,
                    backgroundColor: `color-mix(in srgb, ${badgeColor} 12%, transparent)`,
                  }}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${phaseDisplay.modelBadge !== 'loaded' ? 'animate-pulse' : ''}`}
                    style={{ backgroundColor: badgeColor }}
                  />
                  <span>{phaseDisplay.modelBadgeLabel}</span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] text-[var(--fg-dim)] shrink-0 tabular-nums">
              <span>
                <strong className="text-[var(--fg-heading)]">
                  {queueCompleted}/{queueTotal}
                </strong>
              </span>
              {progressStats && (
                <span>
                  {t('subtitles.dubbingEtaElapsed', {
                    time: formatCompactDuration(progressStats.elapsedMs),
                  })}
                </span>
              )}
              {progressStats &&
                (progressStats.remainingMs !== null ? (
                  <>
                    <span
                      className="text-[var(--fg)] font-semibold"
                      title={
                        progressStats.avgWordsPerSec !== null &&
                        progressStats.remainingWords !== null
                          ? t('subtitles.dubbingEtaWordsRate', {
                              wps: progressStats.avgWordsPerSec.toFixed(1),
                              rem: progressStats.remainingWords,
                            })
                          : undefined
                      }
                    >
                      {t('subtitles.dubbingEtaRemaining', {
                        time: formatCompactDuration(progressStats.remainingMs),
                      })}
                    </span>
                    {progressStats.estimatedFinishAtMs !== null && (
                      <span className="inline-flex items-center gap-1 text-[var(--accent)] font-semibold">
                        <Clock size={11} />
                        <span>
                          {t('subtitles.dubbingEtaFinish', {
                            time: new Date(progressStats.estimatedFinishAtMs).toLocaleTimeString(
                              [],
                              { hour: '2-digit', minute: '2-digit' }
                            ),
                          })}
                        </span>
                      </span>
                    )}
                    {progressStats.avgSecPerItem !== null && (
                      <span className="opacity-80">
                        ({t('subtitles.dubbingEtaRate', {
                          sec: progressStats.avgSecPerItem.toFixed(1),
                        })}
                        {progressStats.avgWordsPerSec !== null
                          ? ` · ${progressStats.avgWordsPerSec.toFixed(1)} w/s`
                          : ''}
                        )
                      </span>
                    )}
                  </>
                ) : (
                  <span>{t('subtitles.dubbingEtaCalculating')}</span>
                ))}
              <span className="text-[var(--fg-heading)] font-semibold">{queuePct}%</span>
            </div>
          </div>

          {!isPaused && (phaseDisplay.isIndeterminateLoad || phaseDisplay.modelLoadPct !== null) ? (
            <div className="space-y-1">
              <div className="w-full h-1.5 bg-[var(--panel)] rounded-full overflow-hidden border border-[var(--border)]">
                {phaseDisplay.modelLoadPct !== null ? (
                  <div
                    className="h-full transition-all duration-200"
                    style={{
                      width: `${phaseDisplay.modelLoadPct}%`,
                      backgroundColor: toneColor,
                    }}
                  />
                ) : (
                  <div
                    className="h-full w-2/5 rounded-full animate-pulse"
                    style={{ backgroundColor: toneColor }}
                  />
                )}
              </div>
              <ProgressBar percent={queuePct} variant="bar" />
            </div>
          ) : (
            <ProgressBar percent={queuePct} variant="bar" />
          )}
        </div>
      )}
    </header>
  );
};
