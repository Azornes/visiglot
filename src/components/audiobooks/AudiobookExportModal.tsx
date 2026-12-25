import React, { useMemo, useState } from 'react';
import { AlertTriangle, Download, Loader2, Music, Plus, Sparkles, Square, Trash2 } from 'lucide-react';
import { downloadTextFile, Modal, ProgressBar, Switch } from '../../shared-ui';
import { useTranslation } from '../../i18n';
import type { ActiveTtsLicenseInfo } from '../../utils/modelCenter';
import { resolveActiveTtsLicenseInfo } from '../../utils/modelCenter';
import type {
  AudiobookExportFormat,
  AudiobookExportPrefs,
  AudiobookExportProgressEvent,
  AudiobookMasteringPreset,
  AudiobookProject,
  AudiobookSfxCue,
} from '../../types';
import {
  AUDIOBOOK_EXPORT_FORMATS,
  buildAudiobookSrt,
  buildAudiobookVtt,
  formatAudiobookDuration,
  suggestAudiobookExportFilename,
  type AudiobookStats,
} from '../../services/audiobookHelpers';

export interface AudiobookExportModalProps {
  isOpen: boolean;
  project: AudiobookProject;
  stats: AudiobookStats;
  isExporting: boolean;
  progress: AudiobookExportProgressEvent | null;
  commercialSafeMode?: boolean;
  ttsLicenseInfo?: ActiveTtsLicenseInfo | null;
  onClose: () => void;
  onStartExport: (options: AudiobookExportPrefs) => void;
  onSavePrefs?: (prefs: AudiobookExportPrefs) => void;
  onCancelExport: () => void;
  onPickMusic?: () => Promise<string | null>;
  onGenerateAudioAsset?: (params: {
    kind: 'sfx' | 'music';
    prompt: string;
    durationSeconds: number;
  }) => Promise<{ path: string; durationSeconds: number } | null>;
}

const BITRATE_OPTIONS = [48, 64, 96, 128, 192, 256];
const SAMPLE_RATE_OPTIONS = [24000, 32000, 44100, 48000];

function estimateOutputSizeLabel(
  format: AudiobookExportFormat,
  durationSec: number,
  bitrateKbps: number,
  sampleRate: number,
  mono: boolean,
  speakerCount = 1
): string {
  if (durationSec <= 0) return '—';
  let bytes = 0;
  if (format === 'wav') {
    bytes = durationSec * sampleRate * (mono ? 1 : 2) * 2;
  } else if (format === 'audacity') {
    bytes = durationSec * sampleRate * (mono ? 1 : 2) * 2 * Math.max(1, speakerCount);
  } else if (format === 'flac') {
    bytes = durationSec * sampleRate * (mono ? 1 : 2) * 2 * 0.55;
  } else {
    const audioBps = (bitrateKbps * 1000) / 8;
    const videoBps = format === 'mp4' ? 45_000 : 0;
    bytes = durationSec * (audioBps + videoBps);
  }
  const mb = bytes / (1024 * 1024);
  return mb < 1 ? `~${Math.max(1, Math.round(bytes / 1024))} KB` : `~${mb.toFixed(1)} MB`;
}

