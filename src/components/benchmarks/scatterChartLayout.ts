export interface ScatterPointInput {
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

export interface RectBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface AxisTick {
  value: number;
  pos: number;
  label: string;
}

export interface PlacedScatterLabel {
  id: string;
  shortName: string;
  cx: number;
  cy: number;
  lx: number;
  ly: number;
  anchor: 'start' | 'end' | 'middle';
  hasLeader: boolean;
  leaderTargetX: number;
  leaderTargetY: number;
  box: RectBox;
}

export interface ScatterChartLayout {
  width: number;
  height: number;
  padL: number;
  padR: number;
  padT: number;
  padB: number;
  plotW: number;
  plotH: number;
  maxLat: number;
  minScore: number;
  maxScore: number;
  xTicks: AxisTick[];
  yTicks: AxisTick[];
  liveHudZone: {
    x: number;
    y: number;
    w: number;
    h: number;
    labelX: number;
    labelY: number;
  };
  points: Array<
    ScatterPointInput & {
      cx: number;
      cy: number;
      placement: PlacedScatterLabel;
    }
  >;
}

const NICE_MAX_LATENCIES = [
  500, 750, 1000, 1200, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000, 6000,
  7500, 10000, 15000, 20000, 30000, 50000,
];

const LATENCY_TICK_PRIORITY = [
  500, 1000, 2000, 3000, 4000, 5000, 7500, 10000, 15000, 20000, 30000, 250, 750,
  1500, 2500, 3500, 50, 100,
];

export function formatLatencyTickLabel(ms: number): string {
  if (ms === 0) return '0';
  return `${ms}ms`;
}

export function rectsOverlap(a: RectBox, b: RectBox): boolean {
  return !(a.x2 <= b.x1 || a.x1 >= b.x2 || a.y2 <= b.y1 || a.y1 >= b.y2);
}

export function rectOverlapArea(a: RectBox, b: RectBox): number {
  const ox = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
  const oy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  return ox * oy;
}

export function estimateScatterLabelWidth(
  shortName: string,
  isSelected = false
): number {
  const charW = isSelected ? 6.15 : 5.7;
  return Math.max(40, shortName.length * charW + 4);
}

export function computeScatterLayout(
  inputPoints: ScatterPointInput[],
  dims?: { width?: number; height?: number }
): ScatterChartLayout {
  const width = dims?.width ?? 580;
  const height = dims?.height ?? 285;
  const padL = 46;
  const padR = 26;
  const padT = 24;
  const padB = 42;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const dataMaxLat =
    inputPoints.length > 0
      ? Math.max(...inputPoints.map((p) => Math.max(0, p.latencyMs)))
      : 450;

  const targetMax = Math.max(450, dataMaxLat * 1.07);
  const maxLat =
    NICE_MAX_LATENCIES.find((c) => c >= targetMax) ??
    Math.ceil(targetMax / 5000) * 5000;

  const rawMinScore =
    inputPoints.length > 0
      ? Math.min(...inputPoints.map((p) => p.score))
      : 60;
  const minScore = Math.max(
    0,
    Math.min(70, Math.floor((rawMinScore - 6) / 10) * 10)
  );
  const maxScore = 100;

  const expMax = Math.pow(Math.max(1, maxLat), 0.36);
  const getX = (lat: number): number =>
    padL + (Math.pow(Math.max(0, Math.min(maxLat, lat)), 0.36) / expMax) * plotW;

  const getY = (sc: number): number =>
    padT +
    plotH -
    ((Math.max(minScore, Math.min(maxScore, sc)) - minScore) /
      Math.max(1, maxScore - minScore)) *
      plotH;

  // Build collision-free X ticks using nonlinear power scale
  const minTickGapPx = 68;
  const chosenLatValues: number[] = [0, maxLat];
  if (160 < maxLat) {
    const x160 = getX(160);
    if (x160 - getX(0) >= 48 && getX(maxLat) - x160 >= minTickGapPx) {
      chosenLatValues.push(160);
    }
  }

  for (const cand of LATENCY_TICK_PRIORITY) {
    if (cand <= 0 || cand >= maxLat) continue;
    const cx = getX(cand);
    const tooClose = chosenLatValues.some(
      (existing) => Math.abs(getX(existing) - cx) < minTickGapPx
    );
    if (!tooClose) {
      chosenLatValues.push(cand);
    }
  }

  chosenLatValues.sort((a, b) => a - b);
  const xTicks: AxisTick[] = chosenLatValues.map((value) => ({
    value,
    pos: getX(value),
    label: formatLatencyTickLabel(value),
  }));

  // Build uniform Y ticks
  const scoreSpan = maxScore - minScore;
  const yStep = scoreSpan > 80 ? 20 : 10;
  const yTicks: AxisTick[] = [];
  for (let sc = minScore; sc <= maxScore; sc += yStep) {
    yTicks.push({
      value: sc,
      pos: getY(sc),
      label: String(sc),
    });
  }
  if (yTicks[yTicks.length - 1]?.value !== maxScore) {
    yTicks.push({
      value: maxScore,
      pos: getY(maxScore),
      label: String(maxScore),
    });
  }

  // Live HUD sweet-spot box (<160ms & >=89 score)
  const zoneX1 = padL;
  const zoneX2 = Math.min(width - padR, getX(160));
  const zoneY1 = getY(100);
  const zoneY2 = getY(89);
  const liveHudZone = {
    x: zoneX1,
    y: zoneY1,
    w: Math.max(0, zoneX2 - zoneX1),
    h: Math.max(18, zoneY2 - zoneY1),
    labelX: zoneX1 + 6,
    labelY: zoneY1 + 10,
  };

  // Pre-compute point coordinates
  const pointCoords = inputPoints.map((pt) => ({
    pt,
    cx: getX(pt.latencyMs),
    cy: getY(pt.score),
    shortName: pt.name.split(' (')[0],
  }));

  // Reserve Live HUD badge area so no engine label collides with it
  const staticObstacles: RectBox[] = [
    {
      x1: liveHudZone.x,
      y1: liveHudZone.y,
      x2: Math.max(liveHudZone.x + liveHudZone.w, liveHudZone.labelX + 86),
      y2: liveHudZone.y + Math.max(liveHudZone.h, 24),
    },
  ];

  // Deterministic subtle vertical/horizontal spacing so nearly-identical points (e.g. Google Translate vs OPUS-MT)
  // never stack their labels/dots directly on top of each other.
  const placedLabelRects: RectBox[] = [];
  const placementMap = new Map<string, PlacedScatterLabel>();

  // Slightly nudge visually identical dots horizontally/vertically so both remain clickable & distinct
  const clusterOffset = new Map<string, { dx: number; dy: number }>();
  for (let i = 0; i < pointCoords.length; i++) {
    const a = pointCoords[i];
    const neighbors = pointCoords.filter(
      (b) => Math.hypot(b.cx - a.cx, b.cy - a.cy) < 16
    );
    if (neighbors.length > 1) {
      const idxInCluster = neighbors.findIndex((n) => n.pt.id === a.pt.id);
      const spread = (idxInCluster - (neighbors.length - 1) / 2) * 12;
      clusterOffset.set(a.pt.id, { dx: spread, dy: idxInCluster % 2 === 0 ? -3.5 : 3.5 });
    }
  }
  for (const item of pointCoords) {
    const off = clusterOffset.get(item.pt.id);
    if (off) {
      item.cx = Math.max(padL + 4, Math.min(width - padR - 4, item.cx + off.dx));
      item.cy = Math.max(padT + 4, Math.min(height - padB - 4, item.cy + off.dy));
    }
  }

  // Compute circle obstacles AFTER cluster nudging so collision checks match rendered coordinates
  const pointObstacles: RectBox[] = pointCoords.map(({ pt, cx, cy }) => {
    const r = pt.isSelected ? 11.5 : 7.5;
    return {
      x1: cx - r,
      y1: cy - r,
      x2: cx + r,
      y2: cy + r,
    };
  });

  // Place selected points first, then outer/extreme points
  const ordered = [...pointCoords].sort((a, b) => {
    if (Boolean(a.pt.isSelected) !== Boolean(b.pt.isSelected)) {
      return a.pt.isSelected ? -1 : 1;
    }
    return b.pt.score - a.pt.score;
  });

  const minBoundX = padL + 2;
  const maxBoundX = width - padR - 2;
  const minBoundY = padT + 2;
  const maxBoundY = height - padB - 2;

  for (const item of ordered) {
    const { pt, cx, cy, shortName } = item;
    const estWidth = estimateScatterLabelWidth(shortName, Boolean(pt.isSelected));
    const estHeight = 11.5;
    const baseR = pt.isSelected ? 12.5 : 8.5;

    interface Candidate {
      dx: number;
      dy: number;
      anchor: 'start' | 'end' | 'middle';
      needsLeader: boolean;
    }

    const candidates: Candidate[] = [];
    const preferLeft = cx + baseR + estWidth > maxBoundX;

    // 1. Immediate cardinal positions (no leader line needed)
    if (preferLeft) {
      candidates.push(
        { dx: -baseR, dy: 3.2, anchor: 'end', needsLeader: false },
        { dx: -baseR, dy: -8, anchor: 'end', needsLeader: false },
        { dx: -baseR, dy: 14, anchor: 'end', needsLeader: false },
        { dx: 0, dy: -(baseR + 4), anchor: 'middle', needsLeader: false },
        { dx: 0, dy: baseR + 10, anchor: 'middle', needsLeader: false }
      );
    } else {
      candidates.push(
        { dx: baseR, dy: 3.2, anchor: 'start', needsLeader: false },
        { dx: -baseR, dy: 3.2, anchor: 'end', needsLeader: false },
        { dx: 0, dy: -(baseR + 4), anchor: 'middle', needsLeader: false },
        { dx: 0, dy: baseR + 10, anchor: 'middle', needsLeader: false },
        { dx: baseR, dy: -8, anchor: 'start', needsLeader: false },
        { dx: baseR, dy: 14, anchor: 'start', needsLeader: false },
        { dx: -baseR, dy: -8, anchor: 'end', needsLeader: false },
        { dx: -baseR, dy: 14, anchor: 'end', needsLeader: false }
      );
    }

    // 2. Stepped leader-line positions across radial rings
    const vertDistances = [-18, 22, -28, 32, -40, 44, -54, 56, -66, 68];
    for (const dy of vertDistances) {
      candidates.push(
        { dx: baseR + 3, dy, anchor: 'start', needsLeader: true },
        { dx: -(baseR + 3), dy, anchor: 'end', needsLeader: true },
        { dx: 0, dy: dy > 0 ? dy + 4 : dy - 2, anchor: 'middle', needsLeader: true },
        { dx: baseR + 20, dy, anchor: 'start', needsLeader: true },
        { dx: -(baseR + 20), dy, anchor: 'end', needsLeader: true },
        { dx: baseR + 36, dy, anchor: 'start', needsLeader: true },
        { dx: -(baseR + 36), dy, anchor: 'end', needsLeader: true }
      );
    }

    let bestCandidate = candidates[0];
    let bestBox: RectBox = { x1: 0, y1: 0, x2: 0, y2: 0 };
    let bestCost = Number.POSITIVE_INFINITY;

    for (const cand of candidates) {
      const lx = cx + cand.dx;
      const ly = cy + cand.dy;
      const x1 =
        cand.anchor === 'start'
          ? lx - 2
          : cand.anchor === 'end'
            ? lx - estWidth - 2
            : lx - estWidth / 2 - 2;
      const x2 = x1 + estWidth + 4;
      const y1 = ly - estHeight + 2;
      const y2 = ly + 3;
      const box: RectBox = { x1, y1, x2, y2 };
      const breathingBox: RectBox = { x1: x1 - 4, y1: y1 - 3, x2: x2 + 4, y2: y2 + 3 };

      let cost = Math.hypot(cand.dx, cand.dy) * 0.4 + (cand.needsLeader ? 6 : 0);

      // Bounds check
      if (x1 < minBoundX) cost += 10000 + (minBoundX - x1) * 200;
      if (x2 > maxBoundX) cost += 10000 + (x2 - maxBoundX) * 200;
      if (y1 < minBoundY) cost += 10000 + (minBoundY - y1) * 200;
      if (y2 > maxBoundY) cost += 10000 + (y2 - maxBoundY) * 200;

      // Point circle obstacle overlap (highest collision penalty)
      for (const pObs of pointObstacles) {
        if (rectsOverlap(box, pObs)) {
          cost += 5000 + rectOverlapArea(box, pObs) * 120;
        }
      }

      // Static & already-placed label overlap (+ soft breathing-room penalty for tight proximity)
      for (const sObs of staticObstacles) {
        if (rectsOverlap(box, sObs)) {
          cost += 3000 + rectOverlapArea(box, sObs) * 80;
        }
      }
      for (const lObs of placedLabelRects) {
        if (rectsOverlap(box, lObs)) {
          cost += 2500 + rectOverlapArea(box, lObs) * 80;
        } else if (rectsOverlap(breathingBox, lObs)) {
          cost += 90 + rectOverlapArea(breathingBox, lObs) * 2;
        }
      }

      if (cost < bestCost) {
        bestCost = cost;
        bestCandidate = cand;
        bestBox = box;
      }

      // Fast exit if strictly collision-free and in-bounds on a close cardinal slot
      if (cost < 40 && !cand.needsLeader) {
        break;
      }
    }

    placedLabelRects.push(bestBox);

    const lx = cx + bestCandidate.dx;
    const ly = cy + bestCandidate.dy;
    const leaderTargetX =
      bestCandidate.anchor === 'start'
        ? lx - 3
        : bestCandidate.anchor === 'end'
          ? lx + 3
          : lx;
    const leaderTargetY = ly - 3;

    placementMap.set(pt.id, {
      id: pt.id,
      shortName,
      cx,
      cy,
      lx,
      ly,
      anchor: bestCandidate.anchor,
      hasLeader: bestCandidate.needsLeader,
      leaderTargetX,
      leaderTargetY,
      box: bestBox,
    });
  }

  return {
    width,
    height,
    padL,
    padR,
    padT,
    padB,
    plotW,
    plotH,
    maxLat,
    minScore,
    maxScore,
    xTicks,
    yTicks,
    liveHudZone,
    points: pointCoords.map(({ pt, cx, cy }) => ({
      ...pt,
      cx,
      cy,
      placement: placementMap.get(pt.id)!,
    })),
  };
}
