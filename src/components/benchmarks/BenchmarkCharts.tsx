import React from 'react';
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

const SERIES_COLORS = ['#d97757', '#38bdf8', '#10b981', '#a855f7'];

export function getSeriesColor(index: number): string {
  return SERIES_COLORS[index % SERIES_COLORS.length];
}

export const EngineRadarChart: React.FC<EngineRadarChartProps> = ({
  axes,
  series,
  size = 380,
}) => {
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.355;
  const levels = [25, 50, 75, 100];
  const n = axes.length;

  const getPoint = (axisIdx: number, valPct: number) => {
    const angle = (Math.PI * 2 * axisIdx) / n - Math.PI / 2;
    const r = (Math.max(0, Math.min(100, valPct)) / 100) * radius;
    return {
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle),
    };
  };

  if (series.length === 0) {
    return (
      <div className="flex items-center justify-center flex-1 min-h-[260px] w-full text-[12px] text-[var(--fg-dim)] border border-dashed border-[var(--border)] rounded-lg px-4 text-center">
        Zaznacz co najmniej jeden przetestowany silnik w tabeli poniżej, aby porównać profile.
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-between gap-2 w-full flex-1 min-h-0">
      <div className="w-full flex-1 flex items-center justify-center min-h-[260px]">
        <svg
          viewBox={`-68 0 ${size + 136} ${size}`}
          className="w-full max-w-[740px] max-h-[500px] h-auto select-none overflow-visible"
          role="img"
          aria-label="Wykres radarowy porównujący silniki"
        >
          {/* Concentric grid polygons */}
          {levels.map((lvl) => {
            const pts = axes
              .map((_, idx) => {
                const p = getPoint(idx, lvl);
                return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
              })
              .join(' ');
            return (
              <polygon
                key={lvl}
                points={pts}
                fill="none"
                stroke="var(--border)"
                strokeWidth={lvl === 100 ? 1.4 : 0.9}
                strokeDasharray={lvl === 100 ? undefined : '3 3'}
              />
            );
          })}

          {/* Axis spokes & labels */}
          {axes.map((label, idx) => {
            const outer = getPoint(idx, 100);
            const labelPt = getPoint(idx, 120);
            const textAnchor =
              Math.abs(labelPt.x - cx) < 12
                ? 'middle'
                : labelPt.x > cx
                  ? 'start'
                  : 'end';
            const dy = labelPt.y < cy - radius * 0.85 ? -6 : labelPt.y > cy + radius * 0.85 ? 7 : 0;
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
                  className="text-[11px] font-semibold"
                >
                  {label}
                </text>
              </g>
            );
          })}

          {/* Series Polygons */}
          {series.map((s) => {
            const pts = s.values
              .map((v, idx) => {
                const p = getPoint(idx, v);
                return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
              })
              .join(' ');

            return (
              <g key={s.id}>
                <polygon
                  points={pts}
                  fill={s.color}
                  fillOpacity={0.16}
                  stroke={s.color}
                  strokeWidth={2.4}
                />
                {s.values.map((v, idx) => {
                  const p = getPoint(idx, v);
                  return (
                    <circle
                      key={`${s.id}-${idx}`}
                      cx={p.x}
                      cy={p.y}
                      r={4}
                      fill={s.color}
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

      {/* Clean Legend */}
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 px-2 pt-1">
        {series.map((s) => (
          <div
            key={s.id}
            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--fg-heading)]"
          >
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: s.color }}
            />
            <span className="truncate max-w-[220px]">{s.name}</span>
          </div>
        ))}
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
  yLabel = 'Wynik jakości (0–100 pkt)',
}) => {
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  const [latencyMode, setLatencyMode] = React.useState<'warm_p50' | 'avg_cold'>('warm_p50');

  const hasWarmBreakdown = React.useMemo(
    () => points.some((p) => (p.warmP50Ms ?? 0) > 0 && (p.coldStartMs ?? 0) > 0),
    [points]
  );

  const effectivePoints = React.useMemo(
    () =>
      points.map((p) => ({
        ...p,
        latencyMs:
          latencyMode === 'warm_p50'
            ? (p.warmP50Ms ?? p.latencyMs)
            : (p.avgLatencyMs ?? p.latencyMs),
      })),
    [points, latencyMode]
  );

  const resolvedXLabel =
    xLabel ||
    (latencyMode === 'warm_p50'
      ? 'Opóźnienie Warm P50 (ms — po rozgrzewce modelu, skala √)'
      : 'Średnia arytmetyczna z Cold Start (ms — zawiera start modelu, skala √)');

  const layout = React.useMemo(() => computeScatterLayout(effectivePoints), [effectivePoints]);

  const getCategoryColor = (cat: string) => {
    if (cat === 'offline') return '#10b981';
    if (cat === 'web_free') return '#38bdf8';
    if (cat === 'llm') return '#a855f7';
    return '#f59e0b';
  };

  if (points.length === 0) {
    return (
      <div className="flex items-center justify-center h-[240px] text-[12px] text-[var(--fg-dim)] border border-dashed border-[var(--border)] rounded-lg">
        Brak przetestowanych silników do wyświetlenia na wykresie.
      </div>
    );
  }

  const hoveredPoint = hoveredId
    ? layout.points.find((p) => p.id === hoveredId) || null
    : null;

  return (
    <div className="flex flex-col gap-2.5 w-full" data-testid="latency-quality-scatter">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
        <div className="flex items-center gap-1 bg-[var(--control-bg)] p-0.5 rounded-lg border border-[var(--border)]">
          <button
            type="button"
            data-testid="scatter-mode-warm"
            onClick={() => setLatencyMode('warm_p50')}
            className={`px-2 py-0.5 rounded-md font-bold transition-colors cursor-pointer ${
              latencyMode === 'warm_p50'
                ? 'bg-[var(--accent)] text-white'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
            }`}
          >
            Warm P50 (Stabilny)
          </button>
          <button
            type="button"
            data-testid="scatter-mode-cold"
            onClick={() => setLatencyMode('avg_cold')}
            className={`px-2 py-0.5 rounded-md font-bold transition-colors cursor-pointer ${
              latencyMode === 'avg_cold'
                ? 'bg-[var(--accent)] text-white'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
            }`}
          >
            Śr. z Cold Start
          </button>
        </div>
        {hasWarmBreakdown && latencyMode === 'warm_p50' && (
          <span className="text-[10px] font-mono text-emerald-400">
            Oddzielono skoki ładowania modeli (Cold Start)
          </span>
        )}
      </div>
      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="w-full h-auto select-none overflow-visible"
          role="img"
          aria-label="Wykres rozrzutu Jakość kontra Opóźnienie"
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
            fill="var(--accent)"
            className="text-[8px] font-bold uppercase tracking-wider"
          >
            <tspan x={layout.liveHudZone.labelX} dy="0">
              Live HUD
            </tspan>
            <tspan x={layout.liveHudZone.labelX} dy="9.5" className="font-mono opacity-85">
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
            {yLabel}
          </text>

          {/* Engine points with collision-free labels */}
          {layout.points.map((pt) => {
            const col = getCategoryColor(pt.category);
            const isHovered = hoveredId === pt.id;
            const { placement } = pt;

            return (
              <g
                key={pt.id}
                className="cursor-pointer"
                onClick={() => onSelectPoint?.(pt.id)}
                onMouseEnter={() => setHoveredId(pt.id)}
                onMouseLeave={() => setHoveredId((prev) => (prev === pt.id ? null : prev))}
                role="button"
                tabIndex={0}
                aria-label={`${pt.name}: ${pt.score} pkt, ${pt.latencyMs} ms`}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectPoint?.(pt.id);
                  }
                }}
              >
                {placement.hasLeader && (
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
                  <title>{`${pt.name}: ${pt.score} pkt (${pt.latencyMs} ms)`}</title>
                </circle>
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
            Offline
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#38bdf8]" />
            Web Free
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#a855f7]" />
            LLM
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#f59e0b]" />
            Klucz API
          </span>
        </div>

        <div className="font-mono text-[10px] text-[var(--fg)]">
          {hoveredPoint ? (
            <span>
              <strong className="text-[var(--fg-heading)]">{hoveredPoint.name}</strong>
              {`: ${hoveredPoint.score} pkt • Warm P50: ${hoveredPoint.warmP50Ms ?? hoveredPoint.latencyMs} ms`}
              {hoveredPoint.coldStartMs ? ` • Cold Start: ${hoveredPoint.coldStartMs} ms` : ''}
              {hoveredPoint.coveragePct !== undefined ? ` • Pokrycie: ${hoveredPoint.coveragePct}%` : ''}
            </span>
          ) : (
            <span className="text-[var(--fg-dim)]">
              Kliknij punkt, aby porównać (pierścień = aktywny)
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
