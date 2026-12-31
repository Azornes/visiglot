import type {
  AppSettings,
  AudiobookAudioTake,
  AudiobookChapter,
  AudiobookCharacterEntry,
  AudiobookProject,
  AudiobookSegment,
  DubbingTtsOptions,
  PronunciationRule,
  TtsSpeakerSettings,
  VoiceProfile,
} from '../types/index.ts';

export type AudiobookSegmentFilter =
  | 'all'
  | 'missing'
  | 'completed'
  | 'failed'
  | 'warning'
  | 'flagged';

export interface AudiobookStats {
  chapterCount: number;
  includedChapterCount: number;
  segmentCount: number;
  includedSegmentCount: number;
  completedCount: number;
  failedCount: number;
  warningCount: number;
  missingCount: number;
  totalChars: number;
  completedDurationSec: number;
  estimatedTotalDurationSec: number;
  completionPct: number;
}

export interface AudiobookQueueTarget {
  chapterId: string;
  segmentId: string;
}

export interface ResolvedAudiobookVoice {
  backend: string;
  model: string;
  voice: string;
  referenceAudioPath?: string | null;
  referenceText?: string | null;
  stylePrompt?: string | null;
  accent?: string | null;
  profileName?: string | null;
}

export const AUDIOBOOK_EXPORT_FORMATS = ['m4b', 'mp3', 'opus', 'flac', 'wav', 'mp4', 'epub', 'audacity'] as const;
export const AUDIOBOOK_SOURCE_EXTENSIONS = [
  'txt',
  'md',
  'markdown',
  'epub',
  'docx',
  'fb2',
  'mobi',
  'prc',
  'html',
  'htm',
  'rtf',
  'srt',
  'vtt',
  'pdf',
] as const;
export const AUDIOBOOK_COVER_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp'] as const;

const AVG_CHARS_PER_SECOND = 14.5;

export function estimateSpeechDurationSeconds(text: string): number {
  const len = text.trim().length;
  if (len === 0) return 0;
  return len / AVG_CHARS_PER_SECOND;
}

