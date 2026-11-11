import React from 'react';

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
  size = 310,
}) => {
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.34;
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

  return (
    <div className="flex flex-col items-center gap-3 w-full">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="w-full max-w-[330px] h-auto select-none overflow-visible"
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
          const labelPt = getPoint(idx, 123);
          const textAnchor =
            Math.abs(labelPt.x - cx) < 12
              ? 'middle'
              : labelPt.x > cx
                ? 'start'
                : 'end';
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
                y={labelPt.y}
                textAnchor={textAnchor}
                dominantBaseline="middle"
                fill="var(--fg)"
                className="text-[10px] font-semibold"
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
                fillOpacity={0.18}
                stroke={s.color}
                strokeWidth={2.2}
              />
              {s.values.map((v, idx) => {
                const p = getPoint(idx, v);
                return (
                  <circle
                    key={`${s.id}-${idx}`}
                    cx={p.x}
                    cy={p.y}
                    r={3.5}
                    fill={s.color}
                    stroke="var(--panel)"
                    strokeWidth={1.2}
                  >
                    <title>{`${s.name} — ${axes[idx]}: ${v}/100`}</title>
                  </circle>
                );
              })}
            </g>
          );
        })}
      </svg>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-center gap-3 px-2">
        {series.map((s) => (
          <div
            key={s.id}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg)] bg-[var(--control-bg)] px-2.5 py-1 rounded-lg border border-[var(--border)]"
          >
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: s.color }}
            />
            <span className="truncate max-w-[160px]">{s.name}</span>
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
  xLabel = 'Średnie opóźnienie P50 (ms — mniej = szybciej)',
  yLabel = 'Wynik jakości (0–100 pkt)',
}) => {
  const width = 540;
  const height = 250;
  const padL = 44;
  const padR = 24;
  const padT = 22;
  const padB = 38;

  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxLat = Math.max(450, ...points.map((p) => p.latencyMs));
  const minScore = Math.min(68, ...points.map((p) => p.score - 2));
  const maxScore = 100;

  const getX = (lat: number) => padL + (Math.min(maxLat, lat) / maxLat) * plotW;
  const getY = (sc: number) =>
    padT + plotH - ((Math.max(minScore, sc) - minScore) / (maxScore - minScore)) * plotH;

  const getCategoryColor = (cat: string) => {
    if (cat === 'offline') return '#10b981';
    if (cat === 'web_free') return '#38bdf8';
    if (cat === 'llm') return '#a855f7';
    return '#f59e0b';
  };

  return (
    <div className="flex flex-col gap-2 w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto select-none overflow-visible"
        role="img"
        aria-label="Wykres rozrzutu Jakość kontra Opóźnienie"
      >
        {/* Horizontal grid lines */}
        {[75, 85, 90, 95, 100].map((sc) => {
          if (sc < minScore) return null;
          const y = getY(sc);
          return (
            <g key={sc}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="var(--border)"
                strokeDasharray="3 3"
                strokeWidth={0.9}
              />
              <text
                x={padL - 6}
                y={y}
                textAnchor="end"
                dominantBaseline="middle"
                fill="var(--fg-dim)"
                className="text-[9.5px] font-mono"
              >
                {sc}
              </text>
            </g>
          );
        })}

        {/* Vertical latency grid lines */}
        {[50, 100, 200, 300, 400, 500].map((ms) => {
          if (ms > maxLat) return null;
          const x = getX(ms);
          return (
            <g key={ms}>
              <line
                x1={x}
                y1={padT}
                x2={x}
                y2={height - padB}
                stroke="var(--border)"
                strokeDasharray="3 3"
                strokeWidth={0.9}
              />
              <text
                x={x}
                y={height - padB + 13}
                textAnchor="middle"
                fill="var(--fg-dim)"
                className="text-[9.5px] font-mono"
              >
                {ms}ms
              </text>
            </g>
          );
        })}

        {/* Sweet-spot highlight zone (<160ms & >=90 score) */}
        <rect
          x={padL}
          y={getY(100)}
          width={Math.max(0, getX(160) - padL)}
          height={Math.max(0, getY(89) - getY(100))}
          fill="var(--accent)"
          fillOpacity={0.07}
          stroke="var(--accent)"
          strokeOpacity={0.25}
          strokeDasharray="4 2"
          rx={6}
        />
        <text
          x={padL + 6}
          y={padT + 11}
          fill="var(--accent)"
          className="text-[9px] font-bold uppercase tracking-wider"
        >
          Strefa Live HUD (&lt;160ms)
        </text>

        {/* Axes labels */}
        <text
          x={padL + plotW / 2}
          y={height - 4}
          textAnchor="middle"
          fill="var(--fg-dim)"
          className="text-[10px] font-medium"
        >
          {xLabel}
        </text>
        <text
          x={12}
          y={padT + plotH / 2}
          textAnchor="middle"
          fill="var(--fg-dim)"
          transform={`rotate(-90, 12, ${padT + plotH / 2})`}
          className="text-[10px] font-medium"
        >
          {yLabel}
        </text>

        {/* Engine points with collision-free label placement */}
        {(() => {
          const placedRects: { x1: number; y1: number; x2: number; y2: number }[] = [];
          // Sort selected points first so their labels get priority placement
          const orderedPoints = [...points].sort((a, b) =>
            a.isSelected === b.isSelected ? b.score - a.score : a.isSelected ? -1 : 1
          );

          const labelPlacements = new Map<
            string,
            { lx: number; ly: number; anchor: 'start' | 'end'; hasLeader: boolean }
          >();

          for (const pt of orderedPoints) {
            const cx = getX(pt.latencyMs);
            const cy = getY(pt.score);
            const shortName = pt.name.split(' (')[0];
            const estWidth = Math.max(46, shortName.length * 5.4);
            const estHeight = 10.5;

            const preferLeft = cx + estWidth + 12 > width - padR;
            const candidateOffsets: { dx: number; dy: number; anchor: 'start' | 'end' }[] = preferLeft
              ? [
                  { dx: -8, dy: 3, anchor: 'end' },
                  { dx: -8, dy: -8, anchor: 'end' },
                  { dx: -8, dy: 13, anchor: 'end' },
                  { dx: 8, dy: -10, anchor: 'start' },
                  { dx: 8, dy: 14, anchor: 'start' },
                ]
              : [
                  { dx: 8, dy: 3, anchor: 'start' },
                  { dx: 8, dy: -8, anchor: 'start' },
                  { dx: 8, dy: 13, anchor: 'start' },
                  { dx: -8, dy: 3, anchor: 'end' },
                  { dx: -8, dy: -9, anchor: 'end' },
                  { dx: 8, dy: -18, anchor: 'start' },
                  { dx: 8, dy: 22, anchor: 'start' },
                ];

            let chosen = candidateOffsets[0];
            for (const cand of candidateOffsets) {
              const lx = cx + cand.dx;
              const ly = cy + cand.dy;
              const x1 = cand.anchor === 'start' ? lx - 2 : lx - estWidth - 2;
              const x2 = cand.anchor === 'start' ? lx + estWidth + 2 : lx + 2;
              const y1 = ly - estHeight + 1;
              const y2 = ly + 2;

              const collides = placedRects.some(
                (r) => !(x2 < r.x1 || x1 > r.x2 || y2 < r.y1 || y1 > r.y2)
              );
              if (!collides && y1 >= padT - 4 && y2 <= height - padB + 4) {
                chosen = cand;
                placedRects.push({ x1, x2, y1, y2 });
                break;
              }
            }

            const lx = cx + chosen.dx;
            const ly = cy + chosen.dy;
            if (!placedRects.some((r) => Math.abs(r.y1 - (ly - estHeight + 1)) < 0.5)) {
              const x1 = chosen.anchor === 'start' ? lx - 2 : lx - estWidth - 2;
              const x2 = chosen.anchor === 'start' ? lx + estWidth + 2 : lx + 2;
              placedRects.push({ x1, x2, y1: ly - estHeight + 1, y2: ly + 2 });
            }

            labelPlacements.set(pt.id, {
              lx,
              ly,
              anchor: chosen.anchor,
              hasLeader: Math.abs(chosen.dy - 3) > 6,
            });
          }

          return points.map((pt) => {
            const cx = getX(pt.latencyMs);
            const cy = getY(pt.score);
            const col = getCategoryColor(pt.category);
            const placement = labelPlacements.get(pt.id) ?? {
              lx: cx + 8,
              ly: cy + 3,
              anchor: 'start' as const,
              hasLeader: false,
            };
            const shortName = pt.name.split(' (')[0];

            return (
              <g
                key={pt.id}
                className="cursor-pointer group"
                onClick={() => onSelectPoint?.(pt.id)}
              >
                {placement.hasLeader && (
                  <line
                    x1={cx}
                    y1={cy}
                    x2={placement.lx + (placement.anchor === 'start' ? -2 : 2)}
                    y2={placement.ly - 3}
                    stroke="var(--border-strong)"
                    strokeWidth={0.8}
                    strokeDasharray="2 1"
                  />
                )}
                {pt.isSelected && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={8.5}
                    fill="none"
                    stroke="var(--fg-heading)"
                    strokeWidth={1.6}
                  />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={pt.isSelected ? 5.2 : 4.2}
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
                  fill={pt.isSelected ? 'var(--fg-heading)' : 'var(--fg)'}
                  className={`text-[9.5px] ${
                    pt.isSelected ? 'font-bold' : 'font-medium opacity-90'
                  }`}
                >
                  {shortName}
                </text>
              </g>
            );
          });
        })()}
      </svg>
    </div>
  );
};
