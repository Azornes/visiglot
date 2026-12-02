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

export type NormalizedPluginCategory = Exclude<PluginCatalogCategoryFilter, 'all'>;

export interface PluginCategoryCounts {
  total: number;
  ocr: number;
  translator: number;
  speech: number;
  tts: number;
  custom: number;
}

export function computePluginCategoryCounts<T>(
  items: readonly T[],
  getCategory: (item: T) => NormalizedPluginCategory
): PluginCategoryCounts {
  let ocr = 0;
  let translator = 0;
  let speech = 0;
  let tts = 0;
  let custom = 0;
  for (const item of items) {
    const cat = getCategory(item);
    if (cat === 'ocr') ocr++;
    else if (cat === 'translator') translator++;
    else if (cat === 'speech') speech++;
    else if (cat === 'tts') tts++;
    else custom++;
  }
  return { total: items.length, ocr, translator, speech, tts, custom };
}

export interface PluginExtraFilterOption<T> {
  id: string;
  matches: (item: T) => boolean;
}

export interface EvaluatePluginCatalogParams<T> {
  items: readonly T[];
  categoryFilter: PluginCatalogCategoryFilter;
  methodFilter: PluginCatalogMethodFilter;
  formatFilter: PluginCatalogFormatFilter;
  statusToggleActive: boolean;
  searchQuery: string;
  getCategory: (item: T) => NormalizedPluginCategory;
  getMethod: (item: T) => Exclude<PluginCatalogMethodFilter, 'all'>;
  matchesMethod?: (item: T, method: Exclude<PluginCatalogMethodFilter, 'all'>) => boolean;
  getFormat: (item: T) => Exclude<PluginCatalogFormatFilter, 'all'>;
  getStatusActive: (item: T) => boolean;
  getSearchFields: (item: T) => ReadonlyArray<string | undefined | null>;
  extraFilter?: string;
  extraOptions?: readonly PluginExtraFilterOption<T>[];
}

export interface EvaluatedPluginCatalog<T> {
  categoryCounts: PluginCategoryCounts;
  categoryFilteredItems: T[];
  methodCounts: PluginMethodCounts;
  formatCounts: Required<PluginFormatCounts>;
  extraCounts: Record<string, number>;
  statusActiveCount: number;
  effectiveMethodFilter: PluginCatalogMethodFilter;
  effectiveFormatFilter: PluginCatalogFormatFilter;
  effectiveExtraFilter: string;
  filteredItems: T[];
  isAnyFilterActive: boolean;
}

export function evaluatePluginCatalog<T>(
  params: EvaluatePluginCatalogParams<T>
): EvaluatedPluginCatalog<T> {
  const {
    items,
    categoryFilter,
    methodFilter,
    formatFilter,
    statusToggleActive,
    searchQuery,
    getCategory,
    getMethod,
    matchesMethod,
    getFormat,
    getStatusActive,
    getSearchFields,
    extraFilter = 'all',
    extraOptions,
  } = params;

  const categoryCounts = computePluginCategoryCounts(items, getCategory);
  const categoryFilteredItems =
    categoryFilter === 'all'
      ? [...items]
      : items.filter((item) => getCategory(item) === categoryFilter);

  const methodCounts = computeMethodCounts(categoryFilteredItems, getMethod);
  const formatCounts = computeFormatCounts(categoryFilteredItems, getFormat);
  const statusActiveCount = categoryFilteredItems.filter(getStatusActive).length;

  const extraCounts: Record<string, number> = { total: categoryFilteredItems.length };
  if (extraOptions) {
    for (const opt of extraOptions) {
      extraCounts[opt.id] = categoryFilteredItems.filter(opt.matches).length;
    }
  }

  const effectiveMethodFilter = resolveEffectiveMethodFilter(methodFilter, methodCounts);
  const effectiveFormatFilter = resolveEffectiveFormatFilter(formatFilter, formatCounts);
  const effectiveExtraFilter =
    extraFilter !== 'all' && (extraCounts[extraFilter] ?? 0) === 0 ? 'all' : extraFilter;
  const activeExtraOption =
    effectiveExtraFilter !== 'all'
      ? extraOptions?.find((opt) => opt.id === effectiveExtraFilter)
      : undefined;

  const filteredItems = categoryFilteredItems.filter((item) => {
    if (effectiveFormatFilter !== 'all' && getFormat(item) !== effectiveFormatFilter) {
      return false;
    }
    if (effectiveMethodFilter !== 'all') {
      const ok = matchesMethod
        ? matchesMethod(item, effectiveMethodFilter)
        : getMethod(item) === effectiveMethodFilter;
      if (!ok) return false;
    }
    if (activeExtraOption && !activeExtraOption.matches(item)) {
      return false;
    }
    if (statusToggleActive && !getStatusActive(item)) {
      return false;
    }
    return matchesPluginSearchFields(searchQuery, getSearchFields(item));
  });

  const isAnyFilterActive = isAnyCatalogFilterActive({
    categoryFilter,
    methodFilter: effectiveMethodFilter,
    formatFilter: effectiveFormatFilter,
    extraActive: effectiveExtraFilter !== 'all',
    statusToggleActive,
    searchQuery,
  });

  return {
    categoryCounts,
    categoryFilteredItems,
    methodCounts,
    formatCounts,
    extraCounts,
    statusActiveCount,
    effectiveMethodFilter,
    effectiveFormatFilter,
    effectiveExtraFilter,
    filteredItems,
    isAnyFilterActive,
  };
}