export function formatAudiobookDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const totalSec = Math.round(seconds);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const ss = String(s).padStart(2, '0');
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${ss}`;
  }
  return `${m}:${ss}`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function isSegmentReady(segment: Pick<AudiobookSegment, 'status' | 'audioFile'>): boolean {
  return segment.status === 'completed' && Boolean(segment.audioFile?.trim());
}

export function computeAudiobookStats(project: AudiobookProject | null): AudiobookStats {
  if (!project) {
    return {
      chapterCount: 0,
      includedChapterCount: 0,
      segmentCount: 0,
      includedSegmentCount: 0,
      completedCount: 0,
      failedCount: 0,
      warningCount: 0,
      missingCount: 0,
      totalChars: 0,
      completedDurationSec: 0,
      estimatedTotalDurationSec: 0,
      completionPct: 0,
    };
  }

  let includedChapterCount = 0;
  let segmentCount = 0;
  let includedSegmentCount = 0;
  let completedCount = 0;
  let failedCount = 0;
  let warningCount = 0;
  let missingCount = 0;
  let totalChars = 0;
  let completedDurationSec = 0;
  let estimatedTotalDurationSec = 0;

  for (const ch of project.chapters) {
    if (ch.included) includedChapterCount += 1;
    let chapterHasContent = false;
    for (const seg of ch.segments) {
      segmentCount += 1;
      const effectiveText = (seg.spokenTextOverride?.trim() || seg.text).trim();
      const chars = effectiveText.length;
      if (ch.included) {
        includedSegmentCount += 1;
        chapterHasContent = true;
        totalChars += chars;
        const dur =
          isSegmentReady(seg) && typeof seg.audioDuration === 'number' && seg.audioDuration > 0
            ? seg.audioDuration
            : estimateSpeechDurationSeconds(effectiveText);
        estimatedTotalDurationSec += dur + (seg.pauseAfterMs || 0) / 1000;
      }

      if (isSegmentReady(seg)) {
        completedCount += 1;
        if (ch.included) {
          completedDurationSec += (seg.audioDuration || 0) + (seg.pauseAfterMs || 0) / 1000;
        }
        if (seg.audioQuality === 'warning' || seg.audioQuality === 'critical') {
          warningCount += 1;
        }
      } else if (seg.status === 'failed' || Boolean(seg.error?.trim())) {
        failedCount += 1;
        missingCount += 1;
      } else {
        missingCount += 1;
      }
    }
    if (ch.included && chapterHasContent) {
      const chPauseSec = (ch.pauseAfterMs || 0) / 1000;
      estimatedTotalDurationSec += chPauseSec;
      if (ch.segments.some(isSegmentReady)) {
        completedDurationSec += chPauseSec;
      }
    }
  }

  return {
    chapterCount: project.chapters.length,
    includedChapterCount,
    segmentCount,
    includedSegmentCount,
    completedCount,
    failedCount,
    warningCount,
    missingCount,
    totalChars,
    completedDurationSec,
    estimatedTotalDurationSec,
    completionPct: segmentCount > 0 ? Math.round((completedCount / segmentCount) * 100) : 0,
  };
}

export function filterAudiobookSegments(
  segments: readonly AudiobookSegment[],
  filter: AudiobookSegmentFilter,
  query: string
): AudiobookSegment[] {
  const q = query.trim().toLowerCase();
  return segments.filter((seg) => {
    const ready = isSegmentReady(seg);
    if (filter === 'missing' && ready) return false;
    if (filter === 'completed' && !ready) return false;
    if (filter === 'failed' && seg.status !== 'failed' && !seg.error?.trim()) return false;
    if (
      filter === 'warning' &&
      seg.audioQuality !== 'warning' &&
      seg.audioQuality !== 'critical'
    ) {
      return false;
    }
    if (filter === 'flagged' && !isSegmentFlaggedForQa(seg)) {
      return false;
    }
    if (!q) return true;
    return (
      seg.text.toLowerCase().includes(q) ||
      (seg.spokenTextOverride?.toLowerCase().includes(q) ?? false) ||
      (seg.speaker?.toLowerCase().includes(q) ?? false)
    );
  });
}

export function countAudiobookSegmentsByFilter(
  segments: readonly AudiobookSegment[]
): Record<AudiobookSegmentFilter, number> {
  const counts: Record<AudiobookSegmentFilter, number> = {
    all: segments.length,
    missing: 0,
    completed: 0,
    failed: 0,
    warning: 0,
    flagged: 0,
  };
  for (const seg of segments) {
    if (isSegmentReady(seg)) {
      counts.completed += 1;
    } else {
      counts.missing += 1;
    }
    if (seg.status === 'failed' || Boolean(seg.error?.trim())) {
      counts.failed += 1;
    }
    if (seg.audioQuality === 'warning' || seg.audioQuality === 'critical') {
      counts.warning += 1;
    }
    if (isSegmentFlaggedForQa(seg)) {
      counts.flagged += 1;
    }
  }
  return counts;
}

/**
 * Formats book duration cleanly so partial progress reads `0:05 / ~13:36:05`
 * instead of replacing total estimated duration with `~0:05`.
 */
export function formatAudiobookProgressDuration(
  stats: Pick<
    AudiobookStats,
    'completedCount' | 'missingCount' | 'completedDurationSec' | 'estimatedTotalDurationSec'
  >
): string {
  const doneStr = formatAudiobookDuration(stats.completedDurationSec);
  const estStr = formatAudiobookDuration(stats.estimatedTotalDurationSec);
  if (stats.completedCount <= 0) {
    return `~${estStr}`;
  }
  if (stats.missingCount <= 0) {
    return doneStr;
  }
  return `${doneStr} / ~${estStr}`;
}

/**
 * Derives a compact human-readable model label for the Audiobooks engine pill.
 */
export function formatTtsModelLabel(provider: string, model?: string | null): string {
  const prov = (provider || '').trim() || 'web_speech';
  const rawModel = (model || '').trim();
  const baseName = rawModel ? rawModel.split(/[\\/]/).pop() || rawModel : '';
  const cleaned = baseName.replace(/\.gguf$/i, '');

  if (prov.toLowerCase() === 'audiocpp') {
    return cleaned || 'drama-3';
  }
  if (prov.toLowerCase().includes('gemini') && cleaned) {
    return cleaned.replace(/-preview/i, '');
  }
  if (cleaned && cleaned.toLowerCase() !== prov.toLowerCase()) {
    return cleaned;
  }
  return prov;
}

/**
 * Formats bare numeric chapter titles (e.g. `"1"`) consistently across sidebar and header.
 */
export function formatAudiobookChapterTitle(title: string, chapterLabel: string): string {
  const trimmed = (title || '').trim();
  if (/^\d+$/.test(trimmed)) {
    return `${chapterLabel} ${trimmed}`;
  }
  return title;
}

export function reindexSegments(segments: AudiobookSegment[]): AudiobookSegment[] {
  return segments.map((seg, index) => ({ ...seg, index }));
}

export function makeAudiobookId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createEmptySegment(
  pauseAfterMs: number,
  text = '',
  index = 0
): AudiobookSegment {
  return {
    id: makeAudiobookId('seg'),
    index,
    text,
    spokenTextOverride: null,
    speaker: null,
    voiceProfileId: null,
    voiceName: null,
    referenceAudioPath: null,
    referenceText: null,
    stylePrompt: null,
    pauseAfterMs,
    audioFile: null,
    audioDuration: null,
    audioQuality: null,
    audioQualityIssues: [],
    audioPeakDb: null,
    audioMeanDb: null,
    audioSilenceRatio: null,
    audioLufs: null,
    audioTruePeakDb: null,
    status: 'pending',
    error: null,
    generationFingerprint: null,
    takes: [],
  };
}

export function splitSegmentAtPosition(
  segments: readonly AudiobookSegment[],
  segmentId: string,
  splitIndex?: number
): AudiobookSegment[] {
  const idx = segments.findIndex((s) => s.id === segmentId);
  if (idx < 0) return [...segments];
  const target = segments[idx];
  const raw = target.text;
  if (raw.trim().length < 2) return [...segments];

  let pos =
    typeof splitIndex === 'number' && splitIndex > 0 && splitIndex < raw.length
      ? splitIndex
      : -1;

  if (pos < 0) {
    const mid = Math.floor(raw.length / 2);
    const windowStart = Math.max(1, Math.floor(raw.length * 0.25));
    const windowEnd = Math.min(raw.length - 1, Math.floor(raw.length * 0.75));
    let best = -1;
    let bestDist = Infinity;
    for (let i = windowStart; i <= windowEnd; i++) {
      if (/[.!?…]/.test(raw[i]) && (i + 1 >= raw.length || /\s/.test(raw[i + 1]))) {
        const dist = Math.abs(i - mid);
        if (dist < bestDist) {
          bestDist = dist;
          best = i + 1;
        }
      }
    }
    if (best < 0) {
      for (let i = windowStart; i <= windowEnd; i++) {
        if (/\s/.test(raw[i])) {
          const dist = Math.abs(i - mid);
          if (dist < bestDist) {
            bestDist = dist;
            best = i;
          }
        }
      }
    }
    pos = best > 0 ? best : mid;
  }

  const firstText = raw.slice(0, pos).trim();
  const secondText = raw.slice(pos).trim();
  if (!firstText || !secondText) return [...segments];

  const first: AudiobookSegment = {
    ...target,
    text: firstText,
    spokenTextOverride: null,
    audioFile: null,
    audioDuration: null,
    audioQuality: null,
    audioQualityIssues: [],
    audioLufs: null,
    audioPeakDb: null,
    audioMeanDb: null,
    audioSilenceRatio: null,
    audioTruePeakDb: null,
    status: 'pending',
    error: null,
    generationFingerprint: null,
  };
  const second = createEmptySegment(target.pauseAfterMs, secondText, idx + 1);
  second.speaker = target.speaker ?? null;
  second.voiceProfileId = target.voiceProfileId ?? null;
  second.voiceName = target.voiceName ?? null;
  second.stylePrompt = target.stylePrompt ?? null;

  const next = [...segments];
  next.splice(idx, 1, first, second);
  return reindexSegments(next);
}

export function mergeSegmentWithNext(
  segments: readonly AudiobookSegment[],
  segmentId: string
): AudiobookSegment[] {
  const idx = segments.findIndex((s) => s.id === segmentId);
  if (idx < 0 || idx + 1 >= segments.length) return [...segments];
  const current = segments[idx];
  const following = segments[idx + 1];
  const mergedText = `${current.text.trim()} ${following.text.trim()}`.trim();
  const mergedSpoken =
    current.spokenTextOverride?.trim() || following.spokenTextOverride?.trim()
      ? `${(current.spokenTextOverride || current.text).trim()} ${(following.spokenTextOverride || following.text).trim()}`.trim()
      : null;

  const updated: AudiobookSegment = {
    ...current,
    text: mergedText,
    spokenTextOverride: mergedSpoken,
    pauseAfterMs: following.pauseAfterMs,
    audioFile: null,
    audioDuration: null,
    audioQuality: null,
    audioQualityIssues: [],
    audioLufs: null,
    audioPeakDb: null,
    audioMeanDb: null,
    audioSilenceRatio: null,
    audioTruePeakDb: null,
    status: 'pending',
    error: null,
    generationFingerprint: null,
  };

  const next = [...segments];
  next.splice(idx, 2, updated);
  return reindexSegments(next);
}

export function moveArrayItem<T>(items: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function resolveAudiobookVoice(
  project: AudiobookProject,
  chapter: AudiobookChapter,
  segment: AudiobookSegment,
  settings: AppSettings
): ResolvedAudiobookVoice {
  const profiles: VoiceProfile[] = settings.tts.voice_profiles ?? [];
  const profileId =
    segment.voiceProfileId || chapter.voiceProfileId || project.defaultVoiceProfileId || null;
  const profile = profileId ? profiles.find((p) => p.id === profileId) : undefined;

  const backend = (profile?.provider || settings.tts.active_provider || 'audiocpp').trim();
  const model = (
    profile?.model ||
    (backend.includes('gemini')
      ? settings.tts.gemini_model || 'gemini-2.5-flash-preview-tts'
      : settings.tts.model || backend)
  ).trim();
  const voice = (
    segment.voiceName ||
    profile?.voice_name ||
    (backend.includes('gemini') ? settings.tts.gemini_voice : settings.tts.voice) ||
    settings.tts.voice ||
    'Kore'
  ).trim();

  return {
    backend,
    model,
    voice,
    referenceAudioPath:
      segment.referenceAudioPath ||
      profile?.reference_audio_path ||
      settings.tts.reference_audio_path ||
      null,
    referenceText:
      segment.referenceText || profile?.reference_text || settings.tts.reference_text || null,
    stylePrompt:
      segment.stylePrompt || profile?.style_prompt || settings.tts.style_prompt || null,
    accent: profile?.accent || settings.tts.accent || null,
    profileName: profile?.name || null,
  };
}

export function buildAudiobookTtsOptions(
  resolved: ResolvedAudiobookVoice,
  settings: AppSettings,
  language: string,
  forceRegenerate: boolean
): DubbingTtsOptions {
  const tts = settings.tts;
  const extraRefs = (tts.fish_extra_references ?? [])
    .filter((r) => r.audio_path.trim().length > 0)
    .map((r) => ({ audioPath: r.audio_path.trim(), promptText: r.prompt_text.trim() }));
  return {
    backend: resolved.backend,
    targetLanguage: language,
    useTranslatedText: false,
    forceRegenerate,
    seed: tts.seed ?? null,
    temperature: tts.temperature ?? null,
    topP: tts.top_p ?? null,
    topK: tts.top_k ?? null,
    numSteps: tts.dots_num_steps ?? null,
    guidanceScale: tts.dots_guidance_scale ?? null,
    speakerScale: tts.dots_speaker_scale ?? null,
    cfgValue: tts.voxcpm_cfg_value ?? null,
    inferenceTimesteps: tts.voxcpm_inference_timesteps ?? null,
    referenceAudioPath: resolved.referenceAudioPath ?? null,
    promptText: resolved.referenceText ?? null,
    stylePrompt: resolved.stylePrompt ?? null,
    useGpu: tts.use_gpu ?? true,
    gpuDevice: tts.gpu_device ?? null,
    cpuExpertLayers: tts.cpu_expert_layers ?? null,
    audiocppBackend: tts.audiocpp_backend || null,
    maxNewTokens: tts.fish_max_new_tokens ?? null,
    chunkLength: tts.fish_chunk_length ?? null,
    repetitionPenalty: tts.fish_repetition_penalty ?? null,
    denoise: tts.voxcpm_denoise ?? false,
    retryBadcase: tts.voxcpm_retry_badcase ?? true,
    normalizeText: tts.dots_normalize_text ?? true,
    odeMethod: tts.dots_ode_method || null,
    templateName: tts.dots_template_name || null,
    referenceId: tts.fish_reference_id || null,
    latency: tts.fish_latency || null,
    useMemoryCache: tts.fish_use_memory_cache ?? false,
    useLocal: tts.fish_use_local ?? true,
    preferAudiocpp: tts.prefer_audiocpp ?? true,
    torchCompile: tts.use_torch_compile ?? false,
    languageCode: tts.gemini_language_code || null,
    extraReferences: extraRefs.length > 0 ? extraRefs : null,
  };
}

export function buildAudiobookSpeakerSettings(
  resolved: ResolvedAudiobookVoice,
  settings: AppSettings
): TtsSpeakerSettings {
  return {
    directorNote: resolved.stylePrompt || undefined,
    style: settings.tts.style?.trim() || undefined,
    pace: settings.tts.pace?.trim() || undefined,
    accent: resolved.accent?.trim() || undefined,
  };
}

export type AudiobookValidationErrorCode =
  | 'empty_targets'
  | 'web_speech_unsupported'
  | 'missing_gemini_key';

export interface AudiobookValidationIssue {
  code: AudiobookValidationErrorCode;
  backend?: string;
}

export function getAudiobookValidationIssues(
  targets: readonly AudiobookQueueTarget[],
  settings: AppSettings,
  resolvedVoices?: readonly ResolvedAudiobookVoice[]
): AudiobookValidationIssue[] {
  const issues: AudiobookValidationIssue[] = [];
  if (targets.length === 0) {
    issues.push({ code: 'empty_targets' });
    return issues;
  }

  const backends =
    resolvedVoices && resolvedVoices.length > 0
      ? Array.from(
          new Set(resolvedVoices.map((v) => (v.backend || '').trim().toLowerCase()))
        )
      : [(settings.tts.active_provider || '').trim().toLowerCase()];

  for (const provider of backends) {
    if (!provider || provider === 'web_speech') {
      if (!issues.some((i) => i.code === 'web_speech_unsupported')) {
        issues.push({ code: 'web_speech_unsupported', backend: provider || 'web_speech' });
      }
      continue;
    }
    if (provider.includes('gemini')) {
      const rawUrl = (
        settings.tts.gemini_api_url || 'https://generativelanguage.googleapis.com'
      ).trim();
      const hasKey = Boolean(
        (settings.tts.gemini_api_key || '').trim() || (settings.llm?.api_key || '').trim()
      );
      let isGoogleApiHost = false;
      try {
        const { hostname } = new URL(rawUrl.includes('://') ? rawUrl : `https://${rawUrl}`);
        const host = hostname.toLowerCase();
        isGoogleApiHost = host === 'googleapis.com' || host.endsWith('.googleapis.com');
      } catch {
        isGoogleApiHost = false;
      }
      if (
        isGoogleApiHost &&
        !hasKey &&
        !issues.some((i) => i.code === 'missing_gemini_key')
      ) {
        issues.push({ code: 'missing_gemini_key', backend: provider });
      }
    }
  }
  return issues;
}

