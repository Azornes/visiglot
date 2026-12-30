import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Download,
  RefreshCw,
  Check,
  Globe,
  Loader2,
  AlertCircle,
  Sparkles,
  Settings2,
  ShoppingBag,
} from 'lucide-react';
import { api } from '../../api/tauri';
import { Modal, normalizeSearchText, soundEffects } from '../../shared-ui';
import { useTranslation } from '../../i18n';
import type { MarketplacePluginItem, MarketplaceIndexResponse } from '../../types';
import { EngineIcon } from '../common/EngineIcons';
import { PluginCatalogFilterBar } from './PluginCatalogFilterBar';
import { usePluginCatalogFilters } from './hooks/usePluginCatalogFilters';
import type { PluginExtraFilterOption } from './pluginCatalogFilters';

export const DEFAULT_MARKETPLACE_REPO = 'https://raw.githubusercontent.com/Azornes/visiglot-community-plugins/main/marketplace.json';

export interface MarketplaceViewProps {
  onPluginInstalledOrUpdated: () => void;
  className?: string;
}

function getPluginLanguageTag(plugin: MarketplacePluginItem): string | null {
  const text = normalizeSearchText(`${plugin.id} ${plugin.name} ${plugin.description}`);
  if (text.includes('english') || text.includes('en-us') || text.includes('en_us')) return 'English';
  if (text.includes('polish') || text.includes('polski')) return 'Polski';
  if (text.includes('japanese') || text.includes('japonski') || text.includes('jp')) return 'Japanese';
  if (text.includes('chinese') || text.includes('chinski') || text.includes('zh')) return 'Chinese';
  if (text.includes('german') || text.includes('niemiecki') || text.includes('de')) return 'Deutsch';
  if (plugin.category === 'translator' || text.includes('multi') || text.includes('deepl') || text.includes('google')) return 'Universal';
  return null;
}

function getPluginRuntimeTag(plugin: MarketplacePluginItem): string {
  const text = `${plugin.id} ${plugin.name} ${plugin.manifestUri || ''}`.toLowerCase();
  if (text.includes('.dll') || text.includes('native') || text.includes('c-abi')) return 'C-ABI DLL';
  if (text.includes('ts') || text.includes('typescript')) return 'TypeScript';
  return 'JavaScript';
}

function getMarketplacePluginMethod(plugin: MarketplacePluginItem): 'local' | 'api' | 'scraper' | 'llm' {
  const text = `${plugin.id} ${plugin.name} ${plugin.description} ${plugin.manifestUri || ''}`.toLowerCase();
  if (text.includes('llm') || text.includes('gpt') || text.includes('gemini') || text.includes('claude') || text.includes('ai ') || text.includes('ollama')) {
    return 'llm';
  }
  if (text.includes('scraper') || text.includes(' web') || text.includes('_web') || text.includes('stron') || text.includes('free web')) {
    return 'scraper';
  }
  if (text.includes('api') || text.includes('cloud') || text.includes('chmur') || text.includes('token') || text.includes('key')) {
    return 'api';
  }
  if (text.includes('offline') || text.includes('lokaln') || text.includes('local') || text.includes('.dll') || text.includes('onnx') || text.includes('native')) {
    return 'local';
  }
  return 'scraper';
}

function getMarketplacePluginFormat(plugin: MarketplacePluginItem): 'native' | 'dynamic' {
  const text = `${plugin.id} ${plugin.name} ${plugin.manifestUri || ''}`.toLowerCase();
  if (text.includes('.dll') || text.includes('native') || text.includes('c-abi')) {
    return 'native';
  }
  return 'dynamic';
}

