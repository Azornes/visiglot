import sharedCatalog from '../../catalog.json' with { type: 'json' };
import type {
  ModelInventoryRequest,
  RuntimeModelCatalogItem,
  RuntimeModelInventoryItem,
  PythonModelDownloadProgress,
} from '../types';

export type ModelCapabilityFilter = 'all' | 'tts' | 'asr' | 'align' | 'installed';

export type ModelRuntimeRequirement = 'transcribe_cpp' | 'audiocpp';

export interface ModelBackendMeta {
  backend: string;
  displayName: string;
  runtime: string;
  runtimeKind: ModelRuntimeRequirement;
  capabilities: string[];
}

export interface ModelInventoryGroup {
  backend: string;
  displayName: string;
  runtime: string;
  runtimeKind: ModelRuntimeRequirement;
  package: string;
  capabilities: string[];
  runtimeAvailable: boolean;
  primaryItems: RuntimeModelInventoryItem[];
  secondaryItems: RuntimeModelInventoryItem[];
  allItems: RuntimeModelInventoryItem[];
  installedCount: number;
  loadedCount: number;
}

const TRANSCRIBE_CPP_BACKENDS = new Set([
  'whisper',
  'parakeet',
  'cohere-transcribe',
  'canary',
  'nemotron-asr',
  'voxtral',
  'sensevoice',
  'gigaam',
  'granite-speech',
]);

export function getBackendRuntimeRequirement(backend: string): ModelRuntimeRequirement {
  const normalized = backend.trim().toLowerCase();
  const backendsMap = (sharedCatalog as { backends?: Record<string, { runtime?: string }> }).backends ?? {};
  if (backendsMap[normalized]?.runtime === 'transcribe_cpp' || TRANSCRIBE_CPP_BACKENDS.has(normalized)) {
    return 'transcribe_cpp';
  }
  return 'audiocpp';
}