export function validateAudiobookGeneration(
  targets: readonly AudiobookQueueTarget[],
  settings: AppSettings,
  resolvedVoices?: readonly ResolvedAudiobookVoice[]
): string[] {
  return getAudiobookValidationIssues(targets, settings, resolvedVoices).map((issue) => {
    switch (issue.code) {
      case 'empty_targets':
        return 'No segments match the selected generation scope.';
      case 'web_speech_unsupported':
        return 'Web Speech API cannot generate exportable audiobook files. Switch to a file-producing TTS engine in Settings -> TTS.';
      case 'missing_gemini_key':
        return 'Gemini TTS API key is missing. Configure it in Settings -> TTS.';
    }
  });
}

export function splitChapterAtSegment(
  chapters: readonly AudiobookChapter[],
  chapterId: string,
  segmentId: string,
  newChapterTitle: string
): { chapters: AudiobookChapter[]; newChapterId: string | null } {
  const chIdx = chapters.findIndex((c) => c.id === chapterId);
  if (chIdx < 0) return { chapters: [...chapters], newChapterId: null };
  const chapter = chapters[chIdx];
  const segIdx = chapter.segments.findIndex((s) => s.id === segmentId);
  if (segIdx <= 0) return { chapters: [...chapters], newChapterId: null };

  const head = reindexSegments(chapter.segments.slice(0, segIdx));
  const tail = reindexSegments(chapter.segments.slice(segIdx));
  const newChapterId = makeAudiobookId('ch');
  const nextChapter: AudiobookChapter = {
    id: newChapterId,
    title: newChapterTitle.trim() || `${chapter.title} (2)`,
    included: chapter.included,
    pauseAfterMs: chapter.pauseAfterMs,
    voiceProfileId: chapter.voiceProfileId ?? null,
    segments: tail,
  };

  const next = [...chapters];
  next.splice(chIdx, 1, { ...chapter, segments: head }, nextChapter);
  return { chapters: next, newChapterId };
}

