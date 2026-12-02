import { useCallback, useMemo, useState } from 'react';
import {
  evaluatePluginCatalog,
  type NormalizedPluginCategory,
  type PluginCatalogCategoryFilter,
  type PluginCatalogFormatFilter,
  type PluginCatalogMethodFilter,
  type PluginExtraFilterOption,
} from '../pluginCatalogFilters';

export interface UsePluginCatalogFiltersOptions<
  T,
  TCategory extends PluginCatalogCategoryFilter = PluginCatalogCategoryFilter,
> {
  items: readonly T[];
  getCategory: (item: T) => NormalizedPluginCategory;
  getMethod: (item: T) => Exclude<PluginCatalogMethodFilter, 'all'>;
  matchesMethod?: (item: T, method: Exclude<PluginCatalogMethodFilter, 'all'>) => boolean;
  getFormat: (item: T) => Exclude<PluginCatalogFormatFilter, 'all'>;
  getStatusActive: (item: T) => boolean;
  getSearchFields: (item: T) => ReadonlyArray<string | undefined | null>;
  extraOptions?: readonly PluginExtraFilterOption<T>[];
  defaultCategory?: TCategory;
}

export function usePluginCatalogFilters<
  T,
  TCategory extends PluginCatalogCategoryFilter = PluginCatalogCategoryFilter,
>({
  items,
  getCategory,
  getMethod,
  matchesMethod,
  getFormat,
  getStatusActive,
  getSearchFields,
  extraOptions,
  defaultCategory = 'all' as TCategory,
}: UsePluginCatalogFiltersOptions<T, TCategory>) {
  const [categoryFilter, setCategoryFilter] = useState<TCategory>(defaultCategory);
  const [formatFilter, setFormatFilter] = useState<PluginCatalogFormatFilter>('all');
  const [methodFilter, setMethodFilter] = useState<PluginCatalogMethodFilter>('all');
  const [extraFilter, setExtraFilter] = useState<string>('all');
  const [statusToggleActive, setStatusToggleActive] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const evaluated = useMemo(
    () =>
      evaluatePluginCatalog({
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
        extraFilter,
        extraOptions,
      }),
    [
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
      extraFilter,
      extraOptions,
    ]
  );

  const clearFilters = useCallback(() => {
    setCategoryFilter('all' as TCategory);
    setMethodFilter('all');
    setFormatFilter('all');
    setExtraFilter('all');
    setStatusToggleActive(false);
    setSearchQuery('');
  }, []);

  return {
    categoryFilter,
    setCategoryFilter,
    formatFilter,
    setFormatFilter,
    methodFilter,
    setMethodFilter,
    extraFilter,
    setExtraFilter,
    statusToggleActive,
    setStatusToggleActive,
    searchQuery,
    setSearchQuery,
    clearFilters,
    ...evaluated,
  };
}
