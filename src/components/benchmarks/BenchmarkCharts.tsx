import React from 'react';
import { useTranslation } from '../../i18n';
import { computeScatterLayout } from './scatterChartLayout';

export interface RadarSeries {
  id: string;
  name: string;
  color: string;
  values: number[]; // 0..100 for each axis
}

export interface EngineRadarChartProps {
  axes: string[];
  series: RadarSeries[];
  size?: number;
}

const SERIES_DASHES = [undefined, '6 3', '2 3', '10 3'];

export const EngineRadarChart: React.FC<EngineRadarChartProps> = ({
  axes,
  series,
  size = 380,
}) => {
  const { t } = useTranslation();
  const [hoveredSeriesId, setHoveredSeriesId] = React.useState<string | null>(null);
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.33;
  const levels = [25, 50, 75, 100];
  const n = axes.length;

  const getPoint = (axisIdx: number, valPct: number, clamp = true) => {
    const angle = (Math.PI * 2 * axisIdx) / n - Math.PI / 2;
    const effectivePct = clamp ? Math.max(0, Math.min(100, valPct)) : valPct;
    const r = (effectivePct / 100) * radius;
    return {
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle),
    };
  };

  if (series.length === 0) {
    return (
      <div className="flex items-center justify-center flex-1 min-h-[260px] w-full text-[12px] text-[var(--fg-dim)] border border-dashed border-[var(--border)] rounded-lg px-4 text-center">
        {t('benchmarks.radarEmptyHint', {
          defaultValue:
            'Select at least one tested engine in the table below to compare profiles.',
        })}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-between gap-1.5 w-full flex-1 min-h-0">
      <div dir="ltr" className="w-full flex-1 flex items-center justify-center min-h-[190px]">
        <svg
          viewBox={`-104 -34 ${size + 208} ${size + 58}`}
          className="w-full max-w-[680px] max-h-[250px] h-auto select-none overflow-visible"
          role="img"
          aria-label={t('benchmarks.radarAriaLabel', {
            defaultValue: 'Radar chart comparing engine profiles',
          })}
        >
          {/* Concentric grid polygons */}
          {levels.map((lvl) => {
            const pts = axes
              .map((_, idx) => {
                const p = getPoint(idx, lvl);
                return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
              })
              .join(' ');
            const tickPt = getPoint(0, lvl);
            return (
              <g key={lvl}>
                <polygon
                  points={pts}
                  fill="none"
                  stroke="var(--border)"
                  strokeWidth={lvl === 100 ? 1.4 : 0.9}
                  strokeDasharray={lvl === 100 ? undefined : '3 3'}
                />
                {(lvl === 50 || lvl === 100) && (
                  <text
                    x={tickPt.x + 5}
                    y={tickPt.y + 3}
                    fill="var(--fg-dim)"
                    className="text-[11px] font-mono tabular-nums"
                  >
                    {lvl}
                  </text>
                )}
              </g>
            );
          })}

          {/* Axis spokes & well-padded labels (zero vertex overlap) */}
          {axes.map((label, idx) => {
            const outer = getPoint(idx, 100);
            const labelPt = getPoint(idx, 124, false);
            const textAnchor =
              Math.abs(labelPt.x - cx) < 12
                ? 'middle'
                : labelPt.x > cx
                  ? 'start'
                  : 'end';
            const dy = labelPt.y < cy - radius * 0.9 ? -4 : labelPt.y > cy + radius * 0.9 ? 4 : 0;
            return (
              <g key={label}>
                <line
                  x1={cx}
                  y1={cy}
                  x2={outer.x}
                  y2={outer.y}
                  stroke="var(--border)"
                  strokeWidth={1}
                />
                <text
                  x={labelPt.x}
                  y={labelPt.y + dy}
                  textAnchor={textAnchor}
                  dominantBaseline="middle"
                  fill="var(--fg)"
                  className="text-[12.5px] font-semibold"
                >
                  {label}
                </text>
              </g>
            );
          })}

          {/* Series Polygons (ordered so hovered series renders on top) */}
          {[...series]
            .sort((a, b) =>
              a.id === hoveredSeriesId ? 1 : b.id === hoveredSeriesId ? -1 : 0
            )
            .map((s) => {
              const origIdx = series.findIndex((x) => x.id === s.id);
              const isHighlighted = hoveredSeriesId === s.id;
              const isDimmed = hoveredSeriesId !== null && !isHighlighted;
              const pts = s.values
                .map((v, idx) => {
                  const p = getPoint(idx, v);
                  return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                })
                .join(' ');

              return (
                <g
                  key={s.id}
                  onMouseEnter={() => setHoveredSeriesId(s.id)}
                  onMouseLeave={() => setHoveredSeriesId((prev) => (prev === s.id ? null : prev))}
                  className="cursor-pointer transition-opacity"
                >
                  <polygon
                    points={pts}
                    fill={s.color}
                    fillOpacity={isHighlighted ? 0.2 : isDimmed ? 0.02 : 0.07}
                    stroke={s.color}
                    strokeOpacity={isDimmed ? 0.22 : 0.98}
                    strokeWidth={isHighlighted ? 3.2 : 2.3}
                    strokeDasharray={SERIES_DASHES[origIdx % SERIES_DASHES.length]}
                  />
                  {s.values.map((v, idx) => {
                    const p = getPoint(idx, v);
                    return (
                      <circle
                        key={`${s.id}-${idx}`}
                        cx={p.x}
                        cy={p.y}
                        r={isHighlighted ? 4.8 : 3.8}
                        fill={s.color}
                        fillOpacity={isDimmed ? 0.3 : 1}
                        stroke="var(--panel)"
                        strokeWidth={1.3}
                      >
                        <title>{`${s.name} — ${axes[idx]}: ${v}/100`}</title>
                      </circle>
                    );
                  })}
                </g>
              );
            })}
        </svg>
      </div>

      {/* Interactive Legend (hover isolates series on overlapping polygons) */}
      <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 px-2 pt-1">
        {series.map((s) => {
          const isHighlighted = hoveredSeriesId === s.id;
          const isDimmed = hoveredSeriesId !== null && !isHighlighted;
          return (
            <button
              key={s.id}
              type="button"
              onMouseEnter={() => setHoveredSeriesId(s.id)}
              onMouseLeave={() => setHoveredSeriesId((prev) => (prev === s.id ? null : prev))}
              onFocus={() => setHoveredSeriesId(s.id)}
              onBlur={() => setHoveredSeriesId((prev) => (prev === s.id ? null : prev))}
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold transition-all cursor-pointer border ${
                isHighlighted
                  ? 'bg-[var(--control-bg)] border-[var(--border-strong)] text-[var(--fg-heading)]'
                  : isDimmed
                    ? 'border-transparent text-[var(--fg-dim)] opacity-45'
                    : 'border-transparent text-[var(--fg-heading)] hover:bg-[var(--control-bg)]/60'
              }`}
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: s.color }}
              />
              <span className="truncate max-w-[200px]">{s.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export interface ScatterPoint {
  id: string;
  name: string;
  latencyMs: number;
  score: number;
  category: string;
  isSelected?: boolean;
  warmP50Ms?: number;
  coldStartMs?: number | null;
  avgLatencyMs?: number;
  coveragePct?: number;
  role?: 'ocr' | 'layout_detector';
}

export interface LatencyQualityScatterChartProps {
  points: ScatterPoint[];
  onSelectPoint?: (id: string) => void;
  xLabel?: string;
  yLabel?: string;
}

export const LatencyQualityScatterChart: React.FC<LatencyQualityScatterChartProps> = ({
  points,
  onSelectPoint,
  xLabel,
  yLabel,
}) => {
  const { t } = useTranslation();
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  const [latencyMode, setLatencyMode] = React.useState<'warm_p50' | 'avg_cold'>('warm_p50');
  const [labelMode, setLabelMode] = React.useState<'auto' | 'all' | 'focus'>('auto');
  const [zoomLiveHud, setZoomLiveHud] = React.useState<boolean>(false);

  const hasWarmBreakdown = React.useMemo(
    () => points.some((p) => (p.warmP50Ms ?? 0) > 0 && (p.coldStartMs ?? 0) > 0),
    [points]
  );

  const effectivePoints = React.useMemo(() => {
    const mapped = points.map((p) => ({
      ...p,
      latencyMs:
        latencyMode === 'warm_p50'
          ? (p.warmP50Ms ?? p.latencyMs)
          : (p.avgLatencyMs ?? p.latencyMs),
    }));
    if (zoomLiveHud) {
      const fast = mapped.filter((p) => p.latencyMs <= 550);
      if (fast.length >= 2) return fast;
    }
    return mapped;
  }, [points, latencyMode, zoomLiveHud]);

  const hasFastCluster = React.useMemo(
    () =>
      points.filter((p) => (p.warmP50Ms ?? p.latencyMs) <= 550).length >= 2 &&
      points.some((p) => (p.warmP50Ms ?? p.latencyMs) > 650),
    [points]
  );

  const resolvedYLabel =
    yLabel || t('benchmarks.scatterYLabel', { defaultValue: 'Quality score (0–100 pts)' });

  const resolvedXLabel =
    xLabel ||
    (latencyMode === 'warm_p50'
      ? t('benchmarks.scatterXWarm', {
          defaultValue: 'Warm P50 latency (ms, after model warmup, √ scale)',
        })
      : t('benchmarks.scatterXCold', {
          defaultValue: 'Mean latency incl. Cold Start (ms, √ scale)',
        }));

  const layout = React.useMemo(() => computeScatterLayout(effectivePoints), [effectivePoints]);

  const effectiveFocusLabels =
    labelMode === 'focus' || (labelMode === 'auto' && layout.points.length > 12);

  const getCategoryColor = (cat: string) => {
    if (cat === 'offline') return '#10b981';
    if (cat === 'web_free') return '#38bdf8';
    if (cat === 'llm') return '#a855f7';
    return '#b45309';
  };

  if (points.length === 0) {
    return (
      <div className="flex items-center justify-center h-[240px] text-[12px] text-[var(--fg-dim)] border border-dashed border-[var(--border)] rounded-lg">
        {t('benchmarks.scatterEmptyHint', {
          defaultValue: 'No tested engines to display on the chart.',
        })}
      </div>
    );
  }

  const hoveredPoint = hoveredId
    ? layout.points.find((p) => p.id === hoveredId) || null
    : null;

  return (
    <div className="flex flex-col gap-2.5 w-full" data-testid="latency-quality-scatter">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1 bg-[var(--control-bg)] p-0.5 rounded-lg border border-[var(--border)]">
            <button
              type="button"
              data-testid="scatter-mode-warm"
              onClick={() => setLatencyMode('warm_p50')}
              className={`px-2 py-0.5 rounded-md font-semibold transition-colors cursor-pointer ${
                latencyMode === 'warm_p50'
                  ? 'bg-[var(--panel)] text-[var(--fg-heading)] shadow-xs border border-[var(--border-strong)]'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)] border border-transparent'
              }`}
            >
              {t('benchmarks.scatterWarmP50', { defaultValue: 'Warm P50 (Steady)' })}
            </button>
            <button
              type="button"
              data-testid="scatter-mode-cold"
              onClick={() => setLatencyMode('avg_cold')}
              className={`px-2 py-0.5 rounded-md font-semibold transition-colors cursor-pointer ${
                latencyMode === 'avg_cold'
                  ? 'bg-[var(--panel)] text-[var(--fg-heading)] shadow-xs border border-[var(--border-strong)]'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg)] border border-transparent'
              }`}
            >
              {t('benchmarks.scatterAvgCold', { defaultValue: 'Avg incl. Cold Start' })}
            </button>
          </div>

          {hasFastCluster && (
            <button
              type="button"
              data-testid="scatter-zoom-fast-btn"
              onClick={() => setZoomLiveHud((z) => !z)}
              className={`px-2 py-0.5 rounded-md font-semibold border transition-colors cursor-pointer ${
                zoomLiveHud
                  ? 'bg-[var(--panel)] border-[var(--border-strong)] text-[var(--fg-heading)]'
                  : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
            >
              {zoomLiveHud
                ? t('benchmarks.scatterZoomAll', { defaultValue: 'Reset zoom' })
                : t('benchmarks.scatterZoomFast', { defaultValue: 'Zoom <550ms' })}
            </button>
          )}

          {layout.points.length > 8 && (
            <button
              type="button"
              data-testid="scatter-declutter-btn"
              onClick={() =>
                setLabelMode((prev) =>
                  prev === 'all' ? 'focus' : 'all'
                )
              }
              className={`px-2 py-0.5 rounded-md font-semibold border transition-colors cursor-pointer ${
                effectiveFocusLabels
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
            >
              {effectiveFocusLabels
                ? t('benchmarks.scatterLabelsClean', { defaultValue: 'Labels: Clean' })
                : t('benchmarks.scatterLabelsAll', { defaultValue: 'Labels: All' })}
            </button>
          )}
        </div>

        {hasWarmBreakdown && latencyMode === 'warm_p50' && (
          <span className="text-[10px] text-[var(--fg-dim)]">
            {t('benchmarks.scatterColdSeparated', {
              defaultValue: 'Cold-start spikes isolated',
            })}
          </span>
        )}
      </div>

      <div dir="ltr" className="relative w-full">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="w-full max-h-[215px] h-auto select-none overflow-visible"
          role="img"
          aria-label={t('benchmarks.scatterAriaLabel', {
            defaultValue: 'Scatter chart of Quality versus Latency',
          })}
        >
          {/* Horizontal grid lines */}
          {layout.yTicks.map((tick) => (
            <g key={tick.value}>
              <line
                x1={layout.padL}
                y1={tick.pos}
                x2={layout.width - layout.padR}
                y2={tick.pos}
                stroke="var(--border)"
                strokeDasharray="3 3"
                strokeWidth={0.9}
              />
              <text
                x={layout.padL - 7}
                y={tick.pos}
                textAnchor="end"
                dominantBaseline="middle"
                fill="var(--fg-dim)"
                className="text-[9.5px] font-mono"
              >
                {tick.label}
              </text>
            </g>
          ))}

          {/* Vertical latency grid lines */}
          {layout.xTicks.map((tick) => (
            <g key={tick.value}>
              <line
                x1={tick.pos}
                y1={layout.padT}
                x2={tick.pos}
                y2={layout.height - layout.padB}
                stroke="var(--border)"
                strokeDasharray="3 3"
                strokeWidth={0.9}
              />
              <text
                x={tick.pos}
                y={layout.height - layout.padB + 14}
                textAnchor="middle"
                fill="var(--fg-dim)"
                className="text-[9.5px] font-mono"
              >
                {tick.label}
              </text>
            </g>
          ))}

          {/* Plot baseline axes */}
          <line
            x1={layout.padL}
            y1={layout.height - layout.padB}
            x2={layout.width - layout.padR}
            y2={layout.height - layout.padB}
            stroke="var(--border-strong)"
            strokeWidth={1}
          />
          <line
            x1={layout.padL}
            y1={layout.padT}
            x2={layout.padL}
            y2={layout.height - layout.padB}
            stroke="var(--border-strong)"
            strokeWidth={1}
          />

          {/* Sweet-spot highlight zone (<160ms & >=89 score) */}
          <rect
            x={layout.liveHudZone.x}
            y={layout.liveHudZone.y}
            width={layout.liveHudZone.w}
            height={layout.liveHudZone.h}
            fill="var(--accent)"
            fillOpacity={0.07}
            stroke="var(--accent)"
            strokeOpacity={0.28}
            strokeDasharray="4 2"
            rx={6}
          />
          <text
            x={layout.liveHudZone.labelX}
            y={layout.liveHudZone.labelY}
            fill="var(--fg-heading)"
            className="text-[8.5px] font-bold tracking-wide"
          >
            <tspan x={layout.liveHudZone.labelX} dy="0">
              {t('benchmarks.scatterLiveHudLabel', { defaultValue: 'LIVE HUD' })}
            </tspan>
            <tspan x={layout.liveHudZone.labelX} dy="9.5" className="font-mono text-[var(--accent)]">
              &lt;160ms
            </tspan>
          </text>

          {/* Axes labels */}
          <text
            x={layout.padL + layout.plotW / 2}
            y={layout.height - 6}
            textAnchor="middle"
            fill="var(--fg-dim)"
            className="text-[10px] font-medium"
          >
            {resolvedXLabel}
          </text>
          <text
            x={13}
            y={layout.padT + layout.plotH / 2}
            textAnchor="middle"
            fill="var(--fg-dim)"
            transform={`rotate(-90, 13, ${layout.padT + layout.plotH / 2})`}
            className="text-[10px] font-medium"
          >
            {resolvedYLabel}
          </text>

          {/* Engine points with decluttered or full labels */}
          {layout.points.map((pt, idx) => {
            const col = getCategoryColor(pt.category);
            const isHovered = hoveredId === pt.id;
            const { placement } = pt;
            const showLabel =
              !effectiveFocusLabels || pt.isSelected || isHovered || idx < 3;

            return (
              <g
                key={pt.id}
                className="cursor-pointer"
                onClick={() => onSelectPoint?.(pt.id)}
                onMouseEnter={() => setHoveredId(pt.id)}
                onMouseLeave={() => setHoveredId((prev) => (prev === pt.id ? null : prev))}
                role="button"
                tabIndex={0}
                aria-label={`${pt.name}: ${pt.score} pts, ${pt.latencyMs} ms`}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectPoint?.(pt.id);
                  }
                }}
              >
                {showLabel && placement.hasLeader && (
                  <line
                    x1={pt.cx}
                    y1={pt.cy}
                    x2={placement.leaderTargetX}
                    y2={placement.leaderTargetY}
                    stroke="var(--border-strong)"
                    strokeWidth={0.9}
                    strokeDasharray="2 1.5"
                  />
                )}
                {(pt.isSelected || isHovered) && (
                  <circle
                    cx={pt.cx}
                    cy={pt.cy}
                    r={pt.isSelected ? 8.5 : 7.5}
                    fill="none"
                    stroke={pt.isSelected ? 'var(--fg-heading)' : col}
                    strokeWidth={pt.isSelected ? 1.6 : 1.2}
                    strokeOpacity={pt.isSelected ? 1 : 0.75}
                  />
                )}
                <circle
                  cx={pt.cx}
                  cy={pt.cy}
                  r={pt.isSelected || isHovered ? 5.2 : 4.2}
                  fill={col}
                  stroke="var(--panel)"
                  strokeWidth={1.3}
                >
                  <title>{`${pt.name}: ${pt.score} pts (${pt.latencyMs} ms)`}</title>
                </circle>
                {showLabel && (
                  <text
                    x={placement.lx}
                    y={placement.ly}
                    textAnchor={placement.anchor}
                    fill={pt.isSelected || isHovered ? 'var(--fg-heading)' : 'var(--fg)'}
                    className={`text-[9.5px] ${
                      pt.isSelected || isHovered ? 'font-bold' : 'font-medium opacity-90'
                    }`}
                  >
                    {placement.shortName}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Category legend & active point readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[var(--border)]/60 text-[10px]">
        <div className="flex flex-wrap items-center gap-2.5 text-[var(--fg-dim)]">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#10b981]" />
            {t('benchmarks.catOffline', { defaultValue: 'Offline' })}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#38bdf8]" />
            {t('benchmarks.catWebFree', { defaultValue: 'Web Free' })}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#a855f7]" />
            LLM
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#b45309]" />
            {t('benchmarks.catApiKey', { defaultValue: 'API Key' })}
          </span>
        </div>

        <div className="text-[10px] text-[var(--fg)]">
          {hoveredPoint ? (
            <span className="font-mono">
              <strong className="text-[var(--fg-heading)]">{hoveredPoint.name}</strong>
              {`: ${hoveredPoint.score} ${t('benchmarks.ptsShort', { defaultValue: 'pts' })} • Warm P50: ${hoveredPoint.warmP50Ms ?? hoveredPoint.latencyMs} ms`}
              {hoveredPoint.coldStartMs ? ` • Cold Start: ${hoveredPoint.coldStartMs} ms` : ''}
              {hoveredPoint.coveragePct !== undefined
                ? ` • ${t('benchmarks.coverageShort', { defaultValue: 'Coverage' })}: ${hoveredPoint.coveragePct}%`
                : ''}
            </span>
          ) : (
            <span className="text-[var(--fg-dim)]">
              {t('benchmarks.scatterClickHint', {
                defaultValue: 'Click a point to compare (ring = active)',
              })}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