export function isRateLimitError(message: string): boolean {
  return /\b429\b|rate.?limit|too many requests|quota/i.test(message);
}

export function computeRetryDelayMs(attempt: number, errorMessage: string): number {
  const retryAfterMatch = /retry[-_\s]?after[:\s]+(\d+)/i.exec(errorMessage);
  if (retryAfterMatch) {
    const seconds = Number(retryAfterMatch[1]);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(60_000, seconds * 1000);
    }
  }
  const base = isRateLimitError(errorMessage) ? 3000 : 900;
  const exp = Math.min(30_000, base * Math.pow(2, Math.max(0, attempt - 1)));
  return Math.round(exp);
}

export function suggestAudiobookExportFilename(
  title: string,
  format: string
): string {
  const withoutControls = Array.from(title || 'audiobook')
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && !'<>:"/\\|?*'.includes(ch);
    })
    .join('');
  const clean = withoutControls
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 80);
  const normalizedFormat = format.toLowerCase();
  const ext = normalizedFormat === 'audacity' ? 'zip' : normalizedFormat;
  return `${clean || 'audiobook'}.${ext}`;
}

export interface DetectedSpeakerSummary {
  speaker: string;
  count: number;
}

const DIALOGUE_PREFIX_RE = /^(?:\[([A-Za-z0-9 _.-]{1,32})\]|([A-ZŁŚŻŹĆŃÓĘĄ][A-Za-zŁŚŻŹĆŃÓĘĄłśżźćńóęą0-9 _-]{1,28}))\s*:\s+(.+)$/;

