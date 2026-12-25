import type {
  ExportDubbedVideoRequest,
  MediaFileProbeResult,
  MediaStreamInfo,
  SubtitleEntry,
} from '../../types';

export const VIDEO_MUX_EXTENSIONS = ['mkv', 'mp4', 'webm', 'mov', 'avi', 'm4v', 'ts', 'flv'] as const;
export const AUDIO_DUB_EXTENSIONS = ['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'opus'] as const;

export type VideoMuxContainer = 'mkv' | 'mp4';

export type DroppedMediaKind = 'video' | 'audio' | 'unknown';

export function classifyDroppedMediaPath(filePath: string): DroppedMediaKind {
  const lower = filePath.trim().toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx === -1) return 'unknown';
  const ext = lower.slice(dotIdx + 1);
  if ((VIDEO_MUX_EXTENSIONS as readonly string[]).includes(ext)) return 'video';
  if ((AUDIO_DUB_EXTENSIONS as readonly string[]).includes(ext)) return 'audio';
  return 'unknown';
}

export function formatMediaBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatMediaDuration(seconds?: number | null): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '—';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatMediaStreamProperties(stream: MediaStreamInfo): string {
  if (stream.codecType === 'video') {
    if (stream.width && stream.height) {
      return `${stream.width}×${stream.height}`;
    }
    return 'Video';
  }
  if (stream.codecType === 'audio') {
    const parts: string[] = [];
    if (stream.sampleRate) parts.push(`${stream.sampleRate} Hz`);
    if (stream.channels) {
      parts.push(
        stream.channelLayout
          ? `${stream.channels} ch (${stream.channelLayout})`
          : `${stream.channels} ch`
      );
    }
    return parts.join(', ') || 'Audio';
  }
  if (stream.codecType === 'subtitle') {
    return stream.isForced ? 'Forced' : 'Subtitles';
  }
  return stream.codecType;
}

export function splitDirectoryAndName(filePath: string): { dir: string; name: string } {
  const normalized = filePath.trim();
  const lastSlash = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  if (lastSlash < 0) return { dir: '', name: normalized };
  return {
    dir: normalized.slice(0, lastSlash),
    name: normalized.slice(lastSlash + 1),
  };
}

export function buildSuggestedOutputPath(
  videoPath: string,
  container: VideoMuxContainer
): string {
  const trimmed = videoPath.trim();
  if (!trimmed) {
    return `dubbed_video.${container}`;
  }
  const { dir, name } = splitDirectoryAndName(trimmed);
  const dotIdx = name.lastIndexOf('.');
  const stem = dotIdx > 0 ? name.slice(0, dotIdx) : name;
  const cleanStem = stem.replace(/\.dubbed$/i, '');
  const sep = trimmed.includes('\\') && !trimmed.includes('/') ? '\\' : '/';
  const fileName = `${cleanStem}.dubbed.${container}`;
  return dir ? `${dir}${sep}${fileName}` : fileName;
}

export function swapOutputExtension(
  outputPath: string,
  container: VideoMuxContainer
): string {
  const trimmed = outputPath.trim();
  if (!trimmed) return `dubbed_video.${container}`;
  const dotIdx = trimmed.lastIndexOf('.');
  const lastSlash = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  if (dotIdx > lastSlash) {
    return `${trimmed.slice(0, dotIdx)}.${container}`;
  }
  return `${trimmed}.${container}`;
}

export function isGraphicSubtitleStream(codecName: string): boolean {
  const lower = codecName.toLowerCase();
  return (
    lower === 'hdmv_pgs_subtitle' ||
    lower === 'pgssub' ||
    lower === 'dvd_subtitle' ||
    lower === 'dvdsub' ||
    lower === 'dvb_subtitle' ||
    lower === 'xsub'
  );
}

export function mapTargetLangToIso639_2(lang?: string | null): string {
  const raw = (lang || '').trim().toLowerCase();
  if (!raw) return 'pol';
  if (raw.length === 3) return raw;
  const base = raw.split(/[-_]/)[0];
  const map: Record<string, string> = {
    pl: 'pol',
    en: 'eng',
    de: 'deu',
    fr: 'fra',
    es: 'spa',
    it: 'ita',
    pt: 'por',
    ru: 'rus',
    uk: 'ukr',
    ja: 'jpn',
    ko: 'kor',
    zh: 'zho',
    ar: 'ara',
    cs: 'ces',
    nl: 'nld',
    sv: 'swe',
    tr: 'tur',
  };
  return map[base] || base || 'und';
}