const MARKETPLACE_LANGUAGE_OPTIONS: readonly PluginExtraFilterOption<MarketplacePluginItem>[] = [
  { id: 'pl', matches: (p) => { const l = getPluginLanguageTag(p)?.toLowerCase(); return l === 'polski' || l === 'universal'; } },
  { id: 'en', matches: (p) => { const l = getPluginLanguageTag(p)?.toLowerCase(); return l === 'english' || l === 'universal'; } },
  { id: 'ja', matches: (p) => { const l = getPluginLanguageTag(p)?.toLowerCase(); return l === 'japanese' || l === 'universal'; } },
  { id: 'zh', matches: (p) => { const l = getPluginLanguageTag(p)?.toLowerCase(); return l === 'chinese' || l === 'universal'; } },
  { id: 'de', matches: (p) => { const l = getPluginLanguageTag(p)?.toLowerCase(); return l === 'deutsch' || l === 'universal'; } },
  { id: 'multi', matches: (p) => getPluginLanguageTag(p)?.toLowerCase() === 'universal' },
];

function getMarketplaceCategory(plugin: MarketplacePluginItem) {
  if (plugin.category === 'ocr') return 'ocr';
  if (plugin.category === 'translator') return 'translator';
  if (plugin.category === 'speech' || plugin.category === 'stt') return 'speech';
  if (plugin.category === 'tts') return 'tts';
  return 'custom';
}

