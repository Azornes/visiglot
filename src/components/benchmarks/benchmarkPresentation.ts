export type SpeedTier = 'instant' | 'fast' | 'medium' | 'slow' | 'unknown';
export type AccuracyTier = 'high' | 'good' | 'fair' | 'low';
export type GhostingTier = 'clean' | 'slight' | 'bleed';

export interface SpeedVerdict {
  tier: SpeedTier;
  labelKey: string;
  defaultLabel: string;
}

export interface AccuracyVerdict {
  tier: AccuracyTier;
  labelKey: string;
  defaultLabel: string;
}

export interface GhostingVerdict {
  tier: GhostingTier;
  labelKey: string;
  defaultLabel: string;
}

export interface ActiveVsRecommendedDelta {
  activeOcrId: string;
  activeTranslatorId: string;
  recommendedOcrId: string;
  recommendedTranslatorId: string;
  isAlreadyOptimal: boolean;
  activeOcrTested: boolean;
  activeTranslatorTested: boolean;
  activeCombinedScore: number | null;
  recommendedCombinedScore: number;
  scoreDelta: number | null;
  activeTotalLatencyMs: number | null;
  recommendedTotalLatencyMs: number;
  latencyDeltaMs: number | null;
}

/**
 * Normalizes active OCR engine identifier from AppSettings.
 */
export function resolveCanonicalActiveOcrId(
  activeEngine: string | undefined,
  ppOcrV6Tier: string | undefined
): string {
  const base = (activeEngine || 'windows_ocr').trim();
  if (base === 'pp_ocrv6') {
    return `pp_ocrv6:${ppOcrV6Tier || 'small'}`;
  }
  return base;
}

/**
 * Normalizes active translator provider identifier.
 */
export function resolveCanonicalActiveTranslatorId(
  activeProvider: string | undefined
): string {
  return (activeProvider || 'GoogleFree')
    .replace(/^dynamic:/, '')
    .trim();
}

/**
 * Resolves which engine IDs should appear on the Radar chart by default.
 * Filters user-selected IDs to tested engines and backfills up to `maxCount`
 * from ranked tested IDs so comparison charts are immediately populated.
 */
export function resolveDefaultComparedIds(
  rankedTestedIds: string[],
  selectedIds: string[],
  maxCount = 3
): string[] {
  const testedSet = new Set(rankedTestedIds);
  const validSelected: string[] = [];
  for (const id of selectedIds) {
    if (testedSet.has(id) && !validSelected.includes(id)) {
      validSelected.push(id);
    }
  }
  const target = Math.min(Math.max(1, maxCount), rankedTestedIds.length);
  if (validSelected.length >= Math.min(2, target)) {
    return validSelected.slice(0, 4);
  }
  const merged = [...validSelected];
  for (const id of rankedTestedIds) {
    if (merged.length >= target) break;
    if (!merged.includes(id)) {
      merged.push(id);
    }
  }
  return merged;
}

export function formatSpeedVerdict(latencyMs: number | null | undefined): SpeedVerdict {
  if (latencyMs === null || latencyMs === undefined || latencyMs <= 0 || !Number.isFinite(latencyMs)) {
    return {
      tier: 'unknown',
      labelKey: 'benchmarks.verdict.speedUnknown',
      defaultLabel: 'Brak pomiaru',
    };
  }
  if (latencyMs < 160) {
    return {
      tier: 'instant',
      labelKey: 'benchmarks.verdict.speedInstant',
      defaultLabel: 'Błyskawiczny',
    };
  }
  if (latencyMs < 450) {
    return {
      tier: 'fast',
      labelKey: 'benchmarks.verdict.speedFast',
      defaultLabel: 'Szybki',
    };
  }
  if (latencyMs < 1200) {
    return {
      tier: 'medium',
      labelKey: 'benchmarks.verdict.speedMedium',
      defaultLabel: 'Umiarkowany',
    };
  }
  return {
    tier: 'slow',
    labelKey: 'benchmarks.verdict.speedSlow',
    defaultLabel: 'Wolny',
  };
}

