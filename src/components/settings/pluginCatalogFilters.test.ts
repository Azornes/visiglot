import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFormatCounts,
  computeMethodCounts,
  computePluginCategoryCounts,
  evaluatePluginCatalog,
  isAnyCatalogFilterActive,
  matchesPluginSearchFields,
  resolveEffectiveFormatFilter,
  resolveEffectiveMethodFilter,
} from './pluginCatalogFilters.ts';

test('computeMethodCounts and computeFormatCounts tally plugin categories accurately', () => {
  const items = [
    { method: 'local' as const, format: 'native' as const },
    { method: 'api' as const, format: 'native' as const },
    { method: 'scraper' as const, format: 'dynamic' as const },
    { method: 'llm' as const, format: 'builtin' as const },
  ];

  assert.deepEqual(
    computeMethodCounts(items, (item) => item.method),
    { total: 4, local: 1, api: 1, scraper: 1, llm: 1 }
  );
  assert.deepEqual(
    computeFormatCounts(items, (item) => item.format),
    { total: 4, native: 2, dynamic: 1, builtin: 1 }
  );
});

test('resolveEffectiveMethodFilter and resolveEffectiveFormatFilter fall back to all when count is 0', () => {
  const methodCounts = { total: 2, local: 2, api: 0, scraper: 0, llm: 0 };
  assert.equal(resolveEffectiveMethodFilter('local', methodCounts), 'local');
  assert.equal(resolveEffectiveMethodFilter('api', methodCounts), 'all');
  assert.equal(resolveEffectiveMethodFilter('all', methodCounts), 'all');

  const formatCounts = { total: 2, native: 2, dynamic: 0 };
  assert.equal(resolveEffectiveFormatFilter('native', formatCounts), 'native');
  assert.equal(resolveEffectiveFormatFilter('dynamic', formatCounts), 'all');
  assert.equal(resolveEffectiveFormatFilter('builtin', formatCounts), 'all');
  assert.equal(resolveEffectiveFormatFilter('all', formatCounts), 'all');
});

test('isAnyCatalogFilterActive detects any active tab, dropdown, toggle, extra filter, or search query', () => {
  const base = {
    categoryFilter: 'all',
    methodFilter: 'all',
    formatFilter: 'all',
    statusToggleActive: false,
    searchQuery: '   ',
    extraActive: false,
  };
  assert.equal(isAnyCatalogFilterActive(base), false);
  assert.equal(isAnyCatalogFilterActive({ ...base, categoryFilter: 'ocr' }), true);
  assert.equal(isAnyCatalogFilterActive({ ...base, methodFilter: 'local' }), true);
  assert.equal(isAnyCatalogFilterActive({ ...base, formatFilter: 'dynamic' }), true);
  assert.equal(isAnyCatalogFilterActive({ ...base, statusToggleActive: true }), true);
  assert.equal(isAnyCatalogFilterActive({ ...base, extraActive: true }), true);
  assert.equal(isAnyCatalogFilterActive({ ...base, searchQuery: 'deepl' }), true);
});

test('matchesPluginSearchFields handles empty queries and case-insensitive matching safely', () => {
  assert.equal(matchesPluginSearchFields('', ['DeepL', undefined]), true);
  assert.equal(matchesPluginSearchFields('   ', ['DeepL', null]), true);
  assert.equal(matchesPluginSearchFields('deep', ['GoogleFree', 'DeepL Pro']), true);
  assert.equal(matchesPluginSearchFields('missing', ['GoogleFree', undefined, null]), false);
});

test('computePluginCategoryCounts and evaluatePluginCatalog compute counts, effective fallbacks, and filtered items', () => {
  const sampleItems = [
    { id: 'pp_ocrv6', name: 'PP-OCRv6', cat: 'ocr' as const, method: 'local' as const, fmt: 'native' as const, active: true },
    { id: 'deepl', name: 'DeepL', cat: 'translator' as const, method: 'api' as const, fmt: 'native' as const, active: false },
    { id: 'lingva', name: 'Lingva', cat: 'translator' as const, method: 'scraper' as const, fmt: 'dynamic' as const, active: true },
    { id: 'custom_x', name: 'Custom', cat: 'custom' as const, method: 'llm' as const, fmt: 'dynamic' as const, active: false },
  ];

  assert.deepEqual(
    computePluginCategoryCounts(sampleItems, (i) => i.cat),
    { total: 4, ocr: 1, translator: 2, speech: 0, tts: 0, custom: 1 }
  );

  // When category='ocr', methodFilter='api' has count 0 in OCR -> falls back to 'all'
  const evaluated = evaluatePluginCatalog({
    items: sampleItems,
    categoryFilter: 'ocr',
    methodFilter: 'api',
    formatFilter: 'all',
    statusToggleActive: false,
    searchQuery: '',
    getCategory: (i) => i.cat,
    getMethod: (i) => i.method,
    getFormat: (i) => i.fmt,
    getStatusActive: (i) => i.active,
    getSearchFields: (i) => [i.name, i.id],
  });

  assert.equal(evaluated.effectiveMethodFilter, 'all');
  assert.equal(evaluated.statusActiveCount, 1);
  assert.deepEqual(evaluated.filteredItems.map((i) => i.id), ['pp_ocrv6']);
  assert.equal(evaluated.isAnyFilterActive, true);

  const extraEvaluated = evaluatePluginCatalog({
    items: sampleItems,
    categoryFilter: 'all',
    methodFilter: 'all',
    formatFilter: 'all',
    statusToggleActive: true,
    searchQuery: 'ling',
    extraFilter: 'missing_opt',
    extraOptions: [{ id: 'missing_opt', matches: () => false }],
    getCategory: (i) => i.cat,
    getMethod: (i) => i.method,
    getFormat: (i) => i.fmt,
    getStatusActive: (i) => i.active,
    getSearchFields: (i) => [i.name, i.id],
  });
  assert.equal(extraEvaluated.effectiveExtraFilter, 'all');
  assert.deepEqual(extraEvaluated.filteredItems.map((i) => i.id), ['lingva']);
});