export function parseDialogueSpeakerPrefix(text: string): { speaker: string; body: string } | null {
  const firstLine = text.trim();
  const match = DIALOGUE_PREFIX_RE.exec(firstLine);
  if (!match) return null;
  const speaker = (match[1] || match[2] || '').trim();
  const body = (match[3] || '').trim();
  if (!speaker || !body) return null;
  // Avoid matching timestamps or URL schemes like "http:"
  if (/^(https?|ftp|chapter|rozdzia[łl])$/i.test(speaker)) return null;
  return { speaker, body };
}

export function detectDialogueSpeakers(
  chapters: readonly AudiobookChapter[]
): DetectedSpeakerSummary[] {
  const counts = new Map<string, number>();
  for (const ch of chapters) {
    for (const seg of ch.segments) {
      const explicit = seg.speaker?.trim();
      const detected = explicit || parseDialogueSpeakerPrefix(seg.text)?.speaker || '';
      if (!detected) continue;
      counts.set(detected, (counts.get(detected) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([speaker, count]) => ({ speaker, count }))
    .sort((a, b) => b.count - a.count || a.speaker.localeCompare(b.speaker));
}

export function applyDetectedSpeakersAndVoices(
  chapters: readonly AudiobookChapter[],
  speakerToProfileId: Readonly<Record<string, string | null>>
): { chapters: AudiobookChapter[]; updatedCount: number } {
  let updatedCount = 0;
  const nextChapters = chapters.map((ch) => ({
    ...ch,
    segments: ch.segments.map((seg) => {
      const explicit = seg.speaker?.trim();
      const parsed = !explicit ? parseDialogueSpeakerPrefix(seg.text) : null;
      const speaker = explicit || parsed?.speaker || '';
      if (!speaker) return seg;
      const profileId = speakerToProfileId[speaker];
      if (profileId === undefined) {
        if (!explicit && parsed) {
          updatedCount += 1;
          return { ...seg, speaker: parsed.speaker };
        }
        return seg;
      }
      const changed = seg.speaker !== speaker || (seg.voiceProfileId ?? null) !== (profileId || null);
      if (changed) updatedCount += 1;
      return {
        ...seg,
        speaker,
        voiceProfileId: profileId || null,
      };
    }),
  }));
  return { chapters: nextChapters, updatedCount };
}

function formatSubtitleClock(ms: number, separator: ',' | '.'): string {
  const safe = Math.max(0, Math.round(ms));
  const millis = safe % 1000;
  const totalSec = Math.floor(safe / 1000);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${separator}${String(millis).padStart(3, '0')}`;
}

function buildAudiobookTimedCues(
  project: AudiobookProject
): Array<{ startMs: number; endMs: number; text: string }> {
  const cues: Array<{ startMs: number; endMs: number; text: string }> = [];
  let cursorMs = 0;
  const included = project.chapters.filter((ch) => ch.included);
  for (let chIdx = 0; chIdx < included.length; chIdx++) {
    const ch = included[chIdx];
    for (let i = 0; i < ch.segments.length; i++) {
      const seg = ch.segments[i];
      const text = (seg.text || '').trim();
      if (!text) continue;
      const durSec =
        isSegmentReady(seg) && typeof seg.audioDuration === 'number' && seg.audioDuration > 0
          ? seg.audioDuration
          : estimateSpeechDurationSeconds(seg.spokenTextOverride?.trim() || text);
      const durMs = Math.max(400, Math.round(durSec * 1000));
      cues.push({
        startMs: cursorMs,
        endMs: cursorMs + durMs,
        text: seg.speaker?.trim() ? `${seg.speaker.trim()}: ${text}` : text,
      });
      const isLastInChapter = i + 1 === ch.segments.length;
      const isLastChapter = chIdx + 1 === included.length;
      cursorMs += durMs + (isLastInChapter ? (isLastChapter ? 0 : ch.pauseAfterMs) : seg.pauseAfterMs);
    }
  }
  return cues;
}

export function buildAudiobookSrt(project: AudiobookProject): string {
  return buildAudiobookTimedCues(project)
    .map(
      (cue, idx) =>
        `${idx + 1}\n${formatSubtitleClock(cue.startMs, ',')} --> ${formatSubtitleClock(cue.endMs, ',')}\n${cue.text}`
    )
    .join('\n\n')
    .concat('\n');
}

export function buildAudiobookVtt(project: AudiobookProject): string {
  const body = buildAudiobookTimedCues(project)
    .map(
      (cue) =>
        `${formatSubtitleClock(cue.startMs, '.')} --> ${formatSubtitleClock(cue.endMs, '.')}\n${cue.text}`
    )
    .join('\n\n');
  return `WEBVTT\n\n${body}\n`;
}

export const AUDIOBOOK_ASR_MIN_SIMILARITY = 0.78;
export const AUDIOBOOK_MAX_ASR_SEED_ATTEMPTS = 3;
export const AUDIOBOOK_MIN_ACOUSTIC_SCORE = 3.2;
export const AUDIOBOOK_MAX_CLIPPING_RATIO = 0.005;

export function resolveAudiobookAsrBackend(
  activeSpeechProvider: string | null | undefined
): 'whisper' | 'qwen3-asr' | 'crisperwhisper' | 'moss-transcribe-diarize' {
  if (
    activeSpeechProvider === 'qwen3-asr' ||
    activeSpeechProvider === 'crisperwhisper' ||
    activeSpeechProvider === 'moss-transcribe-diarize'
  ) {
    return activeSpeechProvider;
  }
  return 'whisper';
}

export function computeNextRetrySeed(
  baseSeed: number | null | undefined,
  seedAttemptIndex: number
): number {
  const normalizedBase =
    typeof baseSeed === 'number' && Number.isFinite(baseSeed) && baseSeed >= 0
      ? Math.floor(baseSeed)
      : 1001;
  return normalizedBase + seedAttemptIndex * 137;
}

export function isSegmentFlaggedForQa(
  seg: Pick<
    AudiobookSegment,
    | 'status'
    | 'error'
    | 'audioQuality'
    | 'audioAcousticScore'
    | 'asrVerificationScore'
    | 'speakerSimilarity'
  >,
  speakerSimilarityThreshold = 0.55
): boolean {
  if (seg.status === 'failed' || Boolean(seg.error?.trim())) return true;
  if (seg.audioQuality === 'warning' || seg.audioQuality === 'critical') return true;
  if (
    typeof seg.audioAcousticScore === 'number' &&
    Number.isFinite(seg.audioAcousticScore) &&
    seg.audioAcousticScore < AUDIOBOOK_MIN_ACOUSTIC_SCORE
  ) {
    return true;
  }
  if (
    typeof seg.asrVerificationScore === 'number' &&
    Number.isFinite(seg.asrVerificationScore) &&
    seg.asrVerificationScore < AUDIOBOOK_ASR_MIN_SIMILARITY
  ) {
    return true;
  }
  if (
    typeof seg.speakerSimilarity === 'number' &&
    Number.isFinite(seg.speakerSimilarity) &&
    seg.speakerSimilarity < speakerSimilarityThreshold
  ) {
    return true;
  }
  return false;
}

export interface AudiobookQaSummary {
  scoredCount: number;
  avgAsrPct: number | null;
  lowAsrCount: number;
  qualityWarningCount: number;
  failedCount: number;
  flaggedTargets: AudiobookQueueTarget[];
}

export function computeAudiobookQaSummary(project: AudiobookProject | null): AudiobookQaSummary {
  if (!project) {
    return {
      scoredCount: 0,
      avgAsrPct: null,
      lowAsrCount: 0,
      qualityWarningCount: 0,
      failedCount: 0,
      flaggedTargets: [],
    };
  }
  let scoredCount = 0;
  let scoreSum = 0;
  let lowAsrCount = 0;
  let qualityWarningCount = 0;
  let failedCount = 0;
  const flaggedTargets: AudiobookQueueTarget[] = [];

  for (const ch of project.chapters) {
    for (const seg of ch.segments) {
      if (typeof seg.asrVerificationScore === 'number' && Number.isFinite(seg.asrVerificationScore)) {
        scoredCount += 1;
        scoreSum += seg.asrVerificationScore;
        if (seg.asrVerificationScore < AUDIOBOOK_ASR_MIN_SIMILARITY) {
          lowAsrCount += 1;
        }
      }
      if (seg.audioQuality === 'warning' || seg.audioQuality === 'critical') {
        qualityWarningCount += 1;
      }
      if (seg.status === 'failed' || Boolean(seg.error?.trim())) {
        failedCount += 1;
      }
      if (ch.included && isSegmentFlaggedForQa(seg) && seg.text.trim().length > 0) {
        flaggedTargets.push({ chapterId: ch.id, segmentId: seg.id });
      }
    }
  }

  return {
    scoredCount,
    avgAsrPct: scoredCount > 0 ? Math.round((scoreSum / scoredCount) * 100) : null,
    lowAsrCount,
    qualityWarningCount,
    failedCount,
    flaggedTargets,
  };
}

export function shouldRetryAudiobookAsr(
  similarity: number | null | undefined,
  seedAttemptIndex: number,
  autoRepairEnabled: boolean,
  maxAttempts = AUDIOBOOK_MAX_ASR_SEED_ATTEMPTS,
  minSimilarity = AUDIOBOOK_ASR_MIN_SIMILARITY
): boolean {
  if (!autoRepairEnabled) return false;
  if (seedAttemptIndex + 1 >= maxAttempts) return false;
  if (typeof similarity !== 'number' || !Number.isFinite(similarity)) return false;
  return similarity < minSimilarity;
}

/**
 * Returns true when deterministic DSP acoustic metrics (clipping, critical quality,
 * or low 1..5 acoustic proxy score) warrant retrying synthesis with a different seed.
 */
export function shouldRetryAudiobookAcoustic(
  seg: Pick<
    AudiobookSegment,
    'audioQuality' | 'audioAcousticScore' | 'audioClippingRatio'
  >,
  seedAttemptIndex: number,
  autoRepairEnabled: boolean,
  maxAttempts = AUDIOBOOK_MAX_ASR_SEED_ATTEMPTS,
  minAcousticScore = AUDIOBOOK_MIN_ACOUSTIC_SCORE,
  maxClippingRatio = AUDIOBOOK_MAX_CLIPPING_RATIO
): boolean {
  if (!autoRepairEnabled) return false;
  if (seedAttemptIndex + 1 >= maxAttempts) return false;
  if (seg.audioQuality === 'critical') return true;
  if (
    typeof seg.audioClippingRatio === 'number' &&
    Number.isFinite(seg.audioClippingRatio) &&
    seg.audioClippingRatio >= maxClippingRatio
  ) {
    return true;
  }
  if (
    typeof seg.audioAcousticScore === 'number' &&
    Number.isFinite(seg.audioAcousticScore) &&
    seg.audioAcousticScore < minAcousticScore
  ) {
    return true;
  }
  return false;
}

/**
 * Scores a generated take in [0, 1] combining ASR accuracy, speaker timbre similarity,
 * and normalized deterministic DSP acoustic quality, penalizing clipping or critical flaws.
 */
export function computeAudiobookTakeScore(
  seg: Pick<
    AudiobookSegment,
    | 'asrVerificationScore'
    | 'speakerSimilarity'
    | 'audioAcousticScore'
    | 'audioQuality'
    | 'audioClippingRatio'
  >
): number | null {
  let weightedSum = 0;
  let totalWeight = 0;

  if (
    typeof seg.asrVerificationScore === 'number' &&
    Number.isFinite(seg.asrVerificationScore)
  ) {
    weightedSum += Math.max(0, Math.min(1, seg.asrVerificationScore)) * 0.45;
    totalWeight += 0.45;
  }
  if (typeof seg.speakerSimilarity === 'number' && Number.isFinite(seg.speakerSimilarity)) {
    weightedSum += Math.max(0, Math.min(1, seg.speakerSimilarity)) * 0.3;
    totalWeight += 0.3;
  }
  if (
    typeof seg.audioAcousticScore === 'number' &&
    Number.isFinite(seg.audioAcousticScore)
  ) {
    const normalized = Math.max(0, Math.min(1, (seg.audioAcousticScore - 1) / 4));
    weightedSum += normalized * 0.25;
    totalWeight += 0.25;
  }

  if (totalWeight <= 0) return null;
  let score = weightedSum / totalWeight;
  if (seg.audioQuality === 'critical') score -= 0.2;
  if (
    typeof seg.audioClippingRatio === 'number' &&
    Number.isFinite(seg.audioClippingRatio) &&
    seg.audioClippingRatio >= AUDIOBOOK_MAX_CLIPPING_RATIO
  ) {
    score -= 0.15;
  }
  return Math.max(0, Math.min(1, score));
}

/**
 * Merges candidate takes from multi-seed QA retries into the winning segment while
 * deduplicating by audioFile and keeping the winning take first for A/B comparison.
 */
export function mergeAudiobookTakes(
  winner: AudiobookSegment,
  extraTakes: readonly AudiobookAudioTake[],
  maxTakes = 10
): AudiobookAudioTake[] {
  const seen = new Set<string>();
  const merged: AudiobookAudioTake[] = [];
  const all = [...winner.takes, ...extraTakes];

  if (winner.audioFile) {
    const active = all.find((t) => t.audioFile === winner.audioFile);
    if (active) {
      merged.push(active);
      seen.add(active.audioFile);
    }
  }
  for (const take of all) {
    if (!take?.audioFile || seen.has(take.audioFile)) continue;
    merged.push(take);
    seen.add(take.audioFile);
    if (merged.length >= maxTakes) break;
  }
  return merged.slice(0, maxTakes);
}

function escapeRegExpLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function applyPronunciationRules(
  text: string,
  rules: readonly PronunciationRule[] | undefined | null
): string {
  if (!text || !rules || rules.length === 0) return text;
  let out = text;
  for (const rule of rules) {
    if (rule.enabled === false) continue;
    const term = rule.term.trim();
    if (!term) continue;
    const flags = rule.case_sensitive ? 'g' : 'gi';
    try {
      const re = new RegExp(rule.is_regex ? term : escapeRegExpLiteral(term), flags);
      out = out.replace(re, () => rule.spoken);
    } catch {
      // Skip invalid user regex without breaking preview/synthesis.
    }
  }
  return out;
}

/** Parses 1-based segment ranges such as "3-5, 9, 12-15" into sorted unique 0-based indices. */
export function parseSegmentRangeSpec(spec: string, totalCount: number): number[] {
  if (!spec.trim() || totalCount <= 0) return [];
  const selected = new Set<number>();
  for (const token of spec.split(/[,;\s]+/)) {
    const part = token.trim();
    if (!part) continue;
    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(part);
    if (rangeMatch) {
      const a = Number(rangeMatch[1]);
      const b = Number(rangeMatch[2]);
      const start = Math.max(1, Math.min(a, b));
      const end = Math.min(totalCount, Math.max(a, b));
      for (let i = start; i <= end; i++) selected.add(i - 1);
      continue;
    }
    if (/^\d+$/.test(part)) {
      const n = Number(part);
      if (n >= 1 && n <= totalCount) selected.add(n - 1);
    }
  }
  return Array.from(selected).sort((a, b) => a - b);
}

export function replaceTextAcrossChapters(
  chapters: readonly AudiobookChapter[],
  params: {
    find: string;
    replace: string;
    caseSensitive?: boolean;
    wholeWord?: boolean;
  }
): { chapters: AudiobookChapter[]; replacedSegments: number; totalMatches: number } {
  const needle = params.find;
  if (!needle) {
    return { chapters: [...chapters], replacedSegments: 0, totalMatches: 0 };
  }
  const escaped = escapeRegExpLiteral(needle);
  const pattern = params.wholeWord ? `\\b${escaped}\\b` : escaped;
  const re = new RegExp(pattern, params.caseSensitive ? 'g' : 'gi');
  let replacedSegments = 0;
  let totalMatches = 0;

  const nextChapters = chapters.map((ch) => ({
    ...ch,
    segments: ch.segments.map((seg) => {
      let segMatches = 0;
      const updatedText = seg.text.replace(re, () => {
        segMatches += 1;
        return params.replace;
      });
      if (segMatches === 0 || updatedText === seg.text) {
        return seg;
      }
      replacedSegments += 1;
      totalMatches += segMatches;
      return {
        ...seg,
        text: updatedText,
        ...(seg.status === 'completed' ? { status: 'pending', error: null } : {}),
      };
    }),
  }));
  return { chapters: nextChapters, replacedSegments, totalMatches };
}

export function applyCharacterRosterAcrossChapters(
  chapters: readonly AudiobookChapter[],
  roster: readonly AudiobookCharacterEntry[]
): { chapters: AudiobookChapter[]; updatedCount: number } {
  if (roster.length === 0) {
    return { chapters: [...chapters], updatedCount: 0 };
  }
  const lookup = new Map<string, AudiobookCharacterEntry>();
  for (const entry of roster) {
    const cleanName = entry.name.trim().toLowerCase();
    if (cleanName) lookup.set(cleanName, entry);
    for (const alias of entry.aliases ?? []) {
      const cleanAlias = alias.trim().toLowerCase();
      if (cleanAlias && !lookup.has(cleanAlias)) lookup.set(cleanAlias, entry);
    }
  }
  let updatedCount = 0;
  const nextChapters = chapters.map((ch) => ({
    ...ch,
    segments: ch.segments.map((seg) => {
      const explicit = seg.speaker?.trim();
      const detected = explicit || parseDialogueSpeakerPrefix(seg.text)?.speaker || '';
      if (!detected) return seg;
      const entry = lookup.get(detected.toLowerCase());
      if (!entry) return seg;
      const nextVoiceId = entry.voiceProfileId ?? seg.voiceProfileId ?? null;
      const nextStyle = seg.stylePrompt || entry.defaultStylePrompt || null;
      const changed =
        seg.speaker !== entry.name ||
        (seg.voiceProfileId ?? null) !== nextVoiceId ||
        (seg.stylePrompt ?? null) !== nextStyle;
      if (!changed) return seg;
      updatedCount += 1;
      return {
        ...seg,
        speaker: entry.name,
        voiceProfileId: nextVoiceId,
        stylePrompt: nextStyle,
      };
    }),
  }));
  return { chapters: nextChapters, updatedCount };
}

/**
 * Groups generation targets by resolved `(backend, model)` while preserving first-seen engine
 * order and relative segment order within each engine bucket. Minimizes VRAM model swaps when
 * different characters use different local engines (e.g. VoxCPM2 vs ZONOS3-Mini).
 */
export function groupAudiobookTargetsByEngine(
  targets: readonly AudiobookQueueTarget[],
  project: AudiobookProject,
  settings: AppSettings
): AudiobookQueueTarget[] {
  if (targets.length <= 1) return [...targets];
  const buckets = new Map<string, AudiobookQueueTarget[]>();
  const chapterById = new Map(project.chapters.map((c) => [c.id, c]));
  for (const target of targets) {
    const ch = chapterById.get(target.chapterId);
    const seg = ch?.segments.find((s) => s.id === target.segmentId);
    if (!ch || !seg) {
      const fallback = buckets.get('__default__') ?? [];
      fallback.push(target);
      buckets.set('__default__', fallback);
      continue;
    }
    const resolved = resolveAudiobookVoice(project, ch, seg, settings);
    const key = `${resolved.backend.trim().toLowerCase()}::${resolved.model.trim().toLowerCase()}`;
    const list = buckets.get(key) ?? [];
    list.push(target);
    buckets.set(key, list);
  }
  if (buckets.size <= 1) return [...targets];
  const ordered: AudiobookQueueTarget[] = [];
  for (const group of buckets.values()) {
    ordered.push(...group);
  }
  return ordered;
}
