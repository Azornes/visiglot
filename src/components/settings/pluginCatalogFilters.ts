export type PluginCatalogCategoryFilter = 'all' | 'ocr' | 'translator' | 'speech' | 'tts' | 'custom';
export type PluginCatalogMethodFilter = 'all' | 'local' | 'api' | 'scraper' | 'llm';
export type PluginCatalogFormatFilter = 'all' | 'native' | 'dynamic' | 'builtin';

export interface PluginMethodCounts {
  total: number;
  local: number;
  api: number;
  scraper: number;
  llm: number;
}

export interface PluginFormatCounts {
  total: number;
  native: number;
  dynamic: number;
  builtin?: number;
}

export function resolveEffectiveMethodFilter(
  methodFilter: PluginCatalogMethodFilter,
  counts: PluginMethodCounts
): PluginCatalogMethodFilter {
  if (methodFilter !== 'all' && counts[methodFilter] === 0) {
    return 'all';
  }
  return methodFilter;
}

export function resolveEffectiveFormatFilter(
  formatFilter: PluginCatalogFormatFilter,
  counts: PluginFormatCounts
): PluginCatalogFormatFilter {
  if (formatFilter === 'all') return 'all';
  const count =
    formatFilter === 'native'
      ? counts.native
      : formatFilter === 'dynamic'
        ? counts.dynamic
        : (counts.builtin ?? 0);
  return count === 0 ? 'all' : formatFilter;
}

export function computeMethodCounts<T>(
  items: readonly T[],
  getMethod: (item: T) => Exclude<PluginCatalogMethodFilter, 'all'>
): PluginMethodCounts {
  let local = 0;
  let api = 0;
  let scraper = 0;
  let llm = 0;
  for (const item of items) {
    const method = getMethod(item);
    if (method === 'local') local++;
    else if (method === 'api') api++;
    else if (method === 'scraper') scraper++;
    else if (method === 'llm') llm++;
  }
  return { total: items.length, local, api, scraper, llm };
}

export function computeFormatCounts<T>(
  items: readonly T[],
  getFormat: (item: T) => Exclude<PluginCatalogFormatFilter, 'all'>
): Required<PluginFormatCounts> {
  let native = 0;
  let dynamic = 0;
  let builtin = 0;
  for (const item of items) {
    const fmt = getFormat(item);
    if (fmt === 'native') native++;
    else if (fmt === 'dynamic') dynamic++;
    else if (fmt === 'builtin') builtin++;
  }
  return { total: items.length, native, dynamic, builtin };
}

export function isAnyCatalogFilterActive(params: {
  categoryFilter: string;
  methodFilter: string;
  formatFilter: string;
  statusToggleActive: boolean;
  searchQuery: string;
  extraActive?: boolean;
}): boolean {
  return (
    params.categoryFilter !== 'all' ||
    params.methodFilter !== 'all' ||
    params.formatFilter !== 'all' ||
    Boolean(params.extraActive) ||
    params.statusToggleActive ||
    Boolean(params.searchQuery.trim())
  );
}

export function matchesPluginSearchFields(
  searchQuery: string,
  fields: ReadonlyArray<string | undefined | null>
): boolean {
  if (!searchQuery.trim()) return true;
  const q = searchQuery.toLowerCase();
  return fields.some((field) => Boolean(field && field.toLowerCase().includes(q)));
}
