import type {
  EnhancedSnapshotEngineRow,
  SnapshotEngineKind,
} from './benchmarkSnapshotDiff.ts';

export const BENCHMARK_HISTORY_STORAGE_KEY = 'visiglot_benchmark_trend_history_v1';
export const MAX_BENCHMARK_HISTORY_ENTRIES = 12;

export type TrendDirection = 'improving' | 'declining' | 'flat';

export interface TrendPoint {
  entryId: string;
  label: string;
  timestampIso: string;
  value: number;
}

export interface BenchmarkHistoryEntry {
  id: string;
  label: string;
  timestampIso: string;
  schemaVersion: string;
  hardwareLabel: string;
  topOcrScore: number | null;
  topTranslatorScore: number | null;
  avgOcrWarmP50Ms: number | null;
  avgTranslatorWarmP50Ms: number | null;
  testedOcrCount: number;
  testedTranslatorCount: number;
  rows: EnhancedSnapshotEngineRow[];
}

export interface OverallTrendSeries {
  topOcrScore: TrendPoint[];
  topTranslatorScore: TrendPoint[];
  avgOcrWarmP50Ms: TrendPoint[];
  avgTranslatorWarmP50Ms: TrendPoint[];
}

export interface TrackedHistoryEngine {
  id: string;
  name: string;
  kind: SnapshotEngineKind;
  appearances: number;
}

export interface EngineTrendSeries {
  engineId: string;
  engineName: string;
  kind: SnapshotEngineKind;
  scorePoints: TrendPoint[];
  warmP50Points: TrendPoint[];
  scoreDirection: TrendDirection;
  latencyDirection: TrendDirection;
  latestScore: number | null;
  scoreDeltaFromFirst: number | null;
  latestWarmP50Ms: number | null;
  latencyDeltaFromFirstMs: number | null;
}

export interface BenchmarkHistoryExportFile {
  format: 'visiglot-benchmark-history-v1';
  exportedAt: string;
  entries: BenchmarkHistoryEntry[];
}

function round1(value: number): number {
  return Number(value.toFixed(1));
}

function computeAverage(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sum = values.reduce((acc, v) => acc + v, 0);
  return round1(sum / values.length);
}

/**
 * Builds a compact, immutable history entry from normalized snapshot rows.
 */
export function buildHistoryEntryFromRows(
  rows: readonly EnhancedSnapshotEngineRow[],
  meta: {
    id?: string;
    label: string;
    timestampIso: string;
    schemaVersion: string;
    hardwareLabel: string;
  }
): BenchmarkHistoryEntry {
  const testedRows = rows.filter((r) => r.tested);
  const ocrRows = testedRows.filter((r) => r.kind === 'ocr');
  const translatorRows = testedRows.filter((r) => r.kind === 'translator');

  const topOcrScore =
    ocrRows.length > 0
      ? round1(Math.max(...ocrRows.map((r) => r.overallScore)))
      : null;

  const topTranslatorScore =
    translatorRows.length > 0
      ? round1(Math.max(...translatorRows.map((r) => r.overallScore)))
      : null;

  const avgOcrWarmP50Ms = computeAverage(
    ocrRows.map((r) => r.warmP50Ms).filter((ms) => Number.isFinite(ms) && ms > 0)
  );
  const avgTranslatorWarmP50Ms = computeAverage(
    translatorRows.map((r) => r.warmP50Ms).filter((ms) => Number.isFinite(ms) && ms > 0)
  );

  const safeId =
    meta.id && meta.id.trim().length > 0
      ? meta.id.trim()
      : `run_${meta.timestampIso.replace(/[^0-9]/g, '').slice(0, 14)}_${testedRows.length}`;

  return {
    id: safeId,
    label: meta.label.trim() || meta.timestampIso.slice(0, 16).replace('T', ' '),
    timestampIso: meta.timestampIso,
    schemaVersion: meta.schemaVersion,
    hardwareLabel: meta.hardwareLabel,
    topOcrScore,
    topTranslatorScore,
    avgOcrWarmP50Ms,
    avgTranslatorWarmP50Ms,
    testedOcrCount: ocrRows.length,
    testedTranslatorCount: translatorRows.length,
    rows: testedRows.map((r) => ({ ...r })),
  };
}

/**
 * Appends a history entry in chronological order, replacing any duplicate id
 * and pruning oldest entries beyond `maxEntries`.
 */
