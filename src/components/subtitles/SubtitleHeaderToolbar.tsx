import React, { memo } from 'react';
import {
  ArrowUpDown,
  Bot,
  ClipboardPaste,
  Clock,
  Download,
  Eraser,
  Film,
  FolderOpen,
  Hash,
  Languages,
  Layers,
  Mic,
  Play,
  Redo2,
  Save,
  Search,
  ShieldAlert,
  Square,
  Undo2,
  X,
} from 'lucide-react';
import type { AppSettings, SubtitleProject } from '../../types';
import { useTranslation } from '../../i18n';
import { LanguageSelect } from '../common/LanguageSelect';

export interface SubtitleHeaderToolbarProps {
  project: SubtitleProject | null;
  settings: AppSettings;
  selectedIndices: number[];
  canUndo: boolean;
  canRedo: boolean;
  isTranslating: boolean;
  isQueueProcessing: boolean;
  queueLength: number;
  showToolsDrawer: boolean;
  showQaPanel: boolean;
  showQueuePanel: boolean;
  showTranslationPanel?: boolean;
  showDubbingPanel?: boolean;
  dubbedCount?: number;
  qaIssuesCount: number;
  qaErrorCount: number;
  qaWarningCount: number;
  onOpenFile: () => void;
  onOpenVideoExtract: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenGoToLine: () => void;
  onOpenShiftLines: () => void;
  onOpenFindDialog: () => void;
  onOpenBulkPaste: () => void;
  onClearAllTranslations: () => void;
  onToggleToolsDrawer: () => void;
  onToggleQaPanel: () => void;
  onToggleQueuePanel: () => void;
  onToggleTranslationPanel?: () => void;
  onToggleDubbingPanel?: () => void;
  onTranslateSelected: () => void;
  onTranslateAll: () => void;
  onClearSelection: () => void;
  onSelectAll: () => void;
  onStopActive: () => void;
  onSaveProgress: () => void;
  onOpenExportDialog: () => void;
  onUpdateSettings: (settings: AppSettings) => void;
  onExplainSelectedInAi?: () => void;
}

