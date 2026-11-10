import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ShoppingBag,
  Search,
  Download,
  RefreshCw,
  Check,
  Globe,
  Loader2,
  AlertCircle,
  Languages,
  Camera,
  Sparkles,
} from 'lucide-react';
import { api } from '../../api/tauri';
import { soundEffects } from '../../utils/soundEffects';
import { useTranslation } from '../../i18n';
import type { MarketplacePluginItem, MarketplaceIndexResponse } from '../../types';

export interface MarketplaceViewProps {
  onPluginInstalledOrUpdated: () => void;
  className?: string;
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
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'translator' | 'ocr'>('all');
  const [customUrl, setCustomUrl] = useState('');
  const [showCustomUrl, setShowCustomUrl] = useState(false);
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
      if (categoryFilter === 'translator' && p.category !== 'translator') return false;
      if (categoryFilter === 'ocr' && p.category !== 'ocr') return false;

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
  }, [data, categoryFilter, searchQuery]);

  return (
    <div className={`space-y-6 ${className}`}>
      {/* Top Header Card */}
      <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card-bg)] border border-[var(--border)] shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[var(--accent)]/15 border border-[var(--accent)]/30 flex items-center justify-center text-[var(--accent)] shrink-0 shadow-xs">
              <ShoppingBag size={22} />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-[var(--fg-heading)] tracking-tight">
                {t('plugin.marketplaceTitle') || 'Katalog Wtyczek Społeczności (Marketplace)'}
              </h2>
              <p className="text-xs text-[var(--fg-dim)] mt-0.5">
                {data?.name || 'Przeglądaj, instaluj i aktualizuj rozszerzenia 1 kliknięciem'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
            <button
              type="button"
              onClick={() => setShowCustomUrl((prev) => !prev)}
              className={`btn-secondary !py-2 !px-3 text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                showCustomUrl ? '!border-[var(--accent)] !text-[var(--accent)] bg-[var(--accent)]/10' : ''
              }`}
              title="Zmień źródło repozytorium wtyczek"
            >
              <Globe size={13} />
              <span>Repozytorium</span>
            </button>

            <button
              type="button"
              onClick={() => loadMarketplace(customUrl.trim() || undefined)}
              disabled={loading}
              className="btn-secondary !py-2 !px-3 text-xs flex items-center gap-1.5 cursor-pointer"
              title="Odśwież katalog wtyczek"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              <span>{loading ? 'Odświeżanie...' : 'Odśwież'}</span>
            </button>
          </div>
        </div>

        {/* Collapsible custom URL bar */}
        {showCustomUrl && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-[var(--control-bg)] border border-[var(--border)] animate-fadeIn">
            <Globe size={15} className="text-[var(--accent)] shrink-0" />
            <input
              type="url"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="https://raw.githubusercontent.com/.../marketplace.json"
              className="form-input text-xs flex-1 bg-transparent border-0 focus:outline-none font-mono text-[var(--fg)] placeholder:text-[var(--fg-dim)]/50"
            />
            <button
              type="button"
              onClick={() => loadMarketplace(customUrl.trim() || undefined)}
              disabled={loading}
              className="btn-primary !py-1.5 !px-3.5 text-xs shrink-0 cursor-pointer"
            >
              Zastosuj
            </button>
          </div>
        )}

        {/* Search & Category Filter Toolbar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1 border-t border-[var(--border)]/25">
          {/* Search bar */}
          <div className="relative flex-1 min-w-[220px]">
            <Search
              size={14}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('plugin.marketplaceSearchPlaceholder') || 'Szukaj wtyczek w katalogu...'}
              className="form-input text-xs w-full pl-9 pr-3 py-2 bg-[var(--control-bg)] border border-[var(--border)] rounded-xl text-[var(--fg)] placeholder:text-[var(--fg-dim)]/50 focus:border-[var(--accent)] transition-colors"
            />
          </div>

          {/* Category Filter Pills */}
          <div className="flex items-center gap-1 bg-[var(--control-bg)] p-1 rounded-xl border border-[var(--border)] self-start sm:self-auto shrink-0">
            {[
              { id: 'all' as const, label: 'Wszystkie' },
              { id: 'translator' as const, label: 'Tłumacze' },
              { id: 'ocr' as const, label: 'OCR' },
            ].map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`px-3 py-1.5 text-xs rounded-lg font-medium transition-all cursor-pointer ${
                  categoryFilter === cat.id
                    ? 'bg-[var(--accent)] text-white shadow-xs font-semibold'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <div className="flex items-start gap-3 p-4 rounded-xl text-xs border bg-rose-500/10 border-rose-500/30 text-rose-300 animate-fadeIn shadow-2xs">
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

      {/* Plugin Grid */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-24 gap-3 text-[var(--fg-dim)] bg-[var(--card-bg)] border border-[var(--border)] rounded-2xl">
          <Loader2 size={36} className="animate-spin text-[var(--accent)]" />
          <span className="text-xs font-medium">Ładowanie katalogu wtyczek społeczności...</span>
        </div>
      ) : filteredPlugins.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 gap-2 text-[var(--fg-dim)] border border-dashed border-[var(--border)] rounded-2xl bg-[var(--card-bg)]/40">
          <ShoppingBag size={32} className="opacity-40 mb-1" />
          <span className="text-sm font-semibold text-[var(--fg)]">Brak wtyczek w wybranej kategorii</span>
          <span className="text-xs">Spróbuj zmienić filtry lub wpisać inną frazę w wyszukiwarce</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPlugins.map((plugin) => {
            const isBusy = actionId === plugin.id;
            return (
              <div
                key={plugin.id}
                className="p-4.5 rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] hover:border-[var(--border-strong)] transition-all flex flex-col justify-between gap-4 shadow-2xs group"
              >
                <div className="flex items-start gap-3.5">
                  <div className="w-11 h-11 rounded-xl bg-[var(--topbar-bg)] border border-[var(--border)] flex items-center justify-center text-[var(--accent)] shrink-0 shadow-xs group-hover:border-[var(--accent)]/40 transition-colors">
                    {plugin.category === 'ocr' ? <Camera size={22} /> : <Languages size={22} />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-[var(--fg-heading)] leading-snug">
                        {plugin.name}
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] border border-[var(--border)]">
                        v{plugin.version}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--fg-dim)] mt-0.5 flex items-center gap-1.5">
                      <span>{plugin.category === 'ocr' ? 'Silnik OCR' : 'Translator'}</span>
                      {plugin.author && (
                        <>
                          <span className="w-1 h-1 rounded-full bg-[var(--border)]" />
                          <span>Autor: {plugin.author}</span>
                        </>
                      )}
                    </div>
                    <p className="text-xs text-[var(--fg)]/85 mt-2 leading-relaxed line-clamp-3">
                      {plugin.description}
                    </p>
                  </div>
                </div>

                {/* Footer with Action Button */}
                <div className="flex items-center justify-between pt-3 border-t border-[var(--border)]/35 gap-2">
                  <span className="text-[11px] font-mono text-[var(--fg-dim)] truncate max-w-[150px]">
                    {plugin.id}
                  </span>

                  <div>
                    {plugin.updateAvailable ? (
                      <button
                        type="button"
                        onClick={() => handleInstallOrUpdate(plugin)}
                        disabled={isBusy}
                        className="btn-primary !py-1.5 !px-3.5 text-xs flex items-center gap-1.5 !bg-amber-600 hover:!bg-amber-500 text-white shadow-xs cursor-pointer font-medium"
                        title="Zaktualizuj wtyczkę do nowszej wersji"
                      >
                        {isBusy ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Sparkles size={13} />
                        )}
                        <span>Aktualizuj (v{plugin.version})</span>
                      </button>
                    ) : plugin.isInstalled ? (
                      <div className="flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-semibold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30">
                        <Check size={13} />
                        <span>Zainstalowano</span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleInstallOrUpdate(plugin)}
                        disabled={isBusy}
                        className="btn-primary !py-1.5 !px-3.5 text-xs flex items-center gap-1.5 cursor-pointer font-medium"
                        title="Zainstaluj wtyczkę ze zdalnego repozytorium"
                      >
                        {isBusy ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Download size={13} />
                        )}
                        <span>Zainstaluj</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