export function formatAccuracyVerdict(score: number): AccuracyVerdict {
  if (score >= 88) {
    return {
      tier: 'high',
      labelKey: 'benchmarks.verdict.accuracyHigh',
      defaultLabel: 'Świetny',
    };
  }
  if (score >= 75) {
    return {
      tier: 'good',
      labelKey: 'benchmarks.verdict.accuracyGood',
      defaultLabel: 'Dobry',
    };
  }
  if (score >= 55) {
    return {
      tier: 'fair',
      labelKey: 'benchmarks.verdict.accuracyFair',
      defaultLabel: 'Średni',
    };
  }
  return {
    tier: 'low',
    labelKey: 'benchmarks.verdict.accuracyLow',
    defaultLabel: 'Niski',
  };
}

export function formatGhostingVerdict(ghostingBleedPct: number): GhostingVerdict {
  if (ghostingBleedPct <= 2.5) {
    return {
      tier: 'clean',
      labelKey: 'benchmarks.verdict.ghostingClean',
      defaultLabel: 'Brak przebijania',
    };
  }
  if (ghostingBleedPct <= 7) {
    return {
      tier: 'slight',
      labelKey: 'benchmarks.verdict.ghostingSlight',
      defaultLabel: 'Lekki ślad tła',
    };
  }
  return {
    tier: 'bleed',
    labelKey: 'benchmarks.verdict.ghostingBleed',
    defaultLabel: 'Przebija oryginał',
  };
}

export function computeActiveVsRecommendedDelta(params: {
  activeOcrId: string;
  activeTranslatorId: string;
  ocrRanked: Array<{ id: string; taskScore: number; latencyMs: number }>;
  translatorRanked: Array<{ id: string; taskScore: number; latencyMs: number }>;
}): ActiveVsRecommendedDelta | null {
  const topOcr = params.ocrRanked[0];
  const topTrans = params.translatorRanked[0];
  if (!topOcr || !topTrans) return null;

  const activeOcrMatch = params.ocrRanked.find(
    (item) => item.id.toLowerCase() === params.activeOcrId.toLowerCase()
  );
  const activeTransMatch = params.translatorRanked.find(
    (item) => item.id.toLowerCase() === params.activeTranslatorId.toLowerCase()
  );

  const recommendedCombinedScore = Math.round((topOcr.taskScore + topTrans.taskScore) / 2);
  const recommendedTotalLatencyMs = Math.max(0, Math.round(topOcr.latencyMs + topTrans.latencyMs));

  const isAlreadyOptimal =
    topOcr.id.toLowerCase() === params.activeOcrId.toLowerCase() &&
    topTrans.id.toLowerCase() === params.activeTranslatorId.toLowerCase();

  const bothTested = Boolean(activeOcrMatch && activeTransMatch);
  const activeCombinedScore = bothTested
    ? Math.round((activeOcrMatch!.taskScore + activeTransMatch!.taskScore) / 2)
    : null;
  const activeTotalLatencyMs = bothTested
    ? Math.max(0, Math.round(activeOcrMatch!.latencyMs + activeTransMatch!.latencyMs))
    : null;

  return {
    activeOcrId: params.activeOcrId,
    activeTranslatorId: params.activeTranslatorId,
    recommendedOcrId: topOcr.id,
    recommendedTranslatorId: topTrans.id,
    isAlreadyOptimal,
    activeOcrTested: Boolean(activeOcrMatch),
    activeTranslatorTested: Boolean(activeTransMatch),
    activeCombinedScore,
    recommendedCombinedScore,
    scoreDelta:
      activeCombinedScore !== null ? recommendedCombinedScore - activeCombinedScore : null,
    activeTotalLatencyMs,
    recommendedTotalLatencyMs,
    latencyDeltaMs:
      activeTotalLatencyMs !== null
        ? recommendedTotalLatencyMs - activeTotalLatencyMs
        : null,
  };
}

export function clampSplitPercent(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(5, Math.min(95, Math.round(value)));
}

export function splitEnginesByTested<T extends { tested: boolean }>(
  items: T[]
): { tested: T[]; pending: T[] } {
  const tested: T[] = [];
  const pending: T[] = [];
  for (const item of items) {
    if (item.tested) tested.push(item);
    else pending.push(item);
  }
  return { tested, pending };
}

export function getScoreBarColorClass(score: number): string {
  if (score >= 88) return 'bg-emerald-500';
  if (score >= 75) return 'bg-sky-500';
  if (score >= 55) return 'bg-amber-500';
  return 'bg-red-500';
}

export function getScoreTextClass(score: number): string {
  if (score >= 88) return 'text-emerald-400';
  if (score >= 75) return 'text-sky-400';
  if (score >= 55) return 'text-amber-400';
  return 'text-red-400';
}