export function canStreamCopyExternalDubAudio(
  dubAudioPath: string,
  container: VideoMuxContainer
): boolean {
  const lower = dubAudioPath.trim().toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx === -1) return false;
  const ext = lower.slice(dotIdx + 1);
  if (container === 'mp4') {
    return ['aac', 'm4a', 'mp3', 'ac3', 'eac3'].includes(ext);
  }
  return ['mp3', 'aac', 'm4a', 'opus', 'ogg', 'vorbis', 'flac', 'ac3', 'eac3', 'dts'].includes(ext);
}

export function getIncompatibleMp4Streams(
  probe: MediaFileProbeResult | null,
  keptStreamIndices: number[],
  container: VideoMuxContainer
): MediaStreamInfo[] {
  if (container !== 'mp4' || !probe) return [];
  const keptSet = new Set(keptStreamIndices);
  return probe.streams.filter(
    (s) =>
      keptSet.has(s.streamIndex) &&
      s.codecType === 'subtitle' &&
      isGraphicSubtitleStream(s.codecName)
  );
}

export interface VideoMuxBuildParams {
  videoPath: string;
  outputPath: string;
  entries: SubtitleEntry[];
  dubSourceMode: 'project' | 'external';
  dubAudioPath: string;
  backgroundAudioPath?: string;
  audioMixMode: 'duck' | 'mix' | 'replace';
  originalAudioVolume: number;
  duckAttenuationPercent: number;
  targetOriginalAudioStreamIndex: number | null;
  keptStreamIndices: number[];
  dubTrackLanguage: string;
  dubTrackTitle: string;
  defaultAudioTrack: 'dub' | number | null;
  defaultSubtitleStreamIndex: number | null;
  preserveSurroundChannels?: boolean;
  smartPlacement: boolean;
  normalizeLoudness: boolean;
  targetLufs: number;
  normalizePerClip: boolean;
  clipFadeMs: number;
  maxSpeedup: number | null;
  allowTailOverlap?: boolean;
}

export function buildExportDubbedVideoRequest(
  params: VideoMuxBuildParams
): ExportDubbedVideoRequest {
  const isExternal = params.dubSourceMode === 'external' && params.dubAudioPath.trim().length > 0;
  return {
    videoPath: params.videoPath.trim(),
    outputPath: params.outputPath.trim(),
    entries: isExternal ? [] : params.entries,
    dubAudioPath: isExternal ? params.dubAudioPath.trim() : null,
    backgroundAudioPath: params.backgroundAudioPath?.trim() || null,
    audioMixMode: params.audioMixMode,
    originalAudioVolume: params.originalAudioVolume,
    duckAttenuationPercent: params.audioMixMode === 'duck' ? params.duckAttenuationPercent : null,
    targetOriginalAudioStreamIndex:
      params.audioMixMode === 'replace' ? null : params.targetOriginalAudioStreamIndex,
    keptStreamIndices: params.keptStreamIndices,
    dubTrackLanguage: params.dubTrackLanguage.trim() || null,
    dubTrackTitle: params.dubTrackTitle.trim() || null,
    dubTrackDefault: params.defaultAudioTrack === 'dub',
    defaultAudioStreamIndex:
      typeof params.defaultAudioTrack === 'number' ? params.defaultAudioTrack : null,
    defaultSubtitleStreamIndex: params.defaultSubtitleStreamIndex,
    preserveSurroundChannels: Boolean(params.preserveSurroundChannels),
    smartPlacement: params.smartPlacement,
    normalizeLoudness: params.normalizeLoudness,
    targetLufs: params.targetLufs,
    normalizePerClip: params.normalizePerClip,
    clipFadeMs: params.clipFadeMs,
    maxSpeedup: params.maxSpeedup,
    allowTailOverlap: Boolean(params.allowTailOverlap),
  };
}
