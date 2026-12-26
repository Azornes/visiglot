import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Captions,
  Check,
  FileAudio,
  FileVideo,
  Film,
  FolderOpen,
  Layers,
  Loader2,
  Mic,
  RotateCcw,
  Sliders,
  Trash2,
  Upload,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { open, save } from '@tauri-apps/plugin-dialog';
import { useTranslation } from '../../i18n';
import {
  DEFAULT_RECOMMENDED_MAX_SPEEDUP,
  isSpeedupAboveRecommended,
} from '../../utils/dubbingSettings';
import { api } from '../../api/tauri';
import { logger } from '../../services/logger';
import { HelpTip, usePathDropTarget } from '../../shared-ui';
import type {
  AppSettings,
  DubExportProgressEvent,
  ExportDubbedVideoRequest,
  MediaFileProbeResult,
  MediaStreamInfo,
  SubtitleProject,
  SubtitleSettings,
} from '../../types';
import {
  DEFAULT_DUB_EXPORT_SETTINGS,
  resolveDubExportDefaults,
} from '../../utils/settings';
import {
  AUDIO_DUB_EXTENSIONS,
  buildExportDubbedVideoRequest,
  buildSuggestedOutputPath,
  canStreamCopyExternalDubAudio,
  classifyDroppedMediaPath,
  formatMediaBytes,
  formatMediaDuration,
  formatMediaStreamProperties,
  getIncompatibleMp4Streams,
  mapTargetLangToIso639_2,
  splitDirectoryAndName,
  swapOutputExtension,
  VIDEO_MUX_EXTENSIONS,
  type VideoMuxContainer,
} from './videoExportMuxHelpers';

export interface VideoExportInitialOptions {
  audioMixMode: 'duck' | 'mix' | 'replace';
  originalAudioVolume: number;
  smartPlacement: boolean;
  normalizeLoudness: boolean;
  targetLufs: number;
  normalizePerClip: boolean;
  clipFadeMs: number;
  maxSpeedup: number | null;
  allowTailOverlap?: boolean;
  externalDubAudioPath?: string;
  backgroundAudioPath?: string;
}

interface VideoExportMuxViewProps {
  onBack: () => void;
  project: SubtitleProject | null;
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  dubbedCount: number;
  initialOptions: VideoExportInitialOptions;
  isExporting: boolean;
  exportProgress: DubExportProgressEvent | null;
  onStartExport: (request: ExportDubbedVideoRequest) => Promise<boolean>;
}

