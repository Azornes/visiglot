export type SnapshotDeltaStatus = 'improved' | 'regressed' | 'unchanged' | 'added' | 'removed';

export const SNAPSHOT_DELTA_STATUS_ORDER: Readonly<Record<SnapshotDeltaStatus, number>> = {
  regressed: 0,
  improved: 1,
  added: 2,
  removed: 3,
  unchanged: 4,
};

export function indexTestedSnapshotRows<T extends { id: string; kind: string; tested: boolean }>(
  rows: readonly T[]
): Map<string, T> {
  const map = new Map<string, T>();
  for (const row of rows) {
    if (row.tested) {
      map.set(`${row.kind}:${row.id}`, row);
    }
  }
  return map;
}

export function classifySnapshotDeltaStatus(params: {
  deltaScore: number;
  deltaWarmP50Ms: number;
  extraRegressed?: boolean;
  extraImproved?: boolean;
}): 'improved' | 'regressed' | 'unchanged' {
  const { deltaScore, deltaWarmP50Ms, extraRegressed = false, extraImproved = false } = params;
  if (deltaScore <= -1.5 || (deltaWarmP50Ms >= 60 && deltaScore <= 0) || extraRegressed) {
    return 'regressed';
  }
  if (deltaScore >= 1.5 || (deltaWarmP50Ms <= -40 && deltaScore >= -0.5) || extraImproved) {
    return 'improved';
  }
  return 'unchanged';
}