export function appendHistoryEntry(
  history: readonly BenchmarkHistoryEntry[],
  entry: BenchmarkHistoryEntry,
  maxEntries = MAX_BENCHMARK_HISTORY_ENTRIES
): BenchmarkHistoryEntry[] {
  const cap = Math.max(1, Math.floor(maxEntries));
  const filtered = history.filter((item) => item.id !== entry.id);
  const combined = [...filtered, entry];
  if (combined.length <= cap) return combined;
  return combined.slice(combined.length - cap);
}

/**
 * Removes a single history entry by id.
 */
export function removeHistoryEntry(
  history: readonly BenchmarkHistoryEntry[],
  entryId: string
): BenchmarkHistoryEntry[] {
  return history.filter((item) => item.id !== entryId);
}

/**
 * Classifies a numeric series as improving, declining, or flat by comparing
 * the first and last observed points against an epsilon threshold.
 */
export function computeTrendDirection(
  values: readonly number[],
  options?: { lowerIsBetter?: boolean; epsilon?: number }
): TrendDirection {
  if (values.length < 2) return 'flat';
  const lowerIsBetter = options?.lowerIsBetter ?? false;
  const epsilon = options?.epsilon ?? (lowerIsBetter ? 5 : 0.5);
  const delta = values[values.length - 1] - values[0];
  if (Math.abs(delta) < epsilon) return 'flat';
  if (lowerIsBetter) {
    return delta < 0 ? 'improving' : 'declining';
  }
  return delta > 0 ? 'improving' : 'declining';
}

/**
 * Extracts overall suite trend series across saved runs.
 */
export function buildOverallTrendSeries(
  history: readonly BenchmarkHistoryEntry[]
): OverallTrendSeries {
  const topOcrScore: TrendPoint[] = [];
  const topTranslatorScore: TrendPoint[] = [];
  const avgOcrWarmP50Ms: TrendPoint[] = [];
  const avgTranslatorWarmP50Ms: TrendPoint[] = [];

  for (const entry of history) {
    if (typeof entry.topOcrScore === 'number' && Number.isFinite(entry.topOcrScore)) {
      topOcrScore.push({
        entryId: entry.id,
        label: entry.label,
        timestampIso: entry.timestampIso,
        value: entry.topOcrScore,
      });
    }
    if (
      typeof entry.topTranslatorScore === 'number' &&
      Number.isFinite(entry.topTranslatorScore)
    ) {
      topTranslatorScore.push({
        entryId: entry.id,
        label: entry.label,
        timestampIso: entry.timestampIso,
        value: entry.topTranslatorScore,
      });
    }
    if (
      typeof entry.avgOcrWarmP50Ms === 'number' &&
      Number.isFinite(entry.avgOcrWarmP50Ms)
    ) {
      avgOcrWarmP50Ms.push({
        entryId: entry.id,
        label: entry.label,
        timestampIso: entry.timestampIso,
        value: entry.avgOcrWarmP50Ms,
      });
    }
    if (
      typeof entry.avgTranslatorWarmP50Ms === 'number' &&
      Number.isFinite(entry.avgTranslatorWarmP50Ms)
    ) {
      avgTranslatorWarmP50Ms.push({
        entryId: entry.id,
        label: entry.label,
        timestampIso: entry.timestampIso,
        value: entry.avgTranslatorWarmP50Ms,
      });
    }
  }

  return {
    topOcrScore,
    topTranslatorScore,
    avgOcrWarmP50Ms,
    avgTranslatorWarmP50Ms,
  };
}

/**
 * Lists all unique engines present in saved history entries, ordered by appearances then name.
 */
export function listTrackedEnginesInHistory(
  history: readonly BenchmarkHistoryEntry[]
): TrackedHistoryEngine[] {
  const map = new Map<string, TrackedHistoryEngine>();
  for (const entry of history) {
    for (const row of entry.rows) {
      if (!row.tested) continue;
      const key = `${row.kind}:${row.id}`;
      const existing = map.get(key);
      if (existing) {
        existing.appearances += 1;
        existing.name = row.name;
      } else {
        map.set(key, {
          id: row.id,
          name: row.name,
          kind: row.kind,
          appearances: 1,
        });
      }
    }
  }
  return Array.from(map.values()).sort(
    (a, b) =>
      b.appearances - a.appearances ||
      a.kind.localeCompare(b.kind) ||
      a.name.localeCompare(b.name)
  );
}

/**
 * Builds per-engine score and warm P50 latency trend series across saved runs.
 */
