import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Ban, ChevronDown, ChevronRight, Play, Square } from 'lucide-react';
import { useTranslation } from '../../i18n';
import {
  buildShowcaseMatrix,
  formatCompactLearningRate,
  formatDatasetSummary,
  formatSampleRateKhz,
  formatShortTimestamp,
  formatTrainDuration,
  isShowcaseStageSupported,
  resolveShowcaseLanguage,
  resolveShowcaseStage,
  resolveShowcaseVoiceLabel,
  type ShowcaseGroupBy,
  type ShowcaseGroupStats,
  type ShowcaseLoraTrack,
  type ShowcaseModelMeta,
  type ShowcaseNestedGroup,
  type ShowcaseSortDir,
  type ShowcaseSortKey,
  type ShowcaseStage,
  type ShowcaseViewLayout,
} from '../../services/voiceShowcaseGrouping';
import type { VoiceShowcaseSample } from '../../types';

export interface VoiceShowcaseViewsProps {
  layout: ShowcaseViewLayout;
  groups: Array<ShowcaseNestedGroup & { stats: ShowcaseGroupStats }>;
  filteredSamples: VoiceShowcaseSample[];
  showcaseGroupBy: ShowcaseGroupBy;
  sortBy: ShowcaseSortKey;
  sortDir: ShowcaseSortDir;
  onSortChange?: (key: ShowcaseSortKey) => void;
  playingId: string | null;
  getModelLabel: (modelKey: string) => string;
  getModelMeta: (modelKey: string) => ShowcaseModelMeta | undefined;
  onPlaySample: (sample: VoiceShowcaseSample) => void;
  stageLabel: (stage: ShowcaseStage) => string;
  trackLabel: (track: ShowcaseLoraTrack) => string;
  stageBadgeClass: (stage: ShowcaseStage) => string;
  trackTextClass: (track: ShowcaseLoraTrack) => string;
  werToneClass: (wer: number) => string;
  fallbackNativeVoice: string;
  fallbackClonedVoice: string;
}

function buildCompactParamParts(sample: VoiceShowcaseSample): string[] {
  const parts: string[] = [];
  if (typeof sample.sampleRate === 'number') parts.push(formatSampleRateKhz(sample.sampleRate));
  if (typeof sample.loraRank === 'number') parts.push(`r=${sample.loraRank}`);
  if (typeof sample.learningRate === 'number') {
    parts.push(`lr ${formatCompactLearningRate(sample.learningRate)}`);
  }
  if (typeof sample.loraScale === 'number') parts.push(`×${sample.loraScale}`);
  return parts;
}

