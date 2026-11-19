import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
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
  X,
  ShoppingBag,
  CheckCircle2,
  Cpu,
  KeyRound,
  Bot,
} from 'lucide-react';
import { api } from '../../api/tauri';
import { soundEffects } from '../../shared-ui';
import { useTranslation } from '../../i18n';
import type { MarketplacePluginItem, MarketplaceIndexResponse } from '../../types';
import { EngineIcon } from '../common/EngineIcons';
import { Modal } from '../../shared-ui';

export const DEFAULT_MARKETPLACE_REPO = 'https://raw.githubusercontent.com/visiglot/community-plugins/main/marketplace.json';

export interface MarketplaceViewProps {
  onPluginInstalledOrUpdated: () => void;
  className?: string;
}

function getPluginLanguageTag(plugin: MarketplacePluginItem): string | null {
  const text = `${plugin.id} ${plugin.name} ${plugin.description}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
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

export const MarketplaceView: React.FC<MarketplaceViewProps> = ({
  onPluginInstalledOrUpdated,
  className = '',
}) => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<MarketplaceIndexResponse | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'ocr' | 'translator' | 'speech' | 'tts' | 'custom'>('all');
  const [methodFilter, setMethodFilter] = useState<'all' | 'local' | 'api' | 'scraper' | 'llm'>('all');
  const [formatFilter, setFormatFilter] = useState<'all' | 'native' | 'dynamic'>('all');
  const [languageFilter, setLanguageFilter] = useState<string>('all');
  const [onlyInstalled, setOnlyInstalled] = useState(false);

  const [isMethodMenuOpen, setIsMethodMenuOpen] = useState(false);
  const [isFormatMenuOpen, setIsFormatMenuOpen] = useState(false);
  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);

  const methodMenuRef = useRef<HTMLDivElement>(null);
  const formatMenuRef = useRef<HTMLDivElement>(null);
  const langMenuRef = useRef<HTMLDivElement>(null);

  const [customUrl, setCustomUrl] = useState('');
  const [isRepoModalOpen, setIsRepoModalOpen] = useState(false);
  const [repoInputUrl, setRepoInputUrl] = useState('');
  const [actionId, setActionId] = useState<string | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (methodMenuRef.current && !methodMenuRef.current.contains(e.target as Node)) {
        setIsMethodMenuOpen(false);
      }
      if (formatMenuRef.current && !formatMenuRef.current.contains(e.target as Node)) {
        setIsFormatMenuOpen(false);
      }
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node)) {
        setIsLangMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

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

  const pluginCounts = useMemo(() => {
    const list = data?.plugins || [];
    return {
      total: list.length,
      ocr: list.filter((p) => p.category === 'ocr').length,
      translator: list.filter((p) => p.category === 'translator').length,
      speech: list.filter((p) => p.category === 'speech' || p.category === 'stt').length,
      tts: list.filter((p) => p.category === 'tts').length,
      custom: list.filter((p) => !['ocr', 'translator', 'speech', 'stt', 'tts'].includes(p.category)).length,
    };
  }, [data]);

  const categoryFilteredPlugins = useMemo(() => {
    if (!data?.plugins) return [];
    return data.plugins.filter((p) => {
      if (categoryFilter === 'ocr') return p.category === 'ocr';
      if (categoryFilter === 'translator') return p.category === 'translator';
      if (categoryFilter === 'speech') return p.category === 'speech' || p.category === 'stt';
      if (categoryFilter === 'tts') return p.category === 'tts';
      if (categoryFilter === 'custom') return !['ocr', 'translator', 'speech', 'stt', 'tts'].includes(p.category);
      return true;
    });
  }, [data, categoryFilter]);

  const methodCounts = useMemo(() => {
    const total = categoryFilteredPlugins.length;
    const local = categoryFilteredPlugins.filter((p) => getMarketplacePluginMethod(p) === 'local').length;
    const apiCount = categoryFilteredPlugins.filter((p) => getMarketplacePluginMethod(p) === 'api').length;
    const scraper = categoryFilteredPlugins.filter((p) => getMarketplacePluginMethod(p) === 'scraper').length;
    const llm = categoryFilteredPlugins.filter((p) => getMarketplacePluginMethod(p) === 'llm').length;
    return { total, local, api: apiCount, scraper, llm };
  }, [categoryFilteredPlugins]);

  const formatCounts = useMemo(() => {
    const total = categoryFilteredPlugins.length;
    const native = categoryFilteredPlugins.filter((p) => getMarketplacePluginFormat(p) === 'native').length;
    const dynamic = categoryFilteredPlugins.filter((p) => getMarketplacePluginFormat(p) === 'dynamic').length;
    return { total, native, dynamic };
  }, [categoryFilteredPlugins]);

  const languageCounts = useMemo(() => {
    const total = categoryFilteredPlugins.length;
    const pl = categoryFilteredPlugins.filter((p) => {
      const l = getPluginLanguageTag(p)?.toLowerCase();
      return l === 'polski' || l === 'universal';
    }).length;
    const en = categoryFilteredPlugins.filter((p) => {
      const l = getPluginLanguageTag(p)?.toLowerCase();
      return l === 'english' || l === 'universal';
    }).length;
    const ja = categoryFilteredPlugins.filter((p) => {
      const l = getPluginLanguageTag(p)?.toLowerCase();
      return l === 'japanese' || l === 'universal';
    }).length;
    const zh = categoryFilteredPlugins.filter((p) => {
      const l = getPluginLanguageTag(p)?.toLowerCase();
      return l === 'chinese' || l === 'universal';
    }).length;
    const de = categoryFilteredPlugins.filter((p) => {
      const l = getPluginLanguageTag(p)?.toLowerCase();
      return l === 'deutsch' || l === 'universal';
    }).length;
    const multi = categoryFilteredPlugins.filter((p) => {
      const l = getPluginLanguageTag(p)?.toLowerCase();
      return l === 'universal';
    }).length;
    return { total, pl, en, ja, zh, de, multi };
  }, [categoryFilteredPlugins]);

  const installedCount = useMemo(() => {
    return categoryFilteredPlugins.filter((p) => p.isInstalled).length;
  }, [categoryFilteredPlugins]);

  if (methodFilter !== 'all' && methodCounts[methodFilter] === 0) {
    setMethodFilter('all');
  }
  if (formatFilter !== 'all') {
    const count = formatFilter === 'native' ? formatCounts.native : formatCounts.dynamic;
    if (count === 0) {
      setFormatFilter('all');
    }
  }
  if (languageFilter !== 'all') {
    const count = languageCounts[languageFilter as keyof typeof languageCounts] ?? 0;
    if (count === 0) {
      setLanguageFilter('all');
    }
  }

  const filteredPlugins = useMemo(() => {
    return categoryFilteredPlugins.filter((p) => {
      // Format filter
      if (formatFilter === 'native' && getMarketplacePluginFormat(p) !== 'native') return false;
      if (formatFilter === 'dynamic' && getMarketplacePluginFormat(p) !== 'dynamic') return false;

      // Method filter
      if (methodFilter !== 'all' && getMarketplacePluginMethod(p) !== methodFilter) return false;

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

      // Installed toggle filter
      if (onlyInstalled && !p.isInstalled) return false;

      // Search query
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
  }, [categoryFilteredPlugins, formatFilter, methodFilter, languageFilter, onlyInstalled, searchQuery]);

  const isAnyFilterActive = useMemo(() => {
    return (
      categoryFilter !== 'all' ||
      methodFilter !== 'all' ||
      formatFilter !== 'all' ||
      languageFilter !== 'all' ||
      onlyInstalled ||
      Boolean(searchQuery.trim())
    );
  }, [categoryFilter, methodFilter, formatFilter, languageFilter, onlyInstalled, searchQuery]);

  const handleClearFilters = useCallback(() => {
    setCategoryFilter('all');
    setMethodFilter('all');
    setFormatFilter('all');
    setLanguageFilter('all');
    setOnlyInstalled(false);
    setSearchQuery('');
  }, []);

  const languageLabel = useMemo(() => {
    switch (languageFilter) {
      case 'pl': return 'Polski';
      case 'en': return 'English';
      case 'ja': return 'Japanese';
      case 'zh': return 'Chinese';
      case 'de': return 'Deutsch';
      case 'multi': return 'Multilingual';
      default: return '';
    }
  }, [languageFilter]);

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

      {/* Primary Category Tabs (Full-width flat tabs, unified with Installed plugins) */}
      <div className="flex items-center gap-1 border-b border-[var(--border)]/70 pb-px overflow-x-auto select-none no-scrollbar">
        {[
          { id: 'all' as const, label: t('plugin.filterAll', { defaultValue: 'All' }), count: pluginCounts.total },
          { id: 'ocr' as const, label: t('plugin.filterOcr', { defaultValue: 'OCR' }), count: pluginCounts.ocr },
          { id: 'translator' as const, label: t('plugin.filterTranslators', { defaultValue: 'Translators' }), count: pluginCounts.translator },
          { id: 'speech' as const, label: t('plugin.filterSpeech', { defaultValue: 'Speech STT' }), count: pluginCounts.speech },
          { id: 'tts' as const, label: t('plugin.filterTts', { defaultValue: 'Speech TTS' }), count: pluginCounts.tts },
          ...(pluginCounts.custom > 0
            ? [{ id: 'custom' as const, label: t('plugin.filterScripts', { defaultValue: 'Scripts' }), count: pluginCounts.custom }]
            : []),
        ].map((tab) => {
          const isActive = categoryFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={`px-3.5 py-2 text-xs font-medium transition-all cursor-pointer flex items-center gap-2 border-b-2 -mb-px shrink-0 ${
                isActive
                  ? 'border-[var(--accent)] text-[var(--fg-heading)] font-semibold'
                  : 'border-transparent text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border)]'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full transition-colors ${
                  isActive
                    ? 'bg-[var(--accent)]/20 text-[var(--accent)] font-bold'
                    : 'bg-[var(--control-bg)] text-[var(--fg-dim)]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Compact 1-Line Toolbar (Search + Dropdown Filters + Status) */}
      <div className="flex items-center gap-2 text-xs flex-wrap">
        {/* Search input (flexible width) */}
        <div className="relative flex-1 min-w-[180px]">
          <input
            type="text"
            placeholder={t('plugin.marketplaceSearchPlaceholder', { defaultValue: 'Search plugins in catalog...' })}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-8 pr-7 py-1.5 text-xs rounded-xl bg-[var(--control-bg)]/70 border border-[var(--border)] text-[var(--fg)] placeholder-[var(--fg-dim)] outline-none focus:border-[var(--accent)] transition-all"
          />
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] pointer-events-none" />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] p-0.5 cursor-pointer"
              title={t('plugin.clearSearchTooltip', { defaultValue: 'Clear search' })}
            >
              <X size={12} />
            </button>
          )}
        </div>

        {/* Method Dropdown */}
        <div ref={methodMenuRef} className="relative shrink-0">
          {methodFilter === 'all' ? (
            <button
              type="button"
              onClick={() => {
                setIsMethodMenuOpen((prev) => !prev);
                setIsFormatMenuOpen(false);
                setIsLangMenuOpen(false);
              }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 border ${
                isMethodMenuOpen
                  ? 'bg-[var(--panel-hover)] border-[var(--accent)] text-[var(--fg)]'
                  : 'bg-[var(--control-bg)]/70 border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
              }`}
            >
              <span>{t('plugin.filterMethod', { defaultValue: 'Method' })}</span>
              <ChevronDown size={11} className={`opacity-60 transition-transform ${isMethodMenuOpen ? 'rotate-180' : ''}`} />
            </button>
          ) : (
            <div className="flex items-center rounded-xl bg-[var(--accent)]/15 border border-[var(--accent)]/40 text-[var(--accent)] font-semibold shadow-xs text-xs">
              <button
                type="button"
                onClick={() => {
                  setIsMethodMenuOpen((prev) => !prev);
                  setIsFormatMenuOpen(false);
                  setIsLangMenuOpen(false);
                }}
                className="px-2.5 py-1.5 flex items-center gap-1.5 cursor-pointer hover:bg-[var(--accent)]/10 rounded-l-xl"
                title={t('plugin.changeMethodTooltip', { defaultValue: 'Change execution method' })}
              >
                {methodFilter === 'local' && <Cpu size={12} className="text-emerald-400" />}
                {methodFilter === 'api' && <KeyRound size={12} className="text-amber-400" />}
                {methodFilter === 'scraper' && <Globe size={12} className="text-sky-400" />}
                {methodFilter === 'llm' && <Bot size={12} className="text-purple-400" />}
                <span>
                  {methodFilter === 'local' && t('plugin.methodLocal', { defaultValue: 'Local' })}
                  {methodFilter === 'api' && t('plugin.methodApi', { defaultValue: 'API Key' })}
                  {methodFilter === 'scraper' && t('plugin.methodScraper', { defaultValue: 'Web Scraper' })}
                  {methodFilter === 'llm' && t('plugin.methodLlm', { defaultValue: 'AI / LLM' })}
                </span>
                <span className="text-[9.5px] font-mono px-1.5 py-0.2 rounded-full bg-[var(--accent)]/25 text-[var(--accent)] font-bold">
                  {methodCounts[methodFilter]}
                </span>
                <ChevronDown size={11} className="opacity-60" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setMethodFilter('all');
                  setIsMethodMenuOpen(false);
                }}
                className="pr-2 pl-0.5 py-1.5 hover:opacity-80 cursor-pointer text-[var(--accent)]"
                title={t('plugin.clearMethodFilterTooltip', { defaultValue: 'Clear method filter' })}
              >
                <X size={12} />
              </button>
            </div>
          )}

          {/* Sposób Menu Popover */}
          {isMethodMenuOpen && (
            <div className="absolute left-0 top-full mt-1.5 w-48 py-1 rounded-xl bg-[var(--panel)] border border-[var(--border)] shadow-xl z-50 text-xs">
              <button
                type="button"
                onClick={() => {
                  setMethodFilter('all');
                  setIsMethodMenuOpen(false);
                }}
                className={`w-full px-3 py-1.5 flex items-center justify-between text-left cursor-pointer transition-colors ${
                  methodFilter === 'all'
                    ? 'bg-[var(--accent)]/10 text-[var(--accent)] font-semibold'
                    : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
                }`}
              >
                <span>{t('plugin.allMethods') || 'Wszystkie sposoby'}</span>
                <span className="text-[10px] font-mono text-[var(--fg-dim)]">{methodCounts.total}</span>
              </button>
              <div className="h-px bg-[var(--border)]/40 my-1" />
              {[
                { id: 'local' as const, label: t('plugin.methodLocal') || 'Lokalne', count: methodCounts.local, icon: <Cpu size={12} className="text-emerald-400" /> },
                { id: 'api' as const, label: t('plugin.methodApi') || 'Klucz API', count: methodCounts.api, icon: <KeyRound size={12} className="text-amber-400" /> },
                { id: 'scraper' as const, label: t('plugin.methodScraper') || 'Web Scraper', count: methodCounts.scraper, icon: <Globe size={12} className="text-sky-400" /> },
                { id: 'llm' as const, label: t('plugin.methodLlm') || 'AI / LLM', count: methodCounts.llm, icon: <Bot size={12} className="text-purple-400" /> },
              ].filter((item) => item.count > 0).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setMethodFilter(item.id);
                    setIsMethodMenuOpen(false);
                  }}
                  className={`w-full px-3 py-1.5 flex items-center justify-between text-left cursor-pointer transition-colors ${
                    methodFilter === item.id
                      ? 'bg-[var(--accent)]/10 text-[var(--accent)] font-semibold'
                      : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {item.icon}
                    <span>{item.label}</span>
                  </div>
                  <span className="text-[10px] font-mono text-[var(--fg-dim)]">{item.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Format Dropdown */}
        <div ref={formatMenuRef} className="relative shrink-0">
          {formatFilter === 'all' ? (
            <button
              type="button"
              onClick={() => {
                setIsFormatMenuOpen((prev) => !prev);
                setIsMethodMenuOpen(false);
                setIsLangMenuOpen(false);
              }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 border ${
                isFormatMenuOpen
                  ? 'bg-[var(--panel-hover)] border-[var(--accent)] text-[var(--fg)]'
                  : 'bg-[var(--control-bg)]/70 border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
              }`}
            >
              <span>{t('plugin.filterFormat') || 'Format'}</span>
              <ChevronDown size={11} className={`opacity-60 transition-transform ${isFormatMenuOpen ? 'rotate-180' : ''}`} />
            </button>
          ) : (
            <div className="flex items-center rounded-xl bg-[var(--accent)]/15 border border-[var(--accent)]/40 text-[var(--accent)] font-semibold shadow-xs text-xs">
              <button
                type="button"
                onClick={() => {
                  setIsFormatMenuOpen((prev) => !prev);
                  setIsMethodMenuOpen(false);
                  setIsLangMenuOpen(false);
                }}
                className="px-2.5 py-1.5 flex items-center gap-1.5 cursor-pointer hover:bg-[var(--accent)]/10 rounded-l-xl"
                title={t('plugin.changeFormatTooltip', { defaultValue: 'Change plugin format' })}
              >
                <span>
                  {formatFilter === 'native' && '.DLL'}
                  {formatFilter === 'dynamic' && 'QuickJS'}
                </span>
                <span className="text-[9.5px] font-mono px-1.5 py-0.2 rounded-full bg-[var(--accent)]/25 text-[var(--accent)] font-bold">
                  {formatFilter === 'native' ? formatCounts.native : formatCounts.dynamic}
                </span>
                <ChevronDown size={11} className="opacity-60" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setFormatFilter('all');
                  setIsFormatMenuOpen(false);
                }}
                className="pr-2 pl-0.5 py-1.5 hover:opacity-80 cursor-pointer text-[var(--accent)]"
                title={t('plugin.clearFormatFilterTooltip', { defaultValue: 'Clear format filter' })}
              >
                <X size={12} />
              </button>
            </div>
          )}

          {/* Format Menu Popover */}
          {isFormatMenuOpen && (
            <div className="absolute left-0 top-full mt-1.5 w-44 py-1 rounded-xl bg-[var(--panel)] border border-[var(--border)] shadow-xl z-50 text-xs">
              <button
                type="button"
                onClick={() => {
                  setFormatFilter('all');
                  setIsFormatMenuOpen(false);
                }}
                className={`w-full px-3 py-1.5 flex items-center justify-between text-left cursor-pointer transition-colors ${
                  formatFilter === 'all'
                    ? 'bg-[var(--accent)]/10 text-[var(--accent)] font-semibold'
                    : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
                }`}
              >
                <span>{t('plugin.allFormats') || 'Wszystkie formaty'}</span>
                <span className="text-[10px] font-mono text-[var(--fg-dim)]">{formatCounts.total}</span>
              </button>
              <div className="h-px bg-[var(--border)]/40 my-1" />
              {[
                { id: 'native' as const, label: '.DLL', count: formatCounts.native },
                { id: 'dynamic' as const, label: 'QuickJS', count: formatCounts.dynamic },
              ].filter((item) => item.count > 0).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setFormatFilter(item.id);
                    setIsFormatMenuOpen(false);
                  }}
                  className={`w-full px-3 py-1.5 flex items-center justify-between text-left cursor-pointer transition-colors ${
                    formatFilter === item.id
                      ? 'bg-[var(--accent)]/10 text-[var(--accent)] font-semibold'
                      : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
                  }`}
                >
                  <span>{item.label}</span>
                  <span className="text-[10px] font-mono text-[var(--fg-dim)]">{item.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Język (Language) Dropdown */}
        <div ref={langMenuRef} className="relative shrink-0">
          {languageFilter === 'all' ? (
            <button
              type="button"
              onClick={() => {
                setIsLangMenuOpen((prev) => !prev);
                setIsMethodMenuOpen(false);
                setIsFormatMenuOpen(false);
              }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 border ${
                isLangMenuOpen
                  ? 'bg-[var(--panel-hover)] border-[var(--accent)] text-[var(--fg)]'
                  : 'bg-[var(--control-bg)]/70 border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
              }`}
            >
              <span>{t('plugin.filterLanguage', { defaultValue: 'Language' })}</span>
              <ChevronDown size={11} className={`opacity-60 transition-transform ${isLangMenuOpen ? 'rotate-180' : ''}`} />
            </button>
          ) : (
            <div className="flex items-center rounded-xl bg-[var(--accent)]/15 border border-[var(--accent)]/40 text-[var(--accent)] font-semibold shadow-xs text-xs">
              <button
                type="button"
                onClick={() => {
                  setIsLangMenuOpen((prev) => !prev);
                  setIsMethodMenuOpen(false);
                  setIsFormatMenuOpen(false);
                }}
                className="px-2.5 py-1.5 flex items-center gap-1.5 cursor-pointer hover:bg-[var(--accent)]/10 rounded-l-xl"
                title={t('plugin.changeLanguageTooltip', { defaultValue: 'Change language' })}
              >
                <Globe size={12} className="text-[var(--accent)]" />
                <span>{languageLabel}</span>
                <span className="text-[9.5px] font-mono px-1.5 py-0.2 rounded-full bg-[var(--accent)]/25 text-[var(--accent)] font-bold">
                  {languageCounts[languageFilter as keyof typeof languageCounts] ?? 0}
                </span>
                <ChevronDown size={11} className="opacity-60" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLanguageFilter('all');
                  setIsLangMenuOpen(false);
                }}
                className="pr-2 pl-0.5 py-1.5 hover:opacity-80 cursor-pointer text-[var(--accent)]"
                title={t('plugin.clearLanguageFilterTooltip', { defaultValue: 'Clear language filter' })}
              >
                <X size={12} />
              </button>
            </div>
          )}

          {/* Language Menu Popover */}
          {isLangMenuOpen && (
            <div className="absolute left-0 top-full mt-1.5 w-48 py-1 rounded-xl bg-[var(--panel)] border border-[var(--border)] shadow-xl z-50 text-xs">
              <button
                type="button"
                onClick={() => {
                  setLanguageFilter('all');
                  setIsLangMenuOpen(false);
                }}
                className={`w-full px-3 py-1.5 flex items-center justify-between text-left cursor-pointer transition-colors ${
                  languageFilter === 'all'
                    ? 'bg-[var(--accent)]/10 text-[var(--accent)] font-semibold'
                    : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
                }`}
              >
                <span>{t('plugin.allLanguages', { defaultValue: 'All languages' })}</span>
                <span className="text-[10px] font-mono text-[var(--fg-dim)]">{languageCounts.total}</span>
              </button>
              <div className="h-px bg-[var(--border)]/40 my-1" />
              {[
                { id: 'pl', label: 'Polski', count: languageCounts.pl },
                { id: 'en', label: 'English', count: languageCounts.en },
                { id: 'ja', label: 'Japanese', count: languageCounts.ja },
                { id: 'zh', label: 'Chinese', count: languageCounts.zh },
                { id: 'de', label: 'Deutsch', count: languageCounts.de },
                { id: 'multi', label: 'Multilingual', count: languageCounts.multi },
              ].filter((item) => item.count > 0).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setLanguageFilter(item.id);
                    setIsLangMenuOpen(false);
                  }}
                  className={`w-full px-3 py-1.5 flex items-center justify-between text-left cursor-pointer transition-colors ${
                    languageFilter === item.id
                      ? 'bg-[var(--accent)]/10 text-[var(--accent)] font-semibold'
                      : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
                  }`}
                >
                  <span>{item.label}</span>
                  <span className="text-[10px] font-mono text-[var(--fg-dim)]">{item.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Status: Only Installed Toggle */}
        <button
          type="button"
          onClick={() => setOnlyInstalled((prev) => !prev)}
          className={`px-2.5 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 border shrink-0 ${
            onlyInstalled
              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40 font-semibold shadow-xs'
              : 'bg-[var(--control-bg)]/70 border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]/40'
          }`}
          title={
            onlyInstalled
              ? t('plugin.showAllPlugins', { defaultValue: 'Show all plugins' })
              : t('plugin.showOnlyInstalled', { defaultValue: 'Show only installed plugins' })
          }
        >
          <CheckCircle2 size={12} className={onlyInstalled ? 'text-emerald-400' : 'text-[var(--fg-dim)]'} />
          <span>{t('plugin.filterInstalled', { defaultValue: 'Installed' })}</span>
          <span
            className={`text-[9.5px] font-mono px-1.5 py-0.2 rounded-full transition-colors ${
              onlyInstalled
                ? 'bg-emerald-500/25 text-emerald-300 font-bold'
                : 'bg-[var(--bg)]/70 text-[var(--fg-dim)]'
            }`}
          >
            {installedCount}
          </span>
          {onlyInstalled && <X size={11} className="opacity-70 hover:opacity-100 -mr-0.5" />}
        </button>

        {/* Right: Results summary & Clear Filters */}
        <div className="flex items-center gap-2 shrink-0 ml-auto select-none">
          <span className="text-[11px] text-[var(--fg-dim)]">
            {filteredPlugins.length === categoryFilteredPlugins.length ? (
              <span>
                {filteredPlugins.length}{' '}
                {filteredPlugins.length === 1
                  ? t('plugin.singlePlugin', { defaultValue: 'plugin' })
                  : t('plugin.manyPlugins', { defaultValue: 'plugins' })}
              </span>
            ) : (
              <span>
                {t('plugin.showing', { defaultValue: 'Showing' })}{' '}
                <strong className="text-[var(--fg-heading)]">{filteredPlugins.length}</strong>{' '}
                {t('plugin.of', { defaultValue: 'of' })} {categoryFilteredPlugins.length}
              </span>
            )}
          </span>

          {isAnyFilterActive && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="text-[11px] text-[var(--accent)] hover:underline flex items-center gap-1 cursor-pointer font-medium ml-1"
              title={t('plugin.resetAllFilters', { defaultValue: 'Reset all filters and search' })}
            >
              <X size={12} className="shrink-0" />
              <span>{t('plugin.clearFilters', { defaultValue: 'Clear filters' })}</span>
            </button>
          )}
        </div>
      </div>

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