export const AudiobookExportModal: React.FC<AudiobookExportModalProps> = ({
  isOpen,
  project,
  stats,
  isExporting,
  progress,
  commercialSafeMode = false,
  ttsLicenseInfo,
  onClose,
  onStartExport,
  onSavePrefs,
  onCancelExport,
  onPickMusic,
  onGenerateAudioAsset,
}) => {
  const { t } = useTranslation();
  const saved = project.exportPrefs;

  const [format, setFormat] = useState<AudiobookExportFormat>(saved?.format ?? 'm4b');
  const [bitrateKbps, setBitrateKbps] = useState(saved?.bitrateKbps ?? 64);
  const [sampleRate, setSampleRate] = useState(saved?.sampleRate ?? 24000);
  const [mono, setMono] = useState(saved?.mono ?? true);
  const [normalizeLoudness, setNormalizeLoudness] = useState(saved?.normalizeLoudness ?? true);
  const [targetLufs, setTargetLufs] = useState(saved?.targetLufs ?? -16);
  const [includeChapters, setIncludeChapters] = useState(saved?.includeChapters ?? true);
  const [includeCover, setIncludeCover] = useState(saved?.includeCover ?? true);
  const [includeAiDisclosure, setIncludeAiDisclosure] = useState(
    saved?.includeAiDisclosure ?? false
  );
  const [masteringPreset, setMasteringPreset] = useState<AudiobookMasteringPreset>(
    saved?.masteringPreset ?? 'none'
  );
  const [musicPath, setMusicPath] = useState<string | null>(saved?.backgroundMusicPath ?? null);
  const [musicVolume, setMusicVolume] = useState(saved?.musicVolume ?? 0.18);
  const [musicDuckPct, setMusicDuckPct] = useState(saved?.musicDuckPct ?? 60);
  const [sfxCues, setSfxCues] = useState<AudiobookSfxCue[]>(saved?.sfxCues ?? []);

  const [genKind, setGenKind] = useState<'sfx' | 'music'>('sfx');
  const [genPrompt, setGenPrompt] = useState('');
  const [genDuration, setGenDuration] = useState(4);
  const [isGeneratingAsset, setIsGeneratingAsset] = useState(false);

  const nonCommercialTakeCount = useMemo(() => {
    let count = 0;
    for (const ch of project.chapters) {
      if (!ch.included) continue;
      for (const seg of ch.segments) {
        const lastTake = seg.takes[seg.takes.length - 1];
        if (!lastTake) continue;
        const lic = resolveActiveTtsLicenseInfo(lastTake.backend, lastTake.model);
        if (lic?.tier === 'non-commercial') count += 1;
      }
    }
    return count;
  }, [project.chapters]);

  const applyProductionPreset = (
    preset: 'acx' | 'youtube' | 'podcast' | 'archive'
  ) => {
    if (preset === 'acx') {
      setFormat('m4b');
      setBitrateKbps(64);
      setSampleRate(44100);
      setMono(true);
      setNormalizeLoudness(true);
      setTargetLufs(-18);
      setMasteringPreset('voice-warm');
    } else if (preset === 'youtube') {
      setFormat('mp4');
      setBitrateKbps(128);
      setSampleRate(48000);
      setMono(false);
      setNormalizeLoudness(true);
      setTargetLufs(-14);
      setMasteringPreset('broadcast');
    } else if (preset === 'podcast') {
      setFormat('mp3');
      setBitrateKbps(128);
      setSampleRate(44100);
      setMono(true);
      setNormalizeLoudness(true);
      setTargetLufs(-16);
      setMasteringPreset('voice-clean');
    } else {
      setFormat('wav');
      setSampleRate(48000);
      setMono(false);
      setNormalizeLoudness(false);
      setMasteringPreset('none');
    }
  };

  const supportsLossyBitrate =
    format === 'm4b' ||
    format === 'mp3' ||
    format === 'opus' ||
    format === 'mp4' ||
    format === 'epub';
  const supportsCover =
    format === 'm4b' ||
    format === 'mp3' ||
    format === 'flac' ||
    format === 'mp4' ||
    format === 'epub';

  const allSegments = useMemo(() => {
    const out: Array<{ id: string; label: string }> = [];
    for (const ch of project.chapters) {
      if (!ch.included) continue;
      for (const seg of ch.segments) {
        const snippet = seg.text.trim().slice(0, 32);
        out.push({
          id: seg.id,
          label: `${ch.title} #${seg.index + 1}${snippet ? ` — ${snippet}` : ''}`,
        });
      }
    }
    return out;
  }, [project.chapters]);

  const speakerCount = useMemo(() => {
    const speakers = new Set<string>();
    for (const ch of project.chapters) {
      if (!ch.included) continue;
      for (const seg of ch.segments) {
        const label = (seg.speaker || seg.voiceName || 'Narrator').trim();
        if (label) speakers.add(label);
      }
    }
    return Math.max(1, speakers.size);
  }, [project.chapters]);

  const estimatedSize = useMemo(
    () =>
      estimateOutputSizeLabel(
        format,
        stats.completedDurationSec,
        bitrateKbps,
        sampleRate,
        mono,
        speakerCount
      ),
    [bitrateKbps, format, mono, sampleRate, speakerCount, stats.completedDurationSec]
  );

  const currentPrefs: AudiobookExportPrefs = {
    format,
    bitrateKbps,
    sampleRate,
    mono,
    normalizeLoudness,
    targetLufs,
    includeChapters,
    includeCover: includeCover && Boolean(project.metadata.coverPath),
    backgroundMusicPath: musicPath,
    musicVolume,
    musicDuckPct,
    sfxCues,
    includeAiDisclosure,
    masteringPreset,
  };

  const handleFormatChange = (next: AudiobookExportFormat) => {
    setFormat(next);
    if (next === 'opus') {
      setSampleRate(48000);
      setBitrateKbps(48);
    } else if (next === 'mp4') {
      setSampleRate(48000);
      setBitrateKbps(96);
    } else if (next === 'm4b') {
      setSampleRate(24000);
      setBitrateKbps(64);
    } else if (next === 'mp3' || next === 'epub') {
      setSampleRate(24000);
      setBitrateKbps(next === 'epub' ? 64 : 128);
    } else if (next === 'audacity') {
      setSampleRate(48000);
    }
  };

  const handleGenerateAsset = async () => {
    if (!onGenerateAudioAsset || !genPrompt.trim()) return;
    setIsGeneratingAsset(true);
    try {
      const created = await onGenerateAudioAsset({
        kind: genKind,
        prompt: genPrompt.trim(),
        durationSeconds: genDuration,
      });
      if (!created) return;
      if (genKind === 'music') {
        setMusicPath(created.path);
      } else {
        setSfxCues((prev) => [
          ...prev,
          {
            path: created.path,
            segmentId: allSegments[0]?.id ?? null,
            startMs: 0,
            volume: 0.6,
          },
        ]);
      }
      setGenPrompt('');
    } finally {
      setIsGeneratingAsset(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={isExporting ? () => {} : onClose}
      title={t('audiobooks.exportModalTitle', { defaultValue: 'Export Audiobook' })}
      icon={<Download size={16} className="text-[var(--c-working)]" />}
      maxWidth="max-w-xl"
    >
      <div className="flex flex-col gap-3 max-h-[75vh] overflow-y-auto pe-1">
        <div className="rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/60 p-2.5 text-[11.5px] text-[var(--fg)] flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[var(--fg-heading)] truncate">
              {project.metadata.title || t('audiobooks.untitled', { defaultValue: 'Untitled Audiobook' })}
            </span>
            <span
              data-testid="audiobook-export-estimated-size"
              className="text-[11px] font-medium text-[var(--accent)] tabular-nums shrink-0"
            >
              {t('audiobooks.estimatedSize', {
                size: estimatedSize,
                defaultValue: 'Est. {{size}}',
              })}
            </span>
          </div>
          <div className="text-[var(--fg-dim)]">
            {t('audiobooks.exportSummary', {
              chapters: stats.includedChapterCount,
              ready: stats.completedCount,
              total: stats.includedSegmentCount,
              duration: formatAudiobookDuration(stats.completedDurationSec),
              defaultValue:
                '{{chapters}} chapters · {{ready}}/{{total}} ready segments · {{duration}} audio',
            })}
          </div>
          {stats.missingCount > 0 && (
            <div className="flex items-center gap-1.5 text-[var(--c-new)] text-[11px] pt-0.5">
              <AlertTriangle size={12} />
              <span>
                {t('audiobooks.exportMissingWarning', {
                  count: stats.missingCount,
                  defaultValue:
                    '{{count}} segments are not generated yet and will be skipped.',
                })}
              </span>
            </div>
          )}
          {ttsLicenseInfo &&
            (ttsLicenseInfo.tier === 'non-commercial' || ttsLicenseInfo.tier === 'conditional') && (
              <div
                data-testid="audiobook-export-license-warning"
                className={`flex items-center gap-1.5 text-[11px] pt-0.5 ${
                  ttsLicenseInfo.tier === 'non-commercial'
                    ? 'text-[var(--c-errored)]'
                    : 'text-[var(--c-new)]'
                }`}
              >
                <AlertTriangle size={12} />
                <span>
                  {t('audiobooks.licenseWarningTooltip', {
                    model: ttsLicenseInfo.modelValue,
                    license: ttsLicenseInfo.license,
                    defaultValue: 'Model {{model}} uses license: {{license}}',
                  })}
                </span>
              </div>
            )}
          {commercialSafeMode && nonCommercialTakeCount > 0 && (
            <div
              data-testid="audiobook-export-commercial-guard"
              className="flex items-center gap-1.5 text-[11px] pt-0.5 text-[var(--c-errored)] font-medium"
            >
              <AlertTriangle size={12} />
              <span>
                {t('audiobooks.exportCommercialSafeWarning', {
                  count: nonCommercialTakeCount,
                  defaultValue:
                    'Commercial-Safe Mode warning: {{count}} included segment(s) were generated with a non-commercial model.',
                })}
              </span>
            </div>
          )}
        </div>

        {/* One-click Production Presets (Workflows -> Forms) */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-[var(--fg-dim)] me-1">
            {t('audiobooks.exportPresetsLabel', { defaultValue: 'Workflow preset:' })}
          </span>
          {(
            [
              ['acx', 'ACX / Audible (-18 LUFS)'],
              ['youtube', 'YouTube MP4 (-14 LUFS)'],
              ['podcast', 'Podcast MP3 (-16 LUFS)'],
              ['archive', 'Archive WAV'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              disabled={isExporting}
              onClick={() => applyProductionPreset(id)}
              className="h-6 px-2 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[10.5px] text-[var(--fg)] cursor-pointer disabled:opacity-45"
            >
              {label}
            </button>
          ))}
        </div>

        {/* Format pills */}
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-medium text-[var(--fg-dim)]">
            {t('audiobooks.exportFormat', { defaultValue: 'Format' })}
          </span>
          <div className="grid grid-cols-4 gap-1.5">
            {AUDIOBOOK_EXPORT_FORMATS.map((fmt) => (
              <button
                key={fmt}
                type="button"
                data-testid={`audiobook-export-format-${fmt}`}
                disabled={isExporting}
                onClick={() => handleFormatChange(fmt)}
                className={`h-8 rounded-lg border text-[11.5px] font-semibold uppercase transition-colors cursor-pointer ${
                  format === fmt
                    ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg)] hover:bg-[var(--panel-hover)]'
                }`}
              >
                {fmt}
              </button>
            ))}
          </div>
          {format === 'audacity' && (
            <p className="text-[11px] text-[var(--fg-dim)]">
              {t('audiobooks.audacityExportNote', {
                defaultValue:
                  'Exports a ZIP bundle with time-aligned PCM16 WAV stems per speaker, project.lof manifest, and chapter/segment TSV label tracks.',
              })}
            </p>
          )}
        </div>

        {/* Bitrate & sample rate */}
        <div className="grid grid-cols-2 gap-2.5">
          <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
            <span>{t('audiobooks.bitrate', { defaultValue: 'Bitrate' })}</span>
            <select
              value={bitrateKbps}
              disabled={!supportsLossyBitrate || isExporting}
              onChange={(e) => setBitrateKbps(Number(e.target.value))}
              className="h-8 px-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[12px] disabled:opacity-45"
            >
              {BITRATE_OPTIONS.map((b) => (
                <option key={b} value={b}>
                  {b} kbps
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
            <span>{t('audiobooks.sampleRate', { defaultValue: 'Sample rate' })}</span>
            <select
              value={sampleRate}
              disabled={isExporting}
              onChange={(e) => setSampleRate(Number(e.target.value))}
              className="h-8 px-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[12px] disabled:opacity-45"
            >
              {SAMPLE_RATE_OPTIONS.map((sr) => (
                <option key={sr} value={sr}>
                  {(sr / 1000).toFixed(1)} kHz
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Toggles */}
        <div className="flex flex-col gap-2 text-[12px] text-[var(--fg)]">
          <label className="flex items-center justify-between">
            <span>{t('audiobooks.monoOutput', { defaultValue: 'Mono voice track (smaller files)' })}</span>
            <Switch checked={mono} onChange={setMono} />
          </label>
          <label className="flex items-center justify-between">
            <span>{t('audiobooks.includeChapters', { defaultValue: 'Embed chapter markers & metadata' })}</span>
            <Switch checked={includeChapters} onChange={setIncludeChapters} />
          </label>
          <label
            data-testid="audiobook-export-ai-disclosure-toggle"
            className="flex items-center justify-between"
          >
            <span>
              {t('audiobooks.includeAiDisclosure', {
                defaultValue: 'Embed AI-generated audio disclosure tag (ai_generated=true)',
              })}
            </span>
            <Switch checked={includeAiDisclosure} onChange={setIncludeAiDisclosure} />
          </label>
          {supportsCover && (
            <label
              data-testid="audiobook-export-cover-toggle"
              className="flex items-center justify-between"
            >
              <span>
                {format === 'mp4'
                  ? t('audiobooks.useCoverAsVideoBg', {
                      defaultValue: 'Use cover artwork as blurred Video Book background',
                    })
                  : t('audiobooks.includeCover', { defaultValue: 'Embed cover artwork' })}
              </span>
              <Switch
                checked={includeCover && Boolean(project.metadata.coverPath)}
                onChange={setIncludeCover}
              />
            </label>
          )}
          <label className="flex items-center justify-between">
            <span>{t('audiobooks.normalizeLoudness', { defaultValue: 'Normalize loudness (EBU R128)' })}</span>
            <Switch checked={normalizeLoudness} onChange={setNormalizeLoudness} />
          </label>
          {normalizeLoudness && (
            <label className="flex items-center gap-3 text-[11px] text-[var(--fg-dim)]">
              <span className="shrink-0">
                {t('audiobooks.targetLufs', { defaultValue: 'Target LUFS' })}
              </span>
              <input
                type="range"
                min={-24}
                max={-10}
                step={0.5}
                value={targetLufs}
                disabled={isExporting}
                onChange={(e) => setTargetLufs(Number(e.target.value))}
                className="flex-1 accent-[var(--accent)]"
              />
              <span className="tabular-nums text-[var(--fg)] w-14 text-end">
                {targetLufs.toFixed(1)} dB
              </span>
            </label>
          )}
          {format !== 'audacity' && (
            <label className="flex items-center justify-between gap-3 text-[11.5px]">
              <span className="text-[var(--fg)]">
                {t('audiobooks.masteringPresetLabel', {
                  defaultValue: 'Voice mastering preset (FFmpeg)',
                })}
              </span>
              <select
                data-testid="audiobook-export-mastering-select"
                value={masteringPreset}
                disabled={isExporting}
                onChange={(e) => setMasteringPreset(e.target.value as AudiobookMasteringPreset)}
                className="h-7 px-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[11.5px]"
              >
                <option value="none">
                  {t('audiobooks.masteringNone', { defaultValue: 'None' })}
                </option>
                <option value="voice-clean">
                  {t('audiobooks.masteringClean', { defaultValue: 'Clean Voice (HPF + De-esser)' })}
                </option>
                <option value="voice-warm">
                  {t('audiobooks.masteringWarm', { defaultValue: 'Warm Voice (EQ + Soft Comp)' })}
                </option>
                <option value="broadcast">
                  {t('audiobooks.masteringBroadcast', { defaultValue: 'Broadcast (Comp + Limiter)' })}
                </option>
              </select>
            </label>
          )}

          {/* Background Music */}
          {onPickMusic && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/50 p-2.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--fg)] flex items-center gap-1.5 min-w-0">
                  <Music size={12} className="text-[var(--accent)] shrink-0" />
                  <span className="truncate">
                    {musicPath
                      ? musicPath.split(/[\\/]/).pop()
                      : t('audiobooks.backgroundMusicLabel', {
                          defaultValue: 'Background music / ambience (optional)',
                        })}
                  </span>
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => {
                      void onPickMusic().then((picked) => {
                        if (picked) setMusicPath(picked);
                      });
                    }}
                    className="h-6 px-2 rounded border border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[10.5px] cursor-pointer"
                  >
                    {t('audiobooks.chooseAudio', { defaultValue: 'Choose...' })}
                  </button>
                  {musicPath && (
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => setMusicPath(null)}
                      className="h-6 w-6 rounded border border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--c-errored)] flex items-center justify-center cursor-pointer"
                      title={t('audiobooks.removeMusic', { defaultValue: 'Remove music track' })}
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
              </div>
              {musicPath && (
                <div className="flex flex-col gap-1.5 text-[10.5px] text-[var(--fg-dim)]">
                  <label className="flex items-center gap-2">
                    <span className="w-20 shrink-0">{t('audiobooks.musicVolume', { defaultValue: 'Volume' })}</span>
                    <input
                      type="range"
                      min={0.02}
                      max={0.8}
                      step={0.02}
                      value={musicVolume}
                      onChange={(e) => setMusicVolume(Number(e.target.value))}
                      className="flex-1 accent-[var(--accent)]"
                    />
                    <span className="w-10 text-end tabular-nums text-[var(--fg)]">
                      {Math.round(musicVolume * 100)}%
                    </span>
                  </label>
                  <label className="flex items-center gap-2">
                    <span className="w-20 shrink-0">{t('audiobooks.musicDucking', { defaultValue: 'Ducking' })}</span>
                    <input
                      type="range"
                      min={0}
                      max={95}
                      step={5}
                      value={musicDuckPct}
                      onChange={(e) => setMusicDuckPct(Number(e.target.value))}
                      className="flex-1 accent-[var(--accent)]"
                    />
                    <span className="w-10 text-end tabular-nums text-[var(--fg)]">
                      {musicDuckPct}%
                    </span>
                  </label>
                </div>
              )}
            </div>
          )}

          {/* SFX Cues */}
          {onPickMusic && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/50 p-2.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--fg)]">
                  {t('audiobooks.sfxCuesLabel', { defaultValue: 'SFX sound cues (optional)' })}
                </span>
                <button
                  type="button"
                  data-testid="audiobook-add-sfx-btn"
                  disabled={isExporting}
                  onClick={() => {
                    void onPickMusic().then((picked) => {
                      if (!picked) return;
                      setSfxCues((prev) => [
                        ...prev,
                        {
                          path: picked,
                          segmentId: allSegments[0]?.id ?? null,
                          startMs: 0,
                          volume: 0.6,
                        },
                      ]);
                    });
                  }}
                  className="h-6 px-2 rounded border border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[10.5px] flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={11} />
                  <span>{t('audiobooks.addSfxCue', { defaultValue: 'Add SFX' })}</span>
                </button>
              </div>
              {sfxCues.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  {sfxCues.map((cue, idx) => (
                    <div
                      key={`${cue.path}-${idx}`}
                      className="rounded border border-[var(--border)] bg-[var(--bg)] p-1.5 flex flex-wrap items-center gap-1.5 text-[10.5px]"
                    >
                      <span className="font-medium text-[var(--fg)] truncate max-w-[140px]">
                        {cue.path.split(/[\\/]/).pop()}
                      </span>
                      <select
                        value={cue.segmentId ?? ''}
                        onChange={(e) => {
                          const segId = e.target.value || null;
                          setSfxCues((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, segmentId: segId } : item))
                          );
                        }}
                        className="h-6 px-1.5 rounded border border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg)] max-w-[180px]"
                      >
                        <option value="">
                          {t('audiobooks.sfxCustomTime', { defaultValue: 'Custom time (s)' })}
                        </option>
                        {allSegments.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                      {!cue.segmentId && (
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          value={((cue.startMs ?? 0) / 1000).toFixed(1)}
                          onChange={(e) => {
                            const ms = Math.max(0, Math.round((Number(e.target.value) || 0) * 1000));
                            setSfxCues((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, startMs: ms } : item))
                            );
                          }}
                          className="w-16 h-6 px-1.5 rounded border border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg)] tabular-nums"
                        />
                      )}
                      <input
                        type="range"
                        min={0.1}
                        max={1.5}
                        step={0.05}
                        value={cue.volume ?? 0.6}
                        onChange={(e) => {
                          const vol = Number(e.target.value);
                          setSfxCues((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, volume: vol } : item))
                          );
                        }}
                        className="w-16 accent-[var(--accent)]"
                      />
                      <span className="tabular-nums text-[var(--fg-dim)] w-8 text-end">
                        {Math.round((cue.volume ?? 0.6) * 100)}%
                      </span>
                      <button
                        type="button"
                        onClick={() => setSfxCues((prev) => prev.filter((_, i) => i !== idx))}
                        className="ms-auto h-6 w-6 rounded border border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--c-errored)] flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 size={10} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Stable Audio 3 Small generator */}
          {onGenerateAudioAsset && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/50 p-2.5 flex flex-col gap-1.5">
              <span className="text-[11px] font-medium text-[var(--fg)] flex items-center gap-1.5">
                <Sparkles size={12} className="text-[var(--accent)]" />
                <span>
                  {t('audiobooks.stableAudioTitle', {
                    defaultValue: 'Generate SFX / Music (Stable Audio 3 Small · audio.cpp)',
                  })}
                </span>
              </span>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <select
                  value={genKind}
                  disabled={isGeneratingAsset || isExporting}
                  onChange={(e) => setGenKind(e.target.value as 'sfx' | 'music')}
                  className="h-7 px-2 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)]"
                >
                  <option value="sfx">{t('audiobooks.assetKindSfx', { defaultValue: 'SFX' })}</option>
                  <option value="music">{t('audiobooks.assetKindMusic', { defaultValue: 'Music' })}</option>
                </select>
                <input
                  type="text"
                  value={genPrompt}
                  disabled={isGeneratingAsset || isExporting}
                  onChange={(e) => setGenPrompt(e.target.value)}
                  placeholder={t('audiobooks.assetPromptPlaceholder', {
                    defaultValue: 'e.g. rain on window, wooden door creaking…',
                  })}
                  className="flex-1 min-w-[160px] h-7 px-2 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)]"
                />
                <input
                  type="number"
                  min={2}
                  max={20}
                  step={1}
                  value={genDuration}
                  disabled={isGeneratingAsset || isExporting}
                  onChange={(e) => setGenDuration(Math.max(2, Math.min(20, Number(e.target.value) || 4)))}
                  className="w-14 h-7 px-1.5 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] tabular-nums"
                />
                <span className="text-[10.5px] text-[var(--fg-dim)]">s</span>
                <button
                  type="button"
                  disabled={isGeneratingAsset || isExporting || !genPrompt.trim()}
                  onClick={() => void handleGenerateAsset()}
                  className="h-7 px-2.5 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg,#fff)] font-medium flex items-center gap-1 disabled:opacity-45 cursor-pointer"
                >
                  {isGeneratingAsset ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />}
                  <span>{t('audiobooks.generateAsset', { defaultValue: 'Generate' })}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Live export progress */}
        {isExporting && progress && (
          <div className="flex flex-col gap-1.5 pt-1">
            <ProgressBar percent={Math.round(progress.progress * 100)} />
            <div className="flex justify-between text-[11px] text-[var(--fg-dim)]">
              <span className="truncate">{progress.message}</span>
              <span className="tabular-nums">{Math.round(progress.progress * 100)}%</span>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  buildAudiobookSrt(project),
                  suggestAudiobookExportFilename(project.metadata.title, 'srt'),
                  'text/plain;charset=utf-8'
                )
              }
              className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[11px] cursor-pointer"
            >
              {t('audiobooks.exportSrt', { defaultValue: 'Export SRT' })}
            </button>
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  buildAudiobookVtt(project),
                  suggestAudiobookExportFilename(project.metadata.title, 'vtt'),
                  'text/vtt;charset=utf-8'
                )
              }
              className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[11px] cursor-pointer"
            >
              {t('audiobooks.exportVtt', { defaultValue: 'Export VTT' })}
            </button>
          </div>
          <div className="flex items-center gap-2">
          {isExporting ? (
            <button
              type="button"
              onClick={onCancelExport}
              className="h-8 px-4 rounded-lg border border-[var(--c-errored)] bg-[var(--control-bg)] text-[var(--c-errored)] text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Square size={12} />
              <span>{t('audiobooks.cancelExport', { defaultValue: 'Cancel Export' })}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="h-8 px-3 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[12px] cursor-pointer"
              >
                {t('audiobooks.cancel', { defaultValue: 'Cancel' })}
              </button>
              <button
                type="button"
                disabled={stats.completedCount === 0}
                onClick={() => {
                  onSavePrefs?.(currentPrefs);
                  onStartExport(currentPrefs);
                }}
                className="h-8 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg,#fff)] text-[12px] font-semibold flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
              >
                <Download size={13} />
                <span>{t('audiobooks.exportSaveAs', { defaultValue: 'Export…' })}</span>
              </button>
            </>
          )}
          </div>
        </div>
      </div>
    </Modal>
  );
};