export const VoiceShowcaseViews: React.FC<VoiceShowcaseViewsProps> = React.memo(
  ({
    layout,
    groups,
    filteredSamples,
    showcaseGroupBy,
    sortBy,
    sortDir,
    onSortChange,
    playingId,
    getModelLabel,
    getModelMeta,
    onPlaySample,
    stageLabel,
    trackLabel,
    stageBadgeClass,
    trackTextClass,
    werToneClass,
    fallbackNativeVoice,
    fallbackClonedVoice,
  }) => {
    const { t } = useTranslation();
    const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());

    const toggleGroup = (key: string) => {
      setCollapsedGroups((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    };

    const matrixData = useMemo(
      () =>
        buildShowcaseMatrix(filteredSamples, sortBy, sortDir, {
          getModelLabel,
          getModelMeta,
        }),
      [filteredSamples, sortBy, sortDir, getModelLabel, getModelMeta]
    );

    const renderSortArrow = (key: ShowcaseSortKey) => {
      if (sortBy !== key) return null;
      return sortDir === 'asc' ? (
        <ArrowUp size={10} className="text-[var(--accent)] shrink-0" />
      ) : (
        <ArrowDown size={10} className="text-[var(--accent)] shrink-0" />
      );
    };

    const sortableThClass = (key: ShowcaseSortKey, align: 'start' | 'end' = 'start') =>
      `py-1.5 px-2 font-semibold whitespace-nowrap ${
        onSortChange ? 'cursor-pointer select-none hover:text-[var(--fg)] transition-colors' : ''
      } ${sortBy === key ? 'text-[var(--accent)]' : ''} ${
        align === 'end' ? 'text-end' : 'text-start'
      }`;

    if (layout === 'matrix') {
      return (
        <div
          data-testid="voice-arena-showcase-matrix"
          className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--bg)]/35"
        >
          <table className="w-full border-collapse text-[10.5px]">
            <thead>
              <tr className="bg-[var(--control-bg)]/80 border-b border-[var(--border)] text-[9.5px] uppercase tracking-wide text-[var(--fg-dim)]">
                <th
                  onClick={() => onSortChange?.('name')}
                  className={`${sortableThClass('name')} px-2.5`}
                >
                  <span className="inline-flex items-center gap-1">
                    {t('benchmarks.voiceArena.showcaseColModel')}
                    {renderSortArrow('name')}
                  </span>
                </th>
                {matrixData.stages.map((st) => (
                  <th key={st} className="text-start py-1.5 px-2 font-semibold whitespace-nowrap">
                    {stageLabel(st)}
                  </th>
                ))}
                <th
                  onClick={() => onSortChange?.('delta')}
                  className={`${sortableThClass('delta', 'end')} px-2.5`}
                >
                  <span className="inline-flex items-center justify-end gap-1">
                    {renderSortArrow('delta')}
                    {t('benchmarks.voiceArena.showcaseColDelta')}
                  </span>
                </th>
              </tr>
            </thead>
              <tbody className="divide-y divide-[var(--border)]/50">
                {matrixData.rows.map((row) => (
                  <tr
                    key={row.modelKey}
                    className="align-top hover:bg-[var(--panel-hover)]/45 transition-colors"
                  >
                    <td className="py-1.5 px-2.5 whitespace-nowrap">
                      <div className="font-semibold text-[var(--fg-heading)] text-[11px]">
                        {row.modelLabel}
                      </div>
                      <div className="font-mono text-[9.5px] text-[var(--fg-dim)] tabular-nums">
                        {[
                          row.diskGb !== null ? `${row.diskGb.toFixed(1)} GB` : null,
                          row.vramGb !== null ? `${row.vramGb}G VRAM` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </div>
                    </td>
                    {matrixData.stages.map((st) => {
                      const items = row.cells[st];
                      if (!items || items.length === 0) {
                        const meta = getModelMeta(row.modelKey);
                        const supported = isShowcaseStageSupported(st, meta);
                        if (!supported) {
                          const reasonKey =
                            st === 'native'
                              ? 'benchmarks.voiceArena.showcaseUnsupportedNativeTip'
                              : st === 'zero-shot'
                                ? 'benchmarks.voiceArena.showcaseUnsupportedCloneTip'
                                : 'benchmarks.voiceArena.showcaseUnsupportedLoraTip';
                          return (
                            <td key={st} className="py-1.5 px-2 align-middle">
                              <span
                                data-testid={`voice-arena-matrix-unsupported-${row.modelKey}-${st}`}
                                title={t(reasonKey)}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--border)]/60 bg-[var(--control-bg)]/45 text-[9.5px] text-[var(--fg-dim)] whitespace-nowrap"
                              >
                                <Ban
                                  size={10}
                                  className="text-[var(--fg-dim)]/80 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>{t('benchmarks.voiceArena.showcaseUnsupportedShort')}</span>
                              </span>
                            </td>
                          );
                        }
                        return (
                          <td key={st} className="py-1.5 px-2 align-middle">
                            <span
                              title={t('benchmarks.voiceArena.showcaseNotGeneratedTip')}
                              className="text-[9.5px] text-[var(--fg-dim)]/55 whitespace-nowrap"
                            >
                              {t('benchmarks.voiceArena.showcaseNotGeneratedShort')}
                            </span>
                          </td>
                        );
                      }
                      return (
                        <td key={st} className="py-1.5 px-1.5">
                          <div className="flex flex-col gap-1 min-w-[140px]">
                            {items.map((sample) => {
                              const id = `showcase-${sample.id}`;
                              const isPlayingThis = playingId === id;
                              const langCode = resolveShowcaseLanguage(sample);
                              return (
                                <button
                                  key={sample.id}
                                  type="button"
                                  onClick={() => onPlaySample(sample)}
                                  title={sample.note || sample.text || sample.label}
                                  className={`w-full text-start rounded border px-1.5 py-1 cursor-pointer transition-colors ${
                                    isPlayingThis
                                      ? 'border-[var(--accent)] bg-[var(--accent)]/15'
                                      : `${stageBadgeClass(st)} hover:border-[var(--accent)]/60`
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span className="inline-flex items-center gap-1 min-w-0 font-medium text-[var(--fg-heading)]">
                                      {isPlayingThis ? (
                                        <Square size={8} className="shrink-0 text-[var(--accent)]" />
                                      ) : (
                                        <Play size={8} className="shrink-0" />
                                      )}
                                      <span className="truncate">{sample.label}</span>
                                    </span>
                                    {langCode !== 'OTHER' && (
                                      <span className="font-mono text-[8.5px] opacity-70 shrink-0">
                                        {langCode}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-1.5 font-mono text-[9px] tabular-nums mt-0.5">
                                    {typeof sample.durationSec === 'number' && (
                                      <span className="text-[var(--fg-dim)]">
                                        {sample.durationSec.toFixed(1)}s
                                      </span>
                                    )}
                                    {typeof sample.werPct === 'number' && (
                                      <span className={werToneClass(sample.werPct)}>
                                        WER {sample.werPct.toFixed(1)}%
                                      </span>
                                    )}
                                    {typeof sample.spkSimPct === 'number' && (
                                      <span className="text-[var(--fg)]">
                                        SIM {sample.spkSimPct.toFixed(0)}%
                                      </span>
                                    )}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </td>
                      );
                    })}
                    <td className="py-1.5 px-2.5 text-end font-mono tabular-nums whitespace-nowrap">
                      {row.werDeltaPp === null ? (
                        <span className="text-[var(--fg-dim)]/45">—</span>
                      ) : (
                        <span
                          className={
                            row.werDeltaPp < -1
                              ? 'text-[var(--c-new)] font-semibold'
                              : row.werDeltaPp > 1
                                ? 'text-[var(--c-errored)] font-semibold'
                                : 'text-[var(--fg-dim)]'
                          }
                        >
                          {row.werDeltaPp > 0 ? '+' : ''}
                          {row.werDeltaPp.toFixed(1)} pp
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
        </div>
      );
    }

    if (layout === 'cards') {
      // True CSS multi-column masonry: ZERO ragged row voids beneath shorter cards,
      // flattened 1-border chrome so metadata stays crisp without box-in-box bloat.
      return (
        <div
          data-testid="voice-arena-showcase-cards"
          className="columns-1 xl:columns-2 2xl:columns-3 gap-3"
        >
          {groups.map((group) => (
            <div
              key={group.key}
              data-testid={`voice-arena-showcase-group-card-${group.key}`}
              className="break-inside-avoid mb-3 rounded-lg border border-[var(--border)] bg-[var(--bg)]/45 overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-[var(--control-bg)]/60 border-b border-[var(--border)]/65">
                <span className="text-[12px] font-semibold text-[var(--fg-heading)] truncate">
                  {group.label}
                </span>
                <div className="flex flex-wrap items-center gap-1.5 text-[9.5px] font-mono text-[var(--fg-dim)] tabular-nums shrink-0">
                  {showcaseGroupBy === 'model' && group.stats.diskGb !== null && (
                    <span>{group.stats.diskGb.toFixed(1)} GB</span>
                  )}
                  {showcaseGroupBy === 'model' && group.stats.vramGb !== null && (
                    <span>{group.stats.vramGb}G VRAM</span>
                  )}
                  {group.stats.latestDateMs !== null && (
                    <span>{formatShortTimestamp(group.stats.latestDateMs)}</span>
                  )}
                  <span className="px-1 py-0 rounded bg-[var(--panel)] text-[var(--fg)]">
                    {group.sampleCount}
                  </span>
                </div>
              </div>

              <div className="divide-y divide-[var(--border)]/50">
                {group.subgroups.map((sub) => (
                  <div key={`${group.key}-${sub.key}`} className="px-2.5 py-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {showcaseGroupBy !== 'voice' && (
                          <span className="text-[10.5px] font-semibold text-[var(--fg-heading)] truncate">
                            {sub.voiceLabel}
                          </span>
                        )}
                        {showcaseGroupBy !== 'language' && (
                          <span className="px-1 py-0 rounded border border-[var(--border-strong)] bg-[var(--control-bg)] font-mono text-[9px] font-semibold text-[var(--fg)]">
                            {sub.language}
                          </span>
                        )}
                      </div>
                      <span className="text-[9px] font-mono text-[var(--fg-dim)] tabular-nums">
                        {sub.sampleCount}
                      </span>
                    </div>

                    {sub.buckets.map((bucket) => (
                      <div key={`${sub.key}-${bucket.track}`} className="space-y-0.5">
                        <div
                          className={`text-[9px] font-semibold uppercase tracking-wide pt-0.5 ${trackTextClass(bucket.track)}`}
                        >
                          {trackLabel(bucket.track)}
                        </div>
                        <div className="divide-y divide-[var(--border)]/35">
                          {bucket.samples.map((sample) => {
                            const id = `showcase-${sample.id}`;
                            const isPlayingThis = playingId === id;
                            const dataset = formatDatasetSummary(sample);
                            const chips = [
                              typeof sample.durationSec === 'number'
                                ? `${sample.durationSec.toFixed(2)}s`
                                : null,
                              dataset,
                              typeof sample.trainSteps === 'number'
                                ? t('benchmarks.voiceArena.showcaseStepsShort', {
                                    steps: sample.trainSteps,
                                  })
                                : null,
                              ...buildCompactParamParts(sample),
                            ].filter(Boolean);
                            return (
                              <button
                                key={sample.id}
                                type="button"
                                onClick={() => onPlaySample(sample)}
                                title={sample.note || sample.text || sample.label}
                                className={`w-full text-start px-1.5 py-1 rounded cursor-pointer transition-colors ${
                                  isPlayingThis
                                    ? 'bg-[var(--accent)]/15'
                                    : 'hover:bg-[var(--panel-hover)]/65'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5 min-w-0">
                                    <span
                                      className={`inline-flex items-center justify-center w-4 h-4 rounded-full shrink-0 ${
                                        isPlayingThis
                                          ? 'bg-[var(--accent)] text-white'
                                          : 'bg-[var(--control-bg)] text-[var(--fg)]'
                                      }`}
                                    >
                                      {isPlayingThis ? <Square size={7} /> : <Play size={7} />}
                                    </span>
                                    <span className="text-[11px] font-medium text-[var(--fg-heading)] truncate">
                                      {showcaseGroupBy === 'model'
                                        ? sample.label
                                        : `${getModelLabel(sample.modelKey)} · ${sample.label}`}
                                    </span>
                                  </span>
                                  <span className="flex items-center gap-1.5 font-mono text-[9.5px] tabular-nums whitespace-nowrap shrink-0">
                                    {typeof sample.werPct === 'number' && (
                                      <span className={werToneClass(sample.werPct)}>
                                        {sample.werPct.toFixed(1)}%
                                      </span>
                                    )}
                                    {typeof sample.spkSimPct === 'number' && (
                                      <span className="text-[var(--fg)]">
                                        {sample.spkSimPct.toFixed(1)}%
                                      </span>
                                    )}
                                  </span>
                                </div>
                                {chips.length > 0 && (
                                  <div className="ps-5.5 font-mono text-[9px] text-[var(--fg-dim)] truncate">
                                    {chips.join(' · ')}
                                  </div>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      );
    }

    // DEFAULT: Dense full-width comparison table with collapsible group headers (ZERO dead space!)
    return (
      <div
        data-testid="voice-arena-showcase-table"
        className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--bg)]/35"
      >
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr className="bg-[var(--control-bg)]/85 border-b border-[var(--border)] text-[9.5px] uppercase tracking-wide text-[var(--fg-dim)]">
              <th className="w-8 py-1.5 px-2 text-center font-semibold">#</th>
              <th
                onClick={() => onSortChange?.('name')}
                className={sortableThClass('name')}
              >
                <span className="inline-flex items-center gap-1">
                  {t('benchmarks.voiceArena.showcaseColSample')}
                  {renderSortArrow('name')}
                </span>
              </th>
              <th className="text-start py-1.5 px-2 font-semibold whitespace-nowrap">
                {showcaseGroupBy === 'model'
                  ? t('benchmarks.voiceArena.showcaseColVoice')
                  : t('benchmarks.voiceArena.showcaseColModel')}
              </th>
              {showcaseGroupBy !== 'language' && (
                <th className="text-start py-1.5 px-1.5 font-semibold whitespace-nowrap">
                  {t('benchmarks.voiceArena.showcaseColLang')}
                </th>
              )}
              {showcaseGroupBy !== 'sentence' && (
                <th className="text-start py-1.5 px-2 font-semibold whitespace-nowrap">
                  {t('benchmarks.voiceArena.showcaseColSentence')}
                </th>
              )}
              <th
                onClick={() => onSortChange?.('duration')}
                className={sortableThClass('duration', 'end')}
              >
                <span className="inline-flex items-center justify-end gap-1">
                  {renderSortArrow('duration')}
                  {t('benchmarks.voiceArena.showcaseColDuration')}
                </span>
              </th>
              <th
                onClick={() => onSortChange?.('dataset')}
                className={sortableThClass('dataset')}
              >
                <span className="inline-flex items-center gap-1">
                  {t('benchmarks.voiceArena.showcaseColDataset')}
                  {renderSortArrow('dataset')}
                </span>
              </th>
              <th className="text-start py-1.5 px-2 font-semibold whitespace-nowrap">
                {t('benchmarks.voiceArena.showcaseColParams')}
              </th>
              <th
                onClick={() => onSortChange?.('wer')}
                className={sortableThClass('wer', 'end')}
              >
                <span className="inline-flex items-center justify-end gap-1">
                  {renderSortArrow('wer')}
                  WER
                </span>
              </th>
              <th
                onClick={() => onSortChange?.('cer')}
                className={sortableThClass('cer', 'end')}
              >
                <span className="inline-flex items-center justify-end gap-1">
                  {renderSortArrow('cer')}
                  CER
                </span>
              </th>
              <th
                onClick={() => onSortChange?.('spk')}
                className={`${sortableThClass('spk', 'end')} px-2.5`}
              >
                <span className="inline-flex items-center justify-end gap-1">
                  {renderSortArrow('spk')}
                  SIM
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => {
              const collapsed = collapsedGroups.has(group.key);
              const flatRows = group.subgroups.flatMap((sg) =>
                sg.buckets.flatMap((b) => b.samples)
              );
              const colSpan =
                9 +
                (showcaseGroupBy !== 'language' ? 1 : 0) +
                (showcaseGroupBy !== 'sentence' ? 1 : 0);

              return (
                <React.Fragment key={group.key}>
                  <tr
                    onClick={() => toggleGroup(group.key)}
                    className="bg-[var(--panel)]/95 border-y border-[var(--border)] cursor-pointer hover:bg-[var(--panel-hover)]/75 transition-colors"
                  >
                    <td colSpan={colSpan} className="py-1.5 px-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {collapsed ? (
                            <ChevronRight size={13} className="text-[var(--fg-dim)] shrink-0" />
                          ) : (
                            <ChevronDown size={13} className="text-[var(--fg-dim)] shrink-0" />
                          )}
                          <span className="text-[12px] font-semibold text-[var(--fg-heading)]">
                            {group.label}
                          </span>
                          <span className="px-1.5 py-0 rounded-full bg-[var(--control-bg)] font-mono text-[9.5px] text-[var(--fg-dim)] tabular-nums">
                            {group.sampleCount}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 font-mono text-[9.5px] tabular-nums text-[var(--fg-dim)]">
                          {showcaseGroupBy === 'model' && group.stats.diskGb !== null && (
                            <span>{group.stats.diskGb.toFixed(1)} GB</span>
                          )}
                          {showcaseGroupBy === 'model' && group.stats.vramGb !== null && (
                            <span>{group.stats.vramGb}G VRAM</span>
                          )}
                          {group.stats.bestWerPct !== null && (
                            <span className={werToneClass(group.stats.bestWerPct)}>
                              best WER {group.stats.bestWerPct.toFixed(1)}%
                            </span>
                          )}
                          {group.stats.bestSpkSimPct !== null && (
                            <span className="text-[var(--fg)]">
                              best SIM {group.stats.bestSpkSimPct.toFixed(1)}%
                            </span>
                          )}
                          {group.stats.latestDateMs !== null && (
                            <span>{formatShortTimestamp(group.stats.latestDateMs)}</span>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>

                  {!collapsed &&
                    flatRows.map((sample) => {
                      const id = `showcase-${sample.id}`;
                      const isPlayingThis = playingId === id;
                      const stage = resolveShowcaseStage(sample);
                      const langCode = resolveShowcaseLanguage(sample);
                      const dataset = formatDatasetSummary(sample);
                      const trainParts = [
                        dataset,
                        typeof sample.trainSteps === 'number'
                          ? t('benchmarks.voiceArena.showcaseStepsShort', {
                              steps: sample.trainSteps,
                            })
                          : null,
                        typeof sample.epochs === 'number'
                          ? t('benchmarks.voiceArena.showcaseEpochsShort', {
                              epochs: sample.epochs,
                            })
                          : null,
                        typeof sample.trainSec === 'number'
                          ? formatTrainDuration(sample.trainSec)
                          : null,
                      ].filter(Boolean);
                      const paramParts = buildCompactParamParts(sample);
                      const voiceName = resolveShowcaseVoiceLabel(
                        sample,
                        fallbackNativeVoice,
                        fallbackClonedVoice
                      );

                      return (
                        <tr
                          key={sample.id}
                          onClick={() => onPlaySample(sample)}
                          title={sample.note || sample.text || sample.label}
                          className={`border-b border-[var(--border)]/40 cursor-pointer transition-colors ${
                            isPlayingThis
                              ? 'bg-[var(--accent)]/14'
                              : 'hover:bg-[var(--panel-hover)]/55'
                          }`}
                        >
                          <td className="py-1.5 px-2 text-center">
                            <span
                              className={`inline-flex items-center justify-center w-5 h-5 rounded-full ${
                                isPlayingThis
                                  ? 'bg-[var(--accent)] text-white'
                                  : 'bg-[var(--control-bg)] text-[var(--fg)]'
                              }`}
                            >
                              {isPlayingThis ? <Square size={8} /> : <Play size={8} />}
                            </span>
                          </td>
                          <td className="py-1.5 px-2 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`px-1.5 py-0 rounded-full border text-[9px] font-semibold shrink-0 ${stageBadgeClass(stage)}`}
                              >
                                {stageLabel(stage)}
                              </span>
                              <span className="font-medium text-[var(--fg-heading)]">
                                {sample.label}
                              </span>
                            </div>
                          </td>
                          <td className="py-1.5 px-2 text-[var(--fg-dim)] whitespace-nowrap">
                            {showcaseGroupBy === 'model'
                              ? voiceName
                              : getModelLabel(sample.modelKey)}
                          </td>
                          {showcaseGroupBy !== 'language' && (
                            <td className="py-1.5 px-1.5 whitespace-nowrap">
                              <span className="px-1.5 py-0 rounded border border-[var(--border)] bg-[var(--control-bg)] font-mono text-[9.5px] font-semibold text-[var(--fg)]">
                                {langCode}
                              </span>
                            </td>
                          )}
                          {showcaseGroupBy !== 'sentence' && (
                            <td className="py-1.5 px-2 text-[10px] text-[var(--fg-dim)] whitespace-nowrap">
                              {sample.sentenceLabel || '—'}
                            </td>
                          )}
                          <td className="py-1.5 px-2 text-end font-mono text-[10px] text-[var(--fg)] tabular-nums whitespace-nowrap">
                            {typeof sample.durationSec === 'number'
                              ? `${sample.durationSec.toFixed(2)}s`
                              : '—'}
                          </td>
                          <td className="py-1.5 px-2 font-mono text-[10px] text-[var(--fg-dim)] tabular-nums whitespace-nowrap">
                            {trainParts.length > 0 ? trainParts.join(' · ') : '—'}
                          </td>
                          <td className="py-1.5 px-2 font-mono text-[10px] text-[var(--fg-dim)] tabular-nums whitespace-nowrap">
                            {paramParts.length > 0 ? paramParts.join(' · ') : '—'}
                          </td>
                          <td className="py-1.5 px-2 text-end font-mono text-[10px] tabular-nums whitespace-nowrap">
                            {typeof sample.werPct === 'number' ? (
                              <span className={`font-semibold ${werToneClass(sample.werPct)}`}>
                                {sample.werPct.toFixed(1)}%
                              </span>
                            ) : (
                              <span className="text-[var(--fg-dim)]/45">—</span>
                            )}
                          </td>
                          <td className="py-1.5 px-2 text-end font-mono text-[10px] text-[var(--fg-dim)] tabular-nums whitespace-nowrap">
                            {typeof sample.cerPct === 'number'
                              ? `${sample.cerPct.toFixed(1)}%`
                              : '—'}
                          </td>
                          <td className="py-1.5 px-2.5 text-end font-mono text-[10px] text-[var(--fg)] tabular-nums whitespace-nowrap">
                            {typeof sample.spkSimPct === 'number'
                              ? `${sample.spkSimPct.toFixed(1)}%`
                              : '—'}
                          </td>
                        </tr>
                      );
                    })}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }
);
