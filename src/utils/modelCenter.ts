import sharedCatalog from '../../catalog.json' with { type: 'json' };
import type {
  ModelInventoryRequest,
  RuntimeModelCatalogItem,
  RuntimeModelInventoryItem,
  PythonModelDownloadProgress,
} from '../types';

export type ModelCapabilityFilter = 'all' | 'tts' | 'asr' | 'align' | 'installed';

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
    return (
      item.displayName.toLowerCase().includes(q) ||
      item.backend.toLowerCase().includes(q) ||
      item.configuredReference.toLowerCase().includes(q) ||
      item.package.toLowerCase().includes(q)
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
