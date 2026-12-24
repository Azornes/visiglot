import React, { useState } from 'react';
import { AlertTriangle, Download, Music, Square, Trash2 } from 'lucide-react';
import { Modal, ProgressBar, Switch } from '../../shared-ui';
import { useTranslation } from '../../i18n';
import type {
  AudiobookExportFormat,
  AudiobookExportProgressEvent,
  AudiobookProject,
} from '../../types';
import {
  AUDIOBOOK_EXPORT_FORMATS,
  formatAudiobookDuration,
  type AudiobookStats,
} from '../../services/audiobookHelpers';

export interface AudiobookExportModalProps {
  isOpen: boolean;
  project: AudiobookProject;
  stats: AudiobookStats;
  isExporting: boolean;
  progress: AudiobookExportProgressEvent | null;
  onClose: () => void;
  onStartExport: (options: {
    format: AudiobookExportFormat;
    bitrateKbps: number;
    sampleRate: number;
    mono: boolean;
    normalizeLoudness: boolean;
    targetLufs: number;
    includeChapters: boolean;
    includeCover: boolean;
    backgroundMusicPath?: string | null;
    musicVolume: number;
    musicDuckPct: number;
  }) => void;
  onCancelExport: () => void;
  onPickMusic?: () => Promise<string | null>;
}

const BITRATE_OPTIONS = [48, 64, 96, 128, 192, 256];
const SAMPLE_RATE_OPTIONS = [24000, 32000, 44100, 48000];

export const AudiobookExportModal: React.FC<AudiobookExportModalProps> = ({
  isOpen,
  project,
  stats,
  isExporting,
  progress,
  onClose,
  onStartExport,
  onCancelExport,
  onPickMusic,
}) => {
  const { t } = useTranslation();
  const [format, setFormat] = useState<AudiobookExportFormat>('m4b');
  const [bitrateKbps, setBitrateKbps] = useState(64);
  const [sampleRate, setSampleRate] = useState(24000);
  const [mono, setMono] = useState(true);
  const [normalizeLoudness, setNormalizeLoudness] = useState(true);
  const [targetLufs, setTargetLufs] = useState(-16);
  const [includeChapters, setIncludeChapters] = useState(true);
  const [includeCover, setIncludeCover] = useState(true);
  const [musicPath, setMusicPath] = useState<string | null>(null);
  const [musicVolume, setMusicVolume] = useState(0.18);
  const [musicDuckPct, setMusicDuckPct] = useState(60);

  const supportsLossyBitrate = format === 'm4b' || format === 'mp3' || format === 'opus' || format === 'mp4';
  const supportsCover = format === 'm4b' || format === 'mp3' || format === 'flac';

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
    } else if (next === 'mp3') {
      setSampleRate(24000);
      setBitrateKbps(128);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={isExporting ? () => {} : onClose}
      title={t('audiobooks.exportModalTitle', { defaultValue: 'Export Audiobook' })}
      icon={<Download size={16} className="text-[var(--c-working)]" />}
      maxWidth="max-w-lg"
    >
      <div className="flex flex-col gap-3.5">
        <div className="rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/60 p-2.5 text-[11.5px] text-[var(--fg)] flex flex-col gap-1">
          <div className="font-semibold text-[var(--fg-heading)]">
            {project.metadata.title || t('audiobooks.untitled', { defaultValue: 'Untitled Audiobook' })}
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
        </div>

        {/* Format pills */}
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-medium text-[var(--fg-dim)]">
            {t('audiobooks.exportFormat', { defaultValue: 'Format' })}
          </span>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
            {AUDIOBOOK_EXPORT_FORMATS.map((fmt) => (
              <button
                key={fmt}
                type="button"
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
          {supportsCover && (
            <label className="flex items-center justify-between">
              <span>{t('audiobooks.includeCover', { defaultValue: 'Embed cover artwork' })}</span>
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

        <div className="flex justify-end gap-2 pt-1">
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
                onClick={() =>
                  onStartExport({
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
                  })
                }
                className="h-8 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg,#fff)] text-[12px] font-semibold flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
              >
                <Download size={13} />
                <span>{t('audiobooks.exportSaveAs', { defaultValue: 'Export…' })}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
};
