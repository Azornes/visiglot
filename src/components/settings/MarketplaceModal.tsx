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
} from 'lucide-react';
import { Modal } from '../common/Modal';
import { api } from '../../api/tauri';
import { soundEffects } from '../../utils/soundEffects';
import { useTranslation } from '../../i18n';
import type { MarketplacePluginItem, MarketplaceIndexResponse } from '../../types';

export interface MarketplaceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPluginInstalledOrUpdated: () => void;
}

export const MarketplaceModal: React.FC<MarketplaceModalProps> = ({
  isOpen,
  onClose,
  onPluginInstalledOrUpdated,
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
    if (isOpen) {
      loadMarketplace(customUrl.trim() || undefined);
    }
  }, [isOpen, loadMarketplace, customUrl]);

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
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-[var(--accent)]/15 border border-[var(--accent)]/30 flex items-center justify-center text-[var(--accent)]">
            <ShoppingBag size={16} />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[var(--fg-heading)]">
              {t('plugin.marketplaceTitle') || 'Katalog Wtyczek Społeczności (Marketplace)'}
            </h2>
            <p className="text-[11px] text-[var(--fg-dim)] font-normal">
              {data?.name || 'Przeglądaj i instaluj rozszerzenia 1 kliknięciem'}
            </p>
          </div>
        </div>
      }
      maxWidth="max-w-4xl"
    >
      <div className="flex flex-col gap-4 py-1">
        {/* Controls: Search, Category Pills, Custom URL toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Search bar */}
          <div className="relative flex-1 min-w-[200px]">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('plugin.marketplaceSearchPlaceholder') || 'Szukaj wtyczek w katalogu...'}
              className="form-input text-xs w-full pl-8.5 pr-3 py-1.5 bg-[var(--control-bg)] border border-[var(--border)] rounded-lg text-[var(--fg)] placeholder:text-[var(--fg-dim)]/50"
            />
          </div>

          {/* Category Filter Pills */}
          <div className="flex items-center gap-1 bg-[var(--control-bg)] p-1 rounded-lg border border-[var(--border)]">
            {[
              { id: 'all' as const, label: 'Wszystkie' },
              { id: 'translator' as const, label: 'Tłumacze' },
              { id: 'ocr' as const, label: 'OCR' },
            ].map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`px-2.5 py-1 text-xs rounded-md font-medium transition-colors cursor-pointer ${
                  categoryFilter === cat.id
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Custom URL and Refresh */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowCustomUrl((prev) => !prev)}
              className={`btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1.5 ${
                showCustomUrl ? '!border-[var(--accent)] !text-[var(--accent)]' : ''
              }`}
              title="Zmień źródło repozytorium"
            >
              <Globe size={13} />
              <span>Repozytorium</span>
            </button>

            <button
              type="button"
              onClick={() => loadMarketplace(customUrl.trim() || undefined)}
              disabled={loading}
              className="btn-secondary !py-1.5 !px-2.5 text-xs flex items-center gap-1.5"
              title="Odśwież katalog"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {/* Collapsible custom URL bar */}
        {showCustomUrl && (
          <div className="flex items-center gap-2 p-3 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] animate-fadeIn">
            <Globe size={14} className="text-[var(--accent)] shrink-0" />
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
              className="btn-primary !py-1 !px-3 text-xs shrink-0"
            >
              Zastosuj
            </button>
          </div>
        )}

        {/* Error Alert */}
        {error && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg text-xs border bg-rose-500/10 border-rose-500/30 text-rose-400 animate-fadeIn">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span className="leading-relaxed">{error}</span>
          </div>
        )}

        {/* Plugin Grid */}
        {loading ? (
          <div className="flex flex-col items-center justify-center py-16 gap-2 text-[var(--fg-dim)]">
            <Loader2 size={32} className="animate-spin text-[var(--accent)]" />
            <span className="text-xs">Ładowanie katalogu wtyczek...</span>
          </div>
        ) : filteredPlugins.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-1 text-[var(--fg-dim)] border border-dashed border-[var(--border)] rounded-xl">
            <ShoppingBag size={28} className="opacity-40 mb-1" />
            <span className="text-xs font-medium text-[var(--fg)]">Brak wtyczek w wybranej kategorii</span>
            <span className="text-[11px]">Spróbuj zmienić filtry lub wpisać inną frazę</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[55vh] overflow-y-auto pr-1 no-scrollbar">
            {filteredPlugins.map((plugin) => {
              const isBusy = actionId === plugin.id;
              return (
                <div
                  key={plugin.id}
                  className="p-4 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] hover:border-[var(--border-strong)] transition-all flex flex-col justify-between gap-3 shadow-2xs"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[var(--control-bg)] border border-[var(--border)] flex items-center justify-center text-[var(--accent)] shrink-0">
                      {plugin.category === 'ocr' ? <Camera size={20} /> : <Languages size={20} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-[var(--fg-heading)] leading-snug">
                          {plugin.name}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-[var(--panel)] text-[var(--fg-dim)] border border-[var(--border)]">
                          v{plugin.version}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--fg-dim)] mt-0.5">
                        {plugin.author ? `Autor: ${plugin.author}` : plugin.category.toUpperCase()}
                      </div>
                      <p className="text-xs text-[var(--fg)]/80 mt-1.5 leading-relaxed line-clamp-2">
                        {plugin.description}
                      </p>
                    </div>
                  </div>

                  {/* Footer with Action Button */}
                  <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]/40 gap-2">
                    <span className="text-[10.5px] font-mono text-[var(--fg-dim)] truncate max-w-[150px]">
                      {plugin.id}
                    </span>

                    <div>
                      {plugin.updateAvailable ? (
                        <button
                          type="button"
                          onClick={() => handleInstallOrUpdate(plugin)}
                          disabled={isBusy}
                          className="btn-primary !py-1 !px-3 text-xs flex items-center gap-1.5 !bg-amber-600 hover:!bg-amber-500 text-white shadow-xs"
                          title="Zaktualizuj wtyczkę do nowszej wersji"
                        >
                          {isBusy ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <RefreshCw size={12} />
                          )}
                          <span>Aktualizuj (v{plugin.version})</span>
                        </button>
                      ) : plugin.isInstalled ? (
                        <div className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-emerald-400 bg-emerald-500/10 border border-emerald-500/30">
                          <Check size={12} />
                          <span>Zainstalowano</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleInstallOrUpdate(plugin)}
                          disabled={isBusy}
                          className="btn-primary !py-1 !px-3 text-xs flex items-center gap-1.5"
                          title="Zainstaluj wtyczkę"
                        >
                          {isBusy ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Download size={12} />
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
    </Modal>
  );
};