export const MarketplaceView: React.FC<MarketplaceViewProps> = ({
  onPluginInstalledOrUpdated,
  className = '',
}) => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<MarketplaceIndexResponse | null>(null);

  const [customUrl, setCustomUrl] = useState('');
  const [isRepoModalOpen, setIsRepoModalOpen] = useState(false);
  const [repoInputUrl, setRepoInputUrl] = useState('');
  const [actionId, setActionId] = useState<string | null>(null);

  const marketplaceItems = useMemo(() => data?.plugins || [], [data]);
  const {
    categoryFilter,
    setCategoryFilter,
    setFormatFilter,
    setMethodFilter,
    setExtraFilter: setLanguageFilter,
    statusToggleActive: onlyInstalled,
    setStatusToggleActive: setOnlyInstalled,
    searchQuery,
    setSearchQuery,
    clearFilters: handleClearFilters,
    categoryCounts: pluginCounts,
    categoryFilteredItems: categoryFilteredPlugins,
    methodCounts,
    formatCounts,
    extraCounts: languageCounts,
    statusActiveCount: installedCount,
    effectiveMethodFilter,
    effectiveFormatFilter,
    effectiveExtraFilter: effectiveLanguageFilter,
    filteredItems: filteredPlugins,
    isAnyFilterActive,
  } = usePluginCatalogFilters({
    items: marketplaceItems,
    getCategory: getMarketplaceCategory,
    getMethod: getMarketplacePluginMethod,
    getFormat: getMarketplacePluginFormat,
    getStatusActive: (p) => p.isInstalled,
    getSearchFields: (p) => [p.name, p.description, p.author, p.id],
    extraOptions: MARKETPLACE_LANGUAGE_OPTIONS,
  });

  const loadMarketplace = useCallback(async (url?: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.fetchMarketplacePlugins(url);
      setData(res);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const lifecycle = { cancelled: false };
    queueMicrotask(() => {
      if (!lifecycle.cancelled) {
        void loadMarketplace(customUrl.trim() || undefined);
      }
    });
    return () => {
      lifecycle.cancelled = true;
    };
  }, [loadMarketplace, customUrl]);

  const handleInstallOrUpdate = async (item: MarketplacePluginItem) => {
    setActionId(item.id);
    try {
      if (item.manifestUri) {
        await api.updatePluginFromManifest(item.manifestUri);
      } else {
        throw new Error('Brak adresu URI manifestu dla tej wtyczki');
      }
      soundEffects.playSuccessChime();
      await loadMarketplace(customUrl.trim() || undefined);
      onPluginInstalledOrUpdated();
    } catch (err: unknown) {
      soundEffects.playErrorTone();
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
    } finally {
      setActionId(null);
    }
  };

  const activeRepoUrl = customUrl.trim() || data?.url || DEFAULT_MARKETPLACE_REPO;

  return (
    <div className={`space-y-5 ${className}`}>
      {/* 1. Flat Top Header (Seanime Style) */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl sm:text-3xl font-bold text-[var(--fg-heading)] tracking-tight">
            Marketplace
          </h2>
          <p className="text-xs text-[var(--fg-dim)] mt-0.5 leading-relaxed">
            {t('plugin.customSourcesDesc') || 'Browse and install extensions from the repository.'}
          </p>
          <p className="text-[11px] text-[var(--fg-dim)]/70 font-mono mt-1 truncate" title={activeRepoUrl}>
            Source: <span className="opacity-80">{activeRepoUrl}</span>
          </p>
        </div>

        {/* Top-Right Action Buttons: Refresh & Change Repository */}
        <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => loadMarketplace(customUrl.trim() || undefined)}
            disabled={loading}
            className="px-3 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] flex items-center gap-1.5 transition-colors cursor-pointer font-medium shadow-2xs"
            title={t('plugin.refresh')}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span>{t('plugin.refresh')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setRepoInputUrl(customUrl || data?.url || DEFAULT_MARKETPLACE_REPO);
              setIsRepoModalOpen(true);
            }}
            className="px-3 py-1.5 text-xs rounded-lg border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] flex items-center gap-1.5 transition-colors cursor-pointer font-medium shadow-2xs"
            title={t('plugin.changeRepository')}
          >
            <Settings2 size={13} className="text-[var(--accent)]" />
            <span>{t('plugin.changeRepository')}</span>
          </button>
        </div>
      </div>

      <PluginCatalogFilterBar
        tabs={[
          { id: 'all', label: t('plugin.filterAll', { defaultValue: 'All' }), count: pluginCounts.total },
          { id: 'ocr', label: t('plugin.filterOcr', { defaultValue: 'OCR' }), count: pluginCounts.ocr },
          { id: 'translator', label: t('plugin.filterTranslators', { defaultValue: 'Translators' }), count: pluginCounts.translator },
          { id: 'speech', label: t('plugin.filterSpeech', { defaultValue: 'Speech STT' }), count: pluginCounts.speech },
          { id: 'tts', label: t('plugin.filterTts', { defaultValue: 'Speech TTS' }), count: pluginCounts.tts },
          ...(pluginCounts.custom > 0
            ? [{ id: 'custom' as const, label: t('plugin.filterScripts', { defaultValue: 'Scripts' }), count: pluginCounts.custom }]
            : []),
        ]}
        activeCategory={categoryFilter}
        onCategoryChange={setCategoryFilter}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder={t('plugin.marketplaceSearchPlaceholder', { defaultValue: 'Search plugins in catalog...' })}
        methodFilter={effectiveMethodFilter}
        onMethodChange={setMethodFilter}
        methodCounts={methodCounts}
        formatFilter={effectiveFormatFilter}
        onFormatChange={setFormatFilter}
        formatCounts={formatCounts}
        extraDropdown={{
          key: 'language',
          value: effectiveLanguageFilter,
          allValue: 'all',
          onChange: setLanguageFilter,
          inactiveLabel: t('plugin.filterLanguage', { defaultValue: 'Language' }),
          allLabel: t('plugin.allLanguages', { defaultValue: 'All languages' }),
          totalCount: languageCounts.total,
          changeTooltip: t('plugin.changeLanguageTooltip', { defaultValue: 'Change language' }),
          clearTooltip: t('plugin.clearLanguageFilterTooltip', { defaultValue: 'Clear language filter' }),
          activeIcon: <Globe size={12} className="text-[var(--accent)]" />,
          options: [
            { id: 'pl', label: 'Polski', count: languageCounts.pl },
            { id: 'en', label: 'English', count: languageCounts.en },
            { id: 'ja', label: 'Japanese', count: languageCounts.ja },
            { id: 'zh', label: 'Chinese', count: languageCounts.zh },
            { id: 'de', label: 'Deutsch', count: languageCounts.de },
            { id: 'multi', label: 'Multilingual', count: languageCounts.multi },
          ],
        }}
        statusToggle={{
          active: onlyInstalled,
          label: t('plugin.filterInstalled', { defaultValue: 'Installed' }),
          count: installedCount,
          tooltip: onlyInstalled
            ? t('plugin.showAllPlugins', { defaultValue: 'Show all plugins' })
            : t('plugin.showOnlyInstalled', { defaultValue: 'Show only installed plugins' }),
          onToggle: () => setOnlyInstalled((prev) => !prev),
        }}
        filteredCount={filteredPlugins.length}
        totalInCategoryCount={categoryFilteredPlugins.length}
        isAnyFilterActive={isAnyFilterActive}
        onClearFilters={handleClearFilters}
      />

      {/* Error Alert */}
      {error && (
        <div className="flex items-start gap-3 p-3.5 rounded-xl text-xs border bg-rose-500/10 border-rose-500/30 text-rose-300 animate-fadeIn shadow-2xs">
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-400" />
          <div className="flex-1 space-y-1">
            <span className="font-semibold block text-sm">
              {t('plugin.catalogFetchErrorTitle', { defaultValue: 'Failed to load catalog' })}
            </span>
            <span className="leading-relaxed block">{error}</span>
          </div>
          <button
            type="button"
            onClick={() => loadMarketplace(customUrl.trim() || undefined)}
            className="btn-secondary !py-1 !px-2.5 text-xs shrink-0 cursor-pointer"
          >
            {t('common.tryAgain', { defaultValue: 'Try again' })}
          </button>
        </div>
      )}

      {/* 5. 4-Column Extension Cards Grid */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3 text-[var(--fg-dim)] bg-[var(--card-bg)] border border-[var(--border)] rounded-xl">
          <Loader2 size={32} className="animate-spin text-[var(--accent)]" />
          <span className="text-xs font-medium">
            {t('plugin.loadingRepoPlugins', { defaultValue: 'Loading plugins from repository...' })}
          </span>
        </div>
      ) : filteredPlugins.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 gap-2 text-[var(--fg-dim)] border border-dashed border-[var(--border)] rounded-xl bg-[var(--card-bg)]/40">
          <ShoppingBag size={28} className="opacity-40 mb-1" />
          <span className="text-sm font-semibold text-[var(--fg)]">
            {t('plugin.noMatchingPlugins', { defaultValue: 'No plugins match the selected criteria.' })}
          </span>
          {isAnyFilterActive && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="text-xs text-[var(--accent)] hover:underline mt-1 cursor-pointer font-medium"
            >
              {t('plugin.clearFiltersAndSearch', { defaultValue: 'Clear filters and search' })}
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {filteredPlugins.map((plugin) => {
            const isBusy = actionId === plugin.id;
            const isInstalled = plugin.isInstalled;
            const hasUpdate = plugin.updateAvailable;
            const langTag = getPluginLanguageTag(plugin);
            const runtimeTag = getPluginRuntimeTag(plugin);

            return (
              <div
                key={plugin.id}
                className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] hover:border-[var(--border-strong)] transition-all flex flex-col justify-between shadow-2xs group relative"
              >
                {/* Top Row: Square Icon + Name/ID + Top-Right Action Button */}
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div className="w-10 h-10 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] flex items-center justify-center shrink-0 overflow-hidden shadow-2xs group-hover:border-[var(--accent)]/40 transition-colors">
                      {plugin.iconUrl ? (
                        <img src={plugin.iconUrl} alt={plugin.name} className="w-full h-full object-cover" />
                      ) : (
                        <EngineIcon
                          id={plugin.id}
                          name={plugin.name}
                          category={plugin.category}
                          size={22}
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3
                        className="font-semibold text-xs sm:text-sm text-[var(--fg-heading)] truncate leading-tight group-hover:text-[var(--accent)] transition-colors"
                        title={plugin.name}
                      >
                        {plugin.name}
                      </h3>
                      <p className="text-[10px] font-mono text-[var(--fg-dim)]/70 truncate mt-0.5" title={plugin.id}>
                        {plugin.id}
                      </p>
                    </div>
                  </div>

                  {/* Seanime-style Action Button in Top Right */}
                  <div className="shrink-0">
                    {isBusy ? (
                      <div className="w-8 h-8 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] flex items-center justify-center">
                        <Loader2 size={14} className="animate-spin text-[var(--accent)]" />
                      </div>
                    ) : hasUpdate ? (
                      <button
                        type="button"
                        onClick={() => handleInstallOrUpdate(plugin)}
                        className="w-8 h-8 rounded-lg border border-amber-500/40 bg-amber-500/15 text-amber-400 hover:bg-amber-500/25 flex items-center justify-center transition-all cursor-pointer shadow-xs"
                        title={t('plugin.updateTooltip', { version: plugin.version })}
                      >
                        <Sparkles size={14} />
                      </button>
                    ) : isInstalled ? (
                      <div
                        className="w-8 h-8 rounded-lg border border-emerald-500/25 bg-emerald-500/10 text-emerald-400 flex items-center justify-center shadow-xs cursor-default"
                        title={t('plugin.installedTooltip', { version: plugin.installedVersion || plugin.version })}
                      >
                        <Check size={14} />
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleInstallOrUpdate(plugin)}
                        className="w-8 h-8 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] hover:border-[var(--accent)]/50 text-[var(--fg-dim)] hover:text-[var(--fg)] flex items-center justify-center transition-all cursor-pointer shadow-xs"
                        title={t('plugin.installTooltip')}
                      >
                        <Download size={14} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Middle: 2-Line Description */}
                <p
                  className="text-xs text-[var(--fg-dim)] line-clamp-2 mt-2 leading-relaxed h-[2.25rem]"
                  title={plugin.description}
                >
                  {plugin.description}
                </p>

                {/* Bottom: Tags Row */}
                <div className="flex items-center gap-1.5 flex-wrap mt-2.5 pt-2 border-t border-[var(--border)]/25">
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--topbar-bg)] border border-[var(--border)] text-[var(--fg-dim)]">
                    {plugin.version}
                  </span>
                  {plugin.author && (
                    <span
                      className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--topbar-bg)] border border-[var(--border)] text-[var(--fg-dim)] truncate max-w-[80px]"
                      title={plugin.author}
                    >
                      {plugin.author}
                    </span>
                  )}
                  {langTag && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-400 border border-blue-500/30 font-medium">
                      {langTag}
                    </span>
                  )}
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--topbar-bg)] border border-[var(--border)] text-[var(--fg-dim)]">
                    {runtimeTag}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 6. Dedicated "Change Repository" Modal Dialog */}
      <Modal
        isOpen={isRepoModalOpen}
        onClose={() => setIsRepoModalOpen(false)}
        title={t('plugin.repoModalTitle')}
        subtitle={t('plugin.repoModalSubtitle')}
        icon={<Globe size={18} className="text-[var(--accent)]" />}
        footer={
          <div className="flex items-center justify-between w-full">
            <button
              type="button"
              onClick={() => {
                setRepoInputUrl(DEFAULT_MARKETPLACE_REPO);
                setCustomUrl('');
              }}
              className="text-xs text-[var(--accent)] hover:underline flex items-center gap-1.5 font-medium cursor-pointer"
            >
              <span>{t('plugin.repoResetDefault')}</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsRepoModalOpen(false)}
                className="btn-secondary !py-1.5 !px-3 text-xs cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCustomUrl(repoInputUrl.trim());
                  setIsRepoModalOpen(false);
                }}
                className="btn-primary !py-1.5 !px-3.5 text-xs font-semibold cursor-pointer shadow-xs"
              >
                {t('plugin.repoSaveReload')}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div>
            <label className="block text-xs font-medium text-[var(--fg)] mb-1">
              {t('plugin.repoUrlLabel')}
            </label>
            <input
              type="url"
              value={repoInputUrl}
              onChange={(e) => setRepoInputUrl(e.target.value)}
              placeholder="https://..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg)] font-mono outline-none focus:border-[var(--accent)] transition-colors"
            />
          </div>
          <p className="text-[11px] text-[var(--fg-dim)] leading-relaxed">
            {t('plugin.repoUrlHelpText', {
              defaultValue:
                'Enter the URL of a JSON file matching the Visiglot extension marketplace index format. The file must contain an array of plugins with their metadata and manifest URLs.',
            })}
          </p>
        </div>
      </Modal>
    </div>
  );
};