export function buildEngineTrendSeries(
  history: readonly BenchmarkHistoryEntry[],
  engineId: string,
  kind: SnapshotEngineKind
): EngineTrendSeries | null {
  const scorePoints: TrendPoint[] = [];
  const warmP50Points: TrendPoint[] = [];
  let engineName = engineId;

  for (const entry of history) {
    const match = entry.rows.find(
      (r) => r.tested && r.kind === kind && r.id === engineId
    );
    if (!match) continue;
    engineName = match.name;
    scorePoints.push({
      entryId: entry.id,
      label: entry.label,
      timestampIso: entry.timestampIso,
      value: round1(match.overallScore),
    });
    if (Number.isFinite(match.warmP50Ms) && match.warmP50Ms > 0) {
      warmP50Points.push({
        entryId: entry.id,
        label: entry.label,
        timestampIso: entry.timestampIso,
        value: round1(match.warmP50Ms),
      });
    }
  }

  if (scorePoints.length === 0) return null;

  const scoreVals = scorePoints.map((p) => p.value);
  const latencyVals = warmP50Points.map((p) => p.value);

  return {
    engineId,
    engineName,
    kind,
    scorePoints,
    warmP50Points,
    scoreDirection: computeTrendDirection(scoreVals, { lowerIsBetter: false, epsilon: 0.5 }),
    latencyDirection: computeTrendDirection(latencyVals, { lowerIsBetter: true, epsilon: 5 }),
    latestScore: scoreVals[scoreVals.length - 1] ?? null,
    scoreDeltaFromFirst:
      scoreVals.length >= 2 ? round1(scoreVals[scoreVals.length - 1] - scoreVals[0]) : null,
    latestWarmP50Ms: latencyVals[latencyVals.length - 1] ?? null,
    latencyDeltaFromFirstMs:
      latencyVals.length >= 2
        ? round1(latencyVals[latencyVals.length - 1] - latencyVals[0])
        : null,
  };
}

/**
 * Serializes trend history into a portable JSON file payload.
 */
export function serializeBenchmarkHistoryJson(
  history: readonly BenchmarkHistoryEntry[],
  exportedAtIso = new Date().toISOString()
): string {
  const payload: BenchmarkHistoryExportFile = {
    format: 'visiglot-benchmark-history-v1',
    exportedAt: exportedAtIso,
    entries: [...history],
  };
  return JSON.stringify(payload, null, 2);
}

function isValidRow(value: unknown): value is EnhancedSnapshotEngineRow {
  if (!value || typeof value !== 'object') return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    typeof r.name === 'string' &&
    (r.kind === 'ocr' || r.kind === 'translator') &&
    typeof r.tested === 'boolean' &&
    typeof r.overallScore === 'number'
  );
}

function isValidEntry(value: unknown): value is BenchmarkHistoryEntry {
  if (!value || typeof value !== 'object') return false;
  const e = value as Record<string, unknown>;
  return (
    typeof e.id === 'string' &&
    typeof e.label === 'string' &&
    typeof e.timestampIso === 'string' &&
    Array.isArray(e.rows) &&
    e.rows.every(isValidRow)
  );
}

/**
 * Parses either a `visiglot-benchmark-history-v1` export file or a raw entry array.
 * Returns null if the JSON is malformed or contains no valid history structure.
 */
export function parseBenchmarkHistoryJson(raw: string): BenchmarkHistoryEntry[] | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    let candidateList: unknown[] | null = null;
    if (Array.isArray(parsed)) {
      candidateList = parsed;
    } else if (
      parsed &&
      typeof parsed === 'object' &&
      (parsed as Record<string, unknown>).format === 'visiglot-benchmark-history-v1' &&
      Array.isArray((parsed as Record<string, unknown>).entries)
    ) {
      candidateList = (parsed as Record<string, unknown>).entries as unknown[];
    }
    if (!candidateList) return null;
    const valid = candidateList.filter(isValidEntry);
    if (candidateList.length > 0 && valid.length === 0) return null;
    return valid.slice(-MAX_BENCHMARK_HISTORY_ENTRIES);
  } catch {
    return null;
  }
}

export function loadBenchmarkHistory(): BenchmarkHistoryEntry[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(BENCHMARK_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    return parseBenchmarkHistoryJson(raw) ?? [];
  } catch {
    return [];
  }
}

export function saveBenchmarkHistory(history: readonly BenchmarkHistoryEntry[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const trimmed = history.slice(-MAX_BENCHMARK_HISTORY_ENTRIES);
    window.localStorage.setItem(
      BENCHMARK_HISTORY_STORAGE_KEY,
      serializeBenchmarkHistoryJson(trimmed)
    );
  } catch {
    // Ignore storage quota or private-mode errors gracefully
  }
}