export const VideoExportMuxView = ({
  onBack,
  project,
  settings,
  onUpdateSettings,
  dubbedCount,
  initialOptions,
  isExporting,
  exportProgress,
  onStartExport,
}: VideoExportMuxViewProps) => {
  const { t } = useTranslation();

  const [videoPath, setVideoPath] = useState<string>('');
  const [videoProbe, setVideoProbe] = useState<MediaFileProbeResult | null>(null);
  const [isProbingVideo, setIsProbingVideo] = useState(false);

  const [dubSourceMode, setDubSourceMode] = useState<'project' | 'external'>(
    initialOptions.externalDubAudioPath ? 'external' : dubbedCount > 0 ? 'project' : 'external'
  );
  const [dubAudioPath, setDubAudioPath] = useState<string>(
    initialOptions.externalDubAudioPath ?? ''
  );
  const [backgroundAudioPath, setBackgroundAudioPath] = useState<string>(
    initialOptions.backgroundAudioPath ?? ''
  );
  const [dubAudioProbe, setDubAudioProbe] = useState<MediaFileProbeResult | null>(null);
  const [isProbingDubAudio, setIsProbingDubAudio] = useState(false);

  const [keptStreamIndices, setKeptStreamIndices] = useState<number[]>([]);
  const [targetOriginalAudioStreamIndex, setTargetOriginalAudioStreamIndex] = useState<
    number | null
  >(null);
  const [defaultAudioTrack, setDefaultAudioTrack] = useState<'dub' | number | null>('dub');
  const [defaultSubtitleStreamIndex, setDefaultSubtitleStreamIndex] = useState<number | null>(null);

  const [dubTrackLanguage, setDubTrackLanguage] = useState<string>(() =>
    mapTargetLangToIso639_2(project?.target_language)
  );
  const [dubTrackTitle, setDubTrackTitle] = useState<string>('Dubbing');

  const persistedDefaults = resolveDubExportDefaults(settings.subtitles);
  const [audioMixMode, setAudioMixMode] = useState<'duck' | 'mix' | 'replace'>(
    initialOptions.audioMixMode
  );
  const [originalAudioVolume, setOriginalAudioVolume] = useState<number>(
    initialOptions.originalAudioVolume
  );
  const [duckAttenuationPercent, setDuckAttenuationPercent] = useState<number>(
    persistedDefaults.duckAttenuationPercent
  );
  const [preserveSurroundChannels, setPreserveSurroundChannels] = useState<boolean>(
    persistedDefaults.preserveSurroundChannels
  );

  const [smartPlacement, setSmartPlacement] = useState<boolean>(initialOptions.smartPlacement);
  const [normalizeLoudness, setNormalizeLoudness] = useState<boolean>(
    dubbedCount > 0 ? initialOptions.normalizeLoudness : false
  );
  const [targetLufs, setTargetLufs] = useState<number>(initialOptions.targetLufs);
  const [normalizePerClip, setNormalizePerClip] = useState<boolean>(
    initialOptions.normalizePerClip
  );
  const [clipFadeMs, setClipFadeMs] = useState<number>(initialOptions.clipFadeMs);
  const [maxSpeedup, setMaxSpeedup] = useState<number>(initialOptions.maxSpeedup ?? 1.35);
  const [unlimitedSpeedup, setUnlimitedSpeedup] = useState<boolean>(
    initialOptions.maxSpeedup === null
  );
  const [allowTailOverlap, setAllowTailOverlap] = useState<boolean>(
    initialOptions.allowTailOverlap ?? persistedDefaults.allowTailOverlap
  );

  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (persistTimerRef.current) {
        clearTimeout(persistTimerRef.current);
      }
    };
  }, []);

  const persistExportPatch = useCallback(
    (patch: Partial<SubtitleSettings>, immediate = false) => {
      if (persistTimerRef.current) {
        clearTimeout(persistTimerRef.current);
        persistTimerRef.current = null;
      }
      const apply = () => {
        const cur = settingsRef.current;
        onUpdateSettings({
          ...cur,
          subtitles: {
            ...cur.subtitles,
            ...patch,
          },
        });
      };
      if (immediate) {
        apply();
      } else {
        persistTimerRef.current = setTimeout(apply, 220);
      }
    },
    [onUpdateSettings]
  );

  const handleResetExportDefaults = useCallback(() => {
    const defaults = resolveDubExportDefaults(DEFAULT_DUB_EXPORT_SETTINGS);
    setAudioMixMode(defaults.audioMixMode);
    setOriginalAudioVolume(defaults.originalAudioVolume);
    setDuckAttenuationPercent(defaults.duckAttenuationPercent);
    setPreserveSurroundChannels(defaults.preserveSurroundChannels);
    setSmartPlacement(defaults.smartPlacement);
    setAllowTailOverlap(defaults.allowTailOverlap);
    setMaxSpeedup(defaults.maxSpeedup ?? 1.35);
    setUnlimitedSpeedup(defaults.maxSpeedup === null);
    setNormalizeLoudness(dubSourceMode === 'external' ? false : defaults.normalizeLoudness);
    setTargetLufs(defaults.targetLufs);
    setNormalizePerClip(defaults.normalizePerClip);
    setClipFadeMs(defaults.clipFadeMs);
    persistExportPatch({ ...DEFAULT_DUB_EXPORT_SETTINGS }, true);
  }, [dubSourceMode, persistExportPatch]);

  const [container, setContainer] = useState<VideoMuxContainer>('mkv');
  const [outputPath, setOutputPath] = useState<string>('');
  const [probeError, setProbeError] = useState<string | null>(null);

  const loadVideoFile = useCallback(
    async (path: string) => {
      const trimmed = path.trim();
      if (!trimmed) return;
      setVideoPath(trimmed);
      setProbeError(null);
      setIsProbingVideo(true);
      try {
        const result = await api.probeMediaStreams(trimmed);
        setVideoProbe(result);

        const defaultKept = result.streams
          .filter(
            (s) =>
              s.codecType === 'video' ||
              s.codecType === 'audio' ||
              s.codecType === 'subtitle'
          )
          .map((s) => s.streamIndex);
        setKeptStreamIndices(defaultKept);

        const audioStreams = result.streams.filter((s) => s.codecType === 'audio');
        const preferredAudio =
          audioStreams.find((s) => s.isDefault) || audioStreams[0] || null;
        setTargetOriginalAudioStreamIndex(preferredAudio ? preferredAudio.streamIndex : null);

        const subStreams = result.streams.filter((s) => s.codecType === 'subtitle');
        const preferredSub = subStreams.find((s) => s.isDefault) || null;
        setDefaultSubtitleStreamIndex(preferredSub ? preferredSub.streamIndex : null);

        const lowerExt = trimmed.toLowerCase().endsWith('.mp4') ? 'mp4' : 'mkv';
        setContainer(lowerExt);
        setOutputPath(buildSuggestedOutputPath(trimmed, lowerExt));
      } catch (err) {
        logger.error('VideoExportMuxView', 'Failed to probe video streams', err);
        setVideoProbe(null);
        setProbeError(String(err));
        setOutputPath((prev) => prev || buildSuggestedOutputPath(trimmed, container));
      } finally {
        setIsProbingVideo(false);
      }
    },
    [container]
  );

  const loadDubAudioFile = useCallback(async (path: string) => {
    const trimmed = path.trim();
    if (!trimmed) return;
    setDubAudioPath(trimmed);
    setDubSourceMode('external');
    setNormalizeLoudness(false);
    setProbeError(null);
    setIsProbingDubAudio(true);
    try {
      const result = await api.probeMediaStreams(trimmed);
      setDubAudioProbe(result);
    } catch (err) {
      logger.warn('VideoExportMuxView', 'Failed to probe external dub audio', err);
      setDubAudioProbe(null);
    } finally {
      setIsProbingDubAudio(false);
    }
  }, []);

  const [prevOriginVideoFile, setPrevOriginVideoFile] = useState(project?.origin_video_file);
  if (prevOriginVideoFile !== project?.origin_video_file) {
    setPrevOriginVideoFile(project?.origin_video_file);
    setDubTrackLanguage(mapTargetLangToIso639_2(project?.target_language));
  }

  useEffect(() => {
    const originVideo = project?.origin_video_file;
    if (!originVideo) return;
    const timer = window.setTimeout(() => {
      void loadVideoFile(originVideo);
    }, 0);
    return () => window.clearTimeout(timer);
    // Load project origin video on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.origin_video_file]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) {
        onBack();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isExporting, onBack]);

  const handleDroppedPaths = useCallback(
    (paths: string[]) => {
      for (const p of paths) {
        const kind = classifyDroppedMediaPath(p);
        if (kind === 'video') {
          void loadVideoFile(p);
        } else if (kind === 'audio') {
          void loadDubAudioFile(p);
        } else {
          setProbeError(
            t('subtitles.dubbingMuxUnsupportedDrop', {
              file: splitDirectoryAndName(p).name,
            })
          );
        }
      }
    },
    [loadDubAudioFile, loadVideoFile, t]
  );

  const { dropRef, isDragOver, dragProps } = usePathDropTarget({
    disabled: isExporting,
    priority: 40,
    onDropPaths: handleDroppedPaths,
  });

  const handlePickVideo = async () => {
    const picked = await open({
      multiple: false,
      filters: [{ name: 'Video', extensions: [...VIDEO_MUX_EXTENSIONS] }],
    });
    if (typeof picked === 'string' && picked.trim()) {
      await loadVideoFile(picked);
    }
  };

  const handlePickDubAudio = async () => {
    const picked = await open({
      multiple: false,
      filters: [{ name: 'Audio', extensions: [...AUDIO_DUB_EXTENSIONS] }],
    });
    if (typeof picked === 'string' && picked.trim()) {
      await loadDubAudioFile(picked);
    }
  };

  const handlePickBackgroundAudio = async () => {
    const picked = await open({
      multiple: false,
      filters: [{ name: 'Audio', extensions: [...AUDIO_DUB_EXTENSIONS] }],
    });
    if (typeof picked === 'string' && picked.trim()) {
      setBackgroundAudioPath(picked.trim());
    }
  };

  const handleBrowseOutput = async () => {
    const chosen = await save({
      title: t('subtitles.dubbingExportVideoBtn'),
      defaultPath: outputPath || buildSuggestedOutputPath(videoPath, container),
      filters: [
        { name: 'Matroska (MKV)', extensions: ['mkv'] },
        { name: 'MP4 Video', extensions: ['mp4'] },
      ],
    });
    if (typeof chosen === 'string' && chosen.trim()) {
      const nextContainer: VideoMuxContainer = chosen.toLowerCase().endsWith('.mp4')
        ? 'mp4'
        : 'mkv';
      setContainer(nextContainer);
      setOutputPath(chosen);
    }
  };

  const handleContainerChange = (next: VideoMuxContainer) => {
    setContainer(next);
    setOutputPath((prev) =>
      prev ? swapOutputExtension(prev, next) : buildSuggestedOutputPath(videoPath, next)
    );
  };

  const toggleStreamKept = (streamIndex: number) => {
    setKeptStreamIndices((prev) => {
      const next = prev.includes(streamIndex)
        ? prev.filter((idx) => idx !== streamIndex)
        : [...prev, streamIndex];
      if (!next.includes(streamIndex)) {
        if (defaultAudioTrack === streamIndex) {
          setDefaultAudioTrack('dub');
        }
        if (defaultSubtitleStreamIndex === streamIndex) {
          setDefaultSubtitleStreamIndex(null);
        }
      }
      return next;
    });
  };

  const videoStreams = useMemo(
    () => (videoProbe?.streams ?? []).filter((s) => s.codecType === 'video'),
    [videoProbe]
  );
  const audioStreams = useMemo(
    () => (videoProbe?.streams ?? []).filter((s) => s.codecType === 'audio'),
    [videoProbe]
  );
  const subtitleStreams = useMemo(
    () => (videoProbe?.streams ?? []).filter((s) => s.codecType === 'subtitle'),
    [videoProbe]
  );
  const orderedSourceStreams = useMemo(
    () => [...videoStreams, ...audioStreams, ...subtitleStreams],
    [audioStreams, subtitleStreams, videoStreams]
  );

  const incompatibleMp4Subs = useMemo(
    () => getIncompatibleMp4Streams(videoProbe, keptStreamIndices, container),
    [container, keptStreamIndices, videoProbe]
  );

  const hasKeptVideoStream = useMemo(
    () =>
      videoStreams.length === 0 ||
      videoStreams.some((s) => keptStreamIndices.includes(s.streamIndex)),
    [keptStreamIndices, videoStreams]
  );

  const hasValidDubSource =
    dubSourceMode === 'external' ? dubAudioPath.trim().length > 0 : dubbedCount > 0;

  const targetOriginalAudioStream = useMemo(
    () =>
      audioStreams.find((s) => s.streamIndex === targetOriginalAudioStreamIndex) ||
      audioStreams[0] ||
      null,
    [audioStreams, targetOriginalAudioStreamIndex]
  );

  const hasBackgroundTrack =
    backgroundAudioPath.trim().length > 0 && audioMixMode !== 'replace';
  const hasMultiChannelTargetAudio =
    !hasBackgroundTrack && (targetOriginalAudioStream?.channels ?? 2) > 2;
  const isSurroundOutputActive =
    audioMixMode !== 'replace' && hasMultiChannelTargetAudio && preserveSurroundChannels;

  const isDirectStreamCopy = useMemo(
    () =>
      dubSourceMode === 'external' &&
      dubAudioPath.trim().length > 0 &&
      !normalizeLoudness &&
      !hasBackgroundTrack &&
      (audioMixMode === 'replace' || audioStreams.length === 0) &&
      canStreamCopyExternalDubAudio(dubAudioPath, container),
    [
      audioMixMode,
      audioStreams.length,
      container,
      dubAudioPath,
      dubSourceMode,
      hasBackgroundTrack,
      normalizeLoudness,
    ]
  );

  const canExport =
    !isExporting &&
    videoPath.trim().length > 0 &&
    outputPath.trim().length > 0 &&
    hasValidDubSource &&
    hasKeptVideoStream &&
    incompatibleMp4Subs.length === 0;

  const handleConfirmExport = async () => {
    if (!canExport) return;
    const req = buildExportDubbedVideoRequest({
      videoPath,
      outputPath,
      entries: project?.entries ?? [],
      dubSourceMode,
      dubAudioPath,
      backgroundAudioPath,
      audioMixMode,
      originalAudioVolume,
      duckAttenuationPercent,
      targetOriginalAudioStreamIndex,
      keptStreamIndices,
      dubTrackLanguage,
      dubTrackTitle,
      defaultAudioTrack,
      defaultSubtitleStreamIndex,
      preserveSurroundChannels: isSurroundOutputActive,
      smartPlacement,
      normalizeLoudness,
      targetLufs,
      normalizePerClip,
      clipFadeMs,
      maxSpeedup: unlimitedSpeedup ? null : Math.max(1, maxSpeedup),
      allowTailOverlap,
    });
    const ok = await onStartExport(req);
    if (ok) {
      onBack();
    }
  };

  const renderStreamTypeBadge = (stream: MediaStreamInfo) => {
    if (stream.codecType === 'video') {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--accent)]/15 text-[var(--accent)]">
          <Film size={11} />
          <span>Video</span>
        </span>
      );
    }
    if (stream.codecType === 'audio') {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--c-new)]/15 text-[var(--c-new)]">
          <Volume2 size={11} />
          <span>Audio</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--c-processing)]/15 text-[var(--c-processing)]">
        <Captions size={11} />
        <span>{t('subtitles.dubbingMuxTrackSubtitles')}</span>
      </span>
    );
  };

  const videoParts = splitDirectoryAndName(videoPath);
  const dubAudioParts = splitDirectoryAndName(dubAudioPath);
  const firstDubAudioStream = dubAudioProbe?.streams.find((s) => s.codecType === 'audio');

  const exportPhaseText = exportProgress
    ? exportProgress.phase === 'preparing'
      ? t('subtitles.dubbingExportPhasePreparing')
      : exportProgress.phase === 'processing_clips'
        ? t('subtitles.dubbingExportPhaseProcessingClips', {
            current: exportProgress.current,
            total: exportProgress.total,
          })
        : exportProgress.phase === 'mixing'
          ? t('subtitles.dubbingExportPhaseMixing')
          : exportProgress.phase === 'done'
            ? t('subtitles.dubbingExportPhaseDone')
            : t('subtitles.dubbingExportPhaseEncoding')
    : '';

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg-card)] shadow-md">
      {/* Sub-view Header */}
      <div className="px-4 py-2.5 border-b border-[var(--border)] bg-[var(--panel)] flex items-center justify-between gap-3 shrink-0 select-none">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            data-testid="dubbing-mux-back-btn"
            onClick={onBack}
            disabled={isExporting}
            className="btn-secondary !py-1 !px-2.5 text-[11px] inline-flex items-center gap-1 shrink-0 disabled:opacity-45"
          >
            <ArrowLeft size={13} />
            <span>{t('subtitles.dubbingMuxBackBtn')}</span>
          </button>
          <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-[var(--control-bg)] border border-[var(--border)] shrink-0">
            <Layers size={16} className="text-[var(--accent)]" />
          </div>
          <div className="flex flex-col min-w-0">
            <h2 className="text-sm font-bold text-[var(--fg-heading)] truncate">
              {t('subtitles.dubbingMuxModalTitle')}
            </h2>
            <p className="text-[11px] text-[var(--fg-dim)] truncate">
              {t('subtitles.dubbingMuxModalSubtitle')}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onBack}
          disabled={isExporting}
          className="icon-btn disabled:opacity-45"
          style={{ width: '28px', height: '28px' }}
          title={t('subtitles.dubbingMuxBackBtn')}
          aria-label={t('subtitles.dubbingMuxBackBtn')}
        >
          <X size={15} />
        </button>
      </div>

      {/* Main Scrollable Workspace Area */}
      <div
        ref={dropRef}
        {...dragProps}
        className={`flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3.5 transition-colors ${
          isDragOver ? 'bg-[var(--accent)]/10 ring-2 ring-inset ring-[var(--accent)]' : ''
        }`}
      >
        {/* Top Dropzone & Source Files Table (MKVToolNix-style) */}
        <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] overflow-hidden">
          <div className="px-3 py-2 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-card)]">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--fg-dim)]">
              <Upload size={13} className="text-[var(--accent)]" />
              <span>{t('subtitles.dubbingMuxSourcesTitle')}</span>
              <span className="font-normal normal-case text-[10.5px] text-[var(--fg-dim)]">
                ({t('subtitles.dubbingMuxDropHint')})
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="dubbing-mux-pick-video-btn"
                onClick={() => void handlePickVideo()}
                disabled={isExporting}
                className="btn-secondary !py-1 !px-2 text-[11px] inline-flex items-center gap-1"
              >
                <FileVideo size={12} className="text-[var(--accent)]" />
                <span>{t('subtitles.dubbingMuxPickVideoBtn')}</span>
              </button>
              <button
                type="button"
                data-testid="dubbing-mux-pick-audio-btn"
                onClick={() => void handlePickDubAudio()}
                disabled={isExporting}
                className="btn-secondary !py-1 !px-2 text-[11px] inline-flex items-center gap-1"
              >
                <FileAudio size={12} className="text-[var(--c-new)]" />
                <span>{t('subtitles.dubbingMuxPickAudioBtn')}</span>
              </button>
            </div>
          </div>

          <div className="divide-y divide-[var(--border)] text-[11.5px]">
            {/* Source Video Row */}
            <div className="px-3 py-2 grid grid-cols-12 items-center gap-2">
              <div className="col-span-4 flex items-center gap-2 min-w-0">
                <FileVideo size={14} className="text-[var(--accent)] shrink-0" />
                <div className="min-w-0">
                  <div className="font-medium text-[var(--fg)] truncate">
                    {videoPath ? videoParts.name : t('subtitles.dubbingMuxNoVideoSelected')}
                  </div>
                  {videoParts.dir && (
                    <div className="text-[10px] text-[var(--fg-dim)] truncate">
                      {videoParts.dir}
                    </div>
                  )}
                </div>
              </div>
              <div className="col-span-3 text-[11px] text-[var(--fg-dim)] truncate">
                {isProbingVideo ? (
                  <span className="inline-flex items-center gap-1">
                    <Loader2 size={11} className="animate-spin" />
                    <span>{t('subtitles.dubbingMuxScanning')}</span>
                  </span>
                ) : (
                  videoProbe?.container || '—'
                )}
              </div>
              <div className="col-span-2 font-mono text-[11px] text-[var(--fg-dim)]">
                {videoProbe ? formatMediaBytes(videoProbe.sizeBytes) : '—'}
              </div>
              <div className="col-span-3 flex items-center justify-end gap-2 font-mono text-[11px] text-[var(--fg-dim)]">
                <span>{formatMediaDuration(videoProbe?.durationSeconds)}</span>
                {videoPath && (
                  <button
                    type="button"
                    onClick={() => void handlePickVideo()}
                    disabled={isExporting}
                    className="btn-secondary !py-0.5 !px-1.5 text-[10px]"
                  >
                    {t('subtitles.dubbingMuxChangeBtn')}
                  </button>
                )}
              </div>
            </div>

            {/* Dubbing Source Row */}
            <div className="px-3 py-2 grid grid-cols-12 items-center gap-2 bg-[var(--bg-card)]/40">
              <div className="col-span-4 flex items-center gap-2 min-w-0">
                <Mic size={14} className="text-[var(--c-new)] shrink-0" />
                <div className="min-w-0">
                  <div className="font-medium text-[var(--fg)] truncate">
                    {dubSourceMode === 'external' && dubAudioPath
                      ? dubAudioParts.name
                      : t('subtitles.dubbingMuxSourceProjectLabel', { count: dubbedCount })}
                  </div>
                  <div className="text-[10px] text-[var(--fg-dim)] truncate">
                    {dubSourceMode === 'external' && dubAudioPath
                      ? dubAudioParts.dir || t('subtitles.dubbingMuxExternalAudioBadge')
                      : t('subtitles.dubbingMuxSourceProjectHint')}
                  </div>
                </div>
              </div>
              <div className="col-span-5 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="dubbing-mux-mode-project-btn"
                  disabled={dubbedCount === 0 || isExporting}
                  onClick={() => {
                    setDubSourceMode('project');
                    setNormalizeLoudness(initialOptions.normalizeLoudness);
                  }}
                  className={`px-2 py-0.5 rounded text-[10.5px] border cursor-pointer disabled:opacity-40 ${
                    dubSourceMode === 'project'
                      ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)] font-semibold'
                      : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)]'
                  }`}
                >
                  {t('subtitles.dubbingMuxUseProjectBtn', { count: dubbedCount })}
                </button>
                <button
                  type="button"
                  data-testid="dubbing-mux-mode-external-btn"
                  disabled={isExporting}
                  onClick={() => {
                    if (dubAudioPath) {
                      setDubSourceMode('external');
                      setNormalizeLoudness(false);
                    } else {
                      void handlePickDubAudio();
                    }
                  }}
                  className={`px-2 py-0.5 rounded text-[10.5px] border cursor-pointer disabled:opacity-40 ${
                    dubSourceMode === 'external'
                      ? 'bg-[var(--c-new)]/15 border-[var(--c-new)] text-[var(--c-new)] font-semibold'
                      : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)]'
                  }`}
                >
                  {t('subtitles.dubbingMuxUseExternalBtn')}
                </button>
              </div>
              <div className="col-span-3 flex items-center justify-end gap-2 font-mono text-[11px] text-[var(--fg-dim)]">
                {dubSourceMode === 'external' && dubAudioPath && (
                  <>
                    <span>
                      {isProbingDubAudio
                        ? '...'
                        : formatMediaDuration(dubAudioProbe?.durationSeconds)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setDubAudioPath('');
                        setDubAudioProbe(null);
                        if (dubbedCount > 0) setDubSourceMode('project');
                      }}
                      disabled={isExporting}
                      title={t('subtitles.dubbingMuxClearAudioTooltip')}
                      className="p-1 rounded hover:bg-[var(--panel-hover)] text-[var(--fg-dim)]"
                    >
                      <Trash2 size={12} />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Separate Background M&E Track Row */}
            <div className="px-3 py-2 grid grid-cols-12 items-center gap-2 bg-[var(--bg-card)]/25">
              <div className="col-span-4 flex items-center gap-2 min-w-0">
                <Volume2 size={14} className="text-[var(--c-working)] shrink-0" />
                <div className="min-w-0">
                  <div className="font-medium text-[var(--fg)] truncate">
                    {t('subtitles.dubbingMuxBackgroundTitle', {
                      defaultValue: 'Background M&E track',
                    })}
                  </div>
                  <div className="text-[10px] text-[var(--fg-dim)] truncate">
                    {t('subtitles.dubbingMuxBackgroundHint', {
                      defaultValue: 'Replaces original video audio when mixing new voices',
                    })}
                  </div>
                </div>
              </div>
              <div className="col-span-6 flex items-center gap-1.5 min-w-0">
                <input
                  type="text"
                  data-testid="video-mux-background-audio-input"
                  value={backgroundAudioPath}
                  onChange={(e) => setBackgroundAudioPath(e.target.value)}
                  disabled={isExporting}
                  placeholder={t('subtitles.dubbingMuxBackgroundPlaceholder', {
                    defaultValue: 'Optional separated music + SFX stem (WAV/FLAC/MP3)...',
                  })}
                  className="form-input flex-1 min-w-0 !py-1 !px-2 text-[11px] font-mono"
                />
                <button
                  type="button"
                  data-testid="video-mux-pick-background-btn"
                  onClick={() => void handlePickBackgroundAudio()}
                  disabled={isExporting}
                  className="btn-secondary !py-1 !px-2 text-[10.5px] inline-flex items-center gap-1 shrink-0"
                >
                  <FolderOpen size={11} />
                  <span>{t('subtitles.browse')}</span>
                </button>
              </div>
              <div className="col-span-2 flex items-center justify-end gap-1.5">
                {backgroundAudioPath.trim() && (
                  <button
                    type="button"
                    data-testid="video-mux-clear-background-btn"
                    onClick={() => setBackgroundAudioPath('')}
                    disabled={isExporting}
                    title={t('subtitles.dubbingMuxClearBackgroundTooltip', {
                      defaultValue: 'Clear background M&E track',
                    })}
                    className="p-1 rounded hover:bg-[var(--panel-hover)] text-[var(--fg-dim)]"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {probeError && (
          <div className="px-3 py-2 rounded-md border border-[var(--c-errored)]/40 bg-[var(--c-errored)]/10 text-[11.5px] text-[var(--c-errored)] flex items-center gap-2">
            <AlertTriangle size={14} className="shrink-0" />
            <span>{probeError}</span>
          </div>
        )}

        {/* MKVToolNix-style Tracks Table */}
        <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] overflow-hidden">
          <div className="px-3 py-2 border-b border-[var(--border)] bg-[var(--bg-card)] flex items-center justify-between">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--fg-dim)]">
              <Layers size={13} className="text-[var(--accent)]" />
              <span>{t('subtitles.dubbingMuxTracksTitle')}</span>
            </div>
            {videoProbe && (
              <span className="text-[10.5px] text-[var(--fg-dim)] font-mono">
                {t('subtitles.dubbingMuxTracksCount', {
                  kept: keptStreamIndices.length + 1,
                  total: orderedSourceStreams.length + 1,
                })}
              </span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[11.5px]">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--bg-card)]/60 text-[10px] uppercase tracking-wide text-[var(--fg-dim)]">
                  <th className="py-1.5 px-2.5 w-14 text-center">
                    {t('subtitles.dubbingMuxColKeep')}
                  </th>
                  <th className="py-1.5 px-2 w-24">{t('subtitles.dubbingMuxColType')}</th>
                  <th className="py-1.5 px-2">{t('subtitles.dubbingMuxColCodec')}</th>
                  <th className="py-1.5 px-2 w-20">{t('subtitles.dubbingMuxColLang')}</th>
                  <th className="py-1.5 px-2">{t('subtitles.dubbingMuxColName')}</th>
                  <th className="py-1.5 px-2 w-24 text-center">
                    {t('subtitles.dubbingMuxColDefault')}
                  </th>
                  <th className="py-1.5 px-2.5 w-36 text-center">
                    {t('subtitles.dubbingMuxColIntegrate')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {/* New Dubbing / Integrated Audio Track */}
                <tr className="bg-[var(--accent)]/8">
                  <td className="py-1.5 px-2.5 text-center">
                    <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-[var(--accent)] text-white">
                      <Check size={11} />
                    </span>
                  </td>
                  <td className="py-1.5 px-2">
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--accent)]/20 text-[var(--accent)]">
                      <Mic size={11} />
                      <span>Dubbing</span>
                    </span>
                  </td>
                  <td className="py-1.5 px-2 font-mono text-[11px] text-[var(--fg)]">
                    {isDirectStreamCopy
                      ? 'Copy 1:1'
                      : isSurroundOutputActive
                        ? `AAC ${
                            (targetOriginalAudioStream?.channels ?? 6) >= 8 ? '448k' : '384k'
                          } (${targetOriginalAudioStream?.channels ?? 6} ch)`
                        : 'AAC 192k'}{' '}
                    •{' '}
                    {dubSourceMode === 'external' && dubAudioPath
                      ? firstDubAudioStream
                        ? `${firstDubAudioStream.codecName.toUpperCase()} (${formatMediaStreamProperties(firstDubAudioStream)})`
                        : dubAudioParts.name
                      : t('subtitles.dubbingMuxProjectClipsShort', { count: dubbedCount })}
                  </td>
                  <td className="py-1.5 px-2">
                    <input
                      type="text"
                      value={dubTrackLanguage}
                      onChange={(e) => setDubTrackLanguage(e.target.value)}
                      maxLength={8}
                      aria-label={t('subtitles.dubbingMuxColLang')}
                      className="form-input w-16 !py-0.5 !px-1.5 text-[11px] font-mono text-center"
                    />
                  </td>
                  <td className="py-1.5 px-2">
                    <input
                      type="text"
                      value={dubTrackTitle}
                      onChange={(e) => setDubTrackTitle(e.target.value)}
                      aria-label={t('subtitles.dubbingMuxColName')}
                      className="form-input w-full min-w-[120px] !py-0.5 !px-1.5 text-[11px]"
                    />
                  </td>
                  <td className="py-1.5 px-2 text-center">
                    <button
                      type="button"
                      onClick={() => setDefaultAudioTrack('dub')}
                      className={`px-2 py-0.5 rounded text-[10px] border cursor-pointer ${
                        defaultAudioTrack === 'dub'
                          ? 'bg-[var(--c-working)]/15 border-[var(--c-working)] text-[var(--c-working)] font-semibold'
                          : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)]'
                      }`}
                    >
                      {defaultAudioTrack === 'dub'
                        ? t('subtitles.dubbingMuxYes')
                        : t('subtitles.dubbingMuxNo')}
                    </button>
                  </td>
                  <td className="py-1.5 px-2.5 text-center text-[10.5px] text-[var(--accent)] font-medium">
                    {audioMixMode === 'replace'
                      ? t('subtitles.dubbingMuxRolePureDub')
                      : hasBackgroundTrack
                        ? t('subtitles.dubbingMuxRoleBackgroundTrack', {
                            defaultValue: 'Mixed w/ M&E',
                          })
                        : targetOriginalAudioStreamIndex !== null
                          ? t('subtitles.dubbingMuxRoleIntegrated', {
                              id: targetOriginalAudioStreamIndex,
                            })
                          : t('subtitles.dubbingMuxRolePureDub')}
                  </td>
                </tr>

                {/* Original Source Video Streams */}
                {orderedSourceStreams.map((stream) => {
                  const isKept = keptStreamIndices.includes(stream.streamIndex);
                  const isAudio = stream.codecType === 'audio';
                  const isSub = stream.codecType === 'subtitle';
                  const isMixTarget =
                    isAudio &&
                    audioMixMode !== 'replace' &&
                    targetOriginalAudioStreamIndex === stream.streamIndex;
                  const isDefaultAudio = isAudio && defaultAudioTrack === stream.streamIndex;
                  const isDefaultSub = isSub && defaultSubtitleStreamIndex === stream.streamIndex;

                  return (
                    <tr
                      key={stream.streamIndex}
                      className={!isKept ? 'opacity-50' : 'hover:bg-[var(--panel-hover)]/40'}
                    >
                      <td className="py-1.5 px-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={isKept}
                          disabled={isExporting}
                          onChange={() => toggleStreamKept(stream.streamIndex)}
                          className="accent-[var(--accent)] cursor-pointer"
                          aria-label={`#${stream.streamIndex}`}
                        />
                      </td>
                      <td className="py-1.5 px-2">{renderStreamTypeBadge(stream)}</td>
                      <td className="py-1.5 px-2 font-mono text-[11px] text-[var(--fg)]">
                        <span className="uppercase font-semibold">{stream.codecName}</span>
                        <span className="text-[var(--fg-dim)]">
                          {' '}
                          • #{stream.streamIndex} • {formatMediaStreamProperties(stream)}
                        </span>
                      </td>
                      <td className="py-1.5 px-2 font-mono text-[11px] text-[var(--fg-dim)]">
                        {stream.language || 'und'}
                      </td>
                      <td className="py-1.5 px-2 text-[11px] text-[var(--fg)] truncate max-w-[180px]">
                        {stream.title || '—'}
                      </td>
                      <td className="py-1.5 px-2 text-center">
                        {isAudio && (
                          <button
                            type="button"
                            disabled={!isKept || isExporting}
                            onClick={() => setDefaultAudioTrack(stream.streamIndex)}
                            className={`px-2 py-0.5 rounded text-[10px] border cursor-pointer disabled:opacity-35 ${
                              isDefaultAudio
                                ? 'bg-[var(--c-working)]/15 border-[var(--c-working)] text-[var(--c-working)] font-semibold'
                                : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)]'
                            }`}
                          >
                            {isDefaultAudio
                              ? t('subtitles.dubbingMuxYes')
                              : t('subtitles.dubbingMuxNo')}
                          </button>
                        )}
                        {isSub && (
                          <button
                            type="button"
                            disabled={!isKept || isExporting}
                            onClick={() =>
                              setDefaultSubtitleStreamIndex((prev) =>
                                prev === stream.streamIndex ? null : stream.streamIndex
                              )
                            }
                            className={`px-2 py-0.5 rounded text-[10px] border cursor-pointer disabled:opacity-35 ${
                              isDefaultSub
                                ? 'bg-[var(--c-working)]/15 border-[var(--c-working)] text-[var(--c-working)] font-semibold'
                                : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)]'
                            }`}
                          >
                            {isDefaultSub
                              ? t('subtitles.dubbingMuxYes')
                              : t('subtitles.dubbingMuxNo')}
                          </button>
                        )}
                        {!isAudio && !isSub && (
                          <span className="text-[10px] text-[var(--fg-dim)]">
                            {stream.isDefault ? t('subtitles.dubbingMuxYes') : '—'}
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 px-2.5 text-center">
                        {isAudio && (
                          <button
                            type="button"
                            disabled={audioMixMode === 'replace' || isExporting}
                            onClick={() => setTargetOriginalAudioStreamIndex(stream.streamIndex)}
                            className={`px-2 py-0.5 rounded text-[10px] border cursor-pointer disabled:opacity-35 ${
                              isMixTarget
                                ? 'bg-[var(--c-new)]/15 border-[var(--c-new)] text-[var(--c-new)] font-semibold'
                                : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)]'
                            }`}
                          >
                            {isMixTarget
                              ? t('subtitles.dubbingMuxTargetSelected')
                              : t('subtitles.dubbingMuxTargetSelect')}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Integration & Ducking Settings + Project Dubbing Render Options */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-[11.5px]">
          <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--fg-dim)]">
              <Sliders size={12} className="text-[var(--accent)]" />
              <span>{t('subtitles.dubbingMuxIntegrationTitle')}</span>
              <HelpTip text={t('subtitles.dubbingMixModeTooltip')} />
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'duck', label: t('subtitles.dubbingMixDuck') },
                  { id: 'mix', label: t('subtitles.dubbingMixOverlay') },
                  { id: 'replace', label: t('subtitles.dubbingMixReplace') },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  data-testid={`dubbing-mux-mix-${mode.id}`}
                  onClick={() => {
                    setAudioMixMode(mode.id);
                    persistExportPatch({ dub_export_audio_mix_mode: mode.id }, true);
                  }}
                  disabled={isExporting}
                  className={`px-2 py-1.5 rounded border text-[11px] text-center cursor-pointer transition-colors ${
                    audioMixMode === mode.id
                      ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)] font-semibold'
                      : 'bg-[var(--bg-card)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>

            {audioMixMode !== 'replace' && (audioStreams.length > 0 || backgroundAudioPath.trim().length > 0) && (
              <div className="space-y-2 pt-1">
                {!hasBackgroundTrack && audioStreams.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--fg)]">
                    {t('subtitles.dubbingMuxTargetTrackLabel')}
                  </span>
                  <select
                    value={targetOriginalAudioStreamIndex ?? ''}
                    onChange={(e) =>
                      setTargetOriginalAudioStreamIndex(
                        e.target.value === '' ? null : Number(e.target.value)
                      )
                    }
                    className="form-select text-[11px] bg-[var(--control-bg)] border border-[var(--border)] rounded px-2 py-1 max-w-[260px]"
                  >
                    {audioStreams.map((s) => (
                      <option key={s.streamIndex} value={s.streamIndex}>
                        #{s.streamIndex} [{s.language}] {s.title || s.codecName.toUpperCase()} (
                        {formatMediaStreamProperties(s)})
                      </option>
                    ))}
                  </select>
                </div>
                )}

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--fg)]">
                      {t('subtitles.dubbingOriginalVolumeLabel')}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--fg-dim)]">
                      {Math.round(originalAudioVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    step={5}
                    value={Math.round(originalAudioVolume * 100)}
                    onChange={(e) => {
                      const v = Number(e.target.value) / 100;
                      setOriginalAudioVolume(v);
                      persistExportPatch({ dub_export_original_volume: v });
                    }}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>

                {audioMixMode === 'duck' && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 text-[var(--fg)]">
                        <span>{t('subtitles.dubbingMuxDuckStrengthLabel')}</span>
                        <HelpTip text={t('subtitles.dubbingMuxDuckStrengthTooltip')} />
                      </span>
                      <span className="font-mono text-[11px] text-[var(--accent)] font-semibold">
                        -{duckAttenuationPercent}%
                      </span>
                    </div>
                    <input
                      type="range"
                      data-testid="dubbing-mux-duck-slider"
                      min={0}
                      max={100}
                      step={5}
                      value={duckAttenuationPercent}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setDuckAttenuationPercent(v);
                        persistExportPatch({ dub_export_duck_attenuation_pct: v });
                      }}
                      className="w-full accent-[var(--accent)]"
                    />
                  </div>
                )}

                {hasMultiChannelTargetAudio && (
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border)]">
                    <span className="inline-flex items-center gap-1 text-[var(--fg)]">
                      <span>{t('subtitles.dubbingMuxChannelLayoutLabel')}</span>
                      <HelpTip text={t('subtitles.dubbingMuxChannelLayoutTooltip')} />
                    </span>
                    <div className="inline-flex rounded border border-[var(--border)] overflow-hidden shrink-0">
                      <button
                        type="button"
                        data-testid="dubbing-mux-surround-preserve-btn"
                        onClick={() => {
                          setPreserveSurroundChannels(true);
                          persistExportPatch({ dub_export_preserve_surround: true }, true);
                        }}
                        disabled={isExporting}
                        className={`px-2 py-0.5 text-[10.5px] cursor-pointer ${
                          preserveSurroundChannels
                            ? 'bg-[var(--accent)]/20 text-[var(--accent)] font-semibold'
                            : 'bg-[var(--control-bg)] text-[var(--fg-dim)]'
                        }`}
                      >
                        {t('subtitles.dubbingMuxKeepSurroundBtn', {
                          channels: targetOriginalAudioStream?.channels ?? 6,
                        })}
                      </button>
                      <button
                        type="button"
                        data-testid="dubbing-mux-surround-stereo-btn"
                        onClick={() => {
                          setPreserveSurroundChannels(false);
                          persistExportPatch({ dub_export_preserve_surround: false }, true);
                        }}
                        disabled={isExporting}
                        className={`px-2 py-0.5 text-[10.5px] cursor-pointer ${
                          !preserveSurroundChannels
                            ? 'bg-[var(--accent)]/20 text-[var(--accent)] font-semibold'
                            : 'bg-[var(--control-bg)] text-[var(--fg-dim)]'
                        }`}
                      >
                        Stereo (2 ch)
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {audioMixMode !== 'replace' && audioStreams.length === 0 && backgroundAudioPath.trim().length === 0 && (
              <div className="text-[11px] text-[var(--fg-dim)]">
                {t('subtitles.dubbingMuxNoOriginalAudioNotice')}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--fg-dim)]">
              <Wand2 size={12} className="text-[var(--accent)]" />
              <span>
                {dubSourceMode === 'external'
                  ? t('subtitles.dubbingMuxExternalOptionsTitle')
                  : t('subtitles.dubbingMuxProjectOptionsTitle')}
              </span>
            </div>

            {dubSourceMode === 'external' ? (
              <div className="space-y-2">
                <p className="text-[11px] text-[var(--fg-dim)]">
                  {t('subtitles.dubbingMuxExternalSkipNotice')}
                </p>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--fg)]">
                    <input
                      type="checkbox"
                      checked={normalizeLoudness}
                      onChange={(e) => setNormalizeLoudness(e.target.checked)}
                      className="accent-[var(--accent)]"
                    />
                    <span>{t('subtitles.dubbingTargetLufsLabel')}</span>
                  </label>
                  <div
                    className={`inline-flex items-center gap-1 ${!normalizeLoudness ? 'opacity-45' : ''}`}
                  >
                    <input
                      type="number"
                      min={-30}
                      max={-8}
                      step={1}
                      disabled={!normalizeLoudness}
                      value={targetLufs}
                      onChange={(e) => setTargetLufs(Number(e.target.value) || -16)}
                      className="form-input w-14 text-center font-mono !py-0.5 !px-1 text-[11px]"
                    />
                    <span className="text-[10px] text-[var(--fg-dim)] font-mono">LUFS</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--fg)]">
                  <input
                    type="checkbox"
                    checked={smartPlacement}
                    onChange={(e) => {
                      const v = e.target.checked;
                      setSmartPlacement(v);
                      persistExportPatch({ dub_export_smart_placement: v }, true);
                    }}
                    className="accent-[var(--accent)]"
                  />
                  <span>{t('subtitles.dubbingSmartPlacement')}</span>
                </label>

                <div className="flex items-center justify-end gap-1">
                  <span className="text-[var(--fg-dim)]">{t('subtitles.dubbingMaxSpeedLabel')}</span>
                  <input
                    type="number"
                    min={1}
                    step={0.05}
                    disabled={unlimitedSpeedup}
                    value={maxSpeedup}
                    onChange={(e) => {
                      const raw = Number(e.target.value);
                      const v = Number.isFinite(raw) && raw >= 1 ? raw : 1;
                      setMaxSpeedup(v);
                      persistExportPatch({ dub_export_max_speedup: v });
                    }}
                    className="form-input w-14 text-center font-mono !py-0.5 !px-1 text-[11px] disabled:opacity-45"
                  />
                  <span className="text-[10px] text-[var(--fg-dim)] font-mono">×</span>
                  <button
                    type="button"
                    onClick={() => {
                      const nextUnlimited = !unlimitedSpeedup;
                      setUnlimitedSpeedup(nextUnlimited);
                      persistExportPatch(
                        { dub_export_max_speedup: nextUnlimited ? null : Math.max(1, maxSpeedup) },
                        true
                      );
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
                  {(unlimitedSpeedup || isSpeedupAboveRecommended(maxSpeedup)) && (
                    <span
                      data-testid="dubbing-max-speed-warning"
                      title={t('subtitles.dubbingMaxSpeedWarningTooltip', {
                        limit: DEFAULT_RECOMMENDED_MAX_SPEEDUP.toFixed(1),
                        defaultValue: 'Speedup above {{limit}}× can make dubbed speech sound unnatural',
                      })}
                      className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded text-[9.5px] font-medium border border-[var(--c-awaiting_permission)]/50 bg-[var(--c-awaiting_permission)]/10 text-[var(--c-awaiting_permission)]"
                    >
                      <AlertTriangle size={10} />
                      <span>&gt;{DEFAULT_RECOMMENDED_MAX_SPEEDUP.toFixed(1)}×</span>
                    </span>
                  )}
                </div>

                <label className="col-span-2 inline-flex items-center gap-1.5 cursor-pointer text-[var(--fg)]">
                  <input
                    type="checkbox"
                    checked={allowTailOverlap}
                    onChange={(e) => {
                      const v = e.target.checked;
                      setAllowTailOverlap(v);
                      persistExportPatch({ dub_export_allow_tail_overlap: v }, true);
                    }}
                    className="accent-[var(--accent)]"
                  />
                  <span>{t('subtitles.dubbingAllowTailOverlap')}</span>
                  <HelpTip text={t('subtitles.dubbingAllowTailOverlapTooltip')} />
                </label>

                <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--fg)]">
                  <input
                    type="checkbox"
                    checked={normalizeLoudness}
                    onChange={(e) => {
                      const v = e.target.checked;
                      setNormalizeLoudness(v);
                      persistExportPatch({ dub_export_normalize_loudness: v }, true);
                    }}
                    className="accent-[var(--accent)]"
                  />
                  <span>{t('subtitles.dubbingTargetLufsLabel')}</span>
                </label>

                <div
                  className={`flex items-center justify-end gap-1 ${!normalizeLoudness ? 'opacity-45' : ''}`}
                >
                  <input
                    type="number"
                    min={-30}
                    max={-8}
                    step={1}
                    disabled={!normalizeLoudness}
                    value={targetLufs}
                    onChange={(e) => {
                      const v = Number(e.target.value) || -16;
                      setTargetLufs(v);
                      persistExportPatch({ dub_export_target_lufs: v });
                    }}
                    className="form-input w-14 text-center font-mono !py-0.5 !px-1 text-[11px]"
                  />
                  <span className="text-[10px] text-[var(--fg-dim)] font-mono">LUFS</span>
                </div>

                <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--fg)]">
                  <input
                    type="checkbox"
                    checked={normalizePerClip}
                    onChange={(e) => {
                      const v = e.target.checked;
                      setNormalizePerClip(v);
                      persistExportPatch({ dub_export_normalize_per_clip: v }, true);
                    }}
                    className="accent-[var(--accent)]"
                  />
                  <span>{t('subtitles.dubbingNormalizePerClip')}</span>
                </label>

                <div className="flex items-center justify-end gap-1">
                  <span className="text-[var(--fg-dim)]">{t('subtitles.dubbingClipFadeLabel')}</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={clipFadeMs}
                    onChange={(e) => {
                      const v = Math.max(0, Number(e.target.value) || 0);
                      setClipFadeMs(v);
                      persistExportPatch({ dub_export_clip_fade_ms: v });
                    }}
                    className="form-input w-14 text-center font-mono !py-0.5 !px-1 text-[11px]"
                  />
                  <span className="text-[10px] text-[var(--fg-dim)] font-mono">ms</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Warnings */}
        {!hasKeptVideoStream && (
          <div className="px-3 py-2 rounded-md border border-[var(--c-errored)]/40 bg-[var(--c-errored)]/10 text-[11.5px] text-[var(--c-errored)] flex items-center gap-2">
            <AlertTriangle size={14} className="shrink-0" />
            <span>{t('subtitles.dubbingMuxNeedVideoStream')}</span>
          </div>
        )}

        {incompatibleMp4Subs.length > 0 && (
          <div className="px-3 py-2 rounded-md border border-[var(--c-processing)]/50 bg-[var(--c-processing)]/10 text-[11.5px] text-[var(--fg)] flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2">
              <AlertTriangle size={14} className="text-[var(--c-processing)] shrink-0" />
              <span>{t('subtitles.dubbingMuxMp4GraphicSubWarning')}</span>
            </span>
            <button
              type="button"
              onClick={() => handleContainerChange('mkv')}
              className="btn-secondary !py-0.5 !px-2 text-[11px]"
            >
              {t('subtitles.dubbingMuxSwitchToMkvBtn')}
            </button>
          </div>
        )}

        {/* Output Destination Bar */}
        <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] p-3 flex flex-wrap items-center gap-2 text-[11.5px]">
          <span className="text-[10.5px] font-semibold uppercase tracking-wide text-[var(--fg-dim)] shrink-0">
            {t('subtitles.dubbingMuxOutputLabel')}
          </span>
          <div className="inline-flex rounded border border-[var(--border)] overflow-hidden shrink-0">
            {(['mkv', 'mp4'] as const).map((ext) => (
              <button
                key={ext}
                type="button"
                onClick={() => handleContainerChange(ext)}
                className={`px-2 py-1 text-[11px] font-mono uppercase cursor-pointer ${
                  container === ext
                    ? 'bg-[var(--accent)] text-white font-semibold'
                    : 'bg-[var(--control-bg)] text-[var(--fg-dim)]'
                }`}
              >
                .{ext}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={outputPath}
            onChange={(e) => setOutputPath(e.target.value)}
            placeholder={t('subtitles.dubbingMuxOutputPlaceholder')}
            className="form-input flex-1 min-w-[220px] !py-1 !px-2 text-[11.5px] font-mono"
          />
          <button
            type="button"
            onClick={() => void handleBrowseOutput()}
            disabled={isExporting}
            className="btn-secondary !py-1 !px-2.5 text-[11px] inline-flex items-center gap-1 shrink-0"
          >
            <FolderOpen size={12} />
            <span>{t('subtitles.browse')}</span>
          </button>
        </div>
      </div>

      {/* Sub-view Sticky Footer */}
      <div className="px-4 py-2.5 border-t border-[var(--border)] bg-[var(--panel)] flex flex-wrap items-center justify-between gap-3 shrink-0 select-none">
        <div className="flex-1 min-w-[220px]">
          {isExporting && exportProgress ? (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[var(--fg-dim)]">
                <span>{exportPhaseText}</span>
                <span className="font-mono">{exportProgress.percent}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[var(--control-bg)] overflow-hidden">
                <div
                  className="h-full bg-[var(--accent)] transition-all duration-150"
                  style={{ width: `${Math.max(2, exportProgress.percent)}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-[var(--fg-dim)]">
              {isDirectStreamCopy ? (
                <span className="text-[var(--c-working)] font-medium">
                  {t('subtitles.dubbingMuxDirectCopyHint')}
                </span>
              ) : (
                t('subtitles.dubbingMuxVideoCopyHint')
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="dubbing-mux-reset-defaults-btn"
            onClick={handleResetExportDefaults}
            disabled={isExporting}
            title={t('subtitles.dubbingExportRestoreDefaultsTooltip')}
            className="btn-secondary !py-1.5 !px-2.5 text-xs inline-flex items-center gap-1 disabled:opacity-45"
          >
            <RotateCcw size={12} />
            <span>{t('subtitles.dubbingExportRestoreDefaultsBtn')}</span>
          </button>
          <button
            type="button"
            onClick={onBack}
            disabled={isExporting}
            className="btn-secondary !py-1.5 !px-3 text-xs disabled:opacity-45"
          >
            {t('subtitles.dubbingMuxCancelBtn')}
          </button>
          <button
            type="button"
            data-testid="dubbing-mux-start-export-btn"
            onClick={() => void handleConfirmExport()}
            disabled={!canExport}
            className="btn-primary !py-1.5 !px-4 text-xs inline-flex items-center gap-1.5 disabled:opacity-45"
          >
            {isExporting ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <FileVideo size={13} />
            )}
            <span>{t('subtitles.dubbingMuxStartBtn')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
