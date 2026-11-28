import React from 'react';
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
import { extractFileNameFromPath } from '../../services/subtitleOperations';

export interface SubtitleHeaderToolbarProps {
  project: SubtitleProject | null;
  settings: AppSettings;
  translatedCount: number;
  totalCount: number;
  progressPct: number;
  selectedIndices: number[];
  canUndo: boolean;
  canRedo: boolean;
  isTranslating: boolean;
  isQueueProcessing: boolean;
  queueLength: number;
  showToolsDrawer: boolean;
  showQaPanel: boolean;
  showQueuePanel: boolean;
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

export const SubtitleHeaderToolbar: React.FC<SubtitleHeaderToolbarProps> = ({
  project,
  settings,
  translatedCount,
  totalCount,
  progressPct,
  selectedIndices,
  canUndo,
  canRedo,
  isTranslating,
  isQueueProcessing,
  queueLength,
  showToolsDrawer,
  showQaPanel,
  showQueuePanel,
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
    <div className="settings-card">
      <div
        className="settings-card-header flex flex-wrap items-center justify-between gap-2.5"
        style={{ padding: '7px 12px' }}
      >
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            data-testid="subtitles-open-file-btn"
            onClick={onOpenFile}
            className="btn-primary"
          >
            <FolderOpen size={14} />
            <span>{t('subtitles.loadFile', { defaultValue: 'Open Subtitle File' })}</span>
          </button>

          <button
            type="button"
            onClick={onOpenVideoExtract}
            className="btn-secondary flex items-center gap-1.5"
            title={t('tooltips.extractSubtitles')}
          >
            <Film size={14} color="var(--accent)" />
            <span>{t('subtitles.videoFfmpegShort', { defaultValue: 'Video (FFmpeg)' })}</span>
          </button>

          <span
            className="pill calm max-w-sm truncate"
            title={project ? project.origin_video_file || project.source_file : undefined}
          >
            {project
              ? extractFileNameFromPath(project.origin_video_file || project.source_file)
              : t('subtitles.noFileLoadedShort', { defaultValue: 'No file loaded' })}
          </span>
        </div>

        {/* Progress bar */}
        {project && (
          <div className="flex items-center gap-2.5 flex-1 max-w-md">
            <div className="flex-1 bg-[var(--control-bg)] rounded-full h-2.5 overflow-hidden border border-[var(--border)]">
              <div
                className="h-full transition-all duration-300"
                style={{
                  width: `${progressPct}%`,
                  background: 'linear-gradient(90deg, var(--c-working) 0%, var(--accent) 100%)',
                }}
              />
            </div>
            <span className="text-xs font-mono text-[var(--fg-dim)] shrink-0 tabular-nums">
              {translatedCount}/{totalCount} ({progressPct.toFixed(1)}%)
            </span>
          </div>
        )}

        {/* Quick Tools */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            data-testid="subtitles-undo-btn"
            onClick={onUndo}
            disabled={!project || !canUndo}
            className="icon-btn disabled:opacity-35"
            title={t('subtitles.undoTooltip')}
            aria-label={t('subtitles.undoTooltip')}
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            data-testid="subtitles-redo-btn"
            onClick={onRedo}
            disabled={!project || !canRedo}
            className="icon-btn disabled:opacity-35"
            title={t('subtitles.redoTooltip')}
            aria-label={t('subtitles.redoTooltip')}
          >
            <Redo2 size={14} />
          </button>
          <div className="w-px h-4 bg-[var(--border)] mx-0.5" />
          <button
            type="button"
            onClick={onOpenGoToLine}
            disabled={!project}
            className="icon-btn"
            title={t('subtitles.goToLineTooltip', { defaultValue: 'Go to line (Ctrl+G)' })}
          >
            <Hash size={14} />
          </button>
          <button
            type="button"
            data-testid="subtitles-shift-lines-btn"
            onClick={onOpenShiftLines}
            disabled={!project}
            className="icon-btn"
            title={t('subtitles.shiftLinesTitle', { defaultValue: 'Line Shift Correction (Shift ±1)' })}
          >
            <ArrowUpDown size={14} />
          </button>
          <button
            type="button"
            data-testid="subtitles-find-btn"
            onClick={onOpenFindDialog}
            disabled={!project}
            className="icon-btn"
            title={t('subtitles.findTooltip', { defaultValue: 'Find in subtitles (Ctrl+F)' })}
          >
            <Search size={14} />
          </button>
          <button
            type="button"
            data-testid="subtitles-bulk-paste-btn"
            onClick={onOpenBulkPaste}
            disabled={!project}
            className="icon-btn"
            title={t('subtitles.bulkPasteTooltip', { defaultValue: 'Bulk paste translations (Ctrl+Shift+V)' })}
          >
            <ClipboardPaste size={14} />
          </button>
          <button
            type="button"
            onClick={onClearAllTranslations}
            disabled={!project}
            className="icon-btn icon-btn-danger"
            title={t('subtitles.clearAllTranslations', { defaultValue: 'Clear all translations' })}
          >
            <Eraser size={14} />
          </button>
          {onExplainSelectedInAi && (
            <button
              type="button"
              data-testid="subtitles-explain-ai-btn"
              onClick={onExplainSelectedInAi}
              disabled={!project || project.entries.length === 0}
              className="filter-chip disabled:opacity-40"
              title={t('chat.explainInAiTooltip')}
            >
              <Bot size={13} className="text-[var(--accent)]" />
              <span>{t('chat.explainInAiBtn')}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="subtitles-tools-toggle-btn"
            disabled={!project}
            onClick={onToggleToolsDrawer}
            className={`filter-chip ${showToolsDrawer ? 'active' : ''} disabled:opacity-40`}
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
            className={`filter-chip ${showQaPanel ? 'active' : ''} disabled:opacity-40`}
            title={t('subtitles.qaToggleTooltip')}
          >
            <ShieldAlert
              size={13}
              className={
                qaErrorCount > 0 ? 'text-rose-400' : qaWarningCount > 0 ? 'text-amber-400' : ''
              }
            />
            <span>{t('subtitles.qaBtn', { count: qaIssuesCount })}</span>
          </button>
          <button
            type="button"
            onClick={onToggleQueuePanel}
            className={`filter-chip ${showQueuePanel ? 'active' : ''}`}
          >
            <Layers size={13} />
            <span>{t('subtitles.queueBtn', { count: queueLength, defaultValue: `Queue (${queueLength})` })}</span>
          </button>
          {onToggleDubbingPanel && (
            <button
              type="button"
              data-testid="subtitles-dubbing-toggle-btn"
              disabled={!project}
              onClick={onToggleDubbingPanel}
              className={`filter-chip ${showDubbingPanel ? 'active' : ''} disabled:opacity-40`}
              title={t('subtitles.dubbingToggleTooltip')}
            >
              <Mic size={13} className="text-[var(--accent)]" />
              <span>{t('subtitles.dubbingBtn', { count: dubbedCount })}</span>
            </button>
          )}
        </div>
      </div>

      {/* Action Controls & Settings Bar */}
      {project && (
        <div className="px-3 py-1.5 border-t border-[var(--border)] bg-[var(--bg)] flex flex-wrap items-center justify-between gap-2.5 rounded-b-lg">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={onTranslateSelected}
              disabled={isTranslating || isQueueProcessing}
              className="btn-secondary"
              style={{ padding: '6px 12px', fontSize: '12px' }}
            >
              <Play size={13} color="var(--c-working)" />
              <span>{t('subtitles.translateSelected', { defaultValue: 'Translate selected' })}</span>
            </button>

            <button
              type="button"
              onClick={onTranslateAll}
              disabled={isTranslating || isQueueProcessing}
              className="btn-primary"
              style={{ padding: '6px 14px', fontSize: '12px' }}
            >
              <Play size={13} fill="currentColor" />
              <span>{t('subtitles.translateRemaining', { defaultValue: 'Translate remaining' })}</span>
            </button>

            {selectedIndices.length > 0 && (
              <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[var(--control-bg)] border border-[var(--border)] text-xs select-none">
                <span className="text-[var(--fg-dim)]">
                  {t('subtitles.selectedLabel', { defaultValue: 'Selected' })}:
                </span>
                <span className="font-semibold text-[var(--accent)] font-mono">
                  {selectedIndices.length}
                </span>
                <button
                  type="button"
                  onClick={onClearSelection}
                  className="ml-1 text-[11px] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:underline flex items-center gap-0.5 font-medium transition cursor-pointer"
                  title={t('subtitles.deselectAll', { defaultValue: 'Deselect all (Esc)' })}
                >
                  <X size={12} />
                  <span>{t('subtitles.deselectAll', { defaultValue: 'Deselect all' })}</span>
                </button>
                <button
                  type="button"
                  onClick={onSelectAll}
                  className="text-[11px] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:underline ml-1 cursor-pointer"
                  title={t('subtitles.selectAll', { defaultValue: 'Select all (Ctrl+A)' })}
                >
                  <span>{t('subtitles.selectAllShort', { defaultValue: 'All' })}</span>
                </button>
              </div>
            )}

            {(isTranslating || isQueueProcessing) && (
              <button
                type="button"
                onClick={onStopActive}
                className="btn-secondary"
                style={{ color: 'var(--c-errored)', borderColor: 'var(--c-errored)' }}
              >
                <Square size={13} fill="currentColor" />
                <span>{t('subtitles.stopBtn', { defaultValue: 'Stop' })}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onSaveProgress}
              className="btn-secondary"
              style={{ padding: '6px 12px', fontSize: '12px' }}
            >
              <Save size={13} />
              <span>{t('subtitles.saveProgressBtn', { defaultValue: 'Save progress' })}</span>
            </button>

            <button
              type="button"
              onClick={onOpenExportDialog}
              className="btn-secondary"
              style={{ padding: '6px 12px', fontSize: '12px', color: 'var(--c-new)' }}
            >
              <Download size={13} />
              <span>{t('subtitles.exportFile', { defaultValue: 'Export Subtitles' })}</span>
            </button>
          </div>

          {/* Language Pair, Prompt Profile & Chunk Size Selectors */}
          <div className="flex items-center flex-wrap gap-2.5 text-xs">
            <div className="flex items-center gap-1.5 bg-[var(--control-bg)] px-2 py-0.5 rounded-lg border border-[var(--border)]">
              <Languages size={13} className="text-[var(--accent)] shrink-0" />
              <span className="text-[var(--fg-dim)] text-[11px] font-medium">
                {t('subtitles.languageLabel', { defaultValue: 'Language:' })}
              </span>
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
                selectClassName="!h-[30px] !min-h-0 !text-xs !py-0 !px-2"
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
                selectClassName="!h-[30px] !min-h-0 !text-xs !py-0 !px-2"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[var(--fg-dim)]">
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
                className="sort-select"
                style={{ padding: '4px 24px 4px 10px', fontSize: '11.5px' }}
              >
                <option value="general">
                  {t('subtitles.profileGeneral', { defaultValue: 'Standard (General)' })}
                </option>
                <option value="english_polish">
                  {t('subtitles.profileEnPl', { defaultValue: 'English → Polish' })}
                </option>
                <option value="chinese_cultivation">
                  {t('subtitles.profileZhCultivation', { defaultValue: 'Chinese (Donghua / Cultivation)' })}
                </option>
                <option value="custom">
                  {t('subtitles.profileCustom', { defaultValue: 'Custom' })}
                </option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[var(--fg-dim)]">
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
                className="form-input text-center font-mono"
                style={{ width: '56px', padding: '3px 6px', fontSize: '11.5px' }}
              />
              <span className="text-[var(--fg-dim)]">
                {t('subtitles.linesUnit', { defaultValue: 'lines' })}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
