import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookmarkPlus,
  Clock,
  Download,
  GitCompareArrows,
  LineChart,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import { EmptyState, soundEffects } from '../../shared-ui';
import {
  appendHistoryEntry,
  buildEngineTrendSeries,
  buildHistoryEntryFromRows,
  buildOverallTrendSeries,
  computeTrendDirection,
  listTrackedEnginesInHistory,
  loadBenchmarkHistory,
  MAX_BENCHMARK_HISTORY_ENTRIES,
  parseBenchmarkHistoryJson,
  removeHistoryEntry,
  saveBenchmarkHistory,
  serializeBenchmarkHistoryJson,
  type BenchmarkHistoryEntry,
  type TrendDirection,
  type TrendPoint,
} from '../../services/benchmarkHistory';
import {
  serializeEnhancedSnapshotJson,
  type EnhancedSnapshotEngineRow,
  type SnapshotEngineKind,
} from '../../services/benchmarkSnapshotDiff';

export interface BenchmarkTrendsPanelProps {
  currentLiveRows: readonly EnhancedSnapshotEngineRow[];
  schemaVersion: string;
  hardwareLabel: string;
  onUseRunAsBaseline: (snapshotJson: string, label: string) => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

interface SparklineChartProps {
  points: readonly TrendPoint[];
  strokeColor: string;
  unit: string;
  height?: number;
  viewBoxWidth?: number;
  lowerIsBetter?: boolean;
}

const SparklineSvg: React.FC<SparklineChartProps> = ({
  points,
  strokeColor,
  unit,
  height = 64,
  viewBoxWidth = 220,
}) => {
  const width = viewBoxWidth;
  const padX = 8;
  const padY = 8;

  if (points.length === 0) {
    return (
      <div
        className="w-full flex items-center justify-center text-[11px] text-[var(--fg-dim)] rounded-lg bg-[var(--panel)]/40 border border-dashed border-[var(--border)]"
        style={{ height }}
      >
        —
      </div>
    );
  }

  const values = points.map((p) => p.value);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = maxVal - minVal || Math.max(1, Math.abs(maxVal) * 0.1);
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const coords = points.map((pt, idx) => {
    const x =
      points.length === 1
        ? width / 2
        : padX + (idx / (points.length - 1)) * innerW;
    const normalized = (pt.value - minVal) / span;
    const y = padY + innerH - normalized * innerH;
    return { x, y, pt };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    coords.length >= 2
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(height - padY).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(height - padY).toFixed(1)} Z`
      : '';

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full overflow-visible"
      style={{ height }}
      role="img"
      aria-label={`Sparkline (${points.length} points)`}
    >
      {/* Subtle reference gridlines */}
      <line
        x1={padX}
        y1={padY}
        x2={width - padX}
        y2={padY}
        stroke="var(--border)"
        strokeWidth="0.75"
        strokeDasharray="2 3"
        opacity="0.6"
      />
      <line
        x1={padX}
        y1={height - padY}
        x2={width - padX}
        y2={height - padY}
        stroke="var(--border)"
        strokeWidth="0.75"
        strokeDasharray="2 3"
        opacity="0.6"
      />

      {areaPath && (
        <path d={areaPath} fill={strokeColor} opacity="0.12" />
      )}

      {coords.length >= 2 && (
        <path
          d={linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}

      {coords.map((c, idx) => (
        <circle
          key={`${c.pt.entryId}-${idx}`}
          cx={c.x}
          cy={c.y}
          r={idx === coords.length - 1 ? 3.5 : 2.5}
          fill={strokeColor}
          stroke="var(--panel)"
          strokeWidth="1.2"
        >
          <title>
            {c.pt.label}: {c.pt.value}
            {unit}
          </title>
        </circle>
      ))}
    </svg>
  );
};

function formatDelta(value: number | null, unit: string): string {
  if (value === null) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value}${unit}`;
}

function triggerJsonDownload(content: string, filename: string): void {
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const BenchmarkTrendsPanel: React.FC<BenchmarkTrendsPanelProps> = ({
  currentLiveRows,
  schemaVersion,
  hardwareLabel,
  onUseRunAsBaseline,
  onShowToast,
}) => {
  const { t } = useTranslation();
  const [history, setHistory] = useState<BenchmarkHistoryEntry[]>(() => loadBenchmarkHistory());
  const [customRunLabel, setCustomRunLabel] = useState('');
  const [selectedEngineKey, setSelectedEngineKey] = useState<string>('');
  const importFileRef = useRef<HTMLInputElement | null>(null);

  const overallSeries = useMemo(() => buildOverallTrendSeries(history), [history]);
  const trackedEngines = useMemo(() => listTrackedEnginesInHistory(history), [history]);

  const effectiveSelectedEngineKey = useMemo(() => {
    if (
      selectedEngineKey &&
      trackedEngines.some((e) => `${e.kind}:${e.id}` === selectedEngineKey)
    ) {
      return selectedEngineKey;
    }
    const first = trackedEngines[0];
    return first ? `${first.kind}:${first.id}` : '';
  }, [selectedEngineKey, trackedEngines]);

  const selectedEngineSeries = useMemo(() => {
    if (!effectiveSelectedEngineKey) return null;
    const colonIdx = effectiveSelectedEngineKey.indexOf(':');
    if (colonIdx <= 0) return null;
    const kind = effectiveSelectedEngineKey.slice(0, colonIdx) as SnapshotEngineKind;
    const engineId = effectiveSelectedEngineKey.slice(colonIdx + 1);
    return buildEngineTrendSeries(history, engineId, kind);
  }, [effectiveSelectedEngineKey, history]);

  const persist = (next: BenchmarkHistoryEntry[]) => {
    setHistory(next);
    saveBenchmarkHistory(next);
  };

  const handleSaveCurrentRun = () => {
    const nowIso = new Date().toISOString();
    const runNumber = history.length + 1;
    const defaultLabel = `${t('benchmarks.trends.runPrefix', { defaultValue: 'Run' })} #${runNumber} (${nowIso.slice(11, 16)})`;
    const entry = buildHistoryEntryFromRows(currentLiveRows, {
      id: `run_${Date.now()}`,
      label: customRunLabel.trim() || defaultLabel,
      timestampIso: nowIso,
      schemaVersion,
      hardwareLabel,
    });
    const next = appendHistoryEntry(history, entry, MAX_BENCHMARK_HISTORY_ENTRIES);
    persist(next);
    setCustomRunLabel('');
    soundEffects.playSuccessChime();
    onShowToast?.(
      t('benchmarks.trends.savedRunToast', {
        label: entry.label,
        defaultValue: `Saved run "${entry.label}" to trend history.`,
      }),
      'success'
    );
  };

  const handleDeleteEntry = (entryId: string) => {
    const next = removeHistoryEntry(history, entryId);
    persist(next);
  };

  const handleClearAll = () => {
    persist([]);
    onShowToast?.(
      t('benchmarks.trends.clearedToast', {
        defaultValue: 'Cleared benchmark trend history.',
      }),
      'info'
    );
  };

  const handleExportHistory = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const json = serializeBenchmarkHistoryJson(history);
    triggerJsonDownload(json, `visiglot-benchmark-history-${stamp}.json`);
    soundEffects.playSuccessChime();
  };

  const handleImportHistory = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseBenchmarkHistoryJson(String(reader.result || ''));
      if (!parsed || parsed.length === 0) {
        soundEffects.playErrorTone();
        onShowToast?.(
          t('benchmarks.trends.invalidImportToast', {
            defaultValue: 'Invalid benchmark history JSON file.',
          }),
          'error'
        );
        return;
      }
      persist(parsed);
      soundEffects.playSuccessChime();
      onShowToast?.(
        t('benchmarks.trends.importedToast', {
          count: parsed.length,
          defaultValue: `Imported ${parsed.length} benchmark history runs.`,
        }),
        'success'
      );
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const renderDirectionBadge = (direction: TrendDirection) => {
    if (direction === 'improving') {
      return (
        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shrink-0">
          <TrendingUp size={10} />
          {t('benchmarks.trends.trendImproving', { defaultValue: 'Improving' })}
        </span>
      );
    }
    if (direction === 'declining') {
      return (
        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30 shrink-0">
          <TrendingDown size={10} />
          {t('benchmarks.trends.trendDeclining', { defaultValue: 'Declining' })}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-[var(--control-bg)] text-[var(--fg-dim)] border border-[var(--border)] shrink-0">
        {t('benchmarks.trends.trendStable', { defaultValue: 'Stable' })}
      </span>
    );
  };

  const kpiCards = [
    {
      key: 'top-ocr',
      title: t('benchmarks.trends.kpiTopOcr', { defaultValue: 'Top OCR Score' }),
      points: overallSeries.topOcrScore,
      unit: '',
      strokeColor: '#38bdf8',
      lowerIsBetter: false,
    },
    {
      key: 'top-mt',
      title: t('benchmarks.trends.kpiTopTranslator', { defaultValue: 'Top Translator Score' }),
      points: overallSeries.topTranslatorScore,
      unit: '',
      strokeColor: '#a78bfa',
      lowerIsBetter: false,
    },
    {
      key: 'ocr-p50',
      title: t('benchmarks.trends.kpiOcrP50', { defaultValue: 'Avg OCR Warm P50' }),
      points: overallSeries.avgOcrWarmP50Ms,
      unit: ' ms',
      strokeColor: '#34d399',
      lowerIsBetter: true,
    },
    {
      key: 'mt-p50',
      title: t('benchmarks.trends.kpiTranslatorP50', { defaultValue: 'Avg Translator Warm P50' }),
      points: overallSeries.avgTranslatorWarmP50Ms,
      unit: ' ms',
      strokeColor: '#fbbf24',
      lowerIsBetter: true,
    },
  ];

  return (
    <div className="space-y-4" data-testid="benchmark-trends-panel">
      <input
        ref={importFileRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleImportHistory}
      />

      {/* Top Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--control-bg)]/50 border border-[var(--border)] rounded-xl p-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <input
            type="text"
            value={customRunLabel}
            onChange={(e) => setCustomRunLabel(e.target.value)}
            placeholder={t('benchmarks.trends.labelPlaceholder', {
              defaultValue: 'Optional run label (e.g. After DirectML update)...',
            })}
            data-testid="trends-run-label-input"
            className="flex-1 min-w-[180px] max-w-[300px] px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11.5px] text-[var(--fg)] focus:outline-none focus:border-[var(--accent)]"
          />
          <button
            type="button"
            data-testid="trends-save-run-btn"
            onClick={handleSaveCurrentRun}
            className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:opacity-90 text-white text-[11.5px] font-bold flex items-center gap-1.5 cursor-pointer transition-opacity"
          >
            <BookmarkPlus size={13} />
            <span>
              {t('benchmarks.trends.saveCurrentRun', { defaultValue: 'Save Current Run' })}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => importFileRef.current?.click()}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg)] flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Upload size={12} />
            <span>{t('benchmarks.trends.importHistory', { defaultValue: 'Import' })}</span>
          </button>
          <button
            type="button"
            disabled={history.length === 0}
            onClick={handleExportHistory}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] disabled:opacity-40 border border-[var(--border)] text-[11px] font-semibold text-[var(--fg)] flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Download size={12} />
            <span>{t('benchmarks.trends.exportHistory', { defaultValue: 'Export' })}</span>
          </button>
          {history.length > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              className="px-2 py-1.5 rounded-lg bg-[var(--panel)] hover:bg-rose-500/15 border border-[var(--border)] hover:border-rose-500/40 text-[11px] font-semibold text-[var(--fg-dim)] hover:text-rose-400 flex items-center gap-1 cursor-pointer transition-colors"
              title={t('benchmarks.trends.clearHistory', { defaultValue: 'Clear history' })}
              aria-label={t('benchmarks.trends.clearHistory', { defaultValue: 'Clear history' })}
            >
              <Trash2 size={12} />
            </button>
          )}
        </div>
      </div>

      {history.length === 0 ? (
        <EmptyState
          icon={<LineChart size={32} className="text-[var(--accent)]" />}
          title={t('benchmarks.trends.emptyTitle', {
            defaultValue: 'No benchmark runs saved in trend history yet',
          })}
          description={t('benchmarks.trends.emptyDesc', {
            defaultValue:
              'Save up to 12 timestamped benchmark snapshots to track OCR/Translator quality and Warm P50 latency trends over time.',
          })}
          action={
            <button
              type="button"
              onClick={handleSaveCurrentRun}
              className="px-3.5 py-2 rounded-lg bg-[var(--accent)] text-white text-[12px] font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <BookmarkPlus size={14} />
              <span>
                {t('benchmarks.trends.saveFirstRun', {
                  defaultValue: 'Save First Run to History',
                })}
              </span>
            </button>
          }
        />
      ) : (
        <div className="space-y-4">
          {/* 4 Overall Suite Sparkline Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {kpiCards.map((card) => {
              const vals = card.points.map((p) => p.value);
              const latest = vals.length > 0 ? vals[vals.length - 1] : null;
              const delta =
                vals.length >= 2
                  ? Number((vals[vals.length - 1] - vals[0]).toFixed(1))
                  : null;
              const direction = computeTrendDirection(vals, {
                lowerIsBetter: card.lowerIsBetter,
              });
              return (
                <div
                  key={card.key}
                  className="bg-[var(--control-bg)]/55 border border-[var(--border)] rounded-xl p-3 flex flex-col gap-2"
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <span
                      className="text-[10px] leading-tight uppercase tracking-wide font-semibold text-[var(--fg-dim)]"
                      title={card.title}
                    >
                      {card.title}
                    </span>
                    {renderDirectionBadge(direction)}
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[18px] font-bold font-mono tabular-nums text-[var(--fg-heading)]">
                      {latest !== null ? `${latest}${card.unit}` : '—'}
                    </span>
                    {delta !== null && (
                      <span
                        className={`text-[11px] font-mono font-semibold ${
                          direction === 'improving'
                            ? 'text-emerald-400'
                            : direction === 'declining'
                              ? 'text-rose-400'
                              : 'text-[var(--fg-dim)]'
                        }`}
                      >
                        {formatDelta(delta, card.unit)}
                      </span>
                    )}
                  </div>
                  <SparklineSvg
                    points={card.points}
                    strokeColor={card.strokeColor}
                    unit={card.unit}
                    height={52}
                    lowerIsBetter={card.lowerIsBetter}
                  />
                </div>
              );
            })}
          </div>

          {/* Per-Engine Trend Inspector */}
          {trackedEngines.length > 0 && selectedEngineSeries && (
            <div className="bg-[var(--control-bg)]/45 border border-[var(--border)] rounded-xl p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Activity size={14} className="text-[var(--accent)]" />
                  <h4 className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                    {t('benchmarks.trends.engineInspectorTitle', {
                      defaultValue: 'Per-Engine Trend Inspector',
                    })}
                  </h4>
                </div>
                <select
                  value={effectiveSelectedEngineKey}
                  onChange={(e) => setSelectedEngineKey(e.target.value)}
                  aria-label={t('benchmarks.trends.selectEngine', {
                    defaultValue: 'Select engine to inspect trend',
                  })}
                  className="px-2.5 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11.5px] text-[var(--fg)] focus:outline-none focus:border-[var(--accent)]"
                >
                  {trackedEngines.map((eng) => (
                    <option key={`${eng.kind}:${eng.id}`} value={`${eng.kind}:${eng.id}`}>
                      [{eng.kind === 'ocr' ? 'OCR' : 'MT'}] {eng.name} ({eng.appearances})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="bg-[var(--panel)]/65 border border-[var(--border)] rounded-lg p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-[var(--fg-dim)]">
                      {t('benchmarks.trends.engineScoreSeries', {
                        defaultValue: 'Overall Score Trend',
                      })}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-[var(--fg-heading)]">
                        {selectedEngineSeries.latestScore ?? '—'}
                      </span>
                      <span className="font-mono text-[10.5px] text-[var(--fg-dim)]">
                        ({formatDelta(selectedEngineSeries.scoreDeltaFromFirst, '')})
                      </span>
                    </div>
                  </div>
                  <SparklineSvg
                    points={selectedEngineSeries.scorePoints}
                    strokeColor="var(--accent)"
                    unit=""
                    height={68}
                    viewBoxWidth={420}
                  />
                </div>

                <div className="bg-[var(--panel)]/65 border border-[var(--border)] rounded-lg p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-[var(--fg-dim)]">
                      {t('benchmarks.trends.engineLatencySeries', {
                        defaultValue: 'Warm P50 Latency Trend',
                      })}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-[var(--fg-heading)]">
                        {selectedEngineSeries.latestWarmP50Ms !== null
                          ? `${selectedEngineSeries.latestWarmP50Ms} ms`
                          : '—'}
                      </span>
                      <span className="font-mono text-[10.5px] text-[var(--fg-dim)]">
                        ({formatDelta(selectedEngineSeries.latencyDeltaFromFirstMs, ' ms')})
                      </span>
                    </div>
                  </div>
                  <SparklineSvg
                    points={selectedEngineSeries.warmP50Points}
                    strokeColor="#34d399"
                    unit=" ms"
                    height={68}
                    viewBoxWidth={420}
                    lowerIsBetter
                  />
                </div>
              </div>
            </div>
          )}

          {/* Saved Runs Timeline */}
          <div className="border border-[var(--border)] rounded-xl overflow-hidden">
            <div className="px-3.5 py-2 bg-[var(--panel)] border-b border-[var(--border)] flex items-center justify-between text-[11px] font-semibold text-[var(--fg-dim)]">
              <span className="flex items-center gap-1.5">
                <Clock size={12} className="text-[var(--accent)]" />
                {t('benchmarks.trends.savedRunsTitle', {
                  defaultValue: 'Saved Runs Timeline',
                })}
              </span>
              <span className="font-mono">
                {history.length} / {MAX_BENCHMARK_HISTORY_ENTRIES}
              </span>
            </div>
            <div className="divide-y divide-[var(--border)]/60 max-h-[220px] overflow-y-auto" data-testid="trends-runs-list">
              {history
                .slice()
                .reverse()
                .map((entry) => (
                  <div
                    key={entry.id}
                    className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-[var(--panel-hover)]/45 transition-colors text-[11.5px]"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[var(--fg-heading)] truncate">
                        {entry.label}
                      </div>
                      <div className="text-[10.5px] text-[var(--fg-dim)] font-mono flex flex-wrap items-center gap-2">
                        <span>{entry.timestampIso.slice(0, 16).replace('T', ' ')}</span>
                        <span>•</span>
                        <span>
                          OCR: {entry.testedOcrCount} ({entry.topOcrScore ?? '—'})
                        </span>
                        <span>•</span>
                        <span>
                          MT: {entry.testedTranslatorCount} ({entry.topTranslatorScore ?? '—'})
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          const json = serializeEnhancedSnapshotJson(
                            entry.rows,
                            entry.label,
                            entry.timestampIso
                          );
                          onUseRunAsBaseline(json, entry.label);
                        }}
                        className="px-2.5 py-1 rounded-md bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg)] flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <GitCompareArrows size={11} className="text-[var(--accent)]" />
                        <span>
                          {t('benchmarks.trends.setAsBaseline', {
                            defaultValue: 'Set as Baseline (A)',
                          })}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteEntry(entry.id)}
                        className="p-1.5 rounded-md bg-[var(--control-bg)] hover:bg-rose-500/15 border border-[var(--border)] hover:border-rose-500/40 text-[var(--fg-dim)] hover:text-rose-400 cursor-pointer transition-colors"
                        title={t('common.delete', { defaultValue: 'Delete' })}
                        aria-label={t('common.delete', { defaultValue: 'Delete' })}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
