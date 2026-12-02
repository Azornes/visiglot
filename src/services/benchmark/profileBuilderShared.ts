import type { DynamicExtensionInfo } from '../../types/index.ts';
import { stripPluginPrefixes } from '../../utils/pluginSchemas.ts';
import { computeLatencyBreakdown } from '../benchmarkMetrics.ts';
import { classifyExecutionProvenance } from '../benchmarkCredibility.ts';
import { computeP99LatencyMs } from '../benchmarkAdvanced.ts';
import { classifyBenchmarkError } from './benchmarkErrorClassifier.ts';
import { computeSpeedScoreFromLatency } from './engineStaticMeta.ts';

export interface BaseEngineStaticMeta {
  id: string;
  name: string;
  badge: string;
  defaultPendingReason: string;
  bestFor: string[];
  weaknesses: string[];
}

export interface MergeEngineCatalogMetaParams<TMeta extends BaseEngineStaticMeta> {
  staticMeta: readonly TMeta[];
  bundledDynamicMeta: readonly TMeta[];
  registeredDynamic: readonly DynamicExtensionInfo[];
  userMeasured: Record<string, { name?: string } | undefined>;
  skipUserId?: (lowercaseId: string) => boolean;
  onMergeDynamic?: (existing: TMeta, ext: DynamicExtensionInfo) => void;
  createFromDynamic: (ext: DynamicExtensionInfo) => TMeta;
  createFromUserMeasured: (id: string, name: string) => TMeta;
}

/**
 * Merges static engine metadata, bundled QuickJS defaults, runtime dynamic manifests,
 * and user-measured engine keys in canonical priority order with case-insensitive ID deduplication.
 */
export function mergeEngineCatalogMeta<TMeta extends BaseEngineStaticMeta>(
  params: MergeEngineCatalogMetaParams<TMeta>
): TMeta[] {
  const combinedMeta: TMeta[] = params.staticMeta.map((m) => ({ ...m }));
  const seenIds = new Set(combinedMeta.map((m) => m.id.toLowerCase()));

  for (const bundled of params.bundledDynamicMeta) {
    const key = bundled.id.toLowerCase();
    if (!seenIds.has(key)) {
      combinedMeta.push({ ...bundled });
      seenIds.add(key);
    }
  }

  for (const ext of params.registeredDynamic) {
    const existing = combinedMeta.find((m) => m.id.toLowerCase() === ext.id.toLowerCase());
    if (existing) {
      if (ext.name) existing.name = ext.name;
      if (ext.bestFor && ext.bestFor.length > 0) existing.bestFor = ext.bestFor;
      if (ext.weaknesses && ext.weaknesses.length > 0) existing.weaknesses = ext.weaknesses;
      if (ext.version) existing.badge = `JS v${ext.version}`;
      params.onMergeDynamic?.(existing, ext);
    } else {
      combinedMeta.push(params.createFromDynamic(ext));
      seenIds.add(ext.id.toLowerCase());
    }
  }

  for (const [id, rawEntry] of Object.entries(params.userMeasured)) {
    const key = id.toLowerCase();
    if (params.skipUserId?.(key) || seenIds.has(key)) continue;
    combinedMeta.push(params.createFromUserMeasured(id, rawEntry?.name || id));
    seenIds.add(key);
  }

  return combinedMeta;
}

export function resolveUntestedEngineMeta(
  raw:
    | {
        testedAt?: string | null;
        testedInEnvironment?: string | null;
        errorReason?: string | null;
        datasetVersion?: string | null;
      }
    | undefined,
  defaultPendingReason: string
) {
  const testedOnUserPc =
    raw?.testedInEnvironment === 'user_pc_live' ||
    raw?.testedInEnvironment === 'browser_polyfill_sim';
  const provenance = classifyExecutionProvenance(raw?.testedInEnvironment, false);
  const cleanLocalError = raw?.errorReason?.trim() || '';
  const pendingReason = testedOnUserPc
    ? cleanLocalError || 'Test na Twoim komputerze nie powiódł się'
    : defaultPendingReason;
  const errorClassification = classifyBenchmarkError(pendingReason, testedOnUserPc);

  return {
    testedOnUserPc,
    testedAt: raw?.testedAt ?? null,
    testedInEnvironment: raw?.testedInEnvironment ?? null,
    provenanceKind: provenance.kind,
    provenanceLabel: provenance.label,
    datasetVersion: raw?.datasetVersion ?? null,
    pendingReason,
    errorCategory: errorClassification.category,
    errorClassification,
  };
}

export function resolveMeasuredLatencyStats(params: {
  durations: readonly number[];
  p99Samples?: readonly number[];
  raw: {
    avgLatencyMs?: number | null;
    warmP50Ms?: number | null;
    warmP95Ms?: number | null;
    p95LatencyMs?: number | null;
    coldStartMs?: number | null;
  };
  warmLatencies?: readonly number[];
  fallbackAvgMs: number;
  fallbackWarmP95Multiplier?: number;
}) {
  const {
    durations,
    p99Samples = durations,
    raw,
    warmLatencies,
    fallbackAvgMs,
    fallbackWarmP95Multiplier = 1,
  } = params;

  const latBreakdown = computeLatencyBreakdown(durations, {
    coldStartMs: raw.coldStartMs,
    ...(warmLatencies !== undefined ? { warmLatencies } : {}),
  });

  const avgLatencyMs = Math.round(raw.avgLatencyMs ?? (latBreakdown.avgMs || fallbackAvgMs));
  const warmP50Ms = Math.round(
    raw.warmP50Ms ?? (durations.length > 0 ? latBreakdown.warmP50Ms : avgLatencyMs)
  );
  const warmP95Ms = Math.round(
    raw.warmP95Ms ??
      (durations.length > 0
        ? latBreakdown.warmP95Ms
        : Math.round(avgLatencyMs * fallbackWarmP95Multiplier))
  );
  const p95LatencyMs = Math.round(raw.p95LatencyMs ?? warmP95Ms);
  const p99LatencyMs =
    computeP99LatencyMs(p99Samples) ?? Math.max(p95LatencyMs, Math.round(p95LatencyMs * 1.08));
  const speedScore = computeSpeedScoreFromLatency(warmP50Ms || avgLatencyMs);

  return {
    latBreakdown,
    avgLatencyMs,
    warmP50Ms,
    warmP95Ms,
    p95LatencyMs,
    p99LatencyMs,
    speedScore,
  };
}

const BENCHMARK_TRANSLATOR_ALIASES: Record<string, string> = {
  google: 'GoogleFree',
  google_free_translator: 'GoogleFree',
  deepl_translator: 'DeepL',
  custom_llm: 'CustomLLM',
  custom_llm_translator: 'CustomLLM',
  opus_mt_translator: 'opus_mt',
};

/**
 * Resolves a translator benchmark profile from a raw engine/plugin ID or legacy alias.
 */
export function findTranslatorProfileByAlias<T extends { id: string }>(
  translatorId: string,
  profiles: readonly T[]
): T | undefined {
  const cleanId = stripPluginPrefixes(translatorId).toLowerCase();
  const aliasedId = BENCHMARK_TRANSLATOR_ALIASES[cleanId];
  return profiles.find(
    (e) => e.id.toLowerCase() === cleanId || (aliasedId !== undefined && e.id === aliasedId)
  );
}
