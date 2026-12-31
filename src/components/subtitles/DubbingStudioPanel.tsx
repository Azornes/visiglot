import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import {
  Activity,
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronDown,
  Clock,
  Eraser,
  FileAudio,
  FileVideo,
  FolderArchive,
  FolderOpen,
  FolderSearch,
  Gauge,
  History,
  Loader2,
  Mic,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Scissors,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  UserCheck,
  Users,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import { resolveActiveTtsLicenseInfo } from '../../utils/modelCenter';
import { HelpTip, ProgressBar } from '../../shared-ui';
import { useManagedFileDrop } from '../../hooks/useManagedFileDrop';
import { AUDIO_SAMPLE_EXTENSIONS } from '../../utils/managedFileDrop';
import type {
  AppSettings,
  AudioTakeEntry,
  DubExportProgressEvent,
  DubbingProjectAsset,
  DubbingProjectAssetReport,
  SubtitleEntry,
  SubtitleProject,
  SubtitleSettings,
  TtsGenerationPhaseEvent,
  VoiceProfile,
} from '../../types';
import {
  DEFAULT_DUB_EXPORT_SETTINGS,
  resolveDubExportDefaults,
} from '../../utils/settings';
import {
  applyBulkSpeakerMapping,
  collectDubbingSpeakers,
  computeTimelineTrackLayout,
  formatCompactDuration,
  getDubbingRowKey,
  summarizeDubbingAudioQa,
  type DubbingProgressStats,
} from '../../services/dubbingQueue';
import { collectBatchAudioGroups } from '../../services/batchAlignment';
import type { SubtitleQaIssue } from '../../services/subtitleQa';
import { computeWordDiff } from '../../utils/wordDiff';
import { getActiveDubbingText } from '../../utils/dubbingSettings';
import {
  getModelBadgeColorVar,
  getPhaseToneColorVar,
  resolveTtsPhaseDisplay,
} from '../../services/ttsPhaseDisplay';
import { DubbingTimingAssistantModal } from './DubbingTimingAssistantModal';
import { DubbingQualityReviewModal } from './DubbingQualityReviewModal';
import type { VideoExportInitialOptions } from './VideoExportMuxView';
import { DubbingAssetsModal } from './DubbingAssetsModal';
import { VoiceTrainingModal } from '../settings/tabs/VoiceTrainingModal';
import { api } from '../../api/tauri';
import { DubbingAdvancedToolsModal } from './DubbingAdvancedToolsModal';
import { DubbingTimeline } from './DubbingTimeline';
import type { RecastSnapshot } from '../../services/dubbingUpgrades';

export interface DubbingStudioPanelProps {
  project: SubtitleProject;
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  selectedIndices: number[];
  isDubbing: boolean;
  isPaused: boolean;
  dubProgressPct: number;
  dubStats?: DubbingProgressStats | null;
  phaseEvent: TtsGenerationPhaseEvent | null;
  isExporting?: 'audio' | 'video' | null;
  exportProgress?: DubExportProgressEvent | null;
  takeHistory: Record<string, AudioTakeEntry[]>;
  recastSnapshots?: RecastSnapshot[];
  onSaveRecastSnapshot?: (snap: RecastSnapshot) => void;
  assetReport: DubbingProjectAssetReport | null;
  qaIssuesByRow?: ReadonlyMap<number, SubtitleQaIssue[]>;
  playingRowIndex: number | null;
  validationErrors: string[];
  onDismissValidationErrors: () => void;
  onDubSelected: () => void;
  onRegenerateSelected: () => void;
  onApplyDefaultVoice: () => void;
  onDubRemaining: () => void;
  onDubBatchGemini: () => void;
  onRetryFailed: () => void;
  onClearSelectedAudio: () => void;
  onInsertRow: (above: boolean) => void;
  onRetryIndices: (indices: number[]) => void;
  onSplitBatchAudio: (useForcedAlignment: boolean) => void;
  onTogglePause: () => void;
  onStopDubbing: () => void;
  onPlayRowAudio: (index: number) => void;
  onStopPlayback: () => void;
  onJumpToRow: (index: number) => void;
  onSelectRows: (indices: number[]) => void;
  onUpdateEntries: (entries: SubtitleEntry[]) => void;
  onUpdateRowDubbingMeta: (
    index: number,
    patch: Partial<
      Pick<
        SubtitleEntry,
        'speaker' | 'voice_name' | 'reference_audio_path' | 'reference_text' | 'style_prompt'
      >
    >
  ) => void;
  onUpdateRowTiming: (
    index: number,
    startMs: number,
    endMs: number,
    startTime: string,
    endTime: string
  ) => void;
  onClearProblemAudio: (indices: number[]) => void;
  onRefreshAssetReport: () => void;
  onRelinkAsset: (asset: DubbingProjectAsset, newPath: string) => void;
  onFitRowToSlot: (index: number) => void;
  onVerifyRowAsr: (index: number) => void;
  onAlignRow: (index: number) => void;
  onRestoreTake: (index: number, take: AudioTakeEntry) => void;
  onExportDubbedAudio: (opts: {
    smartPlacement: boolean;
    normalizeLoudness: boolean;
    targetLufs: number;
    normalizePerClip: boolean;
    clipFadeMs: number;
    maxSpeedup: number | null;
    allowTailOverlap?: boolean;
  }) => void;
  onExportDubbingAudacityZip?: () => void;
  onOpenVideoExport: (opts: VideoExportInitialOptions) => void;
  onCleanupOrphans: () => void;
  onSaveDubbingProject: () => void;
  onLoadDubbingProject: () => void;
  onExportDubbingPackage: () => void;
  onImportDubbingPackage: () => void;
  onClose: () => void;
}

interface RowReferenceAudioInputProps {
  value: string;
  placeholder: string;
  browseTitle: string;
  onChange: (path: string | null) => void;
}

const RowReferenceAudioInput: React.FC<RowReferenceAudioInputProps> = ({
  value,
  placeholder,
  browseTitle,
  onChange,
}) => {
  const { dropRef, isDragOver, isImporting, dropError, clearDropError, dragProps } =
    useManagedFileDrop({
      category: 'voices',
      allowedExtensions: AUDIO_SAMPLE_EXTENSIONS,
      priority: 25,
      onImported: (importedPath) => onChange(importedPath),
    });

  return (
    <div className="space-y-0.5">
      <div
        ref={dropRef}
        {...dragProps}
        data-drag-over={isDragOver ? 'true' : undefined}
        className={`flex items-center gap-1 rounded transition-colors ${
          isDragOver ? 'ring-2 ring-[var(--accent)]/40 bg-[var(--accent)]/10' : ''
        }`.trim()}
      >
        <input
          type="text"
          value={value}
          disabled={isImporting}
          onChange={(e) => {
            clearDropError();
            onChange(e.target.value || null);
          }}
          placeholder={placeholder}
          className={`form-input text-[11px] px-2 py-1 flex-1 font-mono ${
            isDragOver ? '!border-[var(--accent)]' : ''
          }`.trim()}
        />
        <button
          type="button"
          disabled={isImporting}
          onClick={async () => {
            const picked = await open({
              multiple: false,
              filters: [
                { name: 'Audio', extensions: [...AUDIO_SAMPLE_EXTENSIONS] },
              ],
            });
            if (typeof picked === 'string' && picked.trim()) {
              clearDropError();
              onChange(picked.trim());
            }
          }}
          className="btn-secondary !py-1 !px-1.5 shrink-0"
          title={browseTitle}
        >
          {isImporting ? <Loader2 size={11} className="animate-spin" /> : <FolderOpen size={11} />}
        </button>
      </div>
      {dropError && (
        <div role="alert" className="text-[10px] text-[var(--c-errored)]">
          {dropError}
        </div>
      )}
    </div>
  );
};

export const DubbingStudioPanel: React.FC<DubbingStudioPanelProps> = memo(({
  project,
  settings,
  onUpdateSettings,
  selectedIndices,
  isDubbing,
  isPaused,
  dubProgressPct,
  dubStats = null,
  phaseEvent,
  isExporting = null,
  exportProgress = null,
  takeHistory,
  recastSnapshots: externalRecastSnapshots,
  onSaveRecastSnapshot: externalSaveRecastSnapshot,
  assetReport,
  qaIssuesByRow,
  playingRowIndex,
  validationErrors,
  onDismissValidationErrors,
  onDubSelected,
  onRegenerateSelected,
  onApplyDefaultVoice,
  onDubRemaining,
  onDubBatchGemini,
  onRetryFailed,
  onClearSelectedAudio,
  onInsertRow,
  onRetryIndices,
  onSplitBatchAudio,
  onTogglePause,
  onStopDubbing,
  onPlayRowAudio,
  onStopPlayback,
  onJumpToRow,
  onSelectRows,
  onUpdateEntries,
  onUpdateRowDubbingMeta,
  onUpdateRowTiming,
  onClearProblemAudio,
  onRefreshAssetReport,
  onRelinkAsset,
  onFitRowToSlot,
  onVerifyRowAsr,
  onAlignRow,
  onRestoreTake,
  onExportDubbedAudio,
  onExportDubbingAudacityZip,
  onOpenVideoExport,
  onCleanupOrphans,
  onSaveDubbingProject,
  onLoadDubbingProject,
  onExportDubbingPackage,
  onImportDubbingPackage,
  onClose,
}) => {
  const { t } = useTranslation();
  const ttsLicenseInfo = useMemo(
    () => resolveActiveTtsLicenseInfo(settings.tts.active_provider, settings.tts.model),
    [settings.tts.active_provider, settings.tts.model]
  );
  const phaseDisplay = useMemo(
    () =>
      resolveTtsPhaseDisplay(
        phaseEvent,
        t,
        t('subtitles.dubbingInProgress')
      ),
    [phaseEvent, t]
  );
  const modelBadgeColor = getModelBadgeColorVar(phaseDisplay.modelBadge);
  const phaseToneColor = getPhaseToneColorVar(phaseDisplay.tone);

  // Export & Mix Tuning Controls (persisted in AppSettings.subtitles)
  const resolvedDubExport = resolveDubExportDefaults(settings.subtitles);
  const smartPlacement = resolvedDubExport.smartPlacement;
  const normalizeLoudness = resolvedDubExport.normalizeLoudness;
  const normalizePerClip = resolvedDubExport.normalizePerClip;
  const targetLufs = resolvedDubExport.targetLufs;
  const clipFadeMs = resolvedDubExport.clipFadeMs;
  const unlimitedSpeedup = resolvedDubExport.maxSpeedup === null;
  const maxSpeedup = resolvedDubExport.maxSpeedup ?? 1.35;
  const allowTailOverlap = resolvedDubExport.allowTailOverlap;
  const audioMixMode = resolvedDubExport.audioMixMode;
  const originalVolume = resolvedDubExport.originalAudioVolume;

  const lastFiniteSpeedupRef = useRef<number>(resolvedDubExport.maxSpeedup ?? 1.35);

  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const persistExportPatch = useCallback(
    (patch: Partial<SubtitleSettings>) => {
      const cur = settingsRef.current;
      onUpdateSettings({
        ...cur,
        subtitles: {
          ...cur.subtitles,
          ...patch,
        },
      });
    },
    [onUpdateSettings]
  );

  const handleResetExportDefaults = useCallback(() => {
    lastFiniteSpeedupRef.current = DEFAULT_DUB_EXPORT_SETTINGS.dub_export_max_speedup ?? 1.35;
    persistExportPatch({ ...DEFAULT_DUB_EXPORT_SETTINGS });
  }, [persistExportPatch]);
  const [showTimingAssistant, setShowTimingAssistant] = useState(false);
  const [showQualityReview, setShowQualityReview] = useState(false);
  const [showAssetsModal, setShowAssetsModal] = useState(false);
  const [showAdvancedTools, setShowAdvancedTools] = useState(false);
  const [showVoiceTrainingModal, setShowVoiceTrainingModal] = useState(false);
  const [localRecastSnapshots, setLocalRecastSnapshots] = useState<RecastSnapshot[]>([]);
  const recastSnapshots = externalRecastSnapshots ?? localRecastSnapshots;
  const handleSaveRecastSnapshot = (snap: RecastSnapshot) => {
    if (externalSaveRecastSnapshot) {
      externalSaveRecastSnapshot(snap);
    } else {
      setLocalRecastSnapshots((prev) => [snap, ...prev].slice(0, 20));
    }
  };
  const [activeSubTab, setActiveSubTab] = useState<'timeline' | 'row' | 'speakers' | 'export' | null>(null);
  const [openMenu, setOpenMenu] = useState<'rows' | 'qa' | 'project' | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const close = () => setOpenMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [openMenu]);

  const toggleSubTab = (tab: 'timeline' | 'row' | 'speakers' | 'export') => {
    setOpenMenu(null);
    setActiveSubTab((prev) => (prev === tab ? null : tab));
  };

  const dubbedCount = useMemo(
    () => project.entries.reduce((acc, e) => (e.audio_file?.trim() ? acc + 1 : acc), 0),
    [project.entries]
  );

  const batchGroups = useMemo(() => collectBatchAudioGroups(project.entries), [project.entries]);
  const failedCount = useMemo(
    () =>
      project.entries.filter((e) => e.dub_status === 'failed' || Boolean(e.dub_error?.trim()))
        .length,
    [project.entries]
  );

  // Speaker -> Voice/Profile Mapping (computed lazily when speakers tab is open)
  const speakers = useMemo(
    () => (activeSubTab === 'speakers' ? collectDubbingSpeakers(project.entries) : []),
    [activeSubTab, project.entries]
  );
  const voiceProfiles: VoiceProfile[] = useMemo(
    () => settings.tts.voice_profiles ?? [],
    [settings.tts.voice_profiles]
  );
  const [selectedSpeaker, setSelectedSpeaker] = useState<string>('');
  const activeSpeaker = selectedSpeaker || speakers[0]?.speaker || 'Default';
  const [mapVoiceName, setMapVoiceName] = useState<string>(settings.tts.voice || 'Kore');
  const [mapProfileId, setMapProfileId] = useState<string>('');
  const [mapStylePrompt, setMapStylePrompt] = useState<string>('');

  const timeline = useMemo(
    () =>
      activeSubTab === 'timeline'
        ? computeTimelineTrackLayout(project.entries)
        : { blocks: [], totalDurationSec: 0, dubbedCount, overlapCount: 0, overrunCount: 0 },
    [activeSubTab, project.entries, dubbedCount]
  );
  const audioQa = useMemo(
    () =>
      activeSubTab === 'timeline'
        ? summarizeDubbingAudioQa(project.entries, targetLufs)
        : summarizeDubbingAudioQa([], targetLufs),
    [activeSubTab, project.entries, targetLufs]
  );

  const selectedEntry = useMemo(() => {
    if (activeSubTab !== 'row' && !showTimingAssistant) return null;
    const idx = selectedIndices[0];
    if (idx === undefined) return project.entries[0] ?? null;
    return project.entries.find((e) => e.index === idx) ?? project.entries[0] ?? null;
  }, [activeSubTab, showTimingAssistant, project.entries, selectedIndices]);

  const selectedTakes = useMemo(() => {
    if (activeSubTab !== 'row' || !selectedEntry) return [];
    const key = getDubbingRowKey(selectedEntry);
    return takeHistory[key] ?? [];
  }, [activeSubTab, selectedEntry, takeHistory]);

  const selectedWordDiff = useMemo(() => {
    if (activeSubTab !== 'row' || !selectedEntry?.transcribed_text?.trim()) return null;
    const expected = getActiveDubbingText(selectedEntry).trim();
    return computeWordDiff(expected, selectedEntry.transcribed_text.trim());
  }, [activeSubTab, selectedEntry]);

  const [speakerAppliedCount, setSpeakerAppliedCount] = useState<number | null>(null);

  const selectedSpeakerProfile = useMemo(
    () => voiceProfiles.find((p) => p.id === mapProfileId) ?? null,
    [voiceProfiles, mapProfileId]
  );

  const activeSpeakerInfo = useMemo(
    () => speakers.find((sp) => sp.speaker === activeSpeaker) ?? speakers[0] ?? null,
    [speakers, activeSpeaker]
  );

  const handleApplySpeakerMapping = () => {
    const updated = applyBulkSpeakerMapping(project.entries, activeSpeaker, {
      voiceName: mapVoiceName,
      profile: selectedSpeakerProfile,
      stylePrompt: mapStylePrompt,
    });
    onUpdateEntries(updated);
    setSpeakerAppliedCount(activeSpeakerInfo?.count ?? updated.length);
  };

  const buildExportOpts = () => ({
    smartPlacement,
    normalizeLoudness,
    targetLufs,
    normalizePerClip,
    clipFadeMs,
    maxSpeedup: unlimitedSpeedup ? null : Math.max(1, maxSpeedup),
    allowTailOverlap,
  });

  return (
    <div
      data-testid="subtitles-dubbing-panel"
      className="bg-[var(--bg-card)] border-b border-[var(--border)] px-2.5 py-2 flex flex-col gap-2 shrink-0 text-xs relative"
    >
      {/* Compact Primary Strip: Status & Core Generation (Left) + Sub-Panel Tabs (Center) + Menus & Close (Right) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-fit xl:flex-1">
          <div className="flex items-center gap-1.5">
            <Sparkles size={14} className="text-[var(--accent)] shrink-0" />
            <span className="font-semibold text-[var(--fg-heading)]">
              {t('subtitles.dubbingStudioTitle')}
            </span>
          </div>

          <span className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[10.5px] font-mono text-[var(--fg-dim)]">
            {settings.tts.active_provider || 'gemini-tts'} / {settings.tts.voice || 'Kore'}
          </span>
          {ttsLicenseInfo &&
            (ttsLicenseInfo.tier === 'non-commercial' || ttsLicenseInfo.tier === 'conditional') && (
              <span
                data-testid="dubbing-tts-license-badge"
                title={t('audiobooks.licenseWarningTooltip', {
                  model: ttsLicenseInfo.modelValue,
                  license: ttsLicenseInfo.license,
                  defaultValue: 'Model {{model}} uses license: {{license}}',
                })}
                className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold uppercase shrink-0 ${
                  ttsLicenseInfo.tier === 'non-commercial'
                    ? 'border-[var(--c-errored)]/60 bg-[var(--c-errored)]/12 text-[var(--c-errored)]'
                    : 'border-[var(--c-new)]/60 bg-[var(--c-new)]/12 text-[var(--c-new)]'
                }`}
              >
                {ttsLicenseInfo.tier === 'non-commercial'
                  ? 'NC'
                  : t('audiobooks.licenseConditionalShort', { defaultValue: 'License' })}
              </span>
            )}

          <span className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[10.5px] font-mono text-[var(--c-working)]">
            {t('subtitles.dubbingStatsBadge', {
              dubbed: timeline.dubbedCount,
              total: project.entries.length,
            })}
          </span>

          <div className="w-px h-4 bg-[var(--border)] mx-0.5 hidden sm:block" />

          {/* Core Generation Buttons */}
          <button
            type="button"
            data-testid="subtitles-dub-remaining-btn"
            disabled={isDubbing || project.entries.length === 0}
            onClick={onDubRemaining}
            className="btn-primary !py-1 !px-2.5 text-[11px] disabled:opacity-45"
          >
            <Play size={12} fill="currentColor" />
            <span>{t('subtitles.dubRemainingBtn')}</span>
          </button>

          <button
            type="button"
            data-testid="subtitles-dub-selected-btn"
            disabled={isDubbing || selectedIndices.length === 0}
            onClick={onDubSelected}
            className="btn-secondary !py-1 !px-2.5 text-[11px] disabled:opacity-45"
          >
            <Mic size={12} className="text-[var(--accent)]" />
            <span>{t('subtitles.dubSelectedBtn')}</span>
          </button>

          {settings.tts.active_provider?.toLowerCase().includes('gemini') && (
            <button
              type="button"
              data-testid="subtitles-dub-batch-gemini-btn"
              disabled={isDubbing || selectedIndices.length === 0}
              onClick={onDubBatchGemini}
              className="btn-secondary !py-1 !px-2 text-[11px] disabled:opacity-45"
            >
              <Wand2 size={12} />
              <span>{t('subtitles.dubBatchGeminiBtn')}</span>
            </button>
          )}

          {failedCount > 0 && (
            <button
              type="button"
              disabled={isDubbing}
              onClick={onRetryFailed}
              className="btn-secondary !py-1 !px-2 text-[11px]"
              style={{ color: 'var(--c-errored)', borderColor: 'color-mix(in srgb, var(--c-errored) 45%, var(--border))' }}
            >
              <RefreshCw size={12} />
              <span>{t('subtitles.dubbingRetryFailedBtn', { count: failedCount })}</span>
            </button>
          )}

          {isDubbing && (
            <>
              <button
                type="button"
                onClick={onTogglePause}
                className="btn-secondary !py-1 !px-2 text-[11px]"
              >
                {isPaused ? <Play size={12} /> : <Pause size={12} />}
                <span>{isPaused ? t('subtitles.resumeBatch') : t('subtitles.pauseBatch')}</span>
              </button>
              <button
                type="button"
                onClick={onStopDubbing}
                className="btn-secondary !py-1 !px-2 text-[11px]"
                style={{ color: 'var(--c-errored)', borderColor: 'var(--c-errored)' }}
              >
                <Square size={12} fill="currentColor" />
                <span>{t('subtitles.stopBtn')}</span>
              </button>
            </>
          )}
        </div>

        {/* Center: Progressive Sub-Panel Tabs */}
        <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] shrink-0 max-w-full overflow-x-auto">
          {([
            {
              id: 'timeline' as const,
              icon: (
                <Gauge
                  size={12}
                  className={timeline.overrunCount > 0 ? 'text-[var(--c-awaiting_permission)]' : 'text-[var(--accent)]'}
                />
              ),
              label: t('subtitles.dubbingTabTimeline'),
            },
            {
              id: 'row' as const,
              icon: <Sliders size={12} />,
              label: t('subtitles.dubbingTabRow', { row: selectedEntry?.index ?? 1 }),
            },
            {
              id: 'speakers' as const,
              icon: <Users size={12} />,
              label: t('subtitles.dubbingTabSpeakers', { count: speakers.length }),
            },
            {
              id: 'export' as const,
              icon: <FileAudio size={12} className="text-[var(--c-new)]" />,
              label: t('subtitles.dubbingTabExport'),
            },
          ]).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => toggleSubTab(tab.id)}
              className={`px-2 py-1 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer ${
                activeSubTab === tab.id
                  ? 'bg-[var(--bg-card)] text-[var(--fg-heading)] shadow-xs'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* Right: 3 Clean Action Menus + Close */}
        <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-fit xl:flex-1">

          {/* Menu 1: Row Operations */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'rows' ? null : 'rows'))}
              className="btn-secondary !py-1 !px-2 text-[11px]"
            >
              <span>{t('subtitles.dubbingMenuRows')}</span>
              <ChevronDown size={11} />
            </button>
            {openMenu === 'rows' && (
              <div className="absolute end-0 top-full mt-1 z-50 w-56 rounded-lg border border-[var(--border-strong)] bg-[var(--menu-bg)] shadow-xl p-1 flex flex-col gap-0.5 text-[11px]">
                <button
                  type="button"
                  data-testid="subtitles-regenerate-selected-btn"
                  disabled={isDubbing || selectedIndices.length === 0}
                  onClick={() => {
                    onRegenerateSelected();
                    setOpenMenu(null);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--panel-hover)] text-start disabled:opacity-45 cursor-pointer"
                >
                  <RotateCcw size={12} className="text-[var(--c-processing)]" />
                  <span>{t('subtitles.dubRegenerateSelectedBtn')}</span>
                </button>
                <button
                  type="button"
                  disabled={isDubbing || selectedIndices.length === 0}
                  onClick={() => {
                    onApplyDefaultVoice();
                    setOpenMenu(null);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--panel-hover)] text-start disabled:opacity-45 cursor-pointer"
                >
                  <UserCheck size={12} />
                  <span>{t('subtitles.dubbingApplyDefaultVoiceBtn')}</span>
                </button>
                <button
                  type="button"
                  disabled={isDubbing || selectedIndices.length === 0}
                  onClick={() => {
                    onClearSelectedAudio();
                    setOpenMenu(null);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--panel-hover)] text-start disabled:opacity-45 cursor-pointer"
                >
                  <Eraser size={12} />
                  <span>{t('subtitles.dubbingClearSelectedAudioBtn')}</span>
                </button>
                <div className="border-t border-[var(--border)] my-0.5" />
                <button
                  type="button"
                  disabled={isDubbing}
                  onClick={() => {
                    onInsertRow(true);
                    setOpenMenu(null);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--panel-hover)] text-start disabled:opacity-45 cursor-pointer"
                >
                  <Plus size={12} />
                  <span>{t('subtitles.dubbingInsertAboveBtn')}</span>
                </button>
                <button
                  type="button"
                  disabled={isDubbing}
                  onClick={() => {
                    onInsertRow(false);
                    setOpenMenu(null);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--panel-hover)] text-start disabled:opacity-45 cursor-pointer"
                >
                  <Plus size={12} />
                  <span>{t('subtitles.dubbingInsertBelowBtn')}</span>
                </button>
                {batchGroups.length > 0 && (
                  <>
                    <div className="border-t border-[var(--border)] my-0.5" />
                    <button
                      type="button"
                      disabled={isDubbing}
                      onClick={() => {
                        onSplitBatchAudio(true);
                        setOpenMenu(null);
                      }}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--panel-hover)] text-start disabled:opacity-45 cursor-pointer"
                    >
                      <Scissors size={12} />
                      <span>{t('subtitles.dubbingSplitBatchAlignBtn')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isDubbing}
                      onClick={() => {
                        onSplitBatchAudio(false);
                        setOpenMenu(null);
                      }}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--panel-hover)] text-start disabled:opacity-45 cursor-pointer"
                    >
                      <Scissors size={12} />
                      <span>{t('subtitles.dubbingSplitBatchSilenceBtn')}</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Menu 2: Timing, QA & Assets */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'qa' ? null : 'qa'))}
              className="btn-secondary !py-1 !px-2 text-[11px]"
            >
              <span>{t('subtitles.dubbingMenuQa')}</span>
              {assetReport && assetReport.missingCount > 0 && (
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--c-awaiting_permission)]" />
              )}
              <ChevronDown size={11} />
            </button>
            {openMenu === 'qa' && (
              <div className="absolute end-0 top-full mt-1 z-50 w-52 rounded-lg border border-[var(--border-strong)] bg-[var(--menu-bg)] shadow-xl p-1 flex flex-col gap-0.5 text-[11px]">
                <button
                  type="button"
                  disabled={project.entries.length === 0}
                  onClick={() => {
                    setShowTimingAssistant(true);
                    setOpenMenu(null);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--panel-hover)] text-start disabled:opacity-45 cursor-pointer"
                >
                  <Clock size={12} />
                  <span>{t('subtitles.dubbingTimingAssistantBtn')}</span>
                </button>
                <button
                  type="button"
                  disabled={project.entries.length === 0}
                  onClick={() => {
                    setShowQualityReview(true);
                    setOpenMenu(null);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--panel-hover)] text-start disabled:opacity-45 cursor-pointer"
                >
                  <AlertTriangle size={12} className="text-[var(--c-awaiting_permission)]" />
                  <span>{t('subtitles.dubbingQualityReviewBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onRefreshAssetReport();
                    setShowAssetsModal(true);
                    setOpenMenu(null);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--panel-hover)] text-start cursor-pointer"
                >
                  <FolderSearch size={12} />
                  <span>{t('subtitles.dubbingAssetsBtn')}</span>
                </button>
                <button
                  type="button"
                  data-testid="dubbing-train-lora-btn"
                  onClick={() => {
                    setShowVoiceTrainingModal(true);
                    setOpenMenu(null);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--panel-hover)] text-start cursor-pointer"
                >
                  <Sparkles size={12} className="text-[var(--accent)]" />
                  <span>{t('voiceTraining.openWizardBtn')}</span>
                </button>
                <button
                  type="button"
                  disabled={project.entries.length === 0}
                  data-testid="dubbing-advanced-tools-btn"
                  onClick={() => {
                    setShowAdvancedTools(true);
                    setOpenMenu(null);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--panel-hover)] text-start disabled:opacity-45 cursor-pointer"
                >
                  <Sliders size={12} />
                  <span>{t('subtitles.advTools.menuBtn', { defaultValue: 'Blocks, Repair & Dispatch' })}</span>
                </button>
              </div>
            )}
          </div>

          {/* Menu 3: Project, Package & Orphan Cleanup */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'project' ? null : 'project'))}
              className="btn-secondary !py-1 !px-2 text-[11px]"
            >
              <span>{t('subtitles.dubbingMenuProject')}</span>
              <ChevronDown size={11} />
            </button>
            {openMenu === 'project' && (
              <div className="absolute end-0 top-full mt-1 z-50 w-52 rounded-lg border border-[var(--border-strong)] bg-[var(--menu-bg)] shadow-xl p-1 flex flex-col gap-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    onSaveDubbingProject();
                    setOpenMenu(null);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--panel-hover)] text-start cursor-pointer"
                >
                  <Archive size={12} />
                  <span>{t('subtitles.dubbingSaveProjectBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onLoadDubbingProject();
                    setOpenMenu(null);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--panel-hover)] text-start cursor-pointer"
                >
                  <FolderOpen size={12} />
                  <span>{t('subtitles.dubbingLoadProjectBtn')}</span>
                </button>
                <div className="border-t border-[var(--border)] my-0.5" />
                <button
                  type="button"
                  onClick={() => {
                    onExportDubbingPackage();
                    setOpenMenu(null);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--panel-hover)] text-start cursor-pointer"
                >
                  <FolderArchive size={12} />
                  <span>{t('subtitles.dubbingExportPackageBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onImportDubbingPackage();
                    setOpenMenu(null);
                  }}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--panel-hover)] text-start cursor-pointer"
                >
                  <FolderArchive size={12} />
                  <span>{t('subtitles.dubbingImportPackageBtn')}</span>
                </button>
                <div className="border-t border-[var(--border)] my-0.5" />
                <button
                  type="button"
                  onClick={() => {
                    onCleanupOrphans();
                    setOpenMenu(null);
                  }}
                  title={t('subtitles.dubbingCleanupOrphansTooltip')}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-[var(--panel-hover)] text-start text-[var(--c-awaiting_permission)] cursor-pointer"
                >
                  <Trash2 size={12} />
                  <span>{t('subtitles.dubbingCleanupOrphansBtn')}</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="icon-btn icon-btn-sm"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* Contextual Alerts & Live Queue Progress */}
      {validationErrors.length > 0 && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 px-3 py-2 rounded-md border border-[var(--c-errored)]/40 bg-[var(--c-errored)]/10 text-[11px]"
        >
          <div className="space-y-0.5">
            <div className="font-semibold text-[var(--c-errored)]">
              {t('subtitles.dubbingValidationBlockedTitle')}
            </div>
            <ul className="list-disc ps-4 space-y-0.5 text-[var(--fg)]">
              {validationErrors.slice(0, 6).map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            onClick={onDismissValidationErrors}
            className="icon-btn icon-btn-sm shrink-0"
            aria-label={t('common.close')}
          >
            <X size={12} />
          </button>
        </div>
      )}

      {isExporting && exportProgress && (
        <div className="flex flex-col gap-1.5 bg-[var(--panel)] border border-[var(--accent)]/40 rounded-md p-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-medium text-[var(--fg-heading)] inline-flex items-center gap-1.5">
              <Loader2 size={12} className="animate-spin text-[var(--accent)] shrink-0" />
              <span>
                {exportProgress.phase === 'processing_clips'
                  ? t('subtitles.dubbingExportPhaseProcessingClips', {
                      current: exportProgress.current,
                      total: exportProgress.total,
                    })
                  : exportProgress.phase === 'mixing'
                    ? t('subtitles.dubbingExportPhaseMixing')
                    : exportProgress.phase === 'encoding'
                      ? t('subtitles.dubbingExportPhaseEncoding')
                      : exportProgress.phase === 'done'
                        ? t('subtitles.dubbingExportPhaseDone')
                        : t('subtitles.dubbingExportPhasePreparing')}
              </span>
            </span>
            <span className="font-mono text-[10.5px] font-semibold text-[var(--accent)]">
              {Math.round(exportProgress.percent)}%
            </span>
          </div>
          <ProgressBar percent={exportProgress.percent} variant="bar" />
        </div>
      )}

      {(isDubbing || phaseEvent) && (
        <div
          data-testid="dubbing-progress-panel"
          className="flex flex-col gap-1.5 bg-[var(--panel)] border border-[var(--border)] rounded-md p-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="font-medium text-[var(--fg-heading)] flex items-center gap-1.5 min-w-0">
                {isPaused ? (
                  <Pause size={12} className="text-[var(--c-awaiting_permission)] shrink-0" />
                ) : phaseDisplay.modelBadge === 'loading' || phaseDisplay.modelBadge === 'starting' ? (
                  <Loader2
                    size={12}
                    className="animate-spin shrink-0"
                    style={{ color: phaseToneColor }}
                  />
                ) : (
                  <Activity
                    size={12}
                    className={`shrink-0 ${isDubbing ? 'animate-pulse' : ''}`}
                    style={{ color: phaseToneColor }}
                  />
                )}
                <span className="truncate">
                  {isPaused
                    ? t('subtitles.dubbingPausedLabel')
                    : phaseDisplay.label}
                </span>
              </span>

              {phaseDisplay.modelBadgeLabel && !isPaused && (
                <span
                  data-testid="dubbing-model-status-badge"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] font-medium shrink-0"
                  style={{
                    color: modelBadgeColor,
                    borderColor: `color-mix(in srgb, ${modelBadgeColor} 45%, transparent)`,
                    backgroundColor: `color-mix(in srgb, ${modelBadgeColor} 12%, transparent)`,
                  }}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${phaseDisplay.modelBadge !== 'loaded' ? 'animate-pulse' : ''}`}
                    style={{ backgroundColor: modelBadgeColor }}
                  />
                  <span>{phaseDisplay.modelBadgeLabel}</span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] text-[var(--fg-dim)] shrink-0">
              {dubStats && dubStats.total > 0 && (
                <span>
                  <strong className="text-[var(--fg-heading)]">
                    {dubStats.completed}/{dubStats.total}
                  </strong>
                </span>
              )}
              {dubStats && (
                <span>
                  {t('subtitles.dubbingEtaElapsed', {
                    time: formatCompactDuration(dubStats.elapsedMs),
                  })}
                </span>
              )}
              {isDubbing && dubStats && (
                dubStats.remainingMs !== null ? (
                  <>
                    <span
                      className="text-[var(--fg)] font-semibold"
                      title={
                        dubStats.avgWordsPerSec !== null && dubStats.remainingWords !== null
                          ? t('subtitles.dubbingEtaWordsRate', {
                              wps: dubStats.avgWordsPerSec.toFixed(1),
                              rem: dubStats.remainingWords,
                            })
                          : undefined
                      }
                    >
                      {t('subtitles.dubbingEtaRemaining', {
                        time: formatCompactDuration(dubStats.remainingMs),
                      })}
                    </span>
                    {dubStats.estimatedFinishAtMs !== null && (
                      <span className="inline-flex items-center gap-1 text-[var(--accent)] font-semibold">
                        <Clock size={11} />
                        <span>
                          {t('subtitles.dubbingEtaFinish', {
                            time: new Date(dubStats.estimatedFinishAtMs).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            }),
                          })}
                        </span>
                      </span>
                    )}
                    {dubStats.avgSecPerItem !== null && (
                      <span
                        className="opacity-80"
                        title={
                          dubStats.avgWordsPerSec !== null && dubStats.remainingWords !== null
                            ? t('subtitles.dubbingEtaWordsRate', {
                                wps: dubStats.avgWordsPerSec.toFixed(1),
                                rem: dubStats.remainingWords,
                              })
                            : undefined
                        }
                      >
                        ({t('subtitles.dubbingEtaRate', { sec: dubStats.avgSecPerItem.toFixed(1) })}
                        {dubStats.avgWordsPerSec !== null ? ` · ${dubStats.avgWordsPerSec.toFixed(1)} w/s` : ''})
                      </span>
                    )}
                  </>
                ) : (
                  <span>{t('subtitles.dubbingEtaCalculating')}</span>
                )
              )}
              <span className="text-[var(--fg-heading)] font-semibold">
                {phaseEvent?.row !== undefined && phaseEvent?.row !== null ? `#${phaseEvent.row} ` : ''}
                {Math.round(dubProgressPct)}%
              </span>
            </div>
          </div>
          {!isPaused && (phaseDisplay.isIndeterminateLoad || phaseDisplay.modelLoadPct !== null) ? (
            <div className="space-y-1">
              <div className="w-full h-1.5 bg-[var(--control-bg)] rounded-full overflow-hidden border border-[var(--border)]">
                {phaseDisplay.modelLoadPct !== null ? (
                  <div
                    className="h-full transition-all duration-200"
                    style={{
                      width: `${phaseDisplay.modelLoadPct}%`,
                      backgroundColor: phaseToneColor,
                    }}
                  />
                ) : (
                  <div
                    className="h-full w-2/5 rounded-full animate-pulse"
                    style={{ backgroundColor: phaseToneColor }}
                  />
                )}
              </div>
              <ProgressBar percent={dubProgressPct} variant="bar" />
            </div>
          ) : (
            <ProgressBar percent={dubProgressPct} variant="bar" />
          )}
        </div>
      )}

      {assetReport && assetReport.missingCount > 0 && (
        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--c-awaiting_permission)] px-1">
          <span>
            {t('subtitles.dubbingMissingAssetsWarning', {
              missing: assetReport.missingCount,
              present: assetReport.presentCount,
            })}
          </span>
          <button
            type="button"
            onClick={() => setShowAssetsModal(true)}
            className="underline font-semibold cursor-pointer"
          >
            {t('subtitles.dubbingRelinkAssetBtn')}
          </button>
        </div>
      )}

      {/* Expandable Focused Drawer (only 1 shown when chosen) */}
      {activeSubTab && (
        <div className="max-h-[44vh] overflow-y-auto pt-1">
          {activeSubTab === 'timeline' && timeline.blocks.length > 0 && (
            <DubbingTimeline
              entries={project.entries}
              timeline={timeline}
              audioQa={audioQa}
              qaIssuesByRow={qaIssuesByRow}
              videoPath={project.origin_video_file ?? null}
              selectedIndices={selectedIndices}
              playingRowIndex={playingRowIndex}
              onJumpToRow={onJumpToRow}
              onSelectRows={onSelectRows}
              onPlayRowAudio={onPlayRowAudio}
              onStopPlayback={onStopPlayback}
              onUpdateRowTiming={onUpdateRowTiming}
            />
          )}

          {activeSubTab === 'speakers' && (
            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-md p-2.5 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--fg-heading)] inline-flex items-center gap-1.5 text-[11.5px]">
                  <Users size={13} className="text-[var(--accent)]" />
                  <span>{t('subtitles.dubbingSpeakerMappingTitle')}</span>
                  <HelpTip text={t('subtitles.dubbingSpeakerMappingTooltip')} />
                </span>
                <span className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[10.5px] font-mono text-[var(--fg-dim)]">
                  {t('subtitles.dubbingSpeakersDetected', { count: speakers.length })}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5 text-[11px]">
                {/* Kolumna 1: Mówca */}
                <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-md px-2.5 py-2 flex flex-col gap-1.5">
                  <label
                    htmlFor="dubbing-speaker-select"
                    className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--fg-heading)]"
                  >
                    <span>{t('subtitles.dubbingSpeakerFieldLabel')}</span>
                    <HelpTip text={t('subtitles.dubbingSpeakerFieldTooltip')} />
                  </label>
                  <select
                    id="dubbing-speaker-select"
                    data-testid="dubbing-speaker-select"
                    value={activeSpeaker}
                    onChange={(e) => {
                      setSelectedSpeaker(e.target.value);
                      setSpeakerAppliedCount(null);
                    }}
                    className="form-select text-[11px] bg-[var(--control-bg)] border border-[var(--border)] rounded px-2 py-1"
                  >
                    {speakers.map((sp) => (
                      <option key={sp.speaker} value={sp.speaker}>
                        {sp.speaker} ({sp.count})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Kolumna 2: Zapisany profil głosu */}
                <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-md px-2.5 py-2 flex flex-col gap-1.5">
                  <label
                    htmlFor="dubbing-profile-select"
                    className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--fg-heading)]"
                  >
                    <span>{t('subtitles.dubbingProfileFieldLabel')}</span>
                    <HelpTip text={t('subtitles.dubbingProfileFieldTooltip')} />
                  </label>
                  <select
                    id="dubbing-profile-select"
                    data-testid="dubbing-profile-select"
                    value={mapProfileId}
                    onChange={(e) => {
                      setMapProfileId(e.target.value);
                      setSpeakerAppliedCount(null);
                    }}
                    className="form-select text-[11px] bg-[var(--control-bg)] border border-[var(--border)] rounded px-2 py-1"
                  >
                    <option value="">{t('subtitles.dubbingNoVoiceProfileOption')}</option>
                    {voiceProfiles.map((vp) => (
                      <option key={vp.id} value={vp.id}>
                        {vp.name} ({vp.voice_name})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Kolumna 3: Ręczna nazwa głosu */}
                <div
                  className={`bg-[var(--bg-card)] border border-[var(--border)] rounded-md px-2.5 py-2 flex flex-col gap-1.5 ${
                    selectedSpeakerProfile ? 'opacity-65' : ''
                  }`}
                >
                  <label
                    htmlFor="dubbing-voice-input"
                    className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--fg-heading)]"
                  >
                    <span>{t('subtitles.dubbingVoiceFieldLabel')}</span>
                    <HelpTip text={t('subtitles.dubbingVoiceFieldTooltip')} />
                  </label>
                  <input
                    id="dubbing-voice-input"
                    type="text"
                    disabled={Boolean(selectedSpeakerProfile)}
                    value={selectedSpeakerProfile ? selectedSpeakerProfile.voice_name : mapVoiceName}
                    onChange={(e) => {
                      setMapVoiceName(e.target.value);
                      setSpeakerAppliedCount(null);
                    }}
                    placeholder={t('subtitles.dubbingVoicePlaceholder')}
                    className="form-input text-[11px] px-2 py-1 disabled:cursor-not-allowed"
                  />
                </div>

                {/* Kolumna 4: Styl / wskazówka reżyserska */}
                <div
                  className={`bg-[var(--bg-card)] border border-[var(--border)] rounded-md px-2.5 py-2 flex flex-col gap-1.5 ${
                    selectedSpeakerProfile?.style_prompt?.trim() ? 'opacity-65' : ''
                  }`}
                >
                  <label
                    htmlFor="dubbing-style-input"
                    className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--fg-heading)]"
                  >
                    <span>{t('subtitles.dubbingStyleFieldLabel')}</span>
                    <HelpTip text={t('subtitles.dubbingStyleFieldTooltip')} />
                  </label>
                  <input
                    id="dubbing-style-input"
                    type="text"
                    disabled={Boolean(selectedSpeakerProfile?.style_prompt?.trim())}
                    value={
                      selectedSpeakerProfile?.style_prompt?.trim()
                        ? selectedSpeakerProfile.style_prompt
                        : mapStylePrompt
                    }
                    onChange={(e) => {
                      setMapStylePrompt(e.target.value);
                      setSpeakerAppliedCount(null);
                    }}
                    placeholder={t('subtitles.dubbingStylePlaceholder')}
                    className="form-input text-[11px] px-2 py-1 disabled:cursor-not-allowed"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="dubbing-apply-speaker-mapping-btn"
                    onClick={handleApplySpeakerMapping}
                    className="btn-secondary !py-1 !px-2.5 text-[11px]"
                  >
                    <CheckCircle2 size={12} className="text-[var(--c-working)]" />
                    <span>{t('subtitles.dubbingApplySpeakerMapping')}</span>
                  </button>
                  {speakerAppliedCount !== null && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--c-working)]/15 text-[var(--c-working)] text-[10.5px] font-medium">
                      <CheckCircle2 size={11} />
                      <span>{t('subtitles.dubbingSpeakerAppliedBadge', { count: speakerAppliedCount })}</span>
                    </span>
                  )}
                </div>
                {activeSpeakerInfo && activeSpeakerInfo.assignedVoices.length > 0 && (
                  <span className="text-[10.5px] font-mono text-[var(--fg-dim)]">
                    {activeSpeakerInfo.speaker}: {activeSpeakerInfo.assignedVoices.join(', ')}
                  </span>
                )}
              </div>
            </div>
          )}

          {activeSubTab === 'row' && (
            <div className="bg-[var(--bg)] border border-[var(--border)] rounded-md p-2.5 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--fg-heading)] text-[11.5px]">
                  {selectedEntry
                    ? t('subtitles.dubbingRowInspectorTitle', { row: selectedEntry.index })
                    : t('subtitles.dubbingNoRowSelected')}
                </span>
                {selectedEntry?.audio_lufs !== undefined && selectedEntry?.audio_lufs !== null && (
                  <span className="text-[10.5px] font-mono text-[var(--fg-dim)]">
                    {typeof selectedEntry.audio_duration === 'number' &&
                    Number.isFinite(selectedEntry.audio_duration)
                      ? `${selectedEntry.audio_duration.toFixed(2)}s | `
                      : ''}
                    {selectedEntry.audio_lufs.toFixed(1)} LUFS | {selectedEntry.timing_quality || 'ok'}
                  </span>
                )}
              </div>

              {selectedEntry && (
                <>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!selectedEntry.audio_file}
                      onClick={() =>
                        playingRowIndex === selectedEntry.index
                          ? onStopPlayback()
                          : onPlayRowAudio(selectedEntry.index)
                      }
                      className="btn-secondary !py-1 !px-2 text-[11px] disabled:opacity-45"
                    >
                      {playingRowIndex === selectedEntry.index ? (
                        <Square size={11} />
                      ) : (
                        <Play size={11} className="text-[var(--c-working)]" />
                      )}
                      <span>
                        {playingRowIndex === selectedEntry.index
                          ? t('subtitles.stopBtn')
                          : t('subtitles.dubbingPlayAudioBtn')}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={!selectedEntry.audio_file}
                      onClick={() => onFitRowToSlot(selectedEntry.index)}
                      className="btn-secondary !py-1 !px-2 text-[11px] disabled:opacity-45"
                    >
                      <Sliders size={11} />
                      <span>{t('subtitles.dubbingFitSlotBtn')}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="dubbing-verify-asr-btn"
                      disabled={!selectedEntry.audio_file}
                      onClick={() => onVerifyRowAsr(selectedEntry.index)}
                      className="btn-secondary !py-1 !px-2 text-[11px] disabled:opacity-45"
                    >
                      <CheckCircle2 size={11} className="text-[var(--accent)]" />
                      <span>{t('subtitles.dubbingVerifyAsrBtn')}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="dubbing-align-row-btn"
                      disabled={!selectedEntry.audio_file}
                      onClick={() => onAlignRow(selectedEntry.index)}
                      className="btn-secondary !py-1 !px-2 text-[11px] disabled:opacity-45"
                    >
                      <Activity size={11} />
                      <span>{t('subtitles.dubbingAlignWordsBtn')}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-1.5">
                    <input
                      type="text"
                      value={selectedEntry.speaker ?? ''}
                      onChange={(e) =>
                        onUpdateRowDubbingMeta(selectedEntry.index, {
                          speaker: e.target.value || null,
                        })
                      }
                      placeholder={t('subtitles.dubbingRowSpeakerPlaceholder')}
                      className="form-input text-[11px] px-2 py-1"
                    />
                    <input
                      type="text"
                      value={selectedEntry.voice_name ?? ''}
                      onChange={(e) =>
                        onUpdateRowDubbingMeta(selectedEntry.index, {
                          voice_name: e.target.value || null,
                        })
                      }
                      placeholder={t('subtitles.dubbingVoicePlaceholder')}
                      className="form-input text-[11px] px-2 py-1"
                    />
                    <RowReferenceAudioInput
                      value={selectedEntry.reference_audio_path ?? ''}
                      placeholder={t('subtitles.dubbingRowRefAudioPlaceholder')}
                      browseTitle={t('subtitles.browse')}
                      onChange={(nextPath) =>
                        onUpdateRowDubbingMeta(selectedEntry.index, {
                          reference_audio_path: nextPath,
                        })
                      }
                    />
                    <input
                      type="text"
                      value={selectedEntry.style_prompt ?? ''}
                      onChange={(e) =>
                        onUpdateRowDubbingMeta(selectedEntry.index, {
                          style_prompt: e.target.value || null,
                        })
                      }
                      placeholder={t('subtitles.dubbingStylePlaceholder')}
                      className="form-input text-[11px] px-2 py-1"
                    />
                  </div>

                  {selectedWordDiff && (
                    <div className="bg-[var(--control-bg)] border border-[var(--border)] rounded p-1.5 text-[11px]">
                      <div className="flex items-center justify-between mb-0.5 text-[10px] text-[var(--fg-dim)]">
                        <span>{t('subtitles.dubbingAsrWordDiffLabel')}</span>
                        <span className="font-mono font-semibold text-[var(--fg-heading)]">
                          {selectedWordDiff.similarityPct}%
                        </span>
                      </div>
                      <div className="leading-relaxed">
                        {selectedWordDiff.segments.map((seg, i) => (
                          <span
                            key={i}
                            className={
                              seg.type === 'changed'
                                ? 'underline decoration-[var(--c-errored)] text-[var(--c-awaiting_permission)] font-medium'
                                : 'text-[var(--fg)]'
                            }
                          >
                            {seg.text}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {selectedEntry.alignment && selectedEntry.alignment.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {selectedEntry.alignment.slice(0, 12).map((span, idx) => (
                        <span
                          key={idx}
                          className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[10px] font-mono text-[var(--fg-dim)]"
                        >
                          {span.text} [{span.startTime.toFixed(2)}s]
                        </span>
                      ))}
                    </div>
                  )}

                  {selectedTakes.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[10.5px] text-[var(--fg-dim)] flex items-center gap-1">
                        <History size={11} />
                        <span>{t('subtitles.dubbingTakesLabel')}:</span>
                      </span>
                      {selectedTakes.map((take, idx) => (
                        <button
                          key={take.audioFile}
                          type="button"
                          onClick={() => onRestoreTake(selectedEntry.index, take)}
                          className={`px-1.5 py-0.5 rounded text-[10px] border cursor-pointer ${
                            selectedEntry.audio_file === take.audioFile
                              ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)] font-semibold'
                              : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)]'
                          }`}
                        >
                          {take.label || `#${idx + 1}`}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {activeSubTab === 'export' && (
            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-md p-2.5 space-y-2.5">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 text-[11px]">
                <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-md px-2.5 py-2 space-y-2">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--fg-dim)]">
                    <Clock size={12} className="text-[var(--accent)]" />
                    <span>{t('subtitles.dubbingExportSectionTiming')}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--fg)]"
                      title={t('subtitles.dubbingSmartPlacementTooltip')}
                    >
                      <input
                        type="checkbox"
                        checked={smartPlacement}
                        onChange={(e) =>
                          persistExportPatch({ dub_export_smart_placement: e.target.checked })
                        }
                        className="accent-[var(--accent)]"
                      />
                      <span>{t('subtitles.dubbingSmartPlacement')}</span>
                    </label>
                    <HelpTip text={t('subtitles.dubbingSmartPlacementTooltip')} />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--fg)]"
                      title={t('subtitles.dubbingAllowTailOverlapTooltip')}
                    >
                      <input
                        type="checkbox"
                        checked={allowTailOverlap}
                        onChange={(e) =>
                          persistExportPatch({ dub_export_allow_tail_overlap: e.target.checked })
                        }
                        className="accent-[var(--accent)]"
                      />
                      <span>{t('subtitles.dubbingAllowTailOverlap')}</span>
                    </label>
                    <HelpTip text={t('subtitles.dubbingAllowTailOverlapTooltip')} />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[var(--fg)]">
                      <span>{t('subtitles.dubbingMaxSpeedLabel')}</span>
                      <HelpTip text={t('subtitles.dubbingMaxSpeedTooltip')} />
                    </span>
                    <div className="inline-flex items-center gap-1">
                      <input
                        type="number"
                        min={1}
                        step={0.05}
                        disabled={unlimitedSpeedup}
                        value={maxSpeedup}
                        onChange={(e) => {
                          const raw = Number(e.target.value);
                          const v = Number.isFinite(raw) && raw >= 1 ? raw : 1;
                          lastFiniteSpeedupRef.current = v;
                          persistExportPatch({ dub_export_max_speedup: v });
                        }}
                        className="form-input w-14 text-center font-mono !py-0.5 !px-1 text-[11px] disabled:opacity-45"
                        title={t('subtitles.dubbingMaxSpeedTooltip')}
                      />
                      <span className="text-[10px] text-[var(--fg-dim)] font-mono">×</span>
                      <button
                        type="button"
                        onClick={() => {
                          const nextUnlimited = !unlimitedSpeedup;
                          if (!nextUnlimited) {
                            persistExportPatch({
                              dub_export_max_speedup: Math.max(1, lastFiniteSpeedupRef.current),
                            });
                          } else {
                            lastFiniteSpeedupRef.current = maxSpeedup;
                            persistExportPatch({ dub_export_max_speedup: null });
                          }
                        }}
                        title={t('subtitles.dubbingMaxSpeedUnlimitedTooltip')}
                        className={`px-1.5 py-0.5 rounded text-[10px] border cursor-pointer font-mono ${
                          unlimitedSpeedup
                            ? 'bg-[var(--accent)]/20 border-[var(--accent)] text-[var(--accent)] font-semibold'
                            : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)]'
                        }`}
                      >
                        ∞
                      </button>
                    </div>
                  </div>
                </div>

                <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-md px-2.5 py-2 space-y-2">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--fg-dim)]">
                    <Volume2 size={12} className="text-[var(--accent)]" />
                    <span>{t('subtitles.dubbingExportSectionAudio')}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--fg)]"
                      title={t('subtitles.dubbingTargetLufsTooltip')}
                    >
                      <input
                        type="checkbox"
                        checked={normalizeLoudness}
                        onChange={(e) =>
                          persistExportPatch({ dub_export_normalize_loudness: e.target.checked })
                        }
                        className="accent-[var(--accent)]"
                      />
                      <span>{t('subtitles.dubbingTargetLufsLabel')}</span>
                      <HelpTip text={t('subtitles.dubbingTargetLufsTooltip')} />
                    </label>
                    <div className={`inline-flex items-center gap-1 ${!normalizeLoudness ? 'opacity-45' : ''}`}>
                      <input
                        type="number"
                        min={-30}
                        max={-8}
                        step={1}
                        disabled={!normalizeLoudness}
                        value={targetLufs}
                        onChange={(e) =>
                          persistExportPatch({ dub_export_target_lufs: Number(e.target.value) || -16 })
                        }
                        className="form-input w-14 text-center font-mono !py-0.5 !px-1 text-[11px] disabled:cursor-not-allowed"
                        aria-label={t('subtitles.dubbingTargetLufsAria')}
                        title={t('subtitles.dubbingTargetLufsTooltip')}
                      />
                      <span className="text-[10px] text-[var(--fg-dim)] font-mono">LUFS</span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--fg)]"
                      title={t('subtitles.dubbingNormalizePerClipTooltip')}
                    >
                      <input
                        type="checkbox"
                        checked={normalizePerClip}
                        onChange={(e) =>
                          persistExportPatch({ dub_export_normalize_per_clip: e.target.checked })
                        }
                        className="accent-[var(--accent)]"
                      />
                      <span>{t('subtitles.dubbingNormalizePerClip')}</span>
                    </label>
                    <HelpTip text={t('subtitles.dubbingNormalizePerClipTooltip')} />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[var(--fg)]">
                      <span>{t('subtitles.dubbingClipFadeLabel')}</span>
                      <HelpTip text={t('subtitles.dubbingClipFadeTooltip')} />
                    </span>
                    <div className="inline-flex items-center gap-1">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={clipFadeMs}
                        onChange={(e) =>
                          persistExportPatch({
                            dub_export_clip_fade_ms: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="form-input w-14 text-center font-mono !py-0.5 !px-1 text-[11px]"
                        title={t('subtitles.dubbingClipFadeTooltip')}
                      />
                      <span className="text-[10px] text-[var(--fg-dim)] font-mono">ms</span>
                    </div>
                  </div>
                </div>

                <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-md px-2.5 py-2 flex flex-col justify-between gap-2">
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--fg-dim)]">
                      <Sliders size={12} className="text-[var(--accent)]" />
                      <span>{t('subtitles.dubbingExportSectionMix')}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[var(--fg)]">
                        <span>{t('subtitles.dubbingMixModeLabel')}</span>
                        <HelpTip text={t('subtitles.dubbingMixModeTooltip')} />
                      </span>
                      <select
                        value={audioMixMode}
                        onChange={(e) =>
                          persistExportPatch({
                            dub_export_audio_mix_mode: e.target.value as 'duck' | 'mix' | 'replace',
                          })
                        }
                        className="form-select text-[11px] bg-[var(--control-bg)] border border-[var(--border)] rounded px-1.5 py-0.5"
                        title={t('subtitles.dubbingMixModeTooltip')}
                      >
                        <option value="duck">{t('subtitles.dubbingMixDuck')}</option>
                        <option value="mix">{t('subtitles.dubbingMixOverlay')}</option>
                        <option value="replace">{t('subtitles.dubbingMixReplace')}</option>
                      </select>
                    </div>
                    <div className={`flex items-center justify-between gap-2 ${audioMixMode === 'replace' ? 'opacity-45' : ''}`}>
                      <span className="text-[var(--fg)]">{t('subtitles.dubbingOriginalVolumeLabel')}</span>
                      <div className="inline-flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={200}
                          step={5}
                          disabled={audioMixMode === 'replace'}
                          value={Math.round(originalVolume * 100)}
                          onChange={(e) => {
                            const pct = Number(e.target.value);
                            const v = Number.isFinite(pct) ? Math.max(0, Math.min(2, pct / 100)) : 0.75;
                            persistExportPatch({ dub_export_original_volume: v });
                          }}
                          className="form-input w-14 text-center font-mono !py-0.5 !px-1 text-[11px] disabled:cursor-not-allowed"
                          title={t('subtitles.dubbingOriginalVolumeLabel')}
                        />
                        <span className="text-[10px] text-[var(--fg-dim)] font-mono">%</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-[var(--border)]">
                    <button
                      type="button"
                      data-testid="dubbing-export-reset-defaults-btn"
                      disabled={Boolean(isExporting)}
                      onClick={handleResetExportDefaults}
                      title={t('subtitles.dubbingExportRestoreDefaultsTooltip')}
                      className="btn-secondary !py-1 !px-2 text-[10.5px] disabled:opacity-45"
                    >
                      <RotateCcw size={11} />
                      <span>{t('subtitles.dubbingExportRestoreDefaultsBtn')}</span>
                    </button>
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <button
                      type="button"
                      data-testid="dubbing-export-audio-btn"
                      disabled={timeline.dubbedCount === 0 || Boolean(isExporting)}
                      onClick={() => onExportDubbedAudio(buildExportOpts())}
                      className="btn-secondary !py-1 !px-2.5 text-[11px] disabled:opacity-45"
                    >
                      {isExporting === 'audio' ? (
                        <Loader2 size={12} className="animate-spin text-[var(--accent)]" />
                      ) : (
                        <FileAudio size={12} className="text-[var(--accent)]" />
                      )}
                      <span>{t('subtitles.dubbingExportAudioBtn')}</span>
                    </button>
                    {onExportDubbingAudacityZip && (
                      <button
                        type="button"
                        data-testid="dubbing-export-audacity-btn"
                        disabled={timeline.dubbedCount === 0 || Boolean(isExporting)}
                        onClick={onExportDubbingAudacityZip}
                        title={t('subtitles.dubbingExportAudacityHint', {
                          defaultValue: 'Export aligned speaker WAV stems + project.lof + TSV labels as ZIP',
                        })}
                        className="btn-secondary !py-1 !px-2.5 text-[11px] disabled:opacity-45"
                      >
                        <FileAudio size={12} className="text-[var(--c-working)]" />
                        <span>{t('subtitles.dubbingExportAudacityBtn', { defaultValue: 'Audacity ZIP' })}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="dubbing-export-video-btn"
                      disabled={Boolean(isExporting)}
                      onClick={() =>
                        onOpenVideoExport({
                          ...buildExportOpts(),
                          audioMixMode,
                          originalAudioVolume: originalVolume,
                        })
                      }
                      className="btn-secondary !py-1 !px-2.5 text-[11px] disabled:opacity-45"
                    >
                      {isExporting === 'video' ? (
                        <Loader2 size={12} className="animate-spin text-[var(--c-new)]" />
                      ) : (
                        <FileVideo size={12} className="text-[var(--c-new)]" />
                      )}
                      <span>{t('subtitles.dubbingExportVideoBtn')}</span>
                    </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {showTimingAssistant && (
        <DubbingTimingAssistantModal
          entries={project.entries}
          initialRowIndex={selectedEntry?.index ?? 1}
          playingRowIndex={playingRowIndex}
          onPlayRowAudio={onPlayRowAudio}
          onStopAudio={onStopPlayback}
          onUpdateRowTiming={onUpdateRowTiming}
          onClose={() => setShowTimingAssistant(false)}
        />
      )}

      {showQualityReview && (
        <DubbingQualityReviewModal
          entries={project.entries}
          qaIssuesByRow={qaIssuesByRow}
          playingRowIndex={playingRowIndex}
          onPlayRowAudio={onPlayRowAudio}
          onStopAudio={onStopPlayback}
          onJumpToRow={onJumpToRow}
          onSelectRows={onSelectRows}
          onRetryIndices={onRetryIndices}
          onClearProblemAudio={onClearProblemAudio}
          onClose={() => setShowQualityReview(false)}
        />
      )}

      {showAssetsModal && (
        <DubbingAssetsModal
          report={assetReport}
          onRefreshReport={onRefreshAssetReport}
          onRelinkAsset={onRelinkAsset}
          onUseStemInMixer={(stemPath) =>
            onOpenVideoExport({
              ...buildExportOpts(),
              audioMixMode: audioMixMode === 'replace' ? 'duck' : audioMixMode,
              originalAudioVolume: originalVolume,
              backgroundAudioPath: stemPath,
            })
          }
          onClose={() => setShowAssetsModal(false)}
        />
      )}

      {showAdvancedTools && (
        <DubbingAdvancedToolsModal
          isOpen={showAdvancedTools}
          entries={project.entries}
          targetLanguage={settings.translation.target_language || 'pl'}
          recastSnapshots={recastSnapshots}
          onSaveRecastSnapshot={handleSaveRecastSnapshot}
          onUpdateEntries={onUpdateEntries}
          onSynthesizeBlock={onRetryIndices}
          onJumpToRow={onJumpToRow}
          onSelectRows={onSelectRows}
          onClose={() => setShowAdvancedTools(false)}
        />
      )}

      {showVoiceTrainingModal && (
        <VoiceTrainingModal
          defaultLanguage={
            settings.speech.language && settings.speech.language !== 'auto'
              ? settings.speech.language
              : settings.translation.target_language || 'pl'
          }
          commercialSafeMode={Boolean(settings.ui?.commercial_safe_mode)}
          onClose={() => setShowVoiceTrainingModal(false)}
          onProfileActivated={(profile) => {
            const existing = settings.tts.voice_profiles ?? [];
            const exists = existing.some((p) => p.id === profile.id);
            const nextProfiles = exists
              ? existing.map((p) => (p.id === profile.id ? profile : p))
              : [...existing, profile];
            const nextSettings = {
              ...settings,
              tts: { ...settings.tts, voice_profiles: nextProfiles },
            };
            void api.saveSettings(nextSettings);
            onUpdateSettings(nextSettings);
            setShowVoiceTrainingModal(false);
          }}
        />
      )}
    </div>
  );
});
