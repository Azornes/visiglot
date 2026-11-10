import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Search,
  Download,
  RefreshCw,
  Check,
  Globe,
  Loader2,
  AlertCircle,
  Sparkles,
  Settings2,
  ChevronDown,
  Info,
  X,
  RotateCcw,
  ShoppingBag,
} from 'lucide-react';
import { api } from '../../api/tauri';
import { soundEffects } from '../../utils/soundEffects';
import { useTranslation } from '../../i18n';
import type { MarketplacePluginItem, MarketplaceIndexResponse } from '../../types';
import { EngineIcon } from '../common/EngineIcons';
import { Modal } from '../common/Modal';

export const DEFAULT_MARKETPLACE_REPO = 'https://raw.githubusercontent.com/visiglot/community-plugins/main/marketplace.json';

export interface MarketplaceViewProps {
  onPluginInstalledOrUpdated: () => void;
  className?: string;
}

function getPluginLanguageTag(plugin: MarketplacePluginItem): string | null {
  const text = `${plugin.id} ${plugin.name} ${plugin.description}`.toLowerCase();
  if (text.includes('english') || text.includes('en-us') || text.includes('en_us')) return 'English';
  if (text.includes('polish') || text.includes('polski')) return 'Polski';
  if (text.includes('japanese') || text.includes('japoński') || text.includes('jp')) return 'Japanese';
  if (text.includes('chinese') || text.includes('chiński') || text.includes('zh')) return 'Chinese';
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

export const MarketplaceView: React.FC<MarketplaceViewProps> = ({
  onPluginInstalledOrUpdated,
  className = '',
}) => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<MarketplaceIndexResponse | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'translator' | 'ocr' | 'speech' | 'custom'>('all');
  const [languageFilter, setLanguageFilter] = useState<string>('all');
  const [customUrl, setCustomUrl] = useState('');
  const [isRepoModalOpen, setIsRepoModalOpen] = useState(false);
  const [repoInputUrl, setRepoInputUrl] = useState('');
  const [actionId, setActionId] = useState<string | null>(null);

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
    loadMarketplace(customUrl.trim() || undefined);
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

  const filteredPlugins = useMemo(() => {
    if (!data?.plugins) return [];
    return data.plugins.filter((p) => {
      // Category filter
      if (categoryFilter === 'translator' && p.category !== 'translator') return false;
      if (categoryFilter === 'ocr' && p.category !== 'ocr') return false;
      if (categoryFilter === 'speech' && p.category !== 'speech' && p.category !== 'tts') return false;
      if (categoryFilter === 'custom' && (p.category === 'translator' || p.category === 'ocr')) return false;

      // Language filter
      if (languageFilter !== 'all') {
        const lang = getPluginLanguageTag(p)?.toLowerCase();
        if (languageFilter === 'en' && lang !== 'english' && lang !== 'universal') return false;
        if (languageFilter === 'pl' && lang !== 'polski' && lang !== 'universal') return false;
        if (languageFilter === 'ja' && lang !== 'japanese' && lang !== 'universal') return false;
        if (languageFilter === 'zh' && lang !== 'chinese' && lang !== 'universal') return false;
        if (languageFilter === 'de' && lang !== 'deutsch' && lang !== 'universal') return false;
        if (languageFilter === 'multi' && lang !== 'universal') return false;
      }

      // Search query filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = p.name.toLowerCase().includes(q);
        const matchesDesc = p.description.toLowerCase().includes(q);
        const matchesAuthor = p.author ? p.author.toLowerCase().includes(q) : false;
        const matchesId = p.id.toLowerCase().includes(q);
        return matchesName || matchesDesc || matchesAuthor || matchesId;
      }
      return true;
    });
  }, [data, categoryFilter, languageFilter, searchQuery]);

  // Dynamic section title and subtitle depending on active category
  const sectionMeta = useMemo(() => {
    switch (categoryFilter) {
      case 'translator':
        return {
          title: t('plugin.categoryTranslators'),
          description: 'Tłumacze online, lokalne modele LLM oraz silniki neuronowe do tłumaczenia tekstu na żywo.',
        };
      case 'ocr':
        return {
          title: t('plugin.categoryOcrEngines'),
          description: 'Wysokowydajne silniki OCR offline oraz usługi chmurowe do wyodrębniania tekstu z obrazu.',
        };
      case 'speech':
        return {
          title: t('plugin.categorySpeechTts'),
          description: 'Moduły rozpoznawania mowy (STT) i syntezy głosu (TTS) do dyktowania i odczytywania tekstu.',
        };
      case 'custom':
        return {
          title: t('plugin.categoryCustomScripts'),
          description: 'Niestandardowe skrypty QuickJS i moduły rozszerzające możliwości Visiglot.',
        };
      case 'all':
      default:
        return {
          title: t('plugin.customSources'),
          description: t('plugin.customSourcesDesc'),
        };
    }
  }, [categoryFilter, t]);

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

      {/* 2. Category Pills Row (Row 1) */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
        {[
          { id: 'all' as const, label: t('plugin.categoryAll') },
          { id: 'translator' as const, label: t('plugin.categoryTranslators') },
          { id: 'ocr' as const, label: t('plugin.categoryOcrEngines') },
          { id: 'speech' as const, label: t('plugin.categorySpeechTts') },
          { id: 'custom' as const, label: t('plugin.categoryCustomScripts') },
        ].map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setCategoryFilter(cat.id)}
            className={`px-3.5 py-1 text-xs rounded-full font-medium transition-all cursor-pointer whitespace-nowrap ${
              categoryFilter === cat.id
                ? 'bg-[var(--control-bg)] text-[var(--fg-heading)] border border-[var(--border-strong)] font-semibold shadow-xs'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--control-bg)]/40 border border-transparent'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* 3. Filters & Search Row (Row 2) */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        {/* Language selector */}
        <div className="relative shrink-0">
          <select
            value={languageFilter}
            onChange={(e) => setLanguageFilter(e.target.value)}
            className="appearance-none text-xs pl-3 pr-8 py-2 bg-[var(--control-bg)] border border-[var(--border)] rounded-lg text-[var(--fg)] focus:border-[var(--accent)] cursor-pointer transition-colors focus:outline-none"
          >
            <option value="all">{t('plugin.allLanguages')}</option>
            <option value="en">English</option>
            <option value="pl">Polski</option>
            <option value="ja">Japanese</option>
            <option value="zh">Chinese</option>
            <option value="de">Deutsch</option>
            <option value="multi">Multilingual</option>
          </select>
          <ChevronDown
            size={13}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] pointer-events-none"
          />
        </div>

        {/* Search input */}
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('plugin.marketplaceSearchPlaceholder') || 'Search extensions...'}
            className="text-xs w-full pl-9 pr-8 py-2 bg-[var(--control-bg)] border border-[var(--border)] rounded-lg text-[var(--fg)] placeholder:text-[var(--fg-dim)]/50 focus:border-[var(--accent)] transition-colors focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* 4. Section Header with Icon and Subtitle */}
      <div className="pt-2">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--fg-heading)]">
          <span className="text-[var(--accent)]">⊕</span>
          <span>{sectionMeta.title}</span>
          <span title={sectionMeta.description} className="inline-flex cursor-help">
            <Info
              size={13}
              className="text-[var(--fg-dim)]/70 hover:text-[var(--fg)] transition-colors"
            />
          </span>
        </div>
        <p className="text-xs text-[var(--fg-dim)] mt-0.5 leading-relaxed">
          {sectionMeta.description}
        </p>
      </div>

      {/* Error Alert */}
      {error && (
        <div className="flex items-start gap-3 p-3.5 rounded-xl text-xs border bg-rose-500/10 border-rose-500/30 text-rose-300 animate-fadeIn shadow-2xs">
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-400" />
          <div className="flex-1 space-y-1">
            <span className="font-semibold block text-sm">Błąd pobierania katalogu</span>
            <span className="leading-relaxed block">{error}</span>
          </div>
          <button
            type="button"
            onClick={() => loadMarketplace(customUrl.trim() || undefined)}
            className="btn-secondary !py-1 !px-2.5 text-xs shrink-0 cursor-pointer"
          >
            Spróbuj ponownie
          </button>
        </div>
      )}

      {/* 5. 4-Column Extension Cards Grid (Seanime Style) */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3 text-[var(--fg-dim)] bg-[var(--card-bg)] border border-[var(--border)] rounded-xl">
          <Loader2 size={32} className="animate-spin text-[var(--accent)]" />
          <span className="text-xs font-medium">Ładowanie wtyczek z repozytorium...</span>
        </div>
      ) : filteredPlugins.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 gap-2 text-[var(--fg-dim)] border border-dashed border-[var(--border)] rounded-xl bg-[var(--card-bg)]/40">
          <ShoppingBag size={28} className="opacity-40 mb-1" />
          <span className="text-sm font-semibold text-[var(--fg)]">Brak rozszerzeń w wybranej kategorii</span>
          <span className="text-xs">Spróbuj zmienić kategorię, język lub wyczyścić wyszukiwarkę</span>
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
        maxWidth={540}
        footer={
          <div className="flex items-center justify-between w-full">
            <button
              type="button"
              onClick={() => setRepoInputUrl(DEFAULT_MARKETPLACE_REPO)}
              className="btn-secondary !py-1.5 !px-3 text-xs flex items-center gap-1.5 text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer"
            >
              <RotateCcw size={12} />
              <span>{t('plugin.repoResetDefault')}</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsRepoModalOpen(false)}
                className="btn-secondary !py-1.5 !px-3 text-xs cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={() => {
                  const nextUrl = repoInputUrl.trim();
                  setCustomUrl(nextUrl);
                  setIsRepoModalOpen(false);
                  loadMarketplace(nextUrl || undefined);
                }}
                className="btn-primary !py-1.5 !px-3.5 text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Check size={12} />
                <span>{t('plugin.repoSaveReload')}</span>
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-3 py-2">
          <label className="text-xs font-semibold text-[var(--fg-heading)] block">
            {t('plugin.repoUrlLabel')}
          </label>
          <input
            type="url"
            value={repoInputUrl}
            onChange={(e) => setRepoInputUrl(e.target.value)}
            placeholder="https://raw.githubusercontent.com/.../marketplace.json"
            className="form-input text-xs w-full font-mono bg-[var(--control-bg)] border border-[var(--border)] rounded-lg p-2.5 text-[var(--fg)] placeholder:text-[var(--fg-dim)]/50 focus:border-[var(--accent)] transition-colors"
          />
          <p className="text-[11px] text-[var(--fg-dim)] leading-relaxed">
            Domyślne repozytorium jest hostowane przez społeczność Visiglot i zawiera zweryfikowane rozszerzenia, skrypty QuickJS oraz moduły C-ABI (.DLL).
          </p>
        </div>
      </Modal>
    </div>
  );
};