export function formatModelBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return '—';
  }
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 'B';
  for (const next of units) {
    value /= 1024;
    unit = next;
    if (value < 1024 || next === units[units.length - 1]) break;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${unit}`;
}

export function formatDownloadEta(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  const rounded = Math.ceil(seconds);
  if (rounded < 60) return `${rounded}s`;
  const minutes = Math.floor(rounded / 60);
  const rem = rounded % 60;
  if (minutes < 60) return `${minutes}m ${String(rem).padStart(2, '0')}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

export function computeDownloadFraction(progress: Pick<PythonModelDownloadProgress, 'progress' | 'downloadedBytes' | 'totalBytes'>): number | null {
  if (typeof progress.progress === 'number' && Number.isFinite(progress.progress)) {
    return Math.max(0, Math.min(1, progress.progress));
  }
  if (
    typeof progress.totalBytes === 'number' &&
    progress.totalBytes > 0 &&
    Number.isFinite(progress.downloadedBytes)
  ) {
    return Math.max(0, Math.min(1, progress.downloadedBytes / progress.totalBytes));
  }
  return null;
}

export function buildCatalogFallbackItems(): RuntimeModelCatalogItem[] {
  const modelsMap = (sharedCatalog as { models?: Record<string, Array<Record<string, unknown>>> }).models ?? {};
  const backendsMap = (sharedCatalog as { backends?: Record<string, Record<string, unknown>> }).backends ?? {};
  const result: RuntimeModelCatalogItem[] = [];

  for (const [backend, entries] of Object.entries(modelsMap)) {
    const meta = backendsMap[backend] ?? {};
    const capabilities = Array.isArray(meta.capabilities)
      ? meta.capabilities.map((c) => String(c))
      : [];
    const pkg = String(meta.package ?? meta.runtime ?? backend);

    for (const entry of entries) {
      result.push({
        backend,
        value: String(entry.value ?? ''),
        modelId: String(entry.modelId ?? entry.value ?? ''),
        label: String(entry.label ?? entry.value ?? ''),
        group: String(entry.group ?? backend),
        description: String(entry.description ?? ''),
        recommended: Boolean(entry.recommended),
        license: entry.license ? String(entry.license) : null,
        package: pkg,
        capabilities,
        runtimeAvailable: false,
        cuda: false,
        estimatedSizeBytes: typeof entry.estimatedSizeBytes === 'number' ? entry.estimatedSizeBytes : null,
        estimatedVramGb: typeof entry.estimatedVramGb === 'number' ? entry.estimatedVramGb : null,
        cudaRecommended: Boolean(entry.cudaRecommended),
        parameters: typeof entry.parameters === 'string' ? entry.parameters : null,
        languages: Array.isArray(entry.languages) ? entry.languages.map((l) => String(l)) : [],
        streaming: Boolean(entry.streaming),
        perfAccel: typeof entry.perfAccel === 'number' ? entry.perfAccel : null,
        perfCpu: typeof entry.perfCpu === 'number' ? entry.perfCpu : null,
        accuracy:
          entry.accuracy && typeof entry.accuracy === 'object'
            ? (entry.accuracy as Record<string, number>)
            : undefined,
      });
    }
  }
  return result;
}

export function buildDefaultInventoryRequests(
  catalogItems: readonly RuntimeModelCatalogItem[] = buildCatalogFallbackItems()
): ModelInventoryRequest[] {
  const seen = new Set<string>();
  const requests: ModelInventoryRequest[] = [];
  for (const item of catalogItems) {
    const key = `${item.backend}::${item.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    requests.push({
      backend: item.backend,
      displayName: item.label || item.modelId,
      modelPath: item.value,
    });
  }
  return requests;
}

export function filterInventoryItems(
  items: readonly RuntimeModelInventoryItem[],
  filter: ModelCapabilityFilter,
  query: string
): RuntimeModelInventoryItem[] {
  const q = query.trim().toLowerCase();
  return items.filter((item) => {
    if (filter === 'tts' && !item.capabilities.includes('synthesize')) return false;
    if (filter === 'asr' && !item.capabilities.includes('transcribe')) return false;
    if (filter === 'align' && !item.capabilities.includes('align')) return false;
    if (filter === 'installed' && !item.downloaded && !item.loaded) return false;
    if (!q) return true;
    const backendMeta = getModelBackendMeta(item.backend);
    const backendDisplayName = backendMeta.displayName.toLowerCase();
    const runtimeKeywords =
      backendMeta.runtimeKind === 'audiocpp'
        ? 'audio.cpp audiocpp gguf native'
        : 'transcribe.cpp transcribe whisper gguf native';
    return (
      item.displayName.toLowerCase().includes(q) ||
      item.backend.toLowerCase().includes(q) ||
      backendDisplayName.includes(q) ||
      item.configuredReference.toLowerCase().includes(q) ||
      item.package.toLowerCase().includes(q) ||
      runtimeKeywords.includes(q)
    );
  });
}

export function summarizeModelInventory(items: readonly RuntimeModelInventoryItem[]) {
  let installedCount = 0;
  let loadedCount = 0;
  let totalDiskBytes = 0;
  let estimatedVramGb = 0;
  for (const item of items) {
    if (item.downloaded) installedCount += 1;
    if (item.loaded) {
      loadedCount += 1;
      if (typeof item.estimatedVramGb === 'number') {
        estimatedVramGb += item.estimatedVramGb;
      }
    }
    if (typeof item.sizeBytes === 'number') {
      totalDiskBytes += item.sizeBytes;
    }
  }
  return {
    totalCount: items.length,
    installedCount,
    loadedCount,
    totalDiskBytes,
    estimatedVramGb,
  };
}

export function getModelBackendMeta(backend: string): ModelBackendMeta {
  const backendsMap = (sharedCatalog as { backends?: Record<string, Record<string, unknown>> }).backends ?? {};
  const meta = backendsMap[backend] ?? {};
  return {
    backend,
    displayName: typeof meta.displayName === 'string' && meta.displayName.trim() ? meta.displayName : backend,
    runtime: typeof meta.runtime === 'string' && meta.runtime.trim() ? meta.runtime : 'audiocpp',
    runtimeKind: getBackendRuntimeRequirement(backend),
    capabilities: Array.isArray(meta.capabilities) ? meta.capabilities.map((c) => String(c)) : [],
  };
}

export function formatModelRowTitle(displayName: string): string {
  return displayName
    .replace(/\s+—\s+download from Hugging Face$/i, '')
    .replace(/\s+—\s+local project model$/i, ' (local)')
    .trim();
}

export function isRedundantCatalogEntry(
  item: RuntimeModelInventoryItem,
  catalogMeta?: RuntimeModelCatalogItem
): boolean {
  if (item.downloaded || item.loaded) return false;
  const ref = item.configuredReference;
  if (
    catalogMeta?.group === 'Local project models' ||
    ref.startsWith('models\\') ||
    ref.startsWith('models/')
  ) {
    return true;
  }
  if (item.backend === 'whisper' && (ref === 'large' || ref === 'turbo')) {
    return true;
  }
  return false;
}

export function isSecondaryModelVariant(
  item: RuntimeModelInventoryItem,
  catalogMeta?: RuntimeModelCatalogItem
): boolean {
  if (item.downloaded || item.loaded) return false;
  if (item.backend === 'whisper') {
    return catalogMeta?.group === 'English and distilled' || item.configuredReference === 'large-v1';
  }
  if (item.backend === 'crisperwhisper') {
    return catalogMeta?.group === 'Pro models' || item.configuredReference.endsWith('_pro');
  }
  return false;
}

const BACKEND_DISPLAY_ORDER = [
  'qwen3-asr',
  'whisper',
  'parakeet',
  'cohere-transcribe',
  'canary',
  'nemotron-asr',
  'voxtral',
  'sensevoice',
  'gigaam',
  'granite-speech',
  'crisperwhisper',
  'moss-transcribe-diarize',
  'qwen3-forced-aligner',
  'dots-tts',
  'fish-speech',
  'voxcpm',
  'stable-audio-3-small-sfx',
  'stable-audio-3-small-music',
  'audiocpp',
];

export const MODEL_GRADE_CEILINGS = { A: 4, B: 7, C: 12, D: 20 } as const;

export type ModelGradeLetter = 'A' | 'B' | 'C' | 'D' | 'F';
export type ModelPickRole = 'recommended' | 'fastest' | 'accurate';

export function gradeForError(errorPct: number): { letter: ModelGradeLetter; error: number } {
  if (errorPct <= MODEL_GRADE_CEILINGS.A) return { letter: 'A', error: errorPct };
  if (errorPct <= MODEL_GRADE_CEILINGS.B) return { letter: 'B', error: errorPct };
  if (errorPct <= MODEL_GRADE_CEILINGS.C) return { letter: 'C', error: errorPct };
  if (errorPct <= MODEL_GRADE_CEILINGS.D) return { letter: 'D', error: errorPct };
  return { letter: 'F', error: errorPct };
}

export function computeModelGrade(
  meta: Pick<RuntimeModelCatalogItem, 'accuracy' | 'languages'> | undefined,
  preferredLanguages: readonly string[]
): { letter: ModelGradeLetter; error: number } | null {
  if (!meta?.accuracy) return null;
  const normalizedPrefs = preferredLanguages
    .map((l) => l.trim().toLowerCase().split(/[-_]/)[0])
    .filter((l) => l && l !== 'auto');
  const keys = normalizedPrefs.length > 0 ? normalizedPrefs : ['en', 'pl'];

  const matchedErrors: number[] = [];
  for (const lang of keys) {
    const val = meta.accuracy[lang];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      matchedErrors.push(val);
    }
  }
  if (matchedErrors.length === 0) {
    const fallbackEn = meta.accuracy.en;
    if (typeof fallbackEn === 'number' && Number.isFinite(fallbackEn)) {
      return gradeForError(fallbackEn);
    }
    return null;
  }
  const product = matchedErrors.reduce((acc, v) => acc * Math.max(v, 0.01), 1);
  const geoMean = Math.pow(product, 1 / matchedErrors.length);
  return gradeForError(Math.round(geoMean * 100) / 100);
}

export function computeModelSpeedLevel(perfAccel: number | null | undefined): 1 | 2 | 3 | 4 | null {
  if (typeof perfAccel !== 'number' || !Number.isFinite(perfAccel) || perfAccel <= 0) {
    return null;
  }
  if (perfAccel >= 15) return 4;
  if (perfAccel >= 5) return 3;
  if (perfAccel >= 1.5) return 2;
  return 1;
}

export function computeCatalogPicks(
  catalogItems: readonly RuntimeModelCatalogItem[],
  preferredLanguages: readonly string[]
): Map<string, ModelPickRole> {
  const picks = new Map<string, ModelPickRole>();
  const normalizedPrefs = preferredLanguages
    .map((l) => l.trim().toLowerCase().split(/[-_]/)[0])
    .filter((l) => l && l !== 'auto');
  const targetLangs = normalizedPrefs.length > 0 ? normalizedPrefs : ['en', 'pl'];

  const candidates = catalogItems
    .filter((m) => m.capabilities.includes('transcribe') && m.accuracy)
    .map((m) => {
      const coversAll = targetLangs.every(
        (lang) => typeof m.accuracy?.[lang] === 'number' && Number.isFinite(m.accuracy[lang])
      );
      if (!coversAll) return null;
      const grade = computeModelGrade(m, targetLangs);
      if (!grade) return null;
      return {
        key: `${m.backend}::${m.value}`,
        error: grade.error,
        speed: m.perfAccel ?? 0,
      };
    })
    .filter((x): x is { key: string; error: number; speed: number } => x !== null);

  if (candidates.length === 0) return picks;

  const byAccuracy = [...candidates].sort((a, b) => a.error - b.error || b.speed - a.speed);
  picks.set(byAccuracy[0].key, 'accurate');

  const bySpeed = [...candidates]
    .filter((c) => c.error <= MODEL_GRADE_CEILINGS.C && c.speed > 0)
    .sort((a, b) => b.speed - a.speed || a.error - b.error);
  if (bySpeed.length > 0 && !picks.has(bySpeed[0].key)) {
    picks.set(bySpeed[0].key, 'fastest');
  }
  return picks;
}

export function groupInventoryByBackend(
  items: readonly RuntimeModelInventoryItem[],
  catalogByRef: ReadonlyMap<string, RuntimeModelCatalogItem>,
  options?: {
    includeRedundant?: boolean;
    activeDownloadKeys?: ReadonlySet<string>;
  }
): ModelInventoryGroup[] {
  const includeRedundant = options?.includeRedundant ?? false;
  const activeDownloadKeys = options?.activeDownloadKeys;
  const grouped = new Map<string, ModelInventoryGroup>();

  for (const item of items) {
    const key = `${item.backend}::${item.configuredReference}`;
    const catalogMeta = catalogByRef.get(key);
    const isActiveDownload = activeDownloadKeys?.has(key) ?? false;

    if (!includeRedundant && !isActiveDownload && isRedundantCatalogEntry(item, catalogMeta)) {
      continue;
    }

    let group = grouped.get(item.backend);
    if (!group) {
      const backendMeta = getModelBackendMeta(item.backend);
      group = {
        backend: item.backend,
        displayName: backendMeta.displayName,
        runtime: backendMeta.runtime,
        runtimeKind: backendMeta.runtimeKind,
        package: item.package,
        capabilities: item.capabilities.length > 0 ? item.capabilities : backendMeta.capabilities,
        runtimeAvailable: item.runtimeAvailable,
        primaryItems: [],
        secondaryItems: [],
        allItems: [],
        installedCount: 0,
        loadedCount: 0,
      };
      grouped.set(item.backend, group);
    }

    group.runtimeAvailable = group.runtimeAvailable || item.runtimeAvailable;
    if (item.downloaded) group.installedCount += 1;
    if (item.loaded) group.loadedCount += 1;
    group.allItems.push(item);

    if (!isActiveDownload && isSecondaryModelVariant(item, catalogMeta)) {
      group.secondaryItems.push(item);
    } else {
      group.primaryItems.push(item);
    }
  }

  return Array.from(grouped.values()).sort((a, b) => {
    const idxA = BACKEND_DISPLAY_ORDER.indexOf(a.backend);
    const idxB = BACKEND_DISPLAY_ORDER.indexOf(b.backend);
    const rankA = idxA === -1 ? Number.MAX_SAFE_INTEGER : idxA;
    const rankB = idxB === -1 ? Number.MAX_SAFE_INTEGER : idxB;
    if (rankA !== rankB) return rankA - rankB;
    return a.displayName.localeCompare(b.displayName);
  });
}