export const SubtitleHeaderToolbar: React.FC<SubtitleHeaderToolbarProps> = memo(({
  project,
  settings,
  selectedIndices,
  canUndo,
  canRedo,
  isTranslating,
  isQueueProcessing,
  queueLength,
  showToolsDrawer,
  showQaPanel,
  showQueuePanel,
  showTranslationPanel = true,
  showDubbingPanel = false,
  dubbedCount = 0,
  qaIssuesCount,
  qaErrorCount,
  qaWarningCount,
  onOpenFile,
  onOpenVideoExtract,
  onUndo,
  onRedo,
  onOpenGoToLine,
  onOpenShiftLines,
  onOpenFindDialog,
  onOpenBulkPaste,
  onClearAllTranslations,
  onToggleToolsDrawer,
  onToggleQaPanel,
  onToggleQueuePanel,
  onToggleTranslationPanel,
  onToggleDubbingPanel,
  onTranslateSelected,
  onTranslateAll,
  onClearSelection,
  onSelectAll,
  onStopActive,
  onSaveProgress,
  onOpenExportDialog,
  onUpdateSettings,
  onExplainSelectedInAi,
}) => {
  const { t } = useTranslation();

  return (
    <div className="bg-[var(--bg-card)] border-b border-[var(--border)] shrink-0">
      {/* Row 1: Project File Actions (Left) + Save/Export & Workspace Panels (Right) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            data-testid="subtitles-open-file-btn"
            onClick={onOpenFile}
            className="btn-primary !py-1.5 !px-3 text-xs shrink-0"
          >
            <FolderOpen size={14} />
            <span>{t('subtitles.loadFile', { defaultValue: 'Open Subtitle File' })}</span>
          </button>

          <button
            type="button"
            onClick={onOpenVideoExtract}
            className="btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1.5 shrink-0"
            title={t('tooltips.extractSubtitles')}
          >
            <Film size={14} color="var(--accent)" />
            <span>{t('subtitles.videoFfmpegShort', { defaultValue: 'Video (FFmpeg)' })}</span>
          </button>
        </div>

        {/* Save/Export + Workspace Drawer Switchers */}
        <div className="flex items-center gap-2 flex-wrap">
          {project && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onSaveProgress}
                className="btn-secondary !py-1 !px-2.5 text-xs"
                title={t('subtitles.saveProgressBtn', { defaultValue: 'Save progress' })}
              >
                <Save size={13} />
                <span>{t('subtitles.saveProgressBtn', { defaultValue: 'Save progress' })}</span>
              </button>

              <button
                type="button"
                onClick={onOpenExportDialog}
                className="btn-secondary !py-1 !px-2.5 text-xs"
                style={{ color: 'var(--c-new)', borderColor: 'color-mix(in srgb, var(--c-new) 40%, var(--border))' }}
              >
                <Download size={13} />
                <span>{t('subtitles.exportFile', { defaultValue: 'Export Subtitles' })}</span>
              </button>
            </div>
          )}

          {/* Segmented Workspace Panels */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)]">
            <button
              type="button"
              data-testid="subtitles-tools-toggle-btn"
              disabled={!project}
              onClick={onToggleToolsDrawer}
              className={`px-2 py-1 rounded-md text-xs inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40 ${
                showToolsDrawer
                  ? 'bg-[var(--bg-card)] text-[var(--fg-heading)] shadow-xs font-medium'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
              title={t('subtitles.toolsToggleTooltip')}
            >
              <Clock size={13} />
              <span>{t('subtitles.toolsBtn')}</span>
            </button>

            <button
              type="button"
              data-testid="subtitles-qa-toggle-btn"
              disabled={!project}
              onClick={onToggleQaPanel}
              className={`px-2 py-1 rounded-md text-xs inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40 ${
                showQaPanel
                  ? 'bg-[var(--bg-card)] text-[var(--fg-heading)] shadow-xs font-medium'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
              title={t('subtitles.qaToggleTooltip')}
            >
              <ShieldAlert
                size={13}
                className={
                  qaErrorCount > 0 ? 'text-[var(--c-errored)]' : qaWarningCount > 0 ? 'text-[var(--c-awaiting_permission)]' : ''
                }
              />
              <span>{t('subtitles.qaBtn', { count: qaIssuesCount })}</span>
            </button>

            <button
              type="button"
              onClick={onToggleQueuePanel}
              className={`px-2 py-1 rounded-md text-xs inline-flex items-center gap-1.5 transition cursor-pointer ${
                showQueuePanel
                  ? 'bg-[var(--bg-card)] text-[var(--fg-heading)] shadow-xs font-medium'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
            >
              <Layers size={13} />
              <span>{t('subtitles.queueBtn', { count: queueLength, defaultValue: `Queue (${queueLength})` })}</span>
            </button>

            {onToggleTranslationPanel && (
              <button
                type="button"
                data-testid="subtitles-translation-toggle-btn"
                disabled={!project}
                onClick={onToggleTranslationPanel}
                aria-pressed={showTranslationPanel}
                className={`px-2 py-1 rounded-md text-xs inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40 ${
                  showTranslationPanel
                    ? 'bg-[var(--bg-card)] text-[var(--fg-heading)] shadow-xs font-medium'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
                title={t('subtitles.translationToggleTooltip')}
              >
                <Languages size={13} className={showTranslationPanel ? 'text-[var(--accent)]' : ''} />
                <span>{t('subtitles.translationToggleBtn')}</span>
              </button>
            )}

            {onToggleDubbingPanel && (
              <button
                type="button"
                data-testid="subtitles-dubbing-toggle-btn"
                disabled={!project}
                onClick={onToggleDubbingPanel}
                aria-pressed={showDubbingPanel}
                className={`px-2 py-1 rounded-md text-xs inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40 ${
                  showDubbingPanel
                    ? 'bg-[var(--bg-card)] text-[var(--fg-heading)] shadow-xs font-medium'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
                title={t('subtitles.dubbingToggleTooltip')}
              >
                <Mic size={13} className={showDubbingPanel ? 'text-[var(--accent)]' : ''} />
                <span>{t('subtitles.dubbingBtn', { count: dubbedCount })}</span>
              </button>
            )}
          </div>

          {onExplainSelectedInAi && (
            <button
              type="button"
              data-testid="subtitles-explain-ai-btn"
              onClick={onExplainSelectedInAi}
              disabled={!project || project.entries.length === 0}
              className="btn-secondary !py-1 !px-2.5 text-xs disabled:opacity-40"
              title={t('chat.explainInAiTooltip')}
            >
              <Bot size={13} className="text-[var(--accent)]" />
              <span>{t('chat.explainInAiBtn')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Translate Actions + Grouped Edit Tools + Language/Batch Config */}
      {project && (
        <div
          data-testid="subtitles-translation-panel"
          className={
            showTranslationPanel
              ? 'px-2.5 py-1.5 border-t border-[var(--border)] bg-[var(--panel)]/60 flex flex-wrap items-center justify-between gap-2'
              : 'hidden'
          }
        >
          <div className="flex items-center gap-2 flex-wrap">
            {/* Group A: Primary Translation Actions */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onTranslateAll}
                disabled={isTranslating || isQueueProcessing}
                className="btn-primary !py-1 !px-3 text-xs"
              >
                <Play size={13} fill="currentColor" />
                <span>{t('subtitles.translateRemaining', { defaultValue: 'Translate remaining' })}</span>
              </button>

              <button
                type="button"
                onClick={onTranslateSelected}
                disabled={isTranslating || isQueueProcessing}
                className="btn-secondary !py-1 !px-2.5 text-xs"
              >
                <Play size={12} color="var(--c-working)" />
                <span>{t('subtitles.translateSelected', { defaultValue: 'Translate selected' })}</span>
              </button>

              {(isTranslating || isQueueProcessing) && (
                <button
                  type="button"
                  onClick={onStopActive}
                  className="btn-secondary !py-1 !px-2.5 text-xs"
                  style={{ color: 'var(--c-errored)', borderColor: 'var(--c-errored)' }}
                >
                  <Square size={12} fill="currentColor" />
                  <span>{t('subtitles.stopBtn', { defaultValue: 'Stop' })}</span>
                </button>
              )}
            </div>

            <div className="w-px h-5 bg-[var(--border)]" />

            {/* Group B: Grouped Editing & Navigation Tools */}
            <div className="flex items-center gap-0.5 px-1 py-0.5 rounded-md bg-[var(--control-bg)] border border-[var(--border)]">
              <button
                type="button"
                data-testid="subtitles-undo-btn"
                onClick={onUndo}
                disabled={!canUndo}
                className="icon-btn icon-btn-sm disabled:opacity-35"
                title={t('subtitles.undoTooltip')}
                aria-label={t('subtitles.undoTooltip')}
              >
                <Undo2 size={13} />
              </button>
              <button
                type="button"
                data-testid="subtitles-redo-btn"
                onClick={onRedo}
                disabled={!canRedo}
                className="icon-btn icon-btn-sm disabled:opacity-35"
                title={t('subtitles.redoTooltip')}
                aria-label={t('subtitles.redoTooltip')}
              >
                <Redo2 size={13} />
              </button>
              <div className="w-px h-3.5 bg-[var(--border)] mx-0.5" />
              <button
                type="button"
                onClick={onOpenGoToLine}
                className="icon-btn icon-btn-sm"
                title={t('subtitles.goToLineTooltip', { defaultValue: 'Go to line (Ctrl+G)' })}
              >
                <Hash size={13} />
              </button>
              <button
                type="button"
                data-testid="subtitles-shift-lines-btn"
                onClick={onOpenShiftLines}
                className="icon-btn icon-btn-sm"
                title={t('subtitles.shiftLinesTitle', { defaultValue: 'Line Shift Correction (Shift ±1)' })}
              >
                <ArrowUpDown size={13} />
              </button>
              <button
                type="button"
                data-testid="subtitles-find-btn"
                onClick={onOpenFindDialog}
                className="icon-btn icon-btn-sm"
                title={t('subtitles.findTooltip', { defaultValue: 'Find in subtitles (Ctrl+F)' })}
              >
                <Search size={13} />
              </button>
              <button
                type="button"
                data-testid="subtitles-bulk-paste-btn"
                onClick={onOpenBulkPaste}
                className="icon-btn icon-btn-sm"
                title={t('subtitles.bulkPasteTooltip', { defaultValue: 'Bulk paste translations (Ctrl+Shift+V)' })}
              >
                <ClipboardPaste size={13} />
              </button>
              <button
                type="button"
                onClick={onClearAllTranslations}
                className="icon-btn icon-btn-sm icon-btn-danger"
                title={t('subtitles.clearAllTranslations', { defaultValue: 'Clear all translations' })}
              >
                <Eraser size={13} />
              </button>
            </div>

            {/* Compact Selection Counter */}
            {selectedIndices.length > 0 && (
              <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[var(--control-bg)] border border-[var(--border)] text-[11px] select-none">
                <span className="text-[var(--fg-dim)]">
                  {t('subtitles.selectedLabel', { defaultValue: 'Selected' })}:
                </span>
                <span className="font-semibold text-[var(--accent)] font-mono">
                  {selectedIndices.length}
                </span>
                <span className="w-px h-3 bg-[var(--border)]" />
                <button
                  type="button"
                  onClick={onSelectAll}
                  className="text-[var(--fg-dim)] hover:text-[var(--fg)] hover:underline cursor-pointer"
                  title={t('subtitles.selectAll', { defaultValue: 'Select all (Ctrl+A)' })}
                >
                  {t('subtitles.selectAllShort', { defaultValue: 'All' })}
                </button>
                <button
                  type="button"
                  onClick={onClearSelection}
                  className="p-0.5 rounded text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)] transition cursor-pointer"
                  title={t('subtitles.deselectAll', { defaultValue: 'Deselect all (Esc)' })}
                  aria-label={t('subtitles.deselectAll', { defaultValue: 'Deselect all (Esc)' })}
                >
                  <X size={11} />
                </button>
              </div>
            )}
          </div>

          {/* Group C: Language Pair, Prompt Profile & Chunk Size */}
          <div className="flex items-center flex-wrap gap-2 text-xs">
            <div className="flex items-center gap-1.5 bg-[var(--control-bg)] px-2 py-0.5 rounded-md border border-[var(--border)]">
              <Languages size={13} className="text-[var(--accent)] shrink-0" />
              <LanguageSelect
                value={settings.translation.source_language}
                onChange={(val) =>
                  onUpdateSettings({
                    ...settings,
                    translation: {
                      ...settings.translation,
                      source_language: val,
                    },
                  })
                }
                includeAuto
                selectClassName="!h-[26px] !min-h-0 !text-xs !py-0 !px-1.5"
              />
              <span className="text-[var(--fg-dim)] font-bold">&rarr;</span>
              <LanguageSelect
                value={settings.translation.target_language}
                onChange={(val) =>
                  onUpdateSettings({
                    ...settings,
                    translation: {
                      ...settings.translation,
                      target_language: val,
                    },
                  })
                }
                selectClassName="!h-[26px] !min-h-0 !text-xs !py-0 !px-1.5"
              />
            </div>

            <div className="flex items-center gap-1.5 bg-[var(--control-bg)] px-2 py-0.5 rounded-md border border-[var(--border)]">
              <span className="text-[var(--fg-dim)] text-[11px]">
                {t('subtitles.promptProfileLabel', { defaultValue: 'Prompt Profile:' })}
              </span>
              <select
                value={settings.subtitles.prompt_profile}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    subtitles: {
                      ...settings.subtitles,
                      prompt_profile: e.target.value,
                    },
                  })
                }
                className="bg-transparent text-[var(--fg-heading)] text-[11.5px] font-medium focus:outline-none cursor-pointer py-0.5"
              >
                <option value="general" className="bg-[var(--bg)] text-[var(--fg)]">
                  {t('subtitles.profileGeneral', { defaultValue: 'Standard (General)' })}
                </option>
                <option value="english_polish" className="bg-[var(--bg)] text-[var(--fg)]">
                  {t('subtitles.profileEnPl', { defaultValue: 'English → Polish' })}
                </option>
                <option value="chinese_cultivation" className="bg-[var(--bg)] text-[var(--fg)]">
                  {t('subtitles.profileZhCultivation', { defaultValue: 'Chinese (Donghua / Cultivation)' })}
                </option>
                <option value="custom" className="bg-[var(--bg)] text-[var(--fg)]">
                  {t('subtitles.profileCustom', { defaultValue: 'Custom' })}
                </option>
              </select>
            </div>

            <div
              className="flex items-center gap-1 bg-[var(--control-bg)] px-2 py-0.5 rounded-md border border-[var(--border)]"
              title={t('subtitles.batchLabel', { defaultValue: 'Batch:' })}
            >
              <span className="text-[var(--fg-dim)] text-[11px]">
                {t('subtitles.batchLabel', { defaultValue: 'Batch:' })}
              </span>
              <input
                type="number"
                min="10"
                max="300"
                value={settings.subtitles.default_chunk_size}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    subtitles: {
                      ...settings.subtitles,
                      default_chunk_size: Number(e.target.value),
                    },
                  })
                }
                className="bg-transparent text-center font-mono text-[var(--fg-heading)] text-[11.5px] font-semibold focus:outline-none w-11"
              />
              <span className="text-[var(--fg-dim)] text-[11px]">
                {t('subtitles.linesUnit', { defaultValue: 'lines' })}
              </span>
            </div>

            {onToggleTranslationPanel && (
              <button
                type="button"
                data-testid="subtitles-translation-close-btn"
                onClick={onToggleTranslationPanel}
                className="icon-btn icon-btn-sm shrink-0"
                title={t('common.close', { defaultValue: 'Close' })}
                aria-label={t('common.close', { defaultValue: 'Close' })}
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
